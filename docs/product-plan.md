# Hollow — Architecture, Tech Stack & Implementation Guide

> This is the original plan, kept for reference. Much of it was built differently
> or not at all. See [Architecture](architecture.md) for how Hollow works today.

> **Purpose:** A comprehensive engineering blueprint for building **Hollow**, a web application tailored for **video editors** to extract, download, and convert videos, audio, and images from **YouTube, Pinterest, and Instagram** into edit-ready formats.

---

## 1. Product Vision: Why Hollow Exists for Video Editors

Generic web downloaders fail video editors in predictable ways: they serve incompatible `AV1`/`VP9` streams that choke Adobe Premiere Pro or DaVinci Resolve, save Pinterest/Instagram assets as `.webp` instead of `.png`/`.jpg`, strip metadata, throttle bitrates, or bury users in pop-up ads.

**Hollow** solves this by treating extraction and conversion as a **post-production utility**:

- **Multi-Platform Extraction:** Unified URL intake for **YouTube** (videos, Shorts, thumbnails, chapters, transcripts), **Instagram** (Reels, Stories, multi-slide Carousels, high-res posts), and **Pinterest** (image pins, video pins, Idea pins, board batches).
- **Editor-Ready Conversions:** Automatic or one-click transcoding to NLE-friendly codecs (`H.264 High Profile`, `Apple ProRes 422`, `WAV 24-bit/48kHz`, `PNG`/`JPG` without WebP friction).
- **Hybrid Processing:** Offloads lightweight MP4/WebM and image format conversions (`WebP` → `PNG`/`JPG`) to the user's browser via **WebCodecs + Mediabunny** and Canvas (zero server cost), while routing heavy `ProRes`, `4K+` muxing, and platform extraction to dedicated **FastAPI + FFmpeg** workers.
- **Browser Extension (In-Page One-Click Downloads):** A companion **Manifest V3** extension that injects a native-feeling **Hollow** download button directly onto YouTube, Instagram, and Pinterest so editors can grab videos, audio, and images at maximum speed without leaving the source tab.
- **Crafted, Zero-Friction UI:** Instant paste-and-go workflow, keyboard-first navigation, real-time progress via Server-Sent Events (SSE), and zero visual clutter.

---

## 2. Recommended Tech Stack & Framework Verdict

Media applications are **CPU-intensive, I/O-bound, and long-running**. Standard serverless CRUD stacks (e.g., Vercel Functions alone) will time out and fail on large downloads or FFmpeg transcodes. The optimal production stack pairs a modern TypeScript frontend with a Python media-processing backend.

### 2.1 Stack Summary

| Layer | Recommended Choice | Alternatives Considered | Why This Wins for Hollow |
| :--- | :--- | :--- | :--- |
| **Frontend Framework** | **Next.js (App Router, TypeScript)** | SvelteKit | Best-in-class ecosystem (Tailwind CSS v4, Base UI / Shadcn/UI, Motion), effortless SSR/metadata, and strong TypeScript tooling. *(Choose **SvelteKit** only if minimal JS bundle size is your top priority.)* |
| **Browser Extension** | **WXT (Vite + React + TypeScript, MV3)** | Plasmo | Vite-powered HMR, cross-browser MV3 builds (Chrome, Edge, Firefox, Safari), and `createShadowRootUi` for clean style isolation on YouTube/IG/Pinterest. |
| **Styling & UI** | **Tailwind CSS v4 + Base UI + Motion** | Radix UI, DaisyUI | Unstyled accessible primitives with `--transform-origin` popover support and hardware-accelerated spring/gesture animations. |
| **Backend API** | **FastAPI (Python 3.12+)** | Node.js / Express, Go | The gold-standard extraction tools (`yt-dlp`, `gallery-dl`) are Python-native. FastAPI gives async I/O, Pydantic validation, and native Python API integration without brittle shell-only hacks. |
| **Task Queue & Broker** | **Redis + `arq`** | Celery, BullMQ (Node.js) | `arq` is a lightweight, fully `asyncio`-native Python job queue built on Redis—far simpler than Celery while staying in the Python runtime alongside `yt-dlp`. |
| **Real-Time Updates** | **Server-Sent Events (SSE)** | WebSockets | Unidirectional progress updates (queued → extracting → muxing → uploading → ready) are simpler, firewall-friendly, and auto-reconnecting over HTTP. |
| **Server Media Engine** | **`yt-dlp` + `gallery-dl` + `FFmpeg`** | `YouTube.js`, `instaloader` | `yt-dlp` handles YouTube/Reels/video pins; `gallery-dl` excels at Instagram carousels and Pinterest image/board extraction; `FFmpeg` handles muxing & ProRes/WAV transcoding. |
| **Client Media Engine** | **WebCodecs API + Mediabunny** | `ffmpeg.wasm` | Hardware-accelerated browser format conversion in pure TypeScript without `ffmpeg.wasm`'s single-threaded bottlenecks or OOM tab crashes. |
| **Object Storage** | **Cloudflare R2** | AWS S3, Backblaze B2 | **Zero egress fees.** Processed files are uploaded to R2 and served via temporary presigned URLs with 1–24h auto-expiration rules. |
| **Database** | **PostgreSQL (or SQLite/Turso for MVP)** | MongoDB | Stores user presets, conversion history, and rate-limit/analytics logs. |

