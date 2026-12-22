# Hollow

A media downloader for video editors, covering YouTube, Instagram and Pinterest.

Hollow saves video, audio and images in formats that editing apps open. It
prefers H.264, and converts video that a site only offers in AV1 or VP9.

## What's inside

| Folder | Description |
| :--- | :--- |
| `apps/web` | The website (Next.js): paste a link, pick a format, convert files |
| `apps/api` | The API (FastAPI): reads links and streams downloads through FFmpeg |
| `apps/extension` | The Chrome extension: a floating download bar on all three sites |

## Prerequisites

- Node.js 22 or later
- Python 3.12
- FFmpeg

## Getting started

1. Set up and start the API:

   ```bash
   cd apps/api
   python3.12 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   cp .env.example .env
   .venv/bin/python -m uvicorn app.main:app --env-file .env --port 8000
   ```

2. In a second terminal, start the website:

   ```bash
   cd apps/web
   npm install
   npm run dev
   ```

3. Open <http://localhost:3000>. To add the Chrome extension, click **Install
   Extension** there, or follow the [extension guide](apps/extension/README.md).

## Running it in the background

On a Mac, the extension can work without starting the API by hand. This starts
the API at every login, and restarts it if it crashes:

```bash
apps/api/autostart.sh install
```

It runs a copy of the code, so run the command again after changing the API. It
uses port 8000; run `apps/api/autostart.sh stop` before starting the API by hand,
or `remove` to undo it.

To set up another Mac, make a single file that installs everything, including
Homebrew, Python, FFmpeg and Node:

```bash
setup/build.sh
```

Copy `dist/Hollow Setup.command` to the other Mac and run it there with `bash`.
It contains no cookies or settings.

## Configuration

Both settings are optional and go in `apps/api/.env`. Never commit cookie files.

| Variable | Purpose |
| :--- | :--- |
| `YOUTUBE_COOKIES_FILE` | Path to a cookie file, for age-restricted videos |
| `INSTAGRAM_COOKIES_FILE` | Path to a cookie file, for posts that need a login |

## Testing

The API, from `apps/api`:

```bash
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest
```

The extension, from `apps/extension`:

```bash
npm install
npm run typecheck
npm test
```

## More

The [architecture guide](guide.md) covers the full design, including parts that
are not built yet.

## License

UNLICENSED. All rights reserved.
