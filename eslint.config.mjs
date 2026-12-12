import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {files:["app/supplier/**/*.{ts,tsx}"],rules:{"no-restricted-imports":["error",{patterns:[{regex:"^(@/(?!lib/supplier-data/)|\\.\\.?/)",message:"Supplier pages may only import the user-session boundary in lib/supplier-data."}]}]}},
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored third-party OCR/PDF runtime copied in by scripts/vendor-ocr-assets.mjs.
    "public/vendor/**",
  ]),
]);

export default eslintConfig;