---

## 3. System Architecture & Request Lifecycle

### 3.1 High-Level Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                         CLIENT (Next.js + TypeScript)                   │
│  • Paste URL / Batch Input       • Local WebCodecs + Mediabunny Engine  │
│  • SSE Progress Listener         • Direct Presigned Download from R2    │
└───────────────────┬─────────────────────────────────▲───────────────────┘
                    │ HTTPS (REST + SSE)              │ Presigned URL
                    ▼                                 │ (Zero Egress)
┌───────────────────────────────────────┐             │
│       API GATEWAY (FastAPI)           │             │
│  • URL Validation & SSRF Guard        │             │
│  • Rate Limiting (Redis)              │             │
│  • Metadata Probe (Fast Path)         │             │
└───────────────────┬───────────────────┘             │
                    │ Enqueue Job                     │
                    ▼                                 │
┌───────────────────────────────────────┐             │
│            REDIS + arq                │             │
│  • Job Queue   • Progress Pub/Sub     │             │
└───────────────────┬───────────────────┘             │
                    │ Consume Job                     │
                    ▼                                 │
┌───────────────────────────────────────┐             │
│     MEDIA WORKERS (Dockerized)        │             │
│  • yt-dlp (YouTube, Reels, Video)     │             │
│  • gallery-dl (Pinterest, IG Slides)  ├─────────────┘
│  • FFmpeg (Muxing, ProRes, WAV, PNG)  │  Stream/Upload Output
└───────────────────────────────────────┘
```

### 3.2 Two-Path Delivery Strategy (Avoiding the Bandwidth Trap)

Never stream gigabytes of raw video *through* your FastAPI web server to the user—you will pay double bandwidth and block worker threads. Use two distinct paths:

1. **Fast Path (Direct / Metadata-Only):**
   - For simple requests where the source CDN URL is already in the desired format (e.g., a clean Pinterest `.jpg` or a single-stream `.mp4`), FastAPI probes metadata via `yt-dlp --dump-json` or `gallery-dl -g` and returns direct asset metadata or a short-lived proxy stream.
2. **Processing Path (Muxing & Editor Transcodes):**
   - High-definition YouTube videos (1080p/4K/8K) are served as **separate** video and audio DASH streams. Editor presets (`ProRes`, `H.264`, `WAV`, `PNG` sequence, Carousel `.zip`) also require server-side processing.
   - FastAPI enqueues a job in **Redis (`arq`)** and immediately returns a `job_id`.
   - The frontend opens an **SSE stream** (`/api/jobs/{job_id}/events`).
   - The `arq` worker downloads the streams to fast NVMe scratch space, runs `FFmpeg`, uploads the finished file to **Cloudflare R2**, deletes the local temp file, and publishes a **1-hour presigned R2 URL** over Redis Pub/Sub to the user.

---

## 4. Platform-Specific Extraction Deep Dive

Each platform has distinct anti-bot defenses and media structures. Relying on a single extractor tool will fail on carousels and image boards.

### 4.1 YouTube (`yt-dlp`)

- **Stream Splitting:** YouTube serves `>720p` video and audio separately. Use `yt-dlp` format selectors to grab the highest-quality streams and merge them with FFmpeg:
  - *Best Compatibility (Premiere/Resolve):* Prefer `H.264` (`avc1`) + `AAC` (`m4a`) when available up to 1080p, or download `VP9`/`AV1` for 4K/8K and transcode if the user selects the **NLE-Safe H.264** preset.
- **Editor Extras:**
  - **Thumbnails:** Extract `maxresdefault.jpg` (often `.webp` from YouTube CDN—convert to `.png`/`.jpg` for editors).
  - **Chapters & Subtitles:** Pass `--write-subs --sub-format srt` and parse `chapters` from `--dump-json` so editors can import markers or captions directly.
- **Anti-Bot & Rate Limits:**
  - Unauthenticated datacenter IPs quickly hit `"Sign in to confirm you're not a bot"` or HTTP `429`.
  - **Mitigation:** Maintain a pool of **residential proxies** (`--proxy socks5://...`), configure player client args (`--extractor-args "youtube:player_client=default"`), and enforce jittered pacing (`--sleep-requests 1.5`).

