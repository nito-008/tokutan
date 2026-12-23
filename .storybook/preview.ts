import type { Preview } from "storybook-solidjs-vite";
import "../src/app.css";

document.documentElement.lang = "ja";

export default {
  parameters: { layout: "fullscreen" },
} satisfies Preview;
