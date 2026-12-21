import { extensionOf, qualityLabel } from "./files";
import type { ImageFile, Media, Slide, VideoFile } from "./types";

interface Sized {
  url: string;
  width?: number;
  height?: number;
}
type Images = Record<string, Sized>;
interface RawVideo {
  video_list?: Record<string, Sized>;
}
interface Block {
  image?: { images?: Images };
  video?: RawVideo;
}
interface RawPin {
  title?: string;
  grid_title?: string;
  images?: Images;
  videos?: RawVideo | null;
  carousel_data?: { carousel_slots?: { images?: Images }[] } | null;
  story_pin_data?: { pages?: { blocks?: Block[] }[] } | null;
}

function bestImage(images: Images | undefined): ImageFile | null {
  if (!images) return null;
  const best =
    images.orig ??
    images.originals ??
    Object.values(images).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
  if (!best) return null;
  return {
    url: best.url,
    width: best.width ?? null,
    height: best.height ?? null,
    ext: extensionOf(best.url, "jpg"),
  };
}

function videoFiles(raw: RawVideo | null | undefined): VideoFile[] {
  const list = Object.values(raw?.video_list ?? {});
  if (!list.length) return [];
  const mp4s = list
    .filter((v) => extensionOf(v.url, "") === "mp4")
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  const seen = new Map<string, VideoFile>();
  for (const v of mp4s) {
    const label = v.width && v.height ? qualityLabel(v.width, v.height) : "Original";
    if (!seen.has(label)) seen.set(label, { label, url: v.url, height: v.height ?? null, size: null });
  }
  // Streaming-only pins have no file to save, so the API assembles one.
  return seen.size ? [...seen.values()] : [{ label: "Best", url: null, height: null, size: null }];
}

export function normalizePin(raw: RawPin): Media {
  let slides: Slide[] = [];

  for (const page of raw.story_pin_data?.pages ?? []) {
    const video = page.blocks?.find((b) => b.video)?.video;
    const image = bestImage(page.blocks?.find((b) => b.image)?.image?.images);
    if (video || image) slides.push({ image, videos: videoFiles(video) });
  }
  if (!slides.length) {
    slides = (raw.carousel_data?.carousel_slots ?? [])
      .map((slot) => ({ image: bestImage(slot.images), videos: [] }))
      .filter((slide) => slide.image);
  }
  if (!slides.length) slides = [{ image: bestImage(raw.images), videos: videoFiles(raw.videos) }];
  if (slides.length === 1 && !slides[0].image) slides[0].image = bestImage(raw.images);

  return { title: (raw.title || raw.grid_title || "pinterest").trim(), slides };
}

export async function fetchPin(id: string): Promise<Media> {
  const data = encodeURIComponent(
    JSON.stringify({ options: { id, field_set_key: "detailed" }, context: {} }),
  );
  const res = await fetch(`/resource/PinResource/get/?source_url=/pin/${id}/&data=${data}`, {
    headers: { "X-Requested-With": "XMLHttpRequest", "X-Pinterest-PWS-Handler": "www/pin/[id].js" },
  });
  if (!res.ok) throw new Error(`Pinterest answered ${res.status}.`);
  const pin = (await res.json()).resource_response?.data;
  if (!pin) throw new Error("Pinterest returned no media.");
  return normalizePin(pin);
}
