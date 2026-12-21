import { formatSize } from "@/lib/files";
import { sameItem } from "@/lib/ids";
import type { AudioFormat, Media } from "@/lib/types";
import { loadMedia, loadQualities, saveAll, saveAudio, saveImage, saveSlide, saveVideo } from "./actions";
import { currentSlide, type Target } from "./detect";

const ICONS = {
  video: '<rect x="3" y="6" width="12" height="12" rx="2.5"/><path d="m15 11 6-3.5v9L15 13"/>',
  audio: '<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 18 5-5 4 4 3-3 5 4"/>',
  slides: '<rect x="3" y="3" width="13" height="13" rx="2.5"/><path d="M20 8v10a2 2 0 0 1-2 2H8"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M4 20h16"/>',
  caret: '<path d="m5 9 7 7 7-7" stroke-width="2.5"/>',
  busy: '<path d="M12 3a9 9 0 1 0 9 9"/>',
  done: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
};
type Icon = keyof typeof ICONS;

const AUDIO: [AudioFormat, string, string][] = [
  ["mp3", "MP3", "320 kbps"],
  ["wav", "WAV", "24-bit, 48 kHz"],
  ["mp4", "AAC", "MP4, 256 kbps"],
];

type Section = "video" | "audio" | "image" | "slides";
interface Row {
  label: string;
  detail?: string;
  run: () => Promise<string | void>;
}
interface MainButton {
  key: string;
  icon: Icon;
  label: string;
  run: () => Promise<string | void>;
  sections: Section[];
}

