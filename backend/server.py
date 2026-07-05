"""SlideCast — AI slide-to-video generator with Emergent Google Auth, per-user library,
slide editing, single-slide re-render, and 16:9 / 9:16 aspect ratios.
"""

import asyncio
import io
import json
import logging
import os
import re
import subprocess
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional

import httpx
from dotenv import load_dotenv
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Cookie,
    FastAPI,
    Header,
    HTTPException,
    Request,
    Response,
)
from fastapi.responses import FileResponse
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from PIL import Image, ImageDraw, ImageFont
from starlette.middleware.cors import CORSMiddleware

from emergentintegrations.llm.chat import LlmChat, UserMessage
from emergentintegrations.llm.openai.image_generation import OpenAIImageGeneration
from emergentintegrations.llm.openai.text_to_speech import OpenAITextToSpeech

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

LOG = logging.getLogger("slidecast")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
EMERGENT_LLM_KEY = os.environ["EMERGENT_LLM_KEY"]

VIDEOS_DIR = ROOT_DIR / "generated_videos"
VIDEOS_DIR.mkdir(exist_ok=True)
FONTS_DIR = ROOT_DIR / "fonts"
FONT_BOLD = str(FONTS_DIR / "JetBrainsMono-Bold.ttf")
FONT_REGULAR = str(FONTS_DIR / "JetBrainsMono-Regular.ttf")

# Aspect ratios
DIMENSIONS = {
    "16:9": (1920, 1080),
    "9:16": (1080, 1920),
}

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title="SlideCast")
api = APIRouter(prefix="/api")


# ---------- Auth (Emergent-managed Google) ----------

class UserPublic(BaseModel):
    user_id: str
    email: str
    name: str
    picture: Optional[str] = None


async def get_current_user(
    request: Request,
    session_token: Optional[str] = Cookie(default=None),
    authorization: Optional[str] = Header(default=None),
) -> Optional[dict]:
    token = session_token
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1]
    if not token:
        return None

    sess = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not sess:
        return None

    expires = sess["expires_at"]
    if isinstance(expires, str):
        expires = datetime.fromisoformat(expires)
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires < datetime.now(timezone.utc):
        return None

    return await db.users.find_one({"user_id": sess["user_id"]}, {"_id": 0})


async def require_user(request: Request, session_token: Optional[str] = Cookie(default=None), authorization: Optional[str] = Header(default=None)) -> dict:
    user = await get_current_user(request, session_token, authorization)
    if not user:
        raise HTTPException(401, "Not authenticated")
    return user


@api.post("/auth/session")
async def auth_session(payload: dict, response: Response):
    # REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
    session_id = payload.get("session_id")
    if not session_id:
        raise HTTPException(400, "session_id required")

    async with httpx.AsyncClient(timeout=15) as http:
        r = await http.get(
            "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
            headers={"X-Session-ID": session_id},
        )
    if r.status_code != 200:
        raise HTTPException(401, "Invalid session")
    data = r.json()

    email = data["email"]
    existing = await db.users.find_one({"email": email}, {"_id": 0})
    if existing:
        user_id = existing["user_id"]
        await db.users.update_one({"user_id": user_id}, {"$set": {"name": data["name"], "picture": data.get("picture")}})
    else:
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        await db.users.insert_one({
            "user_id": user_id,
            "email": email,
            "name": data["name"],
            "picture": data.get("picture"),
            "created_at": datetime.now(timezone.utc).isoformat(),
        })

    session_token = data["session_token"]
    await db.user_sessions.insert_one({
        "user_id": user_id,
        "session_token": session_token,
        "expires_at": datetime.now(timezone.utc) + timedelta(days=7),
        "created_at": datetime.now(timezone.utc),
    })

    response.set_cookie(
        key="session_token",
        value=session_token,
        max_age=7 * 24 * 3600,
        httponly=True,
        secure=True,
        samesite="none",
        path="/",
    )
    return {"user_id": user_id, "email": email, "name": data["name"], "picture": data.get("picture")}


@api.get("/auth/me")
async def auth_me(request: Request, session_token: Optional[str] = Cookie(default=None), authorization: Optional[str] = Header(default=None)):
    user = await get_current_user(request, session_token, authorization)
    if not user:
        raise HTTPException(401, "Not authenticated")
    return {"user_id": user["user_id"], "email": user["email"], "name": user["name"], "picture": user.get("picture")}


