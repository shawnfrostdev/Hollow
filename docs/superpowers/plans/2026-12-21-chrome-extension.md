# Hollow Chrome Extension Implementation Plan

**Goal:** a floating download bar on YouTube, Instagram and Pinterest.
**Spec:** docs/superpowers/specs/2026-12-21-chrome-extension-design.md
**Stack:** WXT, TypeScript, Shadow DOM (no UI framework), Vitest.

## Review focus
- Pinned item inside a slugged URL (`/pin/name--123/`); regional Pinterest domains.
- Instagram carousels mixing photos and videos: "This slide" must save the visible one.
- Clicks on the bar must not open the item underneath.
- API off, or login required: a readable message, never a silent failure.
- Page navigation without reload: the opened bar follows the new item.

## Tasks
- [x] 1. `lib/ids.ts`: `parseItem(href) -> Item | null` for every URL shape; tests.
- [x] 2. `lib/instagram.ts`, `lib/pinterest.ts`, `lib/hollow.ts`: normalise responses to `Media`; tests on fixtures.
- [x] 3. `entrypoints/background.ts`: probe, stream, direct download, YouTube thumbnail.
- [x] 4. `entrypoints/content/`: detection (`detect.ts`), bar and menu (`bar.ts`), wiring (`index.ts`).
- [x] 5. Load into real Chrome with a clean profile; test hover, open and download on each site.
- [x] 6. README with loading steps.
