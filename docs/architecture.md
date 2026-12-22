# Architecture

How Hollow works today. For the original vision, including parts that were never
built, see the [product plan](product-plan.md).

```mermaid
flowchart LR
    ext[Chrome extension] --> api[API on 127.0.0.1:8000]
    web[Website] --> api
    ext -- "images and ready-made videos" --> sites[YouTube, Instagram, Pinterest]
    api -- "yt-dlp, gallery-dl" --> sites
    api -- "FFmpeg" --> file[Your Downloads folder]
```

## Why there is a local API

An extension can save a file that already exists. It can't join YouTube's
separate picture and sound, or convert AV1 to H.264. FFmpeg does that, and an
extension can't run FFmpeg.

The API runs on your own Mac instead of a server. Your cookies never leave it,
nothing needs paying for, and YouTube is less likely to block a home connection
than a data center.

## A download, step by step

1. `POST /api/probe` lists the sizes and formats for a link.
2. `POST /api/resolve-stream` picks the best source for your choice and returns
   a single-use address.
3. `GET /api/stream/{token}` runs FFmpeg and sends its output straight to the
   browser. Nothing is stored on the way.

FFmpeg doesn't read most sources directly. It goes through `/_proxy/{id}`, which
fetches 10 MB at a time, because YouTube slows down long requests. If the
connection drops, the proxy continues from the same byte. If it can't, the
download fails, so you never get half a video that looks complete.

Playlist (HLS) sources skip the proxy. FFmpeg ignores missing pieces and reports
success, so the API reads its messages and fails the download itself.

## The extension

It looks at the page to find the video or image under your pointer. On
Instagram and Pinterest it reads the post's data in the tab, with the login you
already have there. It only asks when you click the bar or open the post, never
when you hover.

When it can't tell which carousel slide is showing, it asks you to pick one. A
wrong file is easy to miss.

`entrypoints/content/detect.ts` holds everything that depends on a site's
layout. Start there when a site changes and the bar stops working.

## Installing and updating

`setup/build.sh` packs the API and the extension into one shell script. That
script is the installer and also the update.

On each Mac, two background jobs run at login:

| Job | What it does |
| :--- | :--- |
| `com.hollow.api` | Runs the API and restarts it after a crash |
| `com.hollow.update` | Checks for a release every four hours, and updates yt-dlp daily |

An update is checked against the public key in `setup/update.pub`. It is
prepared next to the working copy, waits for running downloads, and then swaps
in. If the API doesn't start, the old copy goes back and that version is
skipped.

The extension compares its version with the one on disk every 30 minutes and
reloads when they differ. Tabs that were open need a refresh.

Everything lives in `~/Library/Application Support/Hollow`, because macOS can
stop background programs from reading the Desktop. The logs are `Hollow.log` and
`HollowUpdate.log` in `~/Library/Logs`.

## Not finished

- The website's Audio Editor and Converter pages are placeholders.
- `docker-compose.yml`, the Redis worker and the storage settings are left over
  from the plan to host Hollow. The Docker image hasn't been built or tested.
