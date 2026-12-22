import type { Platform } from "./types";

const HOSTS = new Map<string, Platform>([
  ["youtube.com", "youtube"],
  ["www.youtube.com", "youtube"],
  ["m.youtube.com", "youtube"],
  ["music.youtube.com", "youtube"],
  ["youtu.be", "youtube"],
  ["instagram.com", "instagram"],
  ["www.instagram.com", "instagram"],
  ["pin.it", "pinterest"],
]);

const PINTEREST_DOMAINS = new Set(
  "com co.uk ca de fr es it at ch ie pt se dk nz jp ph co.kr com.au com.mx cl ru"
    .split(" ")
    .map((ending) => `pinterest.${ending}`),
);

/** Accepts the same sites as the API's security/url_validator.py. */
export function detectPlatform(rawUrl: string): Platform | null {
  try {
    const host = new URL(rawUrl.trim()).hostname.replace(/\.$/, "");
    const parent = host.slice(host.indexOf(".") + 1);
    if (PINTEREST_DOMAINS.has(host) || PINTEREST_DOMAINS.has(parent)) return "pinterest";
    return HOSTS.get(host) ?? null;
  } catch {
    return null;
  }
}

export function formatDuration(seconds: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return "--:--";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}
