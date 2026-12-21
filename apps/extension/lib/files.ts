/** File name of a CDN URL, used to match what is on screen to a slide. */
export function basename(url: string): string {
  try {
    return new URL(url).pathname.split("/").pop() ?? "";
  } catch {
    return "";
  }
}

export function extensionOf(url: string, fallback: string): string {
  const ext = basename(url).match(/\.([a-z0-9]{2,4})$/i)?.[1]?.toLowerCase();
  return ext === "jpeg" ? "jpg" : (ext ?? fallback);
}

export function safeFilename(title: string, ext: string, slide?: number): string {
  const base =
    title
      .normalize("NFKC")
      // Marks too: Hindi, for one, writes its vowels as marks.
      .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "_")
      .replace(/^[._]+|[._]+$/g, "")
      .slice(0, 80) || "hollow_media";
  return `${base}${slide === undefined ? "" : `_${slide + 1}`}.${ext}`;
}

/** Carousels place slide N at N times its width. Null when `transform` isn't such a place. */
export function slideFromOffset(transform: string, width: number): number | null {
  const offset = Number(transform.match(/^translateX\((-?[\d.]+)px\)$/)?.[1] ?? NaN);
  const index = Math.round(offset / width);
  return width > 0 && index >= 0 && Math.abs(offset - index * width) < width * 0.05 ? index : null;
}

/** Quality name from the long side, so portrait and widescreen both read right. */
export function qualityLabel(width: number, height: number): string {
  const long = Math.max(width, height);
  const tiers: [number, string][] = [
    [7000, "8K"],
    [3600, "4K"],
    [2400, "1440p"],
    [1800, "1080p"],
    [1200, "720p"],
    [800, "480p"],
    [600, "360p"],
    [400, "240p"],
  ];
  return tiers.find(([min]) => long >= min)?.[1] ?? "144p";
}

export function formatSize(bytes: number | null): string {
  if (!bytes) return "";
  const mb = bytes / 1048576;
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(mb, 0.1).toFixed(mb < 10 ? 1 : 0)} MB`;
}
