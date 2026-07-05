# SlideCast — AI Slide-to-Video Generator

## Problem Statement (PT-BR)
> Crie um aplicativo que gere slides explicativos de acordo com a dúvida do usuário e transforme em vídeo mp4 pra publicar ou baixar

## Architecture
- **Frontend**: React (CRA), TailwindCSS, shadcn/ui, sonner, lucide-react, react-router-dom.
- **Backend**: FastAPI + Motor async MongoDB.
- **Auth**: Emergent-managed Google OAuth (`https://auth.emergentagent.com/`) → `/api/auth/session` exchanges `session_id` → sets `session_token` HttpOnly cookie (7d).
- **Video pipeline**: PIL renders slide PNGs (16:9 = 1920x1080, 9:16 = 1080x1920) → ffmpeg per-slide MP4 → concat to final MP4.
- **AI (Emergent LLM Key + `emergentintegrations`)**:
  - `anthropic/claude-sonnet-4-5-20250929` → slide script JSON (title, bullets, narration, image_prompt).
  - `openai/gpt-image-1` → slide illustrations (see caveat).
  - `openai/tts-1` → per-slide MP3 narration.
- **System dependency**: `ffmpeg` (Debian pkg). If a container reset removes it, run `apt-get install -y ffmpeg`.

## User Personas
- Educators / students / creators wanting quick explainer MP4s.

## Core Requirements
1. Prompt → auto slide deck.
2. Narrated MP4 export, 16:9 or 9:16.
3. Slide-level editing + single-slide re-render.
4. Per-user library after login (anonymous scope for non-logged users).
5. Download MP4 + shareable link + YouTube deep-link.

## What's Implemented
### v1 (2026-02)
- Async generation pipeline, real-time polling.
- Landing (prompt/voice/examples), Result (progress → video player), Library.
- Swiss Brutalist dark UI (Unbounded + JetBrains Mono, neon yellow #FACC15).

### v2 (2026-02)
- **Emergent Google Auth**: `login-btn` → OAuth; `AuthCallback` exchanges session; TopBar shows email/logout; anonymous library shows `library-login-btn` prompt.
- **Per-user library**: `/api/tasks` filters by `user_id`; anonymous users only see `user_id: null` tasks.
- **Slide editing**: PATCH `/api/tasks/{id}/slides/{index}` updates title/bullets/narration/image_prompt.
- **Re-render**: POST `/api/tasks/{id}/rerender[?index=N]` regenerates one slide (or all) + rebuilds MP4.
- **Aspect ratio**: `16:9` / `9:16` toggle → PIL layout changes (top/bottom for portrait) + ffmpeg scales.
- **Slide count**: `3 / 5 / 8` selector.

## Known caveats / deferred
- **Nano Banana image gen**: Emergent LLM proxy does NOT currently route `gemini-2.5-flash-image` for image bytes. Kept GPT-Image-1. To switch, either request a Google AI Studio API key from the user, or wait for `emergentintegrations` to add a `gemini.image_generation` module.
- **YouTube upload**: deep-link to YouTube Studio only. Server-side OAuth upload deferred (user chose this).
- **ffmpeg persistence**: Debian package installed manually. If the base image changes, this must be reinstalled.

## Backlog
- P0: Server-side YouTube OAuth upload (Google API + refresh token).
- P1: Swap image generation to Nano Banana when SDK ready.
- P2: Background music library + transitions.
- P2: Signed / expiring public share links.
- P2: Watermark toggle, custom color themes per deck.

## Test Credentials
No preset credentials. Any Google account works for real OAuth. For automated tests, seed a Mongo session per `/app/auth_testing.md`.
