import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: { OPENAI_API_KEY: "", APP_MODE: "demo", DEMO_AUDIO_DIR: ".data/test-audio" },
  },
});
