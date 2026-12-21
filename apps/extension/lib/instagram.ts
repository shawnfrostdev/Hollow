import { extensionOf, qualityLabel } from "./files";
import type { ImageFile, Media, Slide, VideoFile } from "./types";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** Public id of Instagram's own web client; its media endpoint rejects calls without it. */
const WEB_APP_ID = "936619743392459";

export function shortcodeToId(code: string): string {
  // Private posts append a 28-character key to the 11-character code.
  let id = 0n;
  for (const char of code.slice(0, 11)) id = id * 64n + BigInt(ALPHABET.indexOf(char));
  return id.toString();
}

interface Sized {
  url: string;
  width: number;
  height: number;
}

interface RawMedia {
  image_versions2?: { candidates?: Sized[] };
  video_versions?: Sized[];
  carousel_media?: RawMedia[];
  caption?: { text?: string } | null;
  user?: { username?: string };
}

const bySize = (a: Sized, b: Sized) => b.width * b.height - a.width * a.height;

function toSlide(raw: RawMedia): Slide {
  const best = [...(raw.image_versions2?.candidates ?? [])].sort(bySize)[0];
  const image: ImageFile | null = best
    ? { url: best.url, width: best.width, height: best.height, ext: extensionOf(best.url, "jpg") }
    : null;

  const videos = new Map<string, VideoFile>();
  for (const v of [...(raw.video_versions ?? [])].sort(bySize)) {
    const label = qualityLabel(v.width, v.height);
    if (!videos.has(label)) videos.set(label, { label, url: v.url, height: v.height, size: null });
  }
  return { image, videos: [...videos.values()] };
}

export function normalizeInstagram(raw: RawMedia): Media {
  const caption = raw.caption?.text?.split("\n")[0]?.trim();
  return {
    title: [raw.user?.username, caption].filter(Boolean).join(" ") || "instagram",
    slides: (raw.carousel_media?.length ? raw.carousel_media : [raw]).map(toSlide),
  };
}

/** Reads the post with the login already in this tab. */
export async function fetchInstagram(code: string): Promise<Media> {
  const res = await fetch(`/api/v1/media/${shortcodeToId(code)}/info/`, {
    headers: { "x-ig-app-id": WEB_APP_ID },
  });
  if (!res.ok) throw new Error(`Instagram answered ${res.status}.`);
  const item = (await res.json()).items?.[0];
  if (!item) throw new Error("Instagram returned no media.");
  return normalizeInstagram(item);
}
