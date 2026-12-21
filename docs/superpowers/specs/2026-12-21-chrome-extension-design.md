# Hollow Chrome extension: design

**Status:** approved in chat, 2026-12-21.

**Intent:** editors download any video, audio or image from YouTube, Instagram and Pinterest without leaving the page.

## Behaviour
- **Closed (feed or grid):** a bar appears on the hovered item, bottom-left. Cards narrower than 300px get icons only.
- **Opened (watch page, Short, Reel, post, pin):** a bar stays visible beside the media, or inside its top-right corner when there is no room.
- **Video:** click = best H.264 file (usually up to 1080p on YouTube), or the best available if there is none; arrow = pick a quality, including 4K. **Audio:** MP3, WAV, AAC. **Image:** original photo, or the thumbnail of a video.
- **Carousels:** "This slide", "All", or any single slide.
- **GIFs** keep the site's own format.
- Only options that apply are shown. When a feed item's type is unknown, one "Download" button looks it up on click.
- Hollow dark style. No stroke or shadow on buttons; focus rings only.

## Approaches
| Approach | Trade-off |
|---|---|
| Everything through the API | Many Instagram posts fail without a login |
| Everything in the extension | Cannot reliably handle YouTube |
| **Mix (chosen)** | Instagram and Pinterest files come from the page's own session; YouTube and all audio use the API, with the API as fallback |

## Constraints
- Chrome only, Manifest V3, built with WXT and TypeScript (guide.md section 6). Loaded unpacked.
- API at `http://127.0.0.1:8000`. If it is off, the bar says so.
- Instagram is never queried on hover, only on click or when a post is opened, to keep request volume low.

## Not included
ProRes, whole boards or profiles, Stories, Chrome Web Store listing.