### 4.2 Instagram (`yt-dlp` + `gallery-dl`)

- **Routing Logic:**
  - **Reels (`/reel/`):** Route to `yt-dlp` for clean `.mp4` video + audio extraction.
  - **Posts & Multi-Slide Carousels (`/p/`):** Route to `gallery-dl`, which natively enumerates every image and video slide in a carousel so Hollow can bundle them into a `.zip` or display a visual picker grid.
- **Authentication Reality:**
  - Instagram aggressively blocks anonymous scraping (`rate-limit reached or login required`).
  - **Mitigation:** Use a **pool of isolated burner session cookies** (Netscape `cookies.txt` format) stored securely in secrets/Redis, rotated across requests with cooldowns. Never reuse personal accounts.

### 4.3 Pinterest (`gallery-dl` + `yt-dlp`)

- **Routing Logic:**
  - **Shortlinks (`pin.it/...`):** Resolve HTTP redirects server-side first to inspect the canonical `/pin/<id>/` URL.
  - **Image Pins & Boards:** Route to `gallery-dl` to pull the highest-resolution `originals/` image URL (avoiding compressed thumbnails).
  - **Video Pins & Idea Pins:** Route to `yt-dlp` (or fallback to `gallery-dl` if the pin is a mixed media/image sequence).
- **Rate Limits:** Public single pins rarely require login cookies, but board batch extraction requires clean IPs and request pacing to avoid HTTP `403`.

---

## 5. Editor-Focused Media Conversion Matrix

Video editors care about **editability, color/audio fidelity, and NLE compatibility**, not just small file sizes.

### 5.1 Server-Side vs. Client-Side Split

| Conversion Type | Where It Runs | Tooling | Rationale |
| :--- | :--- | :--- | :--- |
| **YouTube 4K VP9/AV1 → H.264 MP4** | Server Worker | `FFmpeg` (`libx264` / NVENC) | 4K transcodes exceed browser WebAssembly memory limits and need multi-core CPU/GPU. |
| **Any Video → Apple ProRes 422 / Proxy** | Server Worker | `FFmpeg` (`prores_ks`) | WebCodecs cannot encode ProRes; editors on Mac/Windows NLEs rely on ProRes for smooth scrubbing. |
| **Audio Extraction → 24-bit WAV / AIFF** | Server Worker | `FFmpeg` (`pcm_s24le`) | Lossless uncompressed timeline audio, optionally normalized to `-14 LUFS` via `loudnorm`. |
| **WebP / AVIF → PNG / JPG / TIFF** | Client **or** Server | Browser `Canvas` / `Sharp` / `Pillow` | Instantaneous; client-side conversion saves server compute for single images. |
| **Lightweight MP4 / WebM Conversion (<150MB)** | **Client Browser** | **WebCodecs + Mediabunny** | Hardware-accelerated container/codec conversion on the user's GPU/CPU; zero server bill and instant privacy. |

### 5.2 Essential FFmpeg Presets for Hollow

1. **NLE-Safe MP4 (Premiere Pro / DaVinci Resolve / CapCut):**
   ```bash
   ffmpeg -i input.webm -c:v libx264 -preset fast -crf 16 -pix_fmt yuv420p -c:a aac -b:a 320k -ar 48000 -movflags +faststart output.mp4
   ```
   *(Forces `yuv420p` and `48kHz` audio so NLE timelines never drift or reject variable frame rate / 10-bit weirdness.)*

