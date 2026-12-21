import type { Item } from "./types";

const YOUTUBE_ID = /^[\w-]{11}$/;

/** Turn any link on the three sites into the item it points at, or null. */
export function parseItem(href: string, base?: string): Item | null {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();

  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    const short = url.pathname.match(/^\/shorts\/([\w-]{11})/)?.[1];
    const id = short ?? (url.pathname === "/watch" ? url.searchParams.get("v") : null);
    if (!id || !YOUTUBE_ID.test(id)) return null;
    return {
      platform: "youtube",
      id,
      url: short
        ? `https://www.youtube.com/shorts/${id}`
        : `https://www.youtube.com/watch?v=${id}`,
      hint: "video",
      isShort: Boolean(short),
    };
  }

  if (host === "instagram.com" || host.endsWith(".instagram.com")) {
    // /p/ID, /reel/ID, /reels/ID and the same behind /username/. Not /reels/audio/ID.
    const m = url.pathname.match(/^\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]{5,})(?:\/|$)/);
    if (!m || m[2] === "audio") return null;
    const isReel = m[1] !== "p";
    return {
      platform: "instagram",
      id: m[2],
      url: `https://www.instagram.com/${isReel ? "reel" : "p"}/${m[2]}/`,
      hint: isReel ? "video" : "unknown",
      isShort: isReel,
    };
  }

  if (/(^|\.)pinterest\.[a-z.]+$/.test(host)) {
    const id = url.pathname.match(/^\/pin\/(?:[^/]*--)?(\d+)(?:\/|$)/)?.[1];
    if (!id) return null;
    return {
      platform: "pinterest",
      id,
      url: `https://www.pinterest.com/pin/${id}/`,
      hint: "unknown",
      isShort: false,
    };
  }

  return null;
}

export function sameItem(a: Item | null, b: Item | null): boolean {
  return a?.platform === b?.platform && a?.id === b?.id;
}