@api.post("/auth/logout")
async def auth_logout(response: Response, session_token: Optional[str] = Cookie(default=None)):
    if session_token:
        await db.user_sessions.delete_one({"session_token": session_token})
    response.delete_cookie("session_token", path="/", samesite="none", secure=True)
    return {"ok": True}


# ---------- Generation models ----------

class GenerateRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=500)
    voice: Optional[str] = "nova"
    language: Optional[str] = "pt-BR"
    aspect_ratio: Optional[str] = "16:9"  # "16:9" | "9:16"
    slide_count: Optional[int] = 5  # 3, 5, 8


class Slide(BaseModel):
    index: int
    title: str
    bullets: List[str]
    narration: str
    image_prompt: str
    image_url: Optional[str] = None


class Task(BaseModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex[:12])
    user_id: Optional[str] = None
    prompt: str
    aspect_ratio: str = "16:9"
    slide_count: int = 5
    voice: str = "nova"
    status: str = "queued"
    stage: str = "queued"
    progress: int = 0
    slides: List[Slide] = []
    video_url: Optional[str] = None
    error: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class SlideEdit(BaseModel):
    title: Optional[str] = None
    bullets: Optional[List[str]] = None
    narration: Optional[str] = None
    image_prompt: Optional[str] = None


# ---------- LLM helpers ----------

SYSTEM_PROMPT_SLIDES = (
    "You are SlideCast, an expert educator that produces concise, cinematic "
    "explanatory slide decks. Always answer in the user's language."
)


def _strip_json_fence(text: str) -> str:
    m = re.search(r"```(?:json)?\s*(\{[\s\S]*\}|\[[\s\S]*\])\s*```", text)
    if m:
        return m.group(1)
    m = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", text)
    return m.group(1) if m else text


async def generate_slides_json(prompt: str, language: str, count: int) -> List[dict]:
    chat = (
        LlmChat(api_key=EMERGENT_LLM_KEY, session_id=uuid.uuid4().hex, system_message=SYSTEM_PROMPT_SLIDES)
        .with_model("anthropic", "claude-sonnet-4-5-20250929")
        .with_params(max_tokens=2500)
    )
    user = UserMessage(text=(
        f"Create an explanatory slide deck with EXACTLY {count} slides answering this question in {language}:\n\n"
        f"\"{prompt}\"\n\n"
        "Return ONLY valid JSON, no prose, no code fences:\n"
        "{\n"
        '  "slides": [\n'
        "    {\n"
        '      "title": "Short punchy title (max 60 chars)",\n'
        '      "bullets": ["3 to 4 concise bullet points, max 90 chars each"],\n'
        '      "narration": "Natural spoken narration for this slide (~2 sentences, ~30 words)",\n'
        '      "image_prompt": "Vivid cinematic image prompt in English (no text in image)"\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "Slide 1 = hook/intro. Last slide = conclusion."
    ))
    raw = await chat.send_message(user)
    data = json.loads(_strip_json_fence(raw))
    slides = data.get("slides") if isinstance(data, dict) else data
    if not isinstance(slides, list) or not slides:
        raise ValueError("LLM returned no slides")
    return slides[:count]


async def generate_slide_image(image_prompt: str) -> Optional[bytes]:
    try:
        gen = OpenAIImageGeneration(api_key=EMERGENT_LLM_KEY)
        images = await gen.generate_images(
            prompt=f"Cinematic editorial illustration, dark background with neon yellow accents, moody lighting: {image_prompt}. No text.",
            model="gpt-image-1",
            number_of_images=1,
            quality="low",
        )
        return images[0] if images else None
    except Exception as e:
        LOG.warning("Image generation failed: %s", e)
        return None


async def generate_narration(text: str, voice: str) -> bytes:
    tts = OpenAITextToSpeech(api_key=EMERGENT_LLM_KEY)
    if voice not in OpenAITextToSpeech.VOICES:
        voice = "nova"
    return await tts.generate_speech(text=text, model="tts-1", voice=voice, response_format="mp3")


# ---------- Slide rendering ----------

