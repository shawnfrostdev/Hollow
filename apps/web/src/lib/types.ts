export type Platform = "youtube" | "instagram" | "pinterest";

export interface MediaFormat {
  format_id: string;
  ext: string;
  resolution: string | null;
  height: number | null;
  fps: number | null;
  vcodec: string | null;
  acodec: string | null;
  filesize: number | null;
  has_video: boolean;
  has_audio: boolean;
  url: string | null;
}

export interface MediaItem {
  index: number;
  kind: "video" | "image";
  url: string;
  width: number | null;
  height: number | null;
  ext: string | null;
}

export interface ProbeResponse {
  platform: Platform;
  source_url: string;
  title: string;
  author: string | null;
  duration_seconds: number | null;
  thumbnail: string | null;
  is_carousel: boolean;
  items: MediaItem[];
  formats: MediaFormat[];
}
