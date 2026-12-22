# Hollow for Chrome

A floating bar that downloads video, audio and images from YouTube, Instagram and Pinterest.

## Load it

1. Build it: `npm install && npm run package`
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose `apps/extension/dist/hollow-extension`.

The website's **Install Extension** button serves a zip of the build. `npm run package` refreshes both the zip and the folder.

People who installed Hollow with the setup file don't need these steps, and get updates by themselves.

After a rebuild, click the reload icon on the extension's card, then reload any open tabs.

YouTube and all audio downloads need the Hollow API running at `http://127.0.0.1:8000`.

## How it finds files

| Site | Source |
|---|---|
| YouTube | Hollow API; thumbnails come straight from YouTube |
| Instagram | The post, read with your login in that tab. Single videos go through the API first, which can reach 1080p on public posts and converts it to H.264 |
| Pinterest | The pin, read in that tab. Falls back to the API |

Instagram is only asked about a post when you click the bar or open the post, never on hover.

## Code

- `lib/`: link parsing and one reader per source. Pure functions, covered by `npm test`.
- `entrypoints/background.ts`: API calls and saving files.
- `entrypoints/content/detect.ts`: finds the item under the pointer or on the page. Look here first when a site changes its layout.
- `entrypoints/content/bar.ts`: the bar and its menus.
