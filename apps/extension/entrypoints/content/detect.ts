import { basename, slideFromOffset } from "@/lib/files";
import { parseItem } from "@/lib/ids";
import type { Item, Media } from "@/lib/types";

export interface Target {
  item: Item;
  /** What the bar is positioned against. */
  element: Element;
  opened: boolean;
}

/** Cards whose media is not itself inside the link to the item. */
const CARD = [
  "article",
  "[data-test-id='pin']",
  "[data-grid-item]",
  "ytd-video-preview",
  "ytd-rich-item-renderer",
  "ytd-video-renderer",
  "yt-lockup-view-model",
  "ytm-shorts-lockup-view-model",
].join(",");

const ITEM_LINK = "a[href*='/p/'],a[href*='/reel/'],a[href*='/pin/'],a[href*='/watch?'],a[href*='/shorts/']";

const itemOf = (link: Element | null) =>
  link instanceof HTMLAnchorElement ? parseItem(link.href) : null;

function isMedia(el: Element): boolean {
  if (!(el instanceof HTMLImageElement || el instanceof HTMLVideoElement)) return false;
  const { width, height } = el.getBoundingClientRect();
  return width >= 120 && height >= 80;
}

function contains(el: Element, x: number, y: number): boolean {
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

const mediaInside = (root: Element, x: number, y: number) =>
  [...root.querySelectorAll("img,video")].find((el) => isMedia(el) && contains(el, x, y));

/** The item whose picture or video is under the pointer. */
export function findHovered(x: number, y: number): Target | null {
  let layers = document.elementsFromPoint(x, y);
  // Under an open dialog, only the dialog's own media counts.
  const dialog = layers[0]?.closest("[role='dialog'],[aria-modal='true']");
  if (dialog) layers = layers.filter((layer) => dialog.contains(layer));
  const onTop = layers.find(isMedia);

  for (const layer of layers) {
    const link = layer.closest("a[href]");
    const item = itemOf(link);
    if (link && item) {
      const element = onTop ?? mediaInside(link, x, y);
      if (element) return { item, element, opened: false };
    }
  }
  for (const layer of layers) {
    const card = layer.closest(CARD);
    if (!card) continue;
    const element = onTop ?? mediaInside(card, x, y);
    if (!element) continue;
    for (const link of card.querySelectorAll(ITEM_LINK)) {
      const item = itemOf(link);
      if (item) return { item, element, opened: false };
    }
  }
  return null;
}

/** The item this page is about, with the player or picture that shows it. */
export function findOpened(): Target | null {
  const item = parseItem(location.href);
  if (!item) return null;

  let best: Element | null = null;
  let bestScore = 0;
  for (const el of document.querySelectorAll("video,img")) {
    if (!isMedia(el) || el.closest("ytd-video-preview,ytd-miniplayer")) continue;
    if (item.platform === "youtube" && el.tagName !== "VIDEO") continue;

    const linked = itemOf(el.closest("a[href]"));
    if (linked && linked.id !== item.id) continue;

    const r = el.getBoundingClientRect();
    const width = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    const height = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    if (r.width < 200 || width < 100 || height < 100) continue;

    let score = width * height * (el.tagName === "VIDEO" ? 1.5 : 1);
    // Neighbouring carousel slides are clipped: on screen by geometry, but not hit.
    const x = Math.max(r.left, 0) + width / 2;
    const y = Math.max(r.top, 0) + height / 2;
    if (!document.elementsFromPoint(x, y).includes(el)) score *= 0.1;
    if (score > bestScore) [best, bestScore] = [el, score];
  }
  return best && { item, element: best, opened: true };
}

/** The slide Instagram is showing, from the carousel's layout. */
function slideOnScreen(element: Element): number | null {
  for (const li of element.closest("ul")?.children ?? []) {
    if (!(li instanceof HTMLLIElement)) continue;
    const r = li.getBoundingClientRect();
    if (r.width < 100) continue; // the 1px spacer that ends the list
    const top = Math.max(r.top, 0);
    const bottom = Math.min(r.bottom, innerHeight);
    // The slides either side are clipped: next to this one, but not hit.
    if (bottom <= top || !document.elementsFromPoint(r.left + r.width / 2, (top + bottom) / 2).includes(li)) continue;
    return slideFromOffset(li.style.transform, r.width);
  }
  return null;
}

/** Which carousel slide is on screen right now, or null when the page doesn't tell. */
export function currentSlide(target: Target, media: Media): number | null {
  const { element } = target;
  const count = media.slides.length;
  if (count < 2) return 0;

  const placed = slideOnScreen(element);
  if (placed !== null && placed < count) return placed;

  if (element instanceof HTMLImageElement) {
    const name = basename(element.currentSrc || element.src);
    const match = media.slides.findIndex((s) => s.image && basename(s.image.url) === name);
    if (match >= 0) return match;
  }
  if (target.opened) {
    const index = Number(new URL(location.href).searchParams.get("img_index")) - 1;
    if (index >= 0 && index < count) return index;
  }
  if (element instanceof HTMLVideoElement) {
    const videos = media.slides.flatMap((s, i) => (s.videos.length ? [i] : []));
    if (videos.length === 1) return videos[0];
  }
  return null;
}
