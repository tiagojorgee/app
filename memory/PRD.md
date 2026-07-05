# SlideCast — AI Slide-to-Video Generator

## Problem Statement (original, PT-BR)
> Crie um aplicativo que gere slides explicativos de acordo com a dúvida do usuário e transforme em vídeo mp4 pra publicar ou baixar

## Architecture
- **Frontend**: React (CRA), TailwindCSS, shadcn/ui, sonner, lucide-react, react-router-dom.
- **Backend**: FastAPI + Motor (MongoDB async).
- **Video pipeline**: PIL renders slide PNGs → ffmpeg produces per-slide MP4 → concat to final MP4.
- **AI providers** (via Emergent LLM Key, `emergentintegrations` library):
  - **Claude Sonnet 4.5** (`anthropic/claude-sonnet-4-5-20250929`) → slide script JSON (title, bullets, narration, image_prompt).
  - **OpenAI GPT-Image-1** → slide illustration per slide (see caveat below).
  - **OpenAI TTS `tts-1`** → narration audio per slide.
- **Storage**: MP4 files under `/app/backend/generated_videos/`, served via `/api/tasks/{id}/video.mp4`.

## User Personas
- Educators / students who want quick explanatory videos of a topic.
- Content creators wanting rapid explainer MP4s.

## Core Requirements (static)
1. Textbox prompt → generate explanatory slide deck.
2. Auto narrate each slide (voice selectable).
3. Preview slides + poll progress in real time.
4. Export final MP4 for download or public link.
5. Optional YouTube publish helper.

## What's Implemented (2026-02)
- Landing page with prompt input, voice selector, examples, features panel, and process strip.
- Async generation pipeline (background task): script → parallel image+TTS per slide → PIL composite → ffmpeg render.
- Real-time polling on the Result page with stage/progress bar, slide film-strip, active slide preview (image, bullets, narration).
- Result page video player + `Baixar MP4`, `Copiar link público`, `Publicar no YouTube` (deep-links to YouTube Studio).
- Library page listing all generated tasks with thumbnails, status badges, timestamp.
- Dark Swiss Brutalist design (Unbounded + JetBrains Mono, neon yellow #FACC15, sharp `rounded-none` shadcn).

## Known caveats / deferred
- **Image model**: user selected Gemini Nano Banana, but `emergentintegrations` currently ships an OpenAI-only `image_generation` module. Substituted GPT-Image-1 (works with the Emergent LLM Key). Swap to Nano Banana as soon as the module is available.
- **Google login**: user selected both "no login" and "Google login". Shipped without login for MVP.
- **YouTube publish**: opens YouTube Studio in a new tab with a "download first" hint. Full server-side OAuth upload deferred.
- **Public link**: currently the raw `/api/tasks/{id}/video.mp4` endpoint. No signed URLs yet.

## Backlog
- P0: Add server-side YouTube OAuth upload (Google API client + refresh token).
- P0: Swap image generation to Gemini Nano Banana when supported.
- P1: Add Google login (Emergent-managed auth) + per-user library filtering.
- P1: Add slide-level editing (edit title/bullets/narration and re-render single slide).
- P1: Choose deck length (3 / 5 / 8 slides) and aspect ratio (16:9 / 9:16 for shorts).
- P2: Add background music, transitions, per-voice pitch/speed control.
- P2: Signed public links, expiring share tokens.

## Test Credentials
No login required; app is anonymous.