def _load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def _wrap_text(text: str, font: ImageFont.FreeTypeFont, max_width: int) -> List[str]:
    lines: List[str] = []
    for paragraph in text.split("\n"):
        words = paragraph.split()
        cur = ""
        for w in words:
            test = (cur + " " + w).strip()
            if font.getlength(test) <= max_width:
                cur = test
            else:
                if cur:
                    lines.append(cur)
                cur = w
        if cur:
            lines.append(cur)
    return lines


def compose_slide(index: int, total: int, title: str, bullets: List[str], image_bytes: Optional[bytes], out_path: Path, aspect: str = "16:9") -> None:
    width, height = DIMENSIONS.get(aspect, DIMENSIONS["16:9"])
    portrait = aspect == "9:16"
    bg = Image.new("RGB", (width, height), color=(10, 10, 10))
    draw = ImageDraw.Draw(bg)

    # Layout: 16:9 -> left text / right image ; 9:16 -> top image / bottom text
    if portrait:
        img_h = int(height * 0.45)
        text_top = img_h
        image_box = (0, 0, width, img_h)
        divider_rect = (0, img_h - 2, width, img_h)
    else:
        left_w = int(width * 0.58)
        image_box = (left_w, 0, width, height)
        text_top = 0
        divider_rect = (left_w - 2, 0, left_w, height)

    # Image area
    ix, iy, iex, iey = image_box
    target_w = iex - ix
    target_h = iey - iy
    if image_bytes:
        try:
            img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            ratio = max(target_w / img.width, target_h / img.height)
            new_size = (int(img.width * ratio), int(img.height * ratio))
            img = img.resize(new_size, Image.LANCZOS)
            crop_x = (img.width - target_w) // 2
            crop_y = (img.height - target_h) // 2
            img = img.crop((crop_x, crop_y, crop_x + target_w, crop_y + target_h))
            overlay = Image.new("RGB", img.size, (10, 10, 10))
            img = Image.blend(img, overlay, 0.25)
            bg.paste(img, (ix, iy))
        except Exception as e:
            LOG.warning("Image compose failed: %s", e)
            draw.rectangle(image_box, fill=(18, 18, 18))
    else:
        draw.rectangle(image_box, fill=(18, 18, 18))

    # Divider
    draw.rectangle(divider_rect, fill=(250, 204, 21))

    # Text zone
    pad_x = 60 if portrait else 80
    text_left = pad_x
    text_right = width - pad_x if portrait else int(width * 0.58) - pad_x
    text_width = text_right - text_left

    y = text_top + 40
    counter_font = _load_font(FONT_BOLD, 22 if portrait else 26)
    counter = f"SLIDE {index + 1:02d} / {total:02d}"
    draw.text((text_left, y), counter, font=counter_font, fill=(250, 204, 21))
    y += 40
    draw.rectangle([text_left, y, text_left + 120, y + 4], fill=(250, 204, 21))
    y += 24

    title_size = 56 if portrait else 74
    title_font = _load_font(FONT_BOLD, title_size)
    title_lines = _wrap_text(title.upper(), title_font, text_width)
    max_title_lines = 3
    for line in title_lines[:max_title_lines]:
        draw.text((text_left, y), line, font=title_font, fill=(244, 244, 245))
        y += int(title_size * 1.15)

    y += 30
    bullet_size = 26 if portrait else 32
    bullet_font = _load_font(FONT_REGULAR, bullet_size)
    for b in bullets[:5]:
        draw.rectangle([text_left, y + 12, text_left + 16, y + 28], fill=(250, 204, 21))
        wrapped = _wrap_text(b, bullet_font, text_width - 40)
        for i, line in enumerate(wrapped):
            draw.text((text_left + 32, y + i * (bullet_size + 8)), line, font=bullet_font, fill=(244, 244, 245))
        y += (bullet_size + 8) * max(1, len(wrapped)) + 16
        if y > height - 100:
            break

    footer_font = _load_font(FONT_REGULAR, 18)
    draw.text((text_left, height - 40), "SLIDECAST // AI VIDEO EXPLAINER", font=footer_font, fill=(82, 82, 91))

    bg.save(out_path, "PNG")


# ---------- Video pipeline ----------

def _run(cmd: List[str]) -> None:
    LOG.info("ffmpeg: %s", " ".join(cmd))
    subprocess.run(cmd, check=True, capture_output=True)