2. **Apple ProRes 422 (Standard Editing Mezzanine):**
   ```bash
   ffmpeg -i input.mp4 -c:v prores_ks -profile:v 2 -vendor apl0 -pix_fmt yuv422p10le -c:a pcm_s16le -ar 48000 output.mov
   ```

3. **Editor Audio Stem (WAV 24-bit / 48kHz):**
   ```bash
   ffmpeg -i input.mp4 -vn -c:a pcm_s24le -ar 48000 output.wav
   ```

4. **Client-Side Format Conversion (`Mediabunny` + WebCodecs):**
   For lightweight MP4/WebM container or codec conversion under ~150MB, run `Mediabunny`'s `Conversion` pipeline directly in TypeScript with `hardwareAcceleration: 'prefer-hardware'`, falling back to server-side FFmpeg if the user's browser lacks WebCodecs support for a specific codec.

---

## 6. Browser Extension Architecture (WXT + Manifest V3)

To let video editors download assets **directly from YouTube, Instagram, and Pinterest** as fast as possible, Hollow includes a companion browser extension built with **WXT** (Web Extension Toolkit).

### 6.1 Why WXT + Shadow DOM?
- **Vite-Native & Cross-Browser:** WXT compiles one TypeScript/React codebase to Chrome, Edge, Arc, Brave, and Firefox under **Manifest V3**, with fast HMR during development.
- **Shadow DOM Isolation (`createShadowRootUi`):** YouTube, Instagram, and Pinterest have aggressive global CSS and frequent DOM re-renders. Mounting Hollow's injected button and format popover inside a **Shadow Root** guarantees host styles never break Hollow's UI and Hollow's Tailwind classes never leak onto the host site.

### 6.2 Platform Injection & SPA Navigation
All three platforms are Single-Page Applications (SPAs) that swap content without full page reloads:
- **YouTube:** Listen to YouTube's custom `yt-navigate-finish` event and observe `#actions` / `#top-level-buttons-computed` (plus Shorts action rails) to inject a crisp **Hollow** button beside Share/Save.
- **Instagram:** Use a scoped `MutationObserver` + History API listener to inject a quick-download button on **Reels**, **Posts**, and **Carousel** headers without duplicating buttons during feed scrolling.
- **Pinterest:** Observe pin cards and `/pin/<id>/` detail views to inject an overlay download button that resolves the highest-resolution `originals/` image or video pin.

### 6.3 Two-Speed Download Pipeline (Maximum Speed)
1. **Instant Direct Download (`chrome.downloads`):** For single images (Pinterest `originals/`, Instagram photos) or single-stream MP4s, the extension resolves the direct CDN URL (via DOM/API or FastAPI `/probe`) and calls `chrome.downloads.download()` immediately in the background service worker—no tab switches, no extra clicks.
2. **One-Click Server Mux/Transcode:** For 1080p/4K YouTube videos (requiring DASH video+audio muxing), `ProRes 422`, `WAV` stems, or Carousel `.zip` bundles, clicking the in-page button sends the job to FastAPI, shows a compact progress badge on the button/popup via SSE, and auto-triggers `chrome.downloads.download()` as soon as the Cloudflare R2 presigned URL is ready.
3. **One-Click Preset Memory:** Editors can pin a default quick-download preset (e.g., *Best NLE-Safe H.264* or *WAV 24-bit*) in the extension popup so clicking the on-page button starts downloading immediately without opening a menu.

---

## 7. UI/UX Design & Frontend Engineering Standards

Hollow is a **high-frequency utility**—video editors may paste 30–100 links in a single editing session. The interface must feel as fast and deliberate as Raycast or Linear, following strict design-engineering principles:

