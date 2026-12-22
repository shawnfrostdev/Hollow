import { defineConfig } from "wxt";

export default defineConfig({
  // Not the default ".output": Finder and Chrome's folder picker hide dot folders.
  outDir: "dist",
  // The user's own Chrome loads the built folder; don't launch another browser.
  webExt: { disabled: true },
  manifest: {
    name: "Hollow",
    description: "Download video, audio and images from YouTube, Instagram and Pinterest.",
    permissions: ["downloads", "alarms"],
    host_permissions: ["http://127.0.0.1:8000/*", "https://i.ytimg.com/*"],
  },
});