def build_video(task_id: str, slides_meta: List[dict], aspect: str) -> Path:
    workdir = VIDEOS_DIR / task_id
    workdir.mkdir(exist_ok=True)
    w, h = DIMENSIONS.get(aspect, DIMENSIONS["16:9"])

    segments = []
    for i, meta in enumerate(slides_meta):
        seg = workdir / f"seg_{i}.mp4"
        _run([
            "ffmpeg", "-y",
            "-loop", "1", "-i", str(meta["image_path"]),
            "-i", str(meta["audio_path"]),
            "-c:v", "libx264", "-tune", "stillimage",
            "-c:a", "aac", "-b:a", "192k",
            "-pix_fmt", "yuv420p",
            "-vf", f"scale={w}:{h},fade=t=in:st=0:d=0.4",
            "-shortest",
            str(seg),
        ])
        segments.append(seg)

    list_file = workdir / "concat.txt"
    with open(list_file, "w") as f:
        for s in segments:
            f.write(f"file '{s.name}'\n")

    final = VIDEOS_DIR / f"{task_id}.mp4"
    _run([
        "ffmpeg", "-y",
        "-f", "concat", "-safe", "0",
        "-i", str(list_file),
        "-c", "copy",
        str(final),
    ])
    return final


# ---------- Generation orchestration ----------

async def _upd(task_id: str, **fields):
    await db.tasks.update_one({"id": task_id}, {"$set": fields})


async def _render_single_slide(task_id: str, index: int, slide: Slide, voice: str, aspect: str, total: int) -> dict:
    workdir = VIDEOS_DIR / task_id
    workdir.mkdir(exist_ok=True)
    img_task = asyncio.create_task(generate_slide_image(slide.image_prompt))
    aud_task = asyncio.create_task(generate_narration(slide.narration, voice))
    img_bytes, aud_bytes = await asyncio.gather(img_task, aud_task)
    img_path = workdir / f"slide_{index}.png"
    aud_path = workdir / f"audio_{index}.mp3"
    compose_slide(index, total, slide.title, slide.bullets, img_bytes, img_path, aspect)
    aud_path.write_bytes(aud_bytes)
    return {"image_path": img_path, "audio_path": aud_path}


async def run_generation(task_id: str, prompt: str, voice: str, language: str, aspect: str, count: int):
    try:
        await _upd(task_id, status="generating", stage="writing_script", progress=10)
        slides_data = await generate_slides_json(prompt, language, count)
        slides = [
            Slide(
                index=i,
                title=str(s.get("title", "")).strip() or f"Slide {i+1}",
                bullets=[str(b).strip() for b in s.get("bullets", []) if b][:4],
                narration=str(s.get("narration", "")).strip() or str(s.get("title", "")),
                image_prompt=str(s.get("image_prompt", "")).strip() or prompt,
            )
            for i, s in enumerate(slides_data)
        ]
        await _upd(task_id, stage="composing_slides", progress=25, slides=[s.model_dump() for s in slides])

        slides_meta = []
        total = len(slides)
        for i, s in enumerate(slides):
            meta = await _render_single_slide(task_id, i, s, voice, aspect, total)
            slides[i].image_url = f"/api/tasks/{task_id}/slide/{i}.png"
            slides_meta.append(meta)
            await _upd(
                task_id,
                progress=25 + int(55 * (i + 1) / total),
                slides=[sl.model_dump() for sl in slides],
                stage=f"slide_{i+1}_of_{total}",
            )

        await _upd(task_id, status="rendering", stage="rendering_video", progress=85)
        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, build_video, task_id, slides_meta, aspect)

        await _upd(task_id, status="done", stage="complete", progress=100, video_url=f"/api/tasks/{task_id}/video.mp4")
    except Exception as e:
        LOG.exception("Generation failed for %s", task_id)
        await _upd(task_id, status="error", error=str(e), stage="error")


