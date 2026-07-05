"""SlideCast — AI slide-to-video generator.

Given a user's question/topic, generate an explanatory deck of slides,
narrate them (OpenAI TTS), illustrate each slide (image generation),
and render a final MP4 via ffmpeg.
"""

import asyncio
import io
import json
import logging
import os
import re
import subprocess
import textwrap
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, HTTPException, BackgroundTasks
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from PIL import Image, ImageDraw, ImageFont, ImageFilter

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

WIDTH, HEIGHT = 1920, 1080

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title="SlideCast")
api = APIRouter(prefix="/api")


# ---------- Models ----------

class GenerateRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=500)
    voice: Optional[str] = "nova"
    language: Optional[str] = "pt-BR"


class Slide(BaseModel):
    index: int
    title: str
    bullets: List[str]
    narration: str
    image_prompt: str
    image_url: Optional[str] = None


class Task(BaseModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex[:12])
    prompt: str
    status: str = "queued"  # queued | generating | rendering | done | error
    stage: str = "queued"
    progress: int = 0
    slides: List[Slide] = []
    video_url: Optional[str] = None
    error: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ---------- LLM helpers ----------

SYSTEM_PROMPT_SLIDES = (
    "You are SlideCast, an expert educator that produces concise, cinematic "
    "explanatory slide decks. Always answer in the user's language."
)


def _strip_json_fence(text: str) -> str:
    m = re.search(r"```(?:json)?\s*(\{[\s\S]*\}|\[[\s\S]*\])\s*```", text)
    if m:
        return m.group(1)
    # First JSON-looking chunk
    m = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", text)
    return m.group(1) if m else text


async def generate_slides_json(prompt: str, language: str) -> List[dict]:
    chat = (
        LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=uuid.uuid4().hex,
            system_message=SYSTEM_PROMPT_SLIDES,
        )
        .with_model("anthropic", "claude-sonnet-4-5-20250929")
        .with_params(max_tokens=2000)
    )
    user = UserMessage(
        text=(
            f"Create an explanatory slide deck (5 slides) answering this user question in {language}:\n\n"
            f"\"{prompt}\"\n\n"
            "Return ONLY valid JSON with this exact schema (no prose, no code fences):\n"
            "{\n"
            '  "slides": [\n'
            "    {\n"
            '      "title": "Short punchy title (max 60 chars)",\n'
            '      "bullets": ["3 to 4 concise bullet points, each max 90 chars"],\n'
            '      "narration": "Natural spoken narration for this slide (~2 sentences, ~30 words)",\n'
            '      "image_prompt": "Vivid cinematic image prompt in English describing an illustration for this slide (no text in image)"\n'
            "    }\n"
            "  ]\n"
            "}\n"
            "Guidelines: slide 1 = hook/intro, last slide = takeaway/conclusion. Keep narration natural."
        )
    )
    raw = await chat.send_message(user)
    data = json.loads(_strip_json_fence(raw))
    slides = data.get("slides") if isinstance(data, dict) else data
    if not isinstance(slides, list) or not slides:
        raise ValueError("LLM returned no slides")
    return slides[:6]


