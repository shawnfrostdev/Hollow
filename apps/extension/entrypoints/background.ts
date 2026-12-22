import { API_BASE, normalizeProbe } from "@/lib/hollow";
import type { Media, Reply, Request } from "@/lib/types";

const MEDIA_HOSTS = ["cdninstagram.com", "fbcdn.net", "pinimg.com", "ytimg.com"];

async function callApi<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("The Hollow API isn't running. Start it, then try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(readableError(data?.detail));
  return data as T;
}

function readableError(detail: unknown): string {
  const text = typeof detail === "string" ? detail : "";
  if (/login|log in|cookies|401|rate-limit/i.test(text)) {
    return "This site wants a login for that file. See Settings in Hollow's README.";
  }
  return text.replace(/^(Extraction|Stream resolution) failed:\s*/, "").slice(0, 140) || "That didn't work. Try again.";
}

async function saveFile(url: string, filename?: string): Promise<void> {
  const id = await browser.downloads.download({ url, filename, conflictAction: "uniquify" });
  // Report success once data arrives, so a failed file isn't shown as done.
  for (let i = 0; i < 60; i++) {
    const [item] = await browser.downloads.search({ id });
    if (item?.state === "interrupted") throw new Error("The download failed. Try again.");
    if (!item || item.state === "complete" || item.bytesReceived > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function assertMediaHost(url: string): void {
  const { protocol, hostname } = new URL(url);
  const allowed = MEDIA_HOSTS.some((h) => hostname === h || hostname.endsWith(`.${h}`));
  if (protocol !== "https:" || !allowed) throw new Error("That file is from an unknown address.");
}

async function youtubeThumbnail(id: string, isShort: boolean): Promise<string> {
  // Largest first; not every video has the big ones.
  const names = [...(isShort ? ["oardefault"] : []), "maxresdefault", "sddefault", "hqdefault"];
  for (const name of names) {
    const url = `https://i.ytimg.com/vi/${id}/${name}.jpg`;
    if ((await fetch(url, { method: "HEAD" })).ok) return url;
  }
  throw new Error("This video has no thumbnail.");
}

async function handle(req: Request): Promise<Media | null> {
  switch (req.type) {
    case "probe":
      return normalizeProbe(await callApi("/api/probe", { url: req.url }));
    case "file":
      assertMediaHost(req.url);
      await saveFile(req.url, req.filename);
      return null;
    case "stream": {
      const { stream_url } = await callApi<{ stream_url: string }>("/api/resolve-stream", {
        url: req.url,
        mode: req.mode,
        height: req.height,
        audio_format: req.audioFormat,
      });
      // The API names this file itself.
      await saveFile(`${API_BASE}${stream_url}`);
      return null;
    }
    case "youtubeThumbnail":
      await saveFile(await youtubeThumbnail(req.id, req.isShort), req.filename);
      return null;
  }
}

// Requests being handled. A reload would cut them off.
let busy = 0;

/** The updater replaces this extension's files. Chrome needs a reload to use them. */
async function reloadIfUpdated(): Promise<void> {
  if (busy > 0) return;
  try {
    // Read from disk each time, unlike getManifest().
    const res = await fetch(browser.runtime.getURL("/manifest.json" as never), { cache: "no-store" });
    const { version } = (await res.json()) as { version?: string };
    if (version && version !== browser.runtime.getManifest().version && busy === 0) browser.runtime.reload();
  } catch {
    // The files are being replaced right now. The next check will do.
  }
}

export default defineBackground(() => {
  browser.runtime.onStartup.addListener(reloadIfUpdated);
  browser.runtime.onInstalled.addListener(() => browser.alarms.create("update", { periodInMinutes: 30 }));
  browser.alarms.onAlarm.addListener(reloadIfUpdated);

  browser.runtime.onMessage.addListener((req: Request, _sender, respond) => {
    busy++;
    handle(req).finally(() => busy--).then(
      (data) => respond({ ok: true, data } satisfies Reply),
      (err: unknown) =>
        respond({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies Reply),
    );
    return true;
  });
});