async def run_rerender(task_id: str, slide_index: Optional[int] = None):
    """Re-render a single slide (or all) and rebuild final MP4."""
    doc = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    if not doc:
        return
    slides = [Slide(**s) for s in doc["slides"]]
    total = len(slides)
    voice = doc.get("voice", "nova")
    aspect = doc.get("aspect_ratio", "16:9")

    try:
        await _upd(task_id, status="rendering", stage="rerendering", progress=30)

        targets = [slide_index] if slide_index is not None else list(range(total))
        slides_meta = []
        for i in range(total):
            if i in targets:
                meta = await _render_single_slide(task_id, i, slides[i], voice, aspect, total)
            else:
                workdir = VIDEOS_DIR / task_id
                meta = {"image_path": workdir / f"slide_{i}.png", "audio_path": workdir / f"audio_{i}.mp3"}
            slides_meta.append(meta)
            await _upd(task_id, progress=30 + int(55 * (i + 1) / total), stage=f"slide_{i+1}_of_{total}")

        # Recompose slide image with fresh text overlays for edited slides (in case only text changed and image unchanged)
        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, build_video, task_id, slides_meta, aspect)
        await _upd(task_id, status="done", stage="complete", progress=100, video_url=f"/api/tasks/{task_id}/video.mp4")
    except Exception as e:
        LOG.exception("Re-render failed for %s", task_id)
        await _upd(task_id, status="error", error=str(e), stage="error")


# ---------- API ----------

@api.get("/")
async def root():
    return {"service": "slidecast", "status": "ok"}


@api.post("/generate")
async def start_generation(req: GenerateRequest, bg: BackgroundTasks, request: Request, session_token: Optional[str] = Cookie(default=None), authorization: Optional[str] = Header(default=None)):
    user = await get_current_user(request, session_token, authorization)
    aspect = req.aspect_ratio if req.aspect_ratio in DIMENSIONS else "16:9"
    count = req.slide_count if req.slide_count in (3, 5, 8) else 5
    task = Task(
        user_id=user["user_id"] if user else None,
        prompt=req.prompt,
        aspect_ratio=aspect,
        slide_count=count,
        voice=req.voice or "nova",
    )
    await db.tasks.insert_one(task.model_dump())
    bg.add_task(run_generation, task.id, req.prompt, req.voice or "nova", req.language or "pt-BR", aspect, count)
    return {"task_id": task.id}


@api.get("/tasks/{task_id}")
async def get_task(task_id: str):
    doc = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Task not found")
    return doc


@api.get("/tasks")
async def list_tasks(request: Request, session_token: Optional[str] = Cookie(default=None), authorization: Optional[str] = Header(default=None)):
    user = await get_current_user(request, session_token, authorization)
    query = {"user_id": user["user_id"]} if user else {"user_id": None}
    docs = await db.tasks.find(query, {"_id": 0}).sort("created_at", -1).to_list(200)
    return docs


@api.patch("/tasks/{task_id}/slides/{index}")
async def patch_slide(task_id: str, index: int, edit: SlideEdit):
    doc = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Task not found")
    slides = doc.get("slides", [])
    if index < 0 or index >= len(slides):
        raise HTTPException(404, "Slide not found")
    s = slides[index]
    if edit.title is not None:
        s["title"] = edit.title
    if edit.bullets is not None:
        s["bullets"] = [b for b in edit.bullets if b]
    if edit.narration is not None:
        s["narration"] = edit.narration
    if edit.image_prompt is not None:
        s["image_prompt"] = edit.image_prompt
    slides[index] = s
    await db.tasks.update_one({"id": task_id}, {"$set": {"slides": slides}})
    return s


@api.post("/tasks/{task_id}/rerender")
async def rerender_task(task_id: str, bg: BackgroundTasks, index: Optional[int] = None):
    doc = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Task not found")
    bg.add_task(run_rerender, task_id, index)
    await db.tasks.update_one({"id": task_id}, {"$set": {"status": "rendering", "stage": "rerendering", "progress": 20, "error": None}})
    return {"ok": True}


@api.get("/tasks/{task_id}/slide/{filename}")
async def get_slide_image(task_id: str, filename: str):
    path = VIDEOS_DIR / task_id / filename
    if not path.exists():
        raise HTTPException(404, "Slide image not found")
    return FileResponse(path, media_type="image/png")


@api.get("/tasks/{task_id}/video.mp4")
async def get_task_video(task_id: str):
    path = VIDEOS_DIR / f"{task_id}.mp4"
    if not path.exists():
        raise HTTPException(404, "Video not ready")
    return FileResponse(path, media_type="video/mp4", filename=f"slidecast-{task_id}.mp4")


@api.delete("/tasks/{task_id}")
async def delete_task(task_id: str):
    await db.tasks.delete_one({"id": task_id})
    return {"ok": True}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def _shutdown():
    client.close()