### 7.1 Interaction & Motion Discipline
- **Frequency-Gated Motion:**
  - **Keyboard actions (`Cmd+V` paste, `Cmd+Enter` download, `Escape` clear):** **Zero animation.** Never animate actions triggered 100+ times a day.
  - **Micro-interactions (buttons, preset pills):** Fast `100–160ms` transitions with `transform: scale(0.97)` on `:active` for tactile feedback.
  - **Popovers, dropdowns, toasts:** Sub-`300ms` (`150–250ms`) using custom curves (`--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`), never generic `ease-in`.
  - **GPU-Only Properties:** Animate strictly `transform` and `opacity`. Never animate from `scale(0)`—start from `scale(0.95); opacity: 0`. Anchor popovers to their trigger with `transform-origin: var(--transform-origin)`.
  - **Reduced Motion:** Always respect `@media (prefers-reduced-motion: reduce)`.

### 7.2 Mobile-Native & Responsive Polish
- Use `100dvh` for the app shell so mobile browser chrome never clips bottom action bars.
- Gate hover styles behind `@media (hover: hover) and (pointer: fine)` so touch taps don't leave sticky hover states.
- Set `-webkit-tap-highlight-color: transparent` globally and keep all tap targets at least `44x44px`.
- Keep URL input font sizes at `>= 16px` so iOS Safari never auto-zooms on focus.
- Apply `overscroll-behavior: contain` on format-picker drawers and modals.

### 7.3 Editor-Centric Edge Cases
- **Tabular Numerals:** Apply `font-variant-numeric: tabular-nums` to all bitrates, durations, file sizes, and progress percentages so numbers never jitter while updating.
- **Extreme Text & States:** Truncate long YouTube titles cleanly (`line-clamp-2`), handle 0-item or private-post errors with actionable recovery messages, and provide skeleton states during the initial URL probe.

---

## 8. Infrastructure, Hosting & Cost Optimization

Media apps get bankrupt by **egress bandwidth fees** and **serverless timeouts**.

### 8.1 Hosting Comparison

| Platform | Monthly Base | Included Bandwidth | Overage Cost | Verdict for Hollow |
| :--- | :--- | :--- | :--- | :--- |
| **Hetzner Cloud VPS + Coolify** | ~$6–$15 | **20 TB – 30 TB** | ~€1 / TB | **Winner.** Massive bandwidth allowance, dedicated NVMe scratch disk, full Docker control for `FFmpeg` + `yt-dlp`. |
| **Cloudflare Pages + R2** | $0–$5 | **Unlimited (R2)** | $0 egress | **Winner for Frontend & File Delivery.** Host Next.js on Cloudflare/Vercel and serve finished media from R2. |
| **Railway** | $5+ metered | Very low | Metered/GB | Fair for MVP control planes, expensive for heavy video throughput. |
| **Fly.io** | ~$5–$20 | Pay-as-you-go | $20 / TB | Good DX, but $20/TB egress makes video proxying costly at scale. |

### 8.2 Golden Rules for Low Costs
1. **Dockerize Workers:** Bundle `python:3.12-slim`, `ffmpeg`, `yt-dlp`, `gallery-dl`, and `deno`/`node` (needed for JS signature challenges) in one `Dockerfile`.
2. **Auto-Expire R2 Objects:** Configure a Cloudflare R2 Object Lifecycle Rule to **delete temporary files after 1–24 hours** so storage costs stay near zero.
3. **Cap Concurrency per Worker:** Limit simultaneous FFmpeg transcodes (e.g., 2–4 per 4-vCPU VPS) via `arq` `max_jobs` so CPU saturation doesn't stall the API.

---

## 9. Security, Anti-Bot & Legal Guardrails

