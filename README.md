<div align="center">

# Hollow

A media toolkit for video editors: get clips, sound and images from the web, ready for your timeline.

[![macOS](https://img.shields.io/badge/macOS-000000?style=flat-square&logo=apple&logoColor=white)](#install)
[![Chrome extension](https://img.shields.io/badge/Chrome_extension-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](#install)
[![Next.js](https://img.shields.io/badge/Next.js-7C3AED?style=flat-square&logo=nextdotjs&logoColor=white)](apps/web)
[![React](https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black)](apps/web)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](apps/web)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](apps/extension)
[![Python](https://img.shields.io/badge/Python-FFD43B?style=flat-square&logo=python&logoColor=black)](apps/api)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)](apps/api)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-2E9E3F?style=flat-square&logo=ffmpeg&logoColor=white)](apps/api)
[![MIT license](https://img.shields.io/badge/MIT_license-E5484D?style=flat-square)](LICENSE)

![Hollow's download bar, with Video, Audio and Image buttons and a list of video sizes from 720p to 4K](.github/images/header.png)

</div>

Finding a clip is easy. Getting it into your editing app often isn't: many sites
serve AV1 or VP9 video, which After Effects and other editors often refuse.
Hollow gets you the file and makes sure it opens. It picks H.264 when the site
has it and converts the video when it doesn't.

Everything runs on your own Mac, so there is no account and no server in between.
Use it from a small bar on YouTube, Instagram and Pinterest, or paste a link into
the website, which you [run yourself](#development).

- [What Hollow does](#what-hollow-does)
- [Install](#install)
- [Supported sites](#supported-sites)
- [Settings](#settings)
- [Development](#development)
- [Documentation](#documentation)
- [License](#license)

## What Hollow does

| Tool | What it does | Status |
| :--- | :--- | :--- |
| Save | Video, audio, images, thumbnails and whole carousels | Works |
| Convert while saving | Turns AV1 and VP9 into H.264, or HEVC for HDR and anything above 4K | Works |
| Extract audio | Saves just the sound from a video, as MP3 or WAV | Works |
| Audio editor | Changes the speed without changing the pitch | In progress |
| File converter | Converts your own files to ProRes, WAV, PNG and more | In progress |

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

## Supported sites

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

![The Hollow website, with a box for pasting a link](.github/images/website.png)

| Folder | What's in it |
| :--- | :--- |
| `apps/api` | Reads links and streams downloads through FFmpeg (FastAPI) |
| `apps/extension` | The Chrome extension (WXT, TypeScript) |
| `apps/web` | The website (Next.js) |
| `setup` | The installer, the updater and the release script |

## Documentation

- [Contributing](CONTRIBUTING.md): tests, commit style and how to release
- [Changelog](CHANGELOG.md): what changed in each version
- [Security](SECURITY.md): how to report a problem, and how updates are signed

## License

[MIT](LICENSE). Use it, change it and share it, as long as you keep the copyright
notice.

## Star history

<a href="https://star-history.com/#shawnfrostdev/Hollow&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=shawnfrostdev/Hollow&type=Date&theme=dark">
    <img alt="Graph of Hollow's GitHub stars over time" src="https://api.star-history.com/svg?repos=shawnfrostdev/Hollow&type=Date">
  </picture>
</a>
