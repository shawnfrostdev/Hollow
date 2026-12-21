export type Platform = "youtube" | "instagram" | "pinterest";

/** What we know about an item from its URL alone. */
export type KindHint = "video" | "unknown";

export interface Item {
  platform: Platform;
  id: string;
  url: string;
  hint: KindHint;
  isShort: boolean;
}

export interface ImageFile {
  url: string;
  width: number | null;
  height: number | null;
  ext: string;
}

export interface VideoFile {
  label: string;
  /** Direct file. When null, the API resolves the stream at `height`. */
  url: string | null;
  height: number | null;
  size: number | null;
  /** Only offered in AV1 or VP9, so the API converts it, which takes a while. */
  converts?: boolean;
}

export interface Slide {
  image: ImageFile | null;
  /** Best quality first. Empty for photos. */
  videos: VideoFile[];
}

export interface Media {
  title: string;
  slides: Slide[];
}

export type AudioFormat = "mp3" | "wav" | "mp4";

export type Request =
  | { type: "probe"; url: string }
  | { type: "file"; url: string; filename: string }
  | {
      type: "stream";
      url: string;
      mode: "video" | "audio";
      height?: number;
      audioFormat?: AudioFormat;
    }
  | { type: "youtubeThumbnail"; id: string; isShort: boolean; filename: string };

export type Reply<T = unknown> = { ok: true; data: T } | { ok: false; error: string };
