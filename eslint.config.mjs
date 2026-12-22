import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Baileys adalah library eksternal bertipe longgar (any) — permukaan
    // interaksinya dikecualikan dari no-explicit-any secara eksplisit.
    files: ["lib/whatsapp/baileys-service.ts", "lib/bridge.ts", "lib/media-detect.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // Backlog migrasi pola lama (setState sinkron di effect, fungsi impure
    // saat render) — diturunkan ke warning agar terlihat di CI, bukan error,
    // sampai komponennya dimigrasi satu per satu.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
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
