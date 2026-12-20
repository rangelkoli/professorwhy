import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // The public demo runs signed out, so it must never reach the backend or the model.
  {
    files: ["src/app/(app)/demo/**", "src/components/live-board/demo-board.tsx"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "The demo is offline. Signed-in pages call the API." },
        { name: "WebSocket", message: "The demo is offline. Signed-in pages call the API." },
        { name: "EventSource", message: "The demo is offline. Signed-in pages call the API." },
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["**/live-session", "@/lib/voice-player", "@/lib/projects", "@/lib/knowledge"], message: "These call the API. The demo is offline." },
            { group: ["@clerk/*"], message: "The demo runs signed out." },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