function icon(name: Icon): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  if (name === "busy") svg.classList.add("spin");
  // Parsed as SVG, not innerHTML: these sites enforce Trusted Types.
  const parsed = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${ICONS[name]}</svg>`,
    "image/svg+xml",
  );
  svg.append(...parsed.documentElement.childNodes);
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { class?: string; text?: string; [attr: string]: string | undefined } = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined) continue;
    if (name === "text") node.textContent = value;
    else node.setAttribute(name, value);
  }
  return node;
}

export class Bar {
  readonly root = el("div", { class: "bar", role: "group", "aria-label": "Hollow downloads", hidden: "" });
  target: Target | null = null;

  private readonly row = el("div", { class: "row" });
  private readonly status = el("div", { class: "status", role: "status" });
  private media: Media | null = null;
  private menu: HTMLElement | null = null;
  private menuTrigger: HTMLElement | null = null;
  private readonly progress = new Map<string, "busy" | "done">();
  private statusTimer = 0;
  private position = "";

  constructor() {
    this.root.append(this.row, this.status);
    this.root.addEventListener("keydown", (e) => this.onKey(e));
  }

  get menuOpen(): boolean {
    return this.menu !== null;
  }

  get busy(): boolean {
    return this.status.textContent !== "" || [...this.progress.values()].includes("busy");
  }

  setTarget(next: Target | null): void {
    const previous = this.target;
    this.target = next;
    if (!next) {
      if (previous) {
        this.closeMenu();
        this.root.hidden = true;
      }
      return;
    }
    if (previous && sameItem(previous.item, next.item)) {
      // Hover previews swap in a bigger, cropped video. Moving to it would pull
      // the bar out from under the pointer, so stay on the original picture.
      // Instagram has none, but its carousels slide the original away.
      if (!next.opened && next.item.platform !== "instagram" && previous.element.isConnected && previous.element.getBoundingClientRect().width > 0) {
        this.target = previous;
      }
      this.place();
      return;
    }
    this.closeMenu();
    this.media = null;
    this.progress.clear();
    this.say("");
    this.root.hidden = false;
    this.render();
    this.place();
    // One lookup per opened item. Feed items wait for a click.
    if (next.opened && next.item.platform !== "youtube") void this.resolve().catch(() => {});
  }

  /** Follow the media as the page scrolls or resizes. */
  place(): void {
    if (!this.target) return;
    const { element, opened } = this.target;
    const r = element.getBoundingClientRect();
    const compact = !opened && r.width < 300;
    if (compact !== this.root.classList.contains("compact")) {
      this.root.classList.toggle("compact", compact);
      this.render();
    }

    const gap = 8;
    let x: number;
    let y: number;
    if (opened) {
      // Beside Shorts and Reels, whose players keep controls in the corners.
      // Pinterest's layout varies per pin, so stay in one place: inside.
      const roomLeft = this.target.item.platform !== "pinterest" && r.left - 132 - gap > 80;
      this.root.classList.toggle("vertical", roomLeft);
      const width = this.row.offsetWidth;
      x = roomLeft ? r.left - width - gap : r.right - width - gap;
      y = Math.max(r.top, 64) + (roomLeft ? 0 : gap);
    } else {
      x = r.left + gap;
      y = Math.min(r.bottom, innerHeight) - this.row.offsetHeight - gap;
    }
    x = Math.round(Math.min(Math.max(x, gap), innerWidth - this.row.offsetWidth - gap));
    y = Math.round(Math.min(Math.max(y, gap), innerHeight - this.row.offsetHeight - gap));

    const position = `translate(${x}px, ${y}px)`;
    if (position !== this.position) {
      this.position = position;
      this.root.style.transform = position;
    }
  }

  closeMenu(): void {
    this.menu?.remove();
    this.menuTrigger?.setAttribute("aria-expanded", "false");
    this.menu = null;
    this.menuTrigger = null;
  }

  private async resolve(): Promise<Media> {
    const target = this.target;
    if (!target) throw new Error("Nothing to download.");
    const media = await loadMedia(target.item);
    if (this.target && sameItem(this.target.item, target.item) && this.media !== media) {
      this.media = media;
      this.render();
      this.place();
    }
    return media;
  }

  private buttons(): MainButton[] {
    const { item } = this.target!;
    const slides = this.media?.slides;

    if (!slides && item.hint === "unknown") {
      return [
        {
          key: "download",
          icon: "download",
          label: "Download",
          sections: [],
          run: async () => {
            await this.resolve();
          },
        },
      ];
    }
    if (slides && slides.length > 1) {
      return [
        {
          key: "slide",
          icon: "image",
          label: "This slide",
          sections: [],
          run: async () => {
            const slide = currentSlide(this.target!, this.media!);
            // Better to ask than to save the wrong one.
            if (slide === null) throw new Error(`Can't tell which slide this is. Pick it with the arrow next to "All ${slides.length}".`);
            return saveSlide(item, slide);
          },
        },
        { key: "all", icon: "slides", label: `All ${slides.length}`, sections: ["slides"], run: () => saveAll(item) },
      ];
    }

    const hasVideo = !slides || slides[0].videos.length > 0;
    const hasImage = !slides || item.platform === "youtube" || slides[0].image !== null;
    const isGif = slides?.[0].image?.ext === "gif";
    const list: MainButton[] = [];
    if (hasVideo) {
      list.push({ key: "video", icon: "video", label: "Video", sections: ["video"], run: () => saveVideo(item) });
      list.push({ key: "audio", icon: "audio", label: "Audio", sections: ["audio"], run: () => saveAudio(item) });
    }
    if (hasImage) {
      list.push({ key: "image", icon: "image", label: isGif ? "GIF" : "Image", sections: [], run: () => saveImage(item) });
    }
    return list;
  }

  private render(): void {
    if (!this.target) return;
    const compact = this.root.classList.contains("compact");
    const focused = (this.root.getRootNode() as ShadowRoot).activeElement?.getAttribute("data-key");
    this.closeMenu();

    const list = this.buttons();
    const nodes = list.map((b) => {
      const main = el("button", {
        type: "button",
        class: "main",
        "data-key": b.key,
        "aria-label": b.key === "download" ? "Show download options" : `Download ${b.label.toLowerCase()}`,
        title: compact ? b.label : undefined,
      });
      this.paint(main, b, compact);
      main.addEventListener("click", () => void this.run(b.key, b.run));
      if (compact || !b.sections.length) return main;

      const group = el("div", { class: "group" });
      group.append(main, this.caret(b.key === "all" ? "Choose a slide" : `${b.label} options`, `${b.key}-more`, b.sections));
      return group;
    });

    const sections = list.flatMap((b) => b.sections);
    if (compact && sections.length) nodes.push(this.caret("More options", "more", sections));
    this.row.replaceChildren(...nodes);
    if (focused) this.row.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }

  private paint(main: HTMLElement, b: MainButton, compact: boolean): void {
    const state = this.progress.get(b.key);
    main.replaceChildren(icon(state ?? b.icon));
    if (!compact) main.append(el("span", { text: b.label }));
    if (state === "busy") main.setAttribute("aria-disabled", "true");
  }

  private caret(label: string, key: string, sections: Section[]): HTMLButtonElement {
    const button = el("button", {
      type: "button",
      class: "caret",
      "data-key": key,
      "aria-label": label,
      "aria-haspopup": "menu",
      "aria-expanded": "false",
    });
    button.append(icon("caret"));
    button.addEventListener("click", () => {
      const wasOpen = this.menuTrigger === button;
      this.closeMenu();
      if (!wasOpen) this.openMenu(button, sections);
    });
    return button;
  }

  private async run(key: string, action: () => Promise<string | void>): Promise<void> {
    if (this.progress.get(key) === "busy") return;
    const item = this.target?.item ?? null;
    const isCurrent = () => sameItem(this.target?.item ?? null, item);
    const set = (state?: "busy" | "done") => {
      if (!isCurrent()) return;
      if (state) this.progress.set(key, state);
      else this.progress.delete(key);
      this.render();
    };

    this.say("");
    set("busy");
    try {
      const note = await action();
      if (key === "download") return set();
      set("done");
      if (note && isCurrent()) this.say(note, false);
      setTimeout(() => this.progress.get(key) === "done" && set(), 1500);
    } catch (err) {
      set();
      if (isCurrent()) this.say(err instanceof Error ? err.message : "That didn't work. Try again.");
    }
  }

  private say(message: string, isError = true): void {
    clearTimeout(this.statusTimer);
    this.status.textContent = message;
    this.status.classList.toggle("error", isError);
    if (message) this.statusTimer = window.setTimeout(() => this.say(""), 6000);
  }

  private rows(section: Section): Row[] {
    const { item } = this.target!;
    const slides = this.media?.slides ?? [];
    if (section === "audio") {
      return AUDIO.map(([format, label, detail]) => ({ label, detail, run: () => saveAudio(item, format) }));
    }
    if (section === "video") {
      return (slides[0]?.videos ?? []).map((file) => ({
        label: file.label,
        detail: file.converts ? "Converts, slower" : formatSize(file.size),
        run: () => saveVideo(item, file),
      }));
    }
    return slides.map((slide, i) => ({
      label: `Slide ${i + 1}`,
      detail: slide.videos.length ? "Video" : (slide.image?.ext.toUpperCase() ?? ""),
      run: () => saveSlide(item, i),
    }));
  }

  private openMenu(trigger: HTMLElement, sections: Section[]): void {
    const menu = el("div", { class: "menu", role: "menu", "aria-label": trigger.getAttribute("aria-label")! });
    const r = trigger.getBoundingClientRect();
    menu.classList.toggle("up", innerHeight - r.bottom < 310 && r.top > innerHeight - r.bottom);
    menu.classList.toggle("end", this.root.getBoundingClientRect().left + 224 > innerWidth);
    this.menu = menu;
    this.menuTrigger = trigger;
    trigger.setAttribute("aria-expanded", "true");

    let loading = sections.includes("video");
    const fill = (error?: string) => {
      menu.replaceChildren();
      for (const section of sections) {
        if (sections.length > 1) {
          menu.append(el("div", { class: "heading", role: "presentation", text: section[0].toUpperCase() + section.slice(1) }));
        }
        // Hold the list back until complete, so rows don't shift under the pointer.
        const rows = section === "video" && loading ? [] : this.rows(section);
        if (!rows.length) {
          menu.append(el("div", { class: "heading", role: "presentation", text: error ?? "Loading qualities…" }));
        }
        for (const row of rows) {
          const button = el("button", {
            type: "button",
            role: "menuitem",
            tabindex: "-1",
            "aria-label": [row.label, row.detail].filter(Boolean).join(", "),
          });
          button.append(el("span", { text: row.label }), el("span", { class: "detail", text: row.detail }));
          const key = section === "slides" ? "all" : section;
          button.addEventListener("click", () => {
            this.closeMenu();
            this.row.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();
            void this.run(key, row.run);
          });
          menu.append(button);
        }
      }
    };

    fill();
    this.root.append(menu);
    menu.querySelector("button")?.focus();

    if (loading) {
      const { item } = this.target!;
      loadQualities(item).then(
        (media) => {
          loading = false;
          if (!sameItem(this.target?.item ?? null, item)) return;
          this.media = media;
          if (this.menu === menu) {
            fill();
            menu.querySelector("button")?.focus();
          }
        },
        (err: Error) => this.menu === menu && fill(err.message),
      );
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.menu) return;
    if (e.key === "Escape" || e.key === "Tab") {
      const trigger = this.menuTrigger;
      if (e.key === "Escape") e.preventDefault();
      this.closeMenu();
      trigger?.focus();
      return;
    }
    const items = [...this.menu.querySelectorAll("button")];
    const at = items.indexOf((this.root.getRootNode() as ShadowRoot).activeElement as HTMLButtonElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (next === undefined || !items.length) return;
    e.preventDefault();
    items[(next + items.length) % items.length].focus();
  }
}
