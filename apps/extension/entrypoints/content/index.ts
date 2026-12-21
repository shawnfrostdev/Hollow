import { sameItem } from "@/lib/ids";
import { Bar } from "./bar";
import { findHovered, findOpened } from "./detect";
import css from "./style.css?inline";

const PINTEREST_DOMAINS = [
  "com", "co.uk", "ca", "de", "fr", "es", "it", "at", "ch", "ie", "pt", "se", "dk", "nz", "jp", "ph",
  "co.kr", "com.au", "com.mx", "cl", "ru",
];

export default defineContentScript({
  matches: [
    "*://*.youtube.com/*",
    "*://*.instagram.com/*",
    ...PINTEREST_DOMAINS.map((tld) => `*://*.pinterest.${tld}/*`),
  ],
  runAt: "document_idle",

  main(ctx) {
    const host = document.createElement("hollow-bar");
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = css;
    const openedBar = new Bar();
    const hoverBar = new Bar();
    shadow.append(style, openedBar.root, hoverBar.root);
    document.documentElement.append(host);
    ctx.onInvalidated(() => host.remove());

    // Keep the page from reacting to anything done on the bar.
    for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "dblclick", "keydown", "keyup", "keypress", "wheel", "touchstart", "touchend"]) {
      host.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }

    let pointer: { x: number; y: number } | null = null;
    let overBar = false;
    let hideTimer = 0;
    let queued = false;

    const updateHover = () => {
      queued = false;
      if (overBar || hoverBar.menuOpen) return;
      const found = pointer && findHovered(pointer.x, pointer.y);
      const next = found && !sameItem(found.item, openedBar.target?.item ?? null) ? found : null;
      if (next) {
        clearTimeout(hideTimer);
        hideTimer = 0;
        hoverBar.setTarget(next);
      } else if (hoverBar.target && !hideTimer) {
        // Leave time to reach the bar, or to read an error.
        hideTimer = window.setTimeout(() => {
          hideTimer = 0;
          if (!overBar && !hoverBar.menuOpen) hoverBar.setTarget(null);
        }, hoverBar.busy ? 2500 : 150);
      }
    };
    const queueHover = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(updateHover);
    };

    ctx.addEventListener(document, "pointermove", (e) => {
      overBar = e.composedPath().includes(host);
      pointer = { x: e.clientX, y: e.clientY };
      queueHover();
    }, { capture: true, passive: true });
    ctx.addEventListener(document, "scroll", queueHover, { capture: true, passive: true });
    ctx.addEventListener(document.documentElement, "pointerleave", () => {
      pointer = null;
      overBar = false;
      queueHover();
    });
    ctx.addEventListener(document, "pointerdown", (e) => {
      if (e.composedPath().includes(host)) return;
      openedBar.closeMenu();
      hoverBar.closeMenu();
    }, { capture: true });

    // These sites swap pages without reloading, so look again regularly.
    const updateOpened = () => {
      if (document.hidden) return;
      if (hoverBar.target && !hoverBar.target.element.isConnected && !overBar) queueHover();
      const next = findOpened();
      openedBar.setTarget(next);
      if (next && sameItem(next.item, hoverBar.target?.item ?? null)) hoverBar.setTarget(null);
    };
    ctx.setInterval(updateOpened, 400);
    updateOpened();

    const follow = () => {
      openedBar.place();
      hoverBar.place();
      ctx.requestAnimationFrame(follow);
    };
    follow();
  },
});