- **SSRF Protection:** Strictly validate submitted URLs against an allowlist of supported domains (`youtube.com`, `youtu.be`, `instagram.com`, `pinterest.com`, `pin.it`). Resolve DNS before fetching and block private/loopback IP ranges (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.0.0/16`).
- **No Command Injection:** Never pass user URLs or filenames to `subprocess.run(..., shell=True)`. Always invoke `yt-dlp` / `ffmpeg` via Python libraries or argument arrays (`["ffmpeg", "-i", safe_path, ...]`) and sanitize output filenames.
- **Proxy Stickiness:** Never rotate proxy IPs mid-download across HLS/DASH fragments, or CDNs will reject the connection with `403 Forbidden`. Bind one proxy IP per job.
- **Abuse & Resource Caps:** Enforce per-IP rate limits in Redis, maximum video duration/filesize caps (e.g., 2 hours / 4 GB max), and automatic job timeouts.
- **Compliance & Privacy:** Do not permanently store or index downloaded copyrighted media. Position Hollow as a personal-use/fair-use editing utility, include a clear DMCA/ToS notice, and keep processing ephemeral.

---

## 10. Recommended Monorepo Structure

```text
hollow/
├── apps/
│   ├── web/                  # Next.js (App Router, TypeScript, Tailwind v4, Mediabunny)
│   │   ├── src/app/          # Pages & API proxy routes
│   │   ├── src/components/   # URL Inspector, Format Matrix, Carousel Picker, Dropzone
│   │   └── src/lib/          # Mediabunny WebCodecs converter, SSE client
│   ├── extension/            # WXT (Manifest V3, React, TypeScript, Shadow DOM)
│   │   ├── entrypoints/      # background.ts, popup/, youtube.content.ts, instagram.content.ts, pinterest.content.ts
│   │   └── components/       # Injected HollowButton, QuickPresetPopover
│   └── api/                  # FastAPI + arq Workers (Python 3.12)
│       ├── app/
│       │   ├── main.py       # FastAPI routes (probe, jobs, SSE events)
│       │   ├── extractors/   # yt-dlp (YT/IG/Pin video) & gallery-dl (IG/Pin images)
│       │   ├── converter/    # FFmpeg preset builder & runner
│       │   ├── storage/      # Cloudflare R2 (boto3 S3 client + presigned URLs)
│       │   ├── security/     # SSRF validator, rate limiter, cookie pool manager
│       │   └── worker.py     # arq background worker entrypoint
│       └── Dockerfile        # Python + FFmpeg + yt-dlp + gallery-dl
├── docker-compose.yml        # Local dev: web, api, worker, redis
└── guide.md                  # This architectural blueprint
```

---

## 11. Phased Implementation Roadmap

### Phase 1: Core Extraction MVP (Weeks 1–2)
- Scaffold monorepo with **Next.js (TypeScript)** frontend and **FastAPI** backend + **Redis**.
- Implement SSRF-safe URL router detecting YouTube, Instagram, and Pinterest.
- Wire `yt-dlp --dump-json` and `gallery-dl -g` for instant metadata probing (thumbnail, title, duration, available resolutions, carousel slide count).
- Support direct single-file downloads and basic `yt-dlp` + `FFmpeg` MP4 muxing.

### Phase 2: Editor Conversion Engine & R2 Pipeline (Weeks 3–4)
- Add `arq` background workers + **SSE** progress streaming to the UI.
- Integrate **Cloudflare R2** uploads with 1-hour presigned download URLs and lifecycle auto-deletion.
- Implement editor presets: **NLE-Safe H.264 MP4**, **Apple ProRes 422 MOV**, **24-bit WAV Audio**, and **WebP → PNG/JPG** image conversion.
- Add **WebCodecs + Mediabunny** client-side format conversion for zero-server-cost MP4/WebM re-encoding.

### Phase 3: Browser Extension & Power-User Editor Features (Weeks 5–6)
- **Hollow Browser Extension (`apps/extension` with WXT):**
  - Inject Shadow-DOM **Hollow** download buttons on **YouTube** (watch + Shorts), **Instagram** (Reels, Posts, Carousels), and **Pinterest** (Pins + feed cards).
  - Support instant `chrome.downloads` direct grabs for images/MP4s and one-click background mux/transcode jobs with saved default presets.
- **Carousel & Board Batcher:** Visual grid to select specific Instagram carousel slides or Pinterest pins and download as a single `.zip`.
- **Frame & Timestamp Grabber:** Extract full-resolution PNG stills from any video timestamp or YouTube chapter.
- **Transcript & Subtitle Exporter:** Download `.srt` / `.vtt` / plain text transcripts for Premiere/Resolve caption tracks.
- **Keyboard-First UX:** Global `Cmd+V` auto-probe, preset memory in `localStorage`, and batch URL queue.

### Phase 4: Production Hardening & Scale (Week 7+)
- Deploy frontend to **Cloudflare Pages / Vercel** and backend/workers/Redis to **Hetzner VPS via Coolify**.
- Add residential proxy rotation + burner cookie health checks for YouTube and Instagram stability.
- Add observability (Sentry, worker queue depth alerts, R2 storage usage checks) and strict rate limiting.
