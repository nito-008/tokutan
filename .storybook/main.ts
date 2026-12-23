import type { StorybookConfig } from "storybook-solidjs-vite";

export default {
  framework: {
    name: "storybook-solidjs-vite",
    // アプリ用の SolidStart と Nitro をプレビューに読み込まない。
    options: { builder: { viteConfigPath: ".storybook/vite.config.ts" } },
  },
  stories: ["../src/**/*.stories.tsx"],
} satisfies StorybookConfig;
