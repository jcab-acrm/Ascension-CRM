// Rebuild public/portal/auth.js after changing the @netlify/identity version:
//   npm install && npm run build:auth
import { build } from "esbuild";
await build({
  entryPoints: [new URL("./auth-entry.js", import.meta.url).pathname],
  bundle: true, format: "esm", platform: "browser", target: "es2020", minify: true,
  outfile: new URL("../public/portal/auth.js", import.meta.url).pathname,
  banner: { js: "/* @netlify/identity 2.0.1, bundled for the Ascension CRM client portal */" },
});
console.log("wrote public/portal/auth.js");
