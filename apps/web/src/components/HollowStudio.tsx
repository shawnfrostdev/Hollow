"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  ArrowsLeftRight,
  DownloadSimple,
  Gauge,
  LinkSimple,
  SpinnerGap,
  UploadSimple,
  X,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { InstallExtension } from "@/components/InstallExtension";
import { detectPlatform, formatBytes, formatDuration } from "@/lib/format";
import type { MediaFormat, Platform, ProbeResponse } from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type NavPage = "downloader" | "editor" | "converter";
type ResultTab = "video" | "audio" | "images";
type ConvertMode = "video" | "image";

const PLATFORM_META: Record<Platform, { label: string; bgClass: string }> = {
  youtube: { label: "YouTube", bgClass: "bg-[#FF0033] text-white" },
  instagram: { label: "Instagram", bgClass: "bg-[#E1306C] text-white" },
  pinterest: { label: "Pinterest", bgClass: "bg-[#E60023] text-white" },
};

const SPEED_PRESETS = [0.5, 0.75, 1.25, 1.5, 2.0];
const TIER_LABELS: Record<number, string> = { 4320: "8K", 2160: "4K" };
const tierLabel = (tier: number) => TIER_LABELS[tier] ?? `${tier}p`;
/** YouTube has no H.264 above 1080p, so the API converts these while downloading. */
const needsConverting = (f: MediaFormat) => /^(vp|av01)/.test(f.vcodec ?? "");

const VIDEO_OUTPUT_FORMATS = ["MP4 (H.264)", "MOV (ProRes 422)", "WAV (24-bit)"];
const IMAGE_OUTPUT_FORMATS = ["PNG", "JPG", "TIFF"];

