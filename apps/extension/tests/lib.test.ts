import { describe, expect, it } from "vitest";
import { qualityLabel, safeFilename, slideFromOffset } from "../lib/files";
import { normalizeProbe } from "../lib/hollow";
import { parseItem } from "../lib/ids";
import { normalizeInstagram, shortcodeToId } from "../lib/instagram";
import { normalizePin } from "../lib/pinterest";

describe("parseItem", () => {
  it.each([
    ["https://www.youtube.com/watch?v=jNQXAC9IVRw&t=4s", "youtube", "jNQXAC9IVRw"],
    ["https://www.youtube.com/shorts/tPEE9ZwTmy0?feature=share", "youtube", "tPEE9ZwTmy0"],
    ["https://www.instagram.com/instagram/reel/DhN-daVB9AG/", "instagram", "DhN-daVB9AG"],
    ["https://www.instagram.com/p/DhN-daVB9AG/?img_index=2", "instagram", "DhN-daVB9AG"],
    ["https://www.instagram.com/reels/DhN-daVB9AG/", "instagram", "DhN-daVB9AG"],
    ["https://www.pinterest.com/pin/664281013778109217/", "pinterest", "664281013778109217"],
    ["https://in.pinterest.com/pin/red-car--664281013778109217/", "pinterest", "664281013778109217"],
    ["https://www.pinterest.co.uk/pin/664281013778109217", "pinterest", "664281013778109217"],
  ])("%s", (href, platform, id) => {
    expect(parseItem(href)).toMatchObject({ platform, id });
  });

  it.each([
    "https://www.youtube.com/feed/you",
    "https://www.youtube.com/shorts/",
    "https://www.instagram.com/instagram/",
    "https://www.instagram.com/reels/audio/1508355649291746/",
    "https://www.instagram.com/stories/highlights/18029499352961095/",
    "https://www.pinterest.com/ideas/origami/123456/",
    "https://notpinterest.com/pin/123/",
    "https://evil.com/watch?v=jNQXAC9IVRw",
    "not a url",
  ])("ignores %s", (href) => expect(parseItem(href)).toBeNull());
});

describe("files", () => {
  it("names quality by the long side", () => {
    expect(qualityLabel(1080, 1920)).toBe("1080p");
    expect(qualityLabel(1920, 800)).toBe("1080p");
    expect(qualityLabel(3840, 2160)).toBe("4K");
  });
  it("makes safe names, keeping non-Latin titles", () => {
    expect(safeFilename("a/b: c?", "mp4")).toBe("a_b_c.mp4");
    expect(safeFilename("日本語", "jpg", 1)).toBe("日本語_2.jpg");
    expect(safeFilename("../..", "png")).toBe("hollow_media.png");
  });
  it("keeps Hindi vowel signs", () => expect(safeFilename("दिल की बात", "mp4")).toBe("दिल_की_बात.mp4"));
  it("reads a carousel slide's number from its position", () => {
    expect(slideFromOffset("translateX(0px)", 479)).toBe(0);
    expect(slideFromOffset("translateX(958px)", 479)).toBe(2);
    expect(slideFromOffset("translateX(1403.99px)", 468)).toBe(3);
    expect(slideFromOffset("translateX(200px)", 479)).toBeNull();
    expect(slideFromOffset("scale(1.1)", 479)).toBeNull();
    expect(slideFromOffset("translateX(0px)", 0)).toBeNull();
  });
});

describe("Instagram", () => {
  it("decodes shortcodes", () => expect(shortcodeToId("DhN-daVB9AG")).toBe("4057173539349319686"));
  it("keeps mixed carousels in order, best file first", () => {
    const media = normalizeInstagram({
      user: { username: "ana" },
      caption: { text: "Hi\nmore" },
      carousel_media: [
        { image_versions2: { candidates: [{ url: "https://x/s.jpg", width: 1, height: 1 }, { url: "https://x/b.webp?a=1", width: 9, height: 9 }] } },
        { image_versions2: { candidates: [] }, video_versions: [{ url: "https://x/v.mp4", width: 720, height: 1280 }, { url: "https://x/v2.mp4", width: 720, height: 1280 }] },
      ],
    });
    expect(media.title).toBe("ana Hi");
    expect(media.slides[0]).toMatchObject({ image: { url: "https://x/b.webp?a=1", ext: "webp" }, videos: [] });
    expect(media.slides[1].videos).toEqual([{ label: "720p", url: "https://x/v.mp4", height: 1280, size: null }]);
  });
});

describe("Pinterest", () => {
  const images = { "236x": { url: "https://i/236/a.gif", width: 236 }, orig: { url: "https://i/originals/a.gif", width: 900 } };
  it("uses the original, keeping GIFs", () =>
    expect(normalizePin({ images }).slides[0].image).toMatchObject({ url: "https://i/originals/a.gif", ext: "gif" }));
  it("prefers mp4 over streaming playlists", () => {
    const { slides } = normalizePin({
      images,
      videos: { video_list: { V_HLSV4: { url: "https://v/a.m3u8", width: 1080, height: 1920 }, V_720P: { url: "https://v/a.mp4", width: 1080, height: 1920 } } },
    });
    expect(slides[0].videos).toEqual([{ label: "1080p", url: "https://v/a.mp4", height: 1920, size: null }]);
  });
  it("sends streaming-only pins to the API", () =>
    expect(normalizePin({ images, videos: { video_list: { V_HLSV4: { url: "https://v/a.m3u8" } } } }).slides[0].videos[0].url).toBeNull());
  it("reads multi-page pins", () =>
    expect(normalizePin({ images, story_pin_data: { pages: [{ blocks: [{ image: { images } }] }, { blocks: [{ video: { video_list: { V: { url: "https://v/b.mp4" } } } }] }] } }).slides).toHaveLength(2));
});

describe("Hollow API", () => {
  it("lists each quality once, best first", () => {
    const f = (resolution: string, height: number, filesize: number | null, has_video = true) => ({ ext: "mp4", resolution, height, filesize, has_video });
    const { slides } = normalizeProbe({
      title: "t", author: null, items: [],
      formats: [f("audio only", 0, 5, false), f("640x360", 360, 1), f("1920x1080", 1080, 10), f("1920x1080", 1080, 30)],
    });
    expect(slides[0].videos.map((v) => [v.label, v.height, v.size])).toEqual([["1080p", 1080, 30], ["360p", 360, 1]]);
  });
  it("flags qualities that exist only in AV1 or VP9", () => {
    const f = (height: number, vcodec: string) => ({ ext: "mp4", resolution: `${(height * 16) / 9}x${height}`, height, filesize: 1, has_video: true, vcodec });
    const { slides } = normalizeProbe({ title: "t", author: null, items: [], formats: [f(2160, "av01.0"), f(2160, "vp9"), f(1080, "vp9"), f(1080, "avc1.64")] });
    expect(slides[0].videos.map((v) => [v.label, v.converts])).toEqual([["4K", true], ["1080p", false]]);
  });
  it("never treats a ytdl: address as a file", () =>
    expect(normalizeProbe({ title: "t", author: null, formats: [], items: [{ kind: "video", url: "ytdl:https://v/a.m3u8", width: 1080, height: 1920, ext: "mp4" }] }).slides[0].videos[0].url).toBeNull());
});