async def generate_slide_image(image_prompt: str) -> Optional[bytes]:
    try:
        gen = OpenAIImageGeneration(api_key=EMERGENT_LLM_KEY)
        images = await gen.generate_images(
            prompt=f"Cinematic editorial illustration, dark background with neon yellow accents, moody lighting: {image_prompt}. No text, no letters.",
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


# ---------- Slide rendering (PIL) ----------

def _load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def _wrap_text(text: str, font: ImageFont.FreeTypeFont, max_width: int) -> List[str]:
    lines = []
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


def compose_slide(index: int, total: int, title: str, bullets: List[str], image_bytes: Optional[bytes], out_path: Path) -> None:
    """Render one slide as a 1920x1080 PNG with Swiss Brutalist look."""
    bg = Image.new("RGB", (WIDTH, HEIGHT), color=(10, 10, 10))
    draw = ImageDraw.Draw(bg)

    # Left panel with text (60%), Right panel with generated image (40%)
    left_w = int(WIDTH * 0.58)
    right_x = left_w

    # Right image panel
    if image_bytes:
        try:
            img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            # Cover-fit right side
            target_w = WIDTH - right_x
            target_h = HEIGHT
            ratio = max(target_w / img.width, target_h / img.height)
            new_size = (int(img.width * ratio), int(img.height * ratio))
            img = img.resize(new_size, Image.LANCZOS)
            # Center-crop
            crop_x = (img.width - target_w) // 2
            crop_y = (img.height - target_h) // 2
            img = img.crop((crop_x, crop_y, crop_x + target_w, crop_y + target_h))
            # Slight darken overlay
            overlay = Image.new("RGB", img.size, (10, 10, 10))
            img = Image.blend(img, overlay, 0.25)
            bg.paste(img, (right_x, 0))
        except Exception as e:
            LOG.warning("Image render failed: %s", e)
            draw.rectangle([right_x, 0, WIDTH, HEIGHT], fill=(18, 18, 18))
    else:
        draw.rectangle([right_x, 0, WIDTH, HEIGHT], fill=(18, 18, 18))

    # Divider vertical line
    draw.rectangle([right_x - 2, 0, right_x, HEIGHT], fill=(250, 204, 21))  # neon yellow

    # Top bar: slide counter
    counter_font = _load_font(FONT_BOLD, 26)
    counter = f"SLIDE {index + 1:02d} / {total:02d}"
    draw.text((80, 60), counter, font=counter_font, fill=(250, 204, 21))

    # Yellow tag bar
    draw.rectangle([80, 100, 220, 106], fill=(250, 204, 21))

    # Title
    title_font = _load_font(FONT_BOLD, 78)
    title_lines = _wrap_text(title.upper(), title_font, left_w - 160)
    y = 160
    for line in title_lines[:3]:
        draw.text((80, y), line, font=title_font, fill=(244, 244, 245))
        y += 92

    y += 40

    # Bullets
    bullet_font = _load_font(FONT_REGULAR, 34)
    for b in bullets[:5]:
        # Yellow square
        draw.rectangle([80, y + 14, 100, y + 34], fill=(250, 204, 21))
        wrapped = _wrap_text(b, bullet_font, left_w - 200)
        for i, line in enumerate(wrapped):
            draw.text((120, y + i * 46), line, font=bullet_font, fill=(244, 244, 245))
        y += 46 * max(1, len(wrapped)) + 22
        if y > HEIGHT - 120:
            break

    # Footer
    footer_font = _load_font(FONT_REGULAR, 22)
    draw.text((80, HEIGHT - 60), "SLIDECAST // AI VIDEO EXPLAINER", font=footer_font, fill=(82, 82, 91))

    bg.save(out_path, "PNG")


# ---------- Video pipeline ----------

def _run(cmd: List[str]) -> None:
    LOG.info("ffmpeg: %s", " ".join(cmd))
    subprocess.run(cmd, check=True, capture_output=True)


def build_video(task_id: str, slides_meta: List[dict]) -> Path:
    """slides_meta: [{image_path, audio_path}]. Builds concatenated MP4."""
    workdir = VIDEOS_DIR / task_id
    workdir.mkdir(exist_ok=True)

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
            "-vf", f"scale={WIDTH}:{HEIGHT},fade=t=in:st=0:d=0.4",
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


# ---------- Background generation ----------

async def run_generation(task_id: str, prompt: str, voice: str, language: str) -> None:
    async def upd(**fields):
        await db.tasks.update_one({"id": task_id}, {"$set": fields})

    try:
        await upd(status="generating", stage="writing_script", progress=10)
        slides_data = await generate_slides_json(prompt, language)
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
        await upd(stage="composing_slides", progress=25, slides=[s.model_dump() for s in slides])

        workdir = VIDEOS_DIR / task_id
        workdir.mkdir(exist_ok=True)
        slides_meta = []
        total = len(slides)

        # Generate images + audio in parallel per slide
        for i, s in enumerate(slides):
            img_task = asyncio.create_task(generate_slide_image(s.image_prompt))
            aud_task = asyncio.create_task(generate_narration(s.narration, voice))
            img_bytes, aud_bytes = await asyncio.gather(img_task, aud_task)

            img_path = workdir / f"slide_{i}.png"
            aud_path = workdir / f"audio_{i}.mp3"
            compose_slide(i, total, s.title, s.bullets, img_bytes, img_path)
            aud_path.write_bytes(aud_bytes)
            slides_meta.append({"image_path": img_path, "audio_path": aud_path})

            # Update slide preview URL
            slides[i].image_url = f"/api/tasks/{task_id}/slide/{i}.png"
            await upd(
                progress=25 + int(50 * (i + 1) / total),
                slides=[sl.model_dump() for sl in slides],
                stage=f"slide_{i+1}_of_{total}",
            )

        await upd(status="rendering", stage="rendering_video", progress=85)
        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, build_video, task_id, slides_meta)

        video_url = f"/api/tasks/{task_id}/video.mp4"
        await upd(status="done", stage="complete", progress=100, video_url=video_url)
    except Exception as e:
        LOG.exception("Generation failed for %s", task_id)
        await upd(status="error", error=str(e), stage="error")


# ---------- API ----------

@api.get("/")
async def root():
    return {"service": "slidecast", "status": "ok"}


@api.post("/generate")
async def start_generation(req: GenerateRequest, bg: BackgroundTasks):
    task = Task(prompt=req.prompt)
    await db.tasks.insert_one(task.model_dump())
    bg.add_task(run_generation, task.id, req.prompt, req.voice or "nova", req.language or "pt-BR")
    return {"task_id": task.id}


@api.get("/tasks/{task_id}")
async def get_task(task_id: str):
    doc = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Task not found")
    return doc


@api.get("/tasks")
async def list_tasks():
    docs = await db.tasks.find({}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return docs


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