export function HollowStudio() {
  const [activePage, setActivePage] = useState<NavPage>("downloader");

  // Page 1: Video Downloader state
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [hiddenTooltip, setHiddenTooltip] = useState<ReturnType<typeof detectPlatform>>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [result, setResult] = useState<ProbeResponse | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>("video");
  const inputRef = useRef<HTMLInputElement>(null);

  // Page 2: Video Editor (Audio Speed without Pitch Shift) state
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [speed, setSpeed] = useState<number>(1.25);

  // Page 3: Converter (Video & Image) state
  const [convertMode, setConvertMode] = useState<ConvertMode>("video");
  const [convertFile, setConvertFile] = useState<File | null>(null);
  const [targetFormat, setTargetFormat] = useState<string>(VIDEO_OUTPUT_FORMATS[0]);

  const detectedPlatform = useMemo(() => detectPlatform(url), [url]);

  useEffect(() => {
    if (!detectedPlatform) return;
    const timer = window.setTimeout(() => setHiddenTooltip(detectedPlatform), 1800);
    return () => {
      window.clearTimeout(timer);
      setHiddenTooltip(null);
    };
  }, [detectedPlatform]);

  const showErrorToast = useCallback(
    (title: string, message: string, id?: string | number) => {
      toast.error(title, {
        id,
        description: message,
        action: {
          label: "Copy",
          onClick: () => {
            void navigator.clipboard?.writeText(`${title}: ${message}`);
          },
        },
      });
    },
    []
  );

  const runProbe = useCallback(async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      const msg = "Paste a YouTube, Instagram, or Pinterest URL.";
      setUrlError(msg);
      showErrorToast("Invalid URL", msg);
      return;
    }

    if (!detectPlatform(trimmed)) {
      const msg = "Enter a valid YouTube, Instagram, or Pinterest URL.";
      setUrlError(msg);
      showErrorToast("Invalid URL", msg);
      return;
    }

    setUrlError(null);
    setHiddenTooltip(detectedPlatform);
    setIsProbing(true);
    const toastId = toast.loading("Inspecting media streams…");

    try {
      const res = await fetch(`${API_BASE}/api/probe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail || "Could not inspect URL.");
      }

      const probed = data as ProbeResponse;
      setResult(probed);

      if (probed.items.length > 0 && probed.formats.length === 0) {
        setActiveTab("images");
      } else {
        setActiveTab("video");
      }

      toast.success("Streams loaded", {
        id: toastId,
        description: probed.title,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Extraction failed.";
      setUrlError(message);
      showErrorToast("Inspection failed", message, toastId);
    } finally {
      setIsProbing(false);
    }
  }, [showErrorToast, detectedPlatform]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activePage === "downloader") {
        setUrl("");
        setUrlError(null);
        setResult(null);
        inputRef.current?.focus();
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (activePage !== "downloader") return;
      if (document.activeElement === inputRef.current) return;
      const pasted = e.clipboardData?.getData("text")?.trim();
      if (!pasted) return;
      e.preventDefault();
      setUrl(pasted);
      if (detectPlatform(pasted)) {
        setUrlError(null);
        void runProbe(pasted);
      } else {
        const msg = "Enter a valid YouTube, Instagram, or Pinterest URL.";
        setUrlError(msg);
        showErrorToast("Invalid URL", msg);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [activePage, runProbe, showErrorToast]);

  const videoFormats = useMemo(() => {
    if (!result) return [];
    const targetTiers = [4320, 2160, 1440, 1080, 720, 480, 360, 240, 144];
    const byTier = new Map<number, MediaFormat & { tier: number }>();

    const getQualityTier = (w: number, h: number): number | null => {
      const longSide = Math.max(w, h);
      if (longSide >= 7000) return 4320;
      if (longSide >= 3600) return 2160;
      if (longSide >= 2400) return 1440;
      if (longSide >= 1800) return 1080;
      if (longSide >= 1200) return 720;
      if (longSide >= 800) return 480;
      if (longSide >= 600) return 360;
      if (longSide >= 400) return 240;
      if (longSide >= 200) return 144;
      return null;
    };

    for (const f of result.formats) {
      if (!f.has_video) continue;
      let w = 0;
      let h = f.height ?? 0;
      if (f.resolution && f.resolution.includes("x")) {
        const [pw, ph] = f.resolution.split("x").map(Number);
        if (Number.isFinite(pw)) w = pw;
        if (!h && Number.isFinite(ph)) h = ph;
      }
      if (!w && !h) continue;

      const tier = getQualityTier(w, h);
      if (!tier) continue;

      const existing = byTier.get(tier);
      if (!existing) {
        byTier.set(tier, { ...f, height: h || tier, tier });
        continue;
      }

      const currentScore =
        (f.ext === "mp4" ? 1000 : 0) +
        (f.vcodec?.startsWith("avc1") ? 500 : 0) +
        (f.has_audio ? 200 : 0) +
        (f.filesize ? 50 : 0) +
        (f.fps ?? 0);
      const existingScore =
        (existing.ext === "mp4" ? 1000 : 0) +
        (existing.vcodec?.startsWith("avc1") ? 500 : 0) +
        (existing.has_audio ? 200 : 0) +
        (existing.filesize ? 50 : 0) +
        (existing.fps ?? 0);

      if (currentScore > existingScore) {
        byTier.set(tier, { ...f, height: h || tier, tier });
      }
    }

    return targetTiers
      .map((t) => byTier.get(t))
      .filter((f): f is MediaFormat & { tier: number } => Boolean(f));
  }, [result]);

  const audioOptions = useMemo(() => {
    if (!result) return [];
    const hasPlayableAudio = result.formats.some(
      (f) => f.has_audio || f.has_video
    );
    if (!hasPlayableAudio) return [];
    return [
      { id: "mp3" as const, label: "MP3", detail: "320 kbps · Audio" },
      { id: "mp4" as const, label: "MP4", detail: "AAC · Audio container" },
      { id: "wav" as const, label: "WAV", detail: "Uncompressed PCM · 48 kHz" },
    ];
  }, [result]);

  const triggerBackendDownload = async (
    payload: {
      url: string;
      mode: "video" | "audio";
      height?: number;
      audio_format?: "mp3" | "mp4" | "wav";
    },
    label: string
  ) => {
    const toastId = toast.loading(`Starting ${label} download…`);
    try {
      const res = await fetch(`${API_BASE}/api/resolve-stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail || `Failed to start ${label}.`);
      }

      const link = document.createElement("a");
      link.href = `${API_BASE}${data.stream_url}`;
      link.download = data.filename || "";
      document.body.appendChild(link);
      link.click();
      link.remove();

      toast.success(`Downloading ${label} in browser`, {
        id: toastId,
        description: data.filename,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Download failed.";
      showErrorToast("Download failed", message, toastId);
    }
  };

  const triggerDirectDownload = (href: string | null, label: string) => {
    if (!href) {
      showErrorToast("Download unavailable", "No download URL available.");
      return;
    }
    window.open(href, "_blank", "noopener,noreferrer");
    toast.success(`Downloading ${label}`);
  };

  const handleModeSwitch = (mode: ConvertMode) => {
    setConvertMode(mode);
    setConvertFile(null);
    setTargetFormat(
      mode === "video" ? VIDEO_OUTPUT_FORMATS[0] : IMAGE_OUTPUT_FORMATS[0]
    );
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-dvh w-full flex-col px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-6">
        {/* Floating Top Navigation Bar */}
        <header className="sticky top-4 z-40 mx-auto w-full max-w-[1200px]">
          <nav
            aria-label="Primary"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-[#131317]/90 p-2 backdrop-blur-xl sm:flex-nowrap sm:gap-3"
          >
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                setActivePage("downloader");
              }}
              className="hollow-pressable flex min-h-11 items-center rounded-[12px] px-3 text-sm font-semibold tracking-tight text-[#f4f4f6]"
            >
              Hollow
            </a>

            <div className="order-3 flex w-full items-center justify-center gap-1 rounded-[14px] bg-[#1b1b21] p-1 sm:order-2 sm:w-auto">
              {(
                [
                  { id: "downloader", label: "Video Downloader" },
                  { id: "editor", label: "Audio Editor" },
                  { id: "converter", label: "Converter" },
                ] as const
              ).map((item) => {
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActivePage(item.id)}
                    className={`hollow-pressable min-h-9 flex-1 rounded-[10px] px-2.5 text-xs font-medium sm:flex-none sm:px-3.5 ${
                      isActive
                        ? "bg-[#24242c] text-[#f4f4f6]"
                        : "text-[#9898a6] hover:text-[#f4f4f6]"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <InstallExtension />
          </nav>
        </header>

        {/* Centered Workspace on Every Screen */}
        <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col items-center justify-center py-8">
          {/* Page 1: Video Downloader */}
          {activePage === "downloader" && (
            <div className="flex w-full flex-col items-center gap-5">
              <div className="flex flex-col items-center gap-1.5 text-center">
                <h1 className="text-xl font-semibold tracking-tight text-[#f4f4f6] sm:text-2xl">
                  YouTube, Instagram &amp; Pinterest
                </h1>
                <p className="text-xs text-[#9898a6] sm:text-sm">
                  Download videos, audio tracks, and original images.
                </p>
              </div>

              <div className="relative w-full max-w-2xl">
                <form
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runProbe(url);
                  }}
                  className="hollow-input-press w-full rounded-[20px] bg-[#131317] p-2"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div
                      className={`relative flex flex-1 items-center rounded-[12px] pl-3.5 transition-colors duration-150 ${
                        urlError ? "bg-[#2a161b]" : "bg-[#1b1b21]"
                      }`}
                    >
                      <LinkSimple
                        size={16}
                        weight="regular"
                        className={`shrink-0 ${
                          urlError ? "text-[#f87171]" : "text-[#9898a6]"
                        }`}
                      />
                      <input
                        ref={inputRef}
                        type="url"
                        inputMode="url"
                        value={url}
                        aria-invalid={Boolean(urlError)}
                        onChange={(e) => {
                          const next = e.target.value;
                          setUrl(next);
                          if (!next.trim() || detectPlatform(next)) {
                            setUrlError(null);
                          }
                        }}
                        onBlur={() => {
                          if (url.trim() && !detectPlatform(url)) {
                            const msg =
                              "Enter a valid YouTube, Instagram, or Pinterest URL.";
                            setUrlError(msg);
                            showErrorToast("Invalid URL", msg);
                          }
                        }}
                        placeholder="Paste a URL"
                        aria-label="Media URL"
                        className="min-h-12 w-full bg-transparent px-3 text-base text-[#f4f4f6] placeholder:text-[#6b6b78] focus:outline-none"
                      />
                      {url && (
                        <button
                          type="button"
                          onClick={() => {
                            setUrl("");
                            setUrlError(null);
                            setResult(null);
                            inputRef.current?.focus();
                          }}
                          aria-label="Clear URL"
                          className="hollow-pressable mr-1 flex min-h-10 min-w-10 items-center justify-center rounded-[10px] text-[#9898a6] hover:text-[#f4f4f6]"
                        >
                          <X size={16} weight="bold" />
                        </button>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={isProbing}
                      className="hollow-pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-[#f4f4f6] px-5 text-sm font-medium text-[#0a0a0c] disabled:opacity-60 sm:w-auto"
                    >
                      {isProbing ? (
                        <>
                          <SpinnerGap size={16} className="animate-spin" />
                          <span>Inspecting</span>
                        </>
                      ) : (
                        <span>Download</span>
                      )}
                    </button>
                  </div>
                </form>

                {/* Centered Brand Tooltip Below URL Bar */}
                <AnimatePresence mode="wait">
                  {detectedPlatform && detectedPlatform !== hiddenTooltip ? (
                    <motion.div
                      key={detectedPlatform}
                      role="status"
                      initial={{ opacity: 0, scale: 0.95, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -4 }}
                      transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                      className="pointer-events-none absolute top-full left-1/2 z-20 mt-3 -translate-x-1/2"
                    >
                      <div
                        className={`relative rounded-[10px] px-3 py-1.5 text-xs font-medium ${PLATFORM_META[detectedPlatform].bgClass}`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px] ${PLATFORM_META[detectedPlatform].bgClass}`}
                        />
                        <span className="relative">
                          {PLATFORM_META[detectedPlatform].label}
                        </span>
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>

              <AnimatePresence mode="wait">
                {result && (
                  <motion.section
                    key={result.source_url}
                    initial={{ opacity: 0, scale: 0.96, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{ type: "spring", duration: 0.4, bounce: 0.15 }}
                    className="w-full max-w-[1200px] overflow-hidden rounded-[24px] bg-[#131317] p-4 sm:p-5"
                  >
                    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[380px_1fr]">
                      {/* Left Column: Preview, Title & Creator */}
                      <div className="flex flex-col gap-4 rounded-[16px] bg-[#1b1b21] p-4">
                        <div className="relative aspect-video w-full overflow-hidden rounded-[12px] bg-[#24242c]">
                          {result.thumbnail ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={result.thumbnail}
                              alt={result.title}
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                          {result.duration_seconds ? (
                            <span className="tabular-nums absolute right-2 bottom-2 rounded-[6px] bg-[#0a0a0c]/85 px-1.5 py-0.5 text-[11px] font-medium text-[#f4f4f6]">
                              {formatDuration(result.duration_seconds)}
                            </span>
                          ) : null}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="rounded-[8px] bg-[#24242c] px-2.5 py-1 text-[11px] font-medium text-[#f4f4f6]">
                              {PLATFORM_META[result.platform].label}
                            </span>
                            {result.is_carousel && (
                              <span className="tabular-nums rounded-[8px] bg-[#24242c] px-2.5 py-1 text-[11px] text-[#9898a6]">
                                {result.items.length} slides
                              </span>
                            )}
                          </div>
                          <h2 className="mt-2.5 line-clamp-2 text-base font-medium leading-snug text-[#f4f4f6]">
                            {result.title}
                          </h2>
                          <p className="mt-1 truncate text-xs text-[#9898a6]">
                            {result.author || "Unknown creator"}
                          </p>
                        </div>
                      </div>

                      {/* Right Column: Fixed-Height Tabs & Formats */}
                      <div className="flex min-w-0 flex-col">
                        <div className="flex items-center gap-1.5 rounded-[14px] bg-[#1b1b21] p-1.5">
                          {(
                            [
                              { id: "video", label: "Video", count: videoFormats.length },
                              { id: "audio", label: "Audio", count: audioOptions.length },
                              { id: "images", label: "Images", count: result.items.length },
                            ] as const
                          ).map((tab) => {
                            const isActive = activeTab === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`hollow-pressable inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-[10px] px-3 text-xs font-medium ${
                                  isActive
                                    ? "bg-[#24242c] text-[#f4f4f6]"
                                    : "text-[#9898a6] hover:text-[#f4f4f6]"
                                }`}
                              >
                                <span>{tab.label}</span>
                                <span className="tabular-nums rounded-[6px] bg-[#131317] px-1.5 py-0.5 text-[11px] text-[#9898a6]">
                                  {tab.count}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="mt-4 h-[360px] overflow-y-auto overscroll-contain pr-1">
                          {activeTab === "video" && (
                            <FormatList
                              formats={videoFormats}
                              emptyText="No MP4 video formats found."
                              onSelect={(f) =>
                                void triggerBackendDownload(
                                  {
                                    url: result.source_url,
                                    mode: "video",
                                    height: f.height ?? 1080,
                                  },
                                  `${tierLabel(f.tier)} MP4`
                                )
                              }
                            />
                          )}

                          {activeTab === "audio" && (
                            <>
                              {audioOptions.length === 0 ? (
                                <p className="rounded-[16px] bg-[#1b1b21] py-8 text-center text-xs text-[#9898a6]">
                                  No audio tracks found.
                                </p>
                              ) : (
                                <div className="flex flex-col gap-2">
                                  {audioOptions.map((opt) => (
                                    <div
                                      key={opt.id}
                                      className="flex items-center justify-between gap-3 rounded-[14px] bg-[#1b1b21] p-3"
                                    >
                                      <div className="flex min-w-0 items-center gap-3">
                                        <span className="rounded-[8px] bg-[#24242c] px-2.5 py-1.5 text-xs font-medium text-[#f4f4f6]">
                                          {opt.label}
                                        </span>
                                        <p className="truncate text-xs text-[#9898a6]">
                                          {opt.detail}
                                        </p>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          void triggerBackendDownload(
                                            {
                                              url: result.source_url,
                                              mode: "audio",
                                              audio_format: opt.id,
                                            },
                                            opt.label
                                          )
                                        }
                                        className="hollow-pressable hollow-surface-hover inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[10px] bg-[#24242c] px-3.5 text-xs font-medium text-[#f4f4f6]"
                                      >
                                        <DownloadSimple size={14} weight="bold" />
                                        <span>Download</span>
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </>
                          )}

                          {activeTab === "images" && (
                            <>
                              {result.items.length === 0 ? (
                                <p className="rounded-[16px] bg-[#1b1b21] py-8 text-center text-xs text-[#9898a6]">
                                  No image assets found.
                                </p>
                              ) : (
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  {result.items.map((item) => {
                                    const resolutionLabel =
                                      item.width && item.height
                                        ? `${item.width} × ${item.height}`
                                        : "Full size";
                                    const extLabel = item.ext
                                      ? item.ext.toUpperCase()
                                      : item.kind.toUpperCase();
                                    return (
                                      <div
                                        key={item.index}
                                        className="overflow-hidden rounded-[16px] bg-[#1b1b21] p-2.5"
                                      >
                                        {item.kind === "image" ? (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img
                                            src={item.url}
                                            alt={`${resolutionLabel} ${extLabel}`}
                                            className="h-auto w-full rounded-[10px] bg-[#24242c] object-contain"
                                          />
                                        ) : (
                                          <div className="flex aspect-video w-full items-center justify-center rounded-[10px] bg-[#24242c] text-xs text-[#9898a6]">
                                            Video
                                          </div>
                                        )}
                                        <div className="mt-2.5 flex items-center justify-between gap-2 px-1">
                                          <span className="tabular-nums text-xs font-medium text-[#9898a6]">
                                            {resolutionLabel} · {extLabel}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              triggerDirectDownload(
                                                item.url,
                                                `${resolutionLabel} ${extLabel}`
                                              )
                                            }
                                            aria-label={`Download ${resolutionLabel} ${extLabel}`}
                                            className="hollow-pressable hollow-surface-hover inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-[#24242c] px-3 text-xs font-medium text-[#f4f4f6]"
                                          >
                                            <DownloadSimple size={14} weight="bold" />
                                            <span>Download</span>
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </motion.section>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Page 2: Audio Editor (Audio Speed without Pitch Shift) */}
          {activePage === "editor" && (
            <div className="flex w-full flex-col items-center gap-5">
              <div className="flex flex-col items-center gap-1.5 text-center">
                <h1 className="text-xl font-semibold tracking-tight text-[#f4f4f6] sm:text-2xl">
                  Audio Editor
                </h1>
                <p className="text-xs text-[#9898a6] sm:text-sm">
                  Change audio speed without altering pitch.
                </p>
              </div>

              <div className="flex w-full max-w-2xl flex-col gap-3 rounded-[24px] bg-[#131317] p-4 sm:p-5">
                <label className="hollow-pressable hollow-card-hover flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[16px] bg-[#1b1b21] px-4 py-8 text-center">
                  <UploadSimple size={20} className="text-[#f4f4f6]" />
                  <span className="text-xs font-medium text-[#f4f4f6]">
                    {editorFile ? editorFile.name : "Select audio file"}
                  </span>
                  <span className="tabular-nums text-[11px] text-[#9898a6]">
                    {editorFile ? formatBytes(editorFile.size) : "WAV, MP3, AAC, FLAC, M4A"}
                  </span>
                  <input
                    type="file"
                    accept="audio/*"
                    className="sr-only"
                    onChange={(e) => setEditorFile(e.target.files?.[0] || null)}
                  />
                </label>

                <div className="flex flex-col gap-3 rounded-[16px] bg-[#1b1b21] p-4">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-[#f4f4f6]">
                      <Gauge size={16} />
                      <span>Playback speed</span>
                    </span>
                    <span className="tabular-nums rounded-[8px] bg-[#24242c] px-2.5 py-1 text-xs font-medium text-[#f4f4f6]">
                      {speed.toFixed(2)}x
                    </span>
                  </div>

                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                    aria-label="Audio speed multiplier"
                    className="w-full accent-[#f4f4f6]"
                  />

                  <div className="flex flex-wrap gap-1.5">
                    {SPEED_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSpeed(preset)}
                        className={`hollow-pressable tabular-nums min-h-9 flex-1 rounded-[10px] px-2.5 text-xs font-medium ${
                          speed === preset
                            ? "bg-[#f4f4f6] text-[#0a0a0c]"
                            : "bg-[#24242c] text-[#9898a6] hover:text-[#f4f4f6]"
                        }`}
                      >
                        {preset}x
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!editorFile) {
                      showErrorToast("No file selected", "Select an audio file first.");
                      return;
                    }
                    toast.info(
                      `FFmpeg pitch-locked ${speed.toFixed(2)}x processing will be wired in Step 5.`
                    );
                  }}
                  className="hollow-pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[14px] bg-[#f4f4f6] px-5 text-sm font-medium text-[#0a0a0c]"
                >
                  <DownloadSimple size={16} weight="bold" />
                  <span>Render at {speed.toFixed(2)}x</span>
                </button>
              </div>
            </div>
          )}

          {/* Page 3: Converter (Video & Image) */}
          {activePage === "converter" && (
            <div className="flex w-full flex-col items-center gap-5">
              <div className="flex flex-col items-center gap-1.5 text-center">
                <h1 className="text-xl font-semibold tracking-tight text-[#f4f4f6] sm:text-2xl">
                  Video &amp; Image Converter
                </h1>
                <p className="text-xs text-[#9898a6] sm:text-sm">
                  Convert files to MP4, ProRes, WAV, PNG, JPG, or TIFF.
                </p>
              </div>

              <div className="flex w-full max-w-2xl flex-col gap-3 rounded-[24px] bg-[#131317] p-4 sm:p-5">
                <div className="flex items-center gap-1.5 rounded-[14px] bg-[#1b1b21] p-1.5">
                  {(
                    [
                      { id: "video", label: "Video" },
                      { id: "image", label: "Image" },
                    ] as const
                  ).map((mode) => {
                    const isActive = convertMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => handleModeSwitch(mode.id)}
                        className={`hollow-pressable min-h-10 flex-1 rounded-[10px] text-xs font-medium ${
                          isActive
                            ? "bg-[#24242c] text-[#f4f4f6]"
                            : "text-[#9898a6] hover:text-[#f4f4f6]"
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>

                <label className="hollow-pressable hollow-card-hover flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[16px] bg-[#1b1b21] px-4 py-8 text-center">
                  <UploadSimple size={20} className="text-[#f4f4f6]" />
                  <span className="text-xs font-medium text-[#f4f4f6]">
                    {convertFile
                      ? convertFile.name
                      : convertMode === "video"
                      ? "Select video file"
                      : "Select image file"}
                  </span>
                  <span className="tabular-nums text-[11px] text-[#9898a6]">
                    {convertFile
                      ? formatBytes(convertFile.size)
                      : convertMode === "video"
                      ? "MP4, WebM, MKV, MOV"
                      : "WebP, AVIF, PNG, JPG"}
                  </span>
                  <input
                    type="file"
                    accept={convertMode === "video" ? "video/*" : "image/*"}
                    className="sr-only"
                    onChange={(e) => setConvertFile(e.target.files?.[0] || null)}
                  />
                </label>

                <div className="flex flex-wrap gap-1.5 rounded-[16px] bg-[#1b1b21] p-2">
                  {(convertMode === "video"
                    ? VIDEO_OUTPUT_FORMATS
                    : IMAGE_OUTPUT_FORMATS
                  ).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setTargetFormat(fmt)}
                      className={`hollow-pressable min-h-10 flex-1 rounded-[10px] px-3 text-xs font-medium ${
                        targetFormat === fmt
                          ? "bg-[#24242c] text-[#f4f4f6]"
                          : "text-[#9898a6] hover:text-[#f4f4f6]"
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!convertFile) {
                      showErrorToast("No file selected", "Select a file to convert.");
                      return;
                    }
                    toast.info(
                      `Conversion to ${targetFormat} will be wired in Step 5.`
                    );
                  }}
                  className="hollow-pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[14px] bg-[#f4f4f6] px-5 text-sm font-medium text-[#0a0a0c]"
                >
                  <ArrowsLeftRight size={16} weight="bold" />
                  <span>Convert to {targetFormat}</span>
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    </MotionConfig>
  );
}

function FormatList({
  formats,
  emptyText,
  onSelect,
}: {
  formats: Array<MediaFormat & { tier: number }>;
  emptyText: string;
  onSelect: (format: MediaFormat & { tier: number }) => void;
}) {
  if (formats.length === 0) {
    return (
      <p className="rounded-[16px] bg-[#1b1b21] py-8 text-center text-xs text-[#9898a6]">
        {emptyText}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {formats.map((f) => {
        const converts = needsConverting(f);
        // The stated size is the source's; a converted file comes out larger.
        const sizeMb =
          !converts && f.filesize && f.filesize > 0
            ? `${(f.filesize / (1024 * 1024)).toFixed(1)} MB`
            : null;
        return (
          <div
            key={`${f.format_id}-${f.ext}`}
            className="flex items-center justify-between gap-3 rounded-[14px] bg-[#1b1b21] p-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="tabular-nums rounded-[8px] bg-[#24242c] px-2.5 py-1.5 text-xs font-medium text-[#f4f4f6]">
                {tierLabel(f.tier)}
              </span>
              <div className="min-w-0">
                <p className="tabular-nums truncate text-xs font-medium text-[#f4f4f6]">
                  {f.resolution || "MP4"}
                  {sizeMb ? ` · ${sizeMb}` : ""}
                </p>
                <p className="tabular-nums text-[11px] text-[#9898a6]">
                  MP4 · Video + Audio{f.fps ? ` · ${f.fps} fps` : ""}
                  {converts ? " · Converts, slower" : ""}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSelect(f)}
              className="hollow-pressable hollow-surface-hover inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[10px] bg-[#24242c] px-3.5 text-xs font-medium text-[#f4f4f6]"
            >
              <DownloadSimple size={14} weight="bold" />
              <span>Download</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
