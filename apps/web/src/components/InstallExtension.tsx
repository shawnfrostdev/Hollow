"use client";

import { useRef, useState } from "react";
import { Check, Copy, DownloadSimple, X } from "@phosphor-icons/react";

/** Built by `npm run package` in apps/extension. */
const ZIP_PATH = "/hollow-extension.zip";
const EXTENSIONS_URL = "chrome://extensions";

/** Downloads the extension and shows how to load it: Chrome only installs from its store. */
export function InstallExtension() {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [copyLabel, setCopyLabel] = useState<"Copy" | "Copied" | "Couldn't copy">("Copy");

  // Shown on the button: toasts would sit behind the open dialog.
  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(EXTENSIONS_URL);
      setCopyLabel("Copied");
    } catch {
      setCopyLabel("Couldn't copy");
    }
    window.setTimeout(() => setCopyLabel("Copy"), 2000);
  };

  return (
    <>
      <a
        href={ZIP_PATH}
        download
        onClick={() => dialogRef.current?.showModal()}
        className="hollow-pressable order-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[12px] bg-[#f4f4f6] px-3.5 text-xs font-medium text-[#0a0a0c] sm:order-3 sm:px-4"
      >
        <DownloadSimple size={14} weight="bold" />
        <span>Install Extension</span>
      </a>

      <dialog
        ref={dialogRef}
        aria-labelledby="install-title"
        // The page clears its form on Escape and reads pasted links; not from here.
        onKeyDown={(e) => e.stopPropagation()}
        onPaste={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        className="hollow-dialog m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-[24px] bg-[#131317] text-[#f4f4f6]"
      >
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1.5 pt-1.5">
              <h2 id="install-title" className="text-lg font-semibold tracking-tight">
                Finish installing in Chrome
              </h2>
              <p className="text-sm text-[#9898a6]">
                Your download has started. Next, load it into Chrome.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialogRef.current?.close()}
              className="hollow-pressable flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-[#24242c]"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <ol className="flex list-decimal flex-col gap-3 rounded-[16px] bg-[#1b1b21] py-4 pr-4 pl-9 text-sm leading-relaxed marker:text-[#9898a6]">
            <li>
              Unzip <strong className="font-medium">hollow-extension.zip</strong> and
              keep the folder. Chrome runs the extension from it.
            </li>
            <li>
              Open a new tab and go to{" "}
              <span className="inline-flex items-center gap-2">
                <code className="text-[13px]">{EXTENSIONS_URL}</code>
                <button
                  type="button"
                  onClick={copyAddress}
                  className="hollow-pressable inline-flex min-h-8 items-center gap-1.5 rounded-[8px] bg-[#24242c] px-2.5 text-xs font-medium"
                >
                  {copyLabel === "Copied" ? (
                    <Check size={13} weight="bold" />
                  ) : (
                    <Copy size={13} weight="bold" />
                  )}
                  <span aria-live="polite">{copyLabel}</span>
                </button>
              </span>
            </li>
            <li>
              Turn on <strong className="font-medium">Developer mode</strong>, top right.
            </li>
            <li>
              Click <strong className="font-medium">Load unpacked</strong> and choose the{" "}
              <strong className="font-medium">hollow-extension</strong> folder.
            </li>
          </ol>

          <p className="text-xs leading-relaxed text-[#9898a6]">
            Then reload any open YouTube, Instagram or Pinterest tabs. Nothing in your
            downloads?{" "}
            <a href={ZIP_PATH} download className="text-[#f4f4f6] underline underline-offset-2">
              Download again
            </a>
          </p>
        </div>
      </dialog>
    </>
  );
}
