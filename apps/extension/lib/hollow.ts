import { extensionOf, qualityLabel } from "./files";
import type { Media, Slide, VideoFile } from "./types";

export const API_BASE = "http://127.0.0.1:8000";

export interface ProbeFormat {
  ext: string;
  resolution: string | null;
  height: number | null;
  filesize: number | null;
  has_video: boolean;
  vcodec?: string | null;
}

export interface ProbeResponse {
  title: string;
  author: string | null;
  items: {
    kind: "video" | "image";
    url: string;
    width: number | null;
    height: number | null;
    ext: string | null;
  }[];
  formats: ProbeFormat[];
}

function videoFiles(formats: ProbeFormat[]): VideoFile[] {
  const byLabel = new Map<string, VideoFile & { long: number }>();
  for (const f of formats) {
    if (!f.has_video) continue;
    const [w, h] = (f.resolution ?? "").split("x").map(Number);
    const height = f.height ?? h;
    if (!w || !height) continue;
    const label = qualityLabel(w, height);
    const known = byLabel.get(label);
    // Same tier twice: ask for the taller one and keep the larger size estimate.
    byLabel.set(label, {
      label,
      url: null,
      height: Math.max(height, known?.height ?? 0),
      size: Math.max(f.filesize ?? 0, known?.size ?? 0) || null,
      long: Math.max(w, height, known?.long ?? 0),
      converts: (known?.converts ?? true) && /^(vp|av01)/.test(f.vcodec ?? ""),
    });
  }
  return [...byLabel.values()]
    .sort((a, b) => b.long - a.long)
    .map(({ long: _long, ...file }) => file);
}

export function normalizeProbe(probe: ProbeResponse): Media {
  const title = [probe.author, probe.title].filter(Boolean).join(" ");
  const image = (item: ProbeResponse["items"][number] | undefined) =>
    item
      ? {
          url: item.url,
          width: item.width,
          height: item.height,
          ext: item.ext ?? extensionOf(item.url, "jpg"),
        }
      : null;

  const videos = videoFiles(probe.formats);
  if (videos.length) {
    return { title, slides: [{ image: image(probe.items.find((i) => i.kind === "image")), videos }] };
  }

  const slides: Slide[] = probe.items.map((item) =>
    item.kind === "image"
      ? { image: image(item), videos: [] }
      : {
          image: null,
          videos: [
            {
              label: item.width && item.height ? qualityLabel(item.width, item.height) : "Best",
              // gallery-dl marks streaming playlists "ytdl:"; those need the API.
              url: item.url.startsWith("https:") ? item.url : null,
              height: null,
              size: null,
            },
          ],
        },
  );
  return { title, slides };
}
