# Hollow

Download video, audio and images from YouTube, Instagram and Pinterest, in files your editing app can open.

[![CI](https://github.com/shawnfrostdev/Hollow/actions/workflows/ci.yml/badge.svg)](https://github.com/shawnfrostdev/Hollow/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/shawnfrostdev/Hollow?display_name=release&label=release&color=24242c)](https://github.com/shawnfrostdev/Hollow/releases/latest)
[![Runs on macOS](https://img.shields.io/badge/runs_on-macOS-24242c?logo=apple)](#install)
[![Chrome extension](https://img.shields.io/badge/Chrome-extension-24242c?logo=googlechrome&logoColor=white)](#install)

![Hollow's download bar, with Video, Audio and Image buttons and a list of video sizes from 720p to 4K](docs/images/header.png)

Hollow is for video editors who are tired of clips that won't import. Many sites
serve AV1 or VP9 video, which After Effects and other editors often refuse.
Hollow picks H.264 when the site has it and converts the video when it doesn't.

It's a Chrome extension that adds a small download bar to all three sites. A
background program on your Mac does the heavy work, so there is no account and no
server in between. The repo also has a website where you paste a link, which you
[run yourself](#development).

- [Install](#install)
- [What you can download](#what-you-can-download)
- [Settings](#settings)
- [Development](#development)
- [Documentation](#documentation)
- [License](#license)

## Install

You need a Mac and an administrator password. Paste this into Terminal:

```bash
curl -fL https://github.com/shawnfrostdev/Hollow/releases/latest/download/hollow-setup.command -o /tmp/hollow-setup.command && bash /tmp/hollow-setup.command
```

It installs whatever is missing (Homebrew, Python, FFmpeg, Node and Chrome) and
starts Hollow in the background.

> [!IMPORTANT]
> Chrome won't let a script add an extension, so the last step is yours. The
> download bar doesn't appear until you do it.

1. Open `chrome://extensions` and turn on **Developer mode**. Leave it on, or
   Chrome disables the extension.
2. Click **Load unpacked** and choose the **Hollow Extension** folder in your
   home folder.
3. Refresh any YouTube, Instagram or Pinterest tabs you had open.

Hollow starts when you log in and updates itself. To remove it:

```bash
bash /tmp/hollow-setup.command remove
```

If that file is gone, run the `curl` part of the install command again first.

## What you can download

| Site | Files | Best quality |
| :--- | :--- | :--- |
| YouTube | Video, audio, thumbnails, including Shorts | 8K |
| Instagram | Reels, videos, photos, carousels | 1080p on most public posts |
| Pinterest | Videos, images, GIFs | The largest size Pinterest has |

YouTube only offers 1440p and above in formats that editors reject, so Hollow
converts those. An 8K video can take several minutes.

Only download what you have the right to use. Each site's own terms still apply.

## Settings

Age-restricted videos and private posts need your login. Export your cookies to
a file in Netscape format, then add a line such as
`YOUTUBE_COOKIES_FILE=/path/to/cookies.txt` to the settings file:

| Variable | For |
| :--- | :--- |
| `YOUTUBE_COOKIES_FILE` | Age-restricted YouTube videos |
| `INSTAGRAM_COOKIES_FILE` | Instagram posts that need a login |

The settings file is `~/Library/Application Support/Hollow/.env`, or `apps/api/.env`
when you run the code yourself. Keep the cookie file out of Desktop, Documents and
Downloads, where macOS may stop Hollow from reading it. Then restart Hollow:

```bash
cd ~/Library/"Application Support"/Hollow && ./autostart.sh stop && ./autostart.sh start
```

> [!WARNING]
> A cookie file is as good as a password. Don't share or commit it.

## Development

You need Node.js 22, Python 3.12 and FFmpeg.

```bash
cd apps/api
python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cp .env.example .env
.venv/bin/python -m uvicorn app.main:app --env-file .env --port 8000 --reload
```

In a second terminal:

```bash
cd apps/web
npm install
npm run dev
```

The website is now at <http://localhost:3000>. If Hollow is already installed on
this Mac, free the port first with `apps/api/autostart.sh stop`.

![The Hollow website, with a box for pasting a link](docs/images/website.png)

| Folder | What's in it |
| :--- | :--- |
| `apps/api` | Reads links and streams downloads through FFmpeg (FastAPI) |
| `apps/extension` | The Chrome extension (WXT, TypeScript) |
| `apps/web` | The website (Next.js) |
| `setup` | The installer, the updater and the release script |

## Documentation

- [Contributing](CONTRIBUTING.md): tests, commit style and how to release
- [Architecture](docs/architecture.md): how the parts work together, and why
- [Changelog](CHANGELOG.md): what changed in each version
- [Security](SECURITY.md): how to report a problem, and how updates are signed

## License

UNLICENSED. All rights reserved. You can read the code here, but you need
permission to reuse it.
