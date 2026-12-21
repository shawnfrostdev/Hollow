import { qualityLabel, safeFilename } from "@/lib/files";
import { fetchInstagram } from "@/lib/instagram";
import { fetchPin } from "@/lib/pinterest";
import type { AudioFormat, Item, Media, Reply, Request, VideoFile } from "@/lib/types";

async function send<T = null>(request: Request): Promise<T> {
  let reply: Reply<T>;
  try {
    reply = await browser.runtime.sendMessage(request);
  } catch {
    throw new Error("Hollow was updated. Reload this page.");
  }
  if (!reply.ok) throw new Error(reply.error);
  return reply.data;
}

const CACHE_MS = 10 * 60_000; // file links on these sites expire
const cache = new Map<string, { at: number; media: Promise<Media> }>();

/** Pinterest states the uploaded size, not the size of the file it serves. Measure it. */
async function withRealSizes(media: Media): Promise<Media> {
  const slides = await Promise.all(
    media.slides.map(async (slide) => {
      const files = await Promise.all(
        slide.videos.map(async (file) => {
          const size = file.url && (await measureVideo(file.url));
          return size ? { ...file, label: qualityLabel(size.width, size.height), height: size.height } : file;
        }),
      );
      files.sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
      const labels = new Set<string>();
      return { ...slide, videos: files.filter((f) => !labels.has(f.label) && labels.add(f.label)) };
    }),
  );
  return { ...media, slides };
}

/** Loads only the file's header. */
function measureVideo(url: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const finish = (size: { width: number; height: number } | null) => {
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      resolve(size);
    };
    const timer = setTimeout(() => finish(null), 4000);
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => finish({ width: video.videoWidth, height: video.videoHeight });
    video.onerror = () => finish(null);
    video.src = url;
  });
}

/** Streaming-only pins don't list files, so ask the API which qualities exist. */
async function withQualities(item: Item, media: Media): Promise<Media> {
  const [slide] = media.slides;
  if (media.slides.length !== 1 || !slide.videos.length || slide.videos[0].url) return media;
  try {
    const { slides } = await send<Media>({ type: "probe", url: item.url });
    if (slides[0]?.videos.length) return { ...media, slides: [{ ...slide, videos: slides[0].videos }] };
  } catch {
    // The API is off: the click will say so.
  }
  return media;
}

async function fetchMedia(item: Item): Promise<Media> {
  if (item.platform !== "youtube") {
    try {
      if (item.platform === "instagram") return await fetchInstagram(item.id);
      return await withQualities(item, await withRealSizes(await fetchPin(item.id)));
    } catch {
      // Signed out, or the site changed: the API may still manage it.
    }
  }
  return send<Media>({ type: "probe", url: item.url });
}

export function loadMedia(item: Item): Promise<Media> {
  const key = `${item.platform}:${item.id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.media;
  const media = fetchMedia(item);
  cache.set(key, { at: Date.now(), media });
  media.catch(() => cache.delete(key));
  return media;
}

/** Instagram's own files usually stop at 720p; the API can reach 1080p on public posts. */
function mayHaveLarger(item: Item, media: Media): boolean {
  const best = media.slides[0]?.videos[0];
  return item.platform === "instagram" && media.slides.length === 1 && Boolean(best?.url) && best.label !== "1080p";
}

/** Media with every quality on offer, for the menu. */
export async function loadQualities(item: Item): Promise<Media> {
  const media = await loadMedia(item);
  if (!mayHaveLarger(item, media)) return media;
  try {
    const probed = await send<Media>({ type: "probe", url: item.url });
    const [slide] = media.slides;
    const known = new Set(slide.videos.map((v) => v.label));
    const larger = (probed.slides[0]?.videos ?? []).filter((v) => v.label === "1080p" && !known.has(v.label));
    return { ...media, slides: [{ ...slide, videos: [...larger, ...slide.videos] }] };
  } catch {
    return media;
  }
}

/** Resolves to a note when the file saved is not the one hoped for. */
export async function saveVideo(item: Item, file?: VideoFile, slide = 0): Promise<string | void> {
  // YouTube's best quality needs no lookup first.
  if (!file && item.platform === "youtube") {
    return void (await send({ type: "stream", url: item.url, mode: "video" }));
  }
  const media = await loadMedia(item);
  const video = file ?? media.slides[slide]?.videos[0];
  if (!video) throw new Error("There's no video here.");
  if (!file && mayHaveLarger(item, media)) {
    try {
      return void (await send({ type: "stream", url: item.url, mode: "video" }));
    } catch {
      await send({ type: "file", url: video.url!, filename: safeFilename(media.title, "mp4") });
      return `Saved at ${video.label}. Checking for 1080p needs the Hollow API and a public post.`;
    }
  }
  if (video.url) {
    const number = media.slides.length > 1 ? slide : undefined;
    await send({ type: "file", url: video.url, filename: safeFilename(media.title, "mp4", number) });
  } else {
    await send({ type: "stream", url: item.url, mode: "video", height: video.height ?? undefined });
  }
}

export async function saveAudio(item: Item, audioFormat: AudioFormat = "mp3"): Promise<void> {
  await send({ type: "stream", url: item.url, mode: "audio", audioFormat });
}

export async function saveImage(item: Item, slide = 0): Promise<void> {
  if (item.platform === "youtube") {
    const isOpen = location.href.includes(item.id);
    const title = isOpen ? document.title.replace(/^\(\d+\) | - YouTube$/g, "") : `youtube_${item.id}`;
    const filename = safeFilename(title, "jpg");
    return void (await send({ type: "youtubeThumbnail", id: item.id, isShort: item.isShort, filename }));
  }
  const media = await loadMedia(item);
  const image = media.slides[slide]?.image;
  if (!image) throw new Error("There's no image here.");
  const number = media.slides.length > 1 ? slide : undefined;
  await send({ type: "file", url: image.url, filename: safeFilename(media.title, image.ext, number) });
}

export async function saveSlide(item: Item, slide: number): Promise<void> {
  const media = await loadMedia(item);
  await (media.slides[slide]?.videos.length ? saveVideo(item, undefined, slide) : saveImage(item, slide));
}

export async function saveAll(item: Item): Promise<void> {
  const media = await loadMedia(item);
  const results = await Promise.allSettled(media.slides.map((_, i) => saveSlide(item, i)));
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed) throw new Error(`${failed} of ${results.length} slides didn't download.`);
}
