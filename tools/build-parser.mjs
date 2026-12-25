// Rebuilds web/worldstate-parser.js, the backup parser for DE's own world-state feed.
//
//   mkdir /tmp/pb && cd /tmp/pb && npm init -y
//   npm i warframe-worldstate-parser@<version> warframe-worldstate-data@<version> esbuild
//   node /path/to/orbiterpanel/tools/build-parser.mjs /path/to/orbiterpanel/web/worldstate-parser.js
//
// Run it from the folder holding node_modules. The data package loads its JSON with dynamic
// import(), which a bundler can't follow, so the plugin below swaps in static imports of the
// English files and drops the other languages; node:crypto is swapped for tools/crypto-shim.js. The page gets globalThis.OrbiterParse(text).
// Then update the versions in THIRD_PARTY_NOTICES.md and web/licenses.txt.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const esbuild = createRequire(path.resolve("package.json"))("esbuild"); // from the build folder, not this repo

const out = process.argv[2];
if (!out) throw new Error("usage: node build-parser.mjs <output file>");
const ver = name => JSON.parse(fs.readFileSync(path.resolve("node_modules", name, "package.json"), "utf8")).version;

const entry = `
import "reflect-metadata"; // must run before the parser's decorators
import WorldState from "warframe-worldstate-parser";
const logger = { debug(){}, info(){}, warn(){}, error(){}, silly(){}, log(){} };
const build = text => WorldState.build(text, { locale: "en", logger }).then(w => JSON.parse(JSON.stringify(w)));
async function parse(text) {
  try { return await build(text); }
  catch {
    // Some feeds carry a Tmp field the parser chokes on; replace it with an empty one and retry.
    const t = JSON.parse(text);
    t.Tmp = JSON.stringify({ pgr: { ts: String(t.Time || 0), en: "" } });
    return build(JSON.stringify(t));
  }
}
globalThis.OrbiterParse = parse;
`;

// The parser hashes ids with node:crypto; tools/crypto-shim.js gives the same md5/sha256 in the browser.
const cryptoShim = {
  name: "crypto-shim",
  setup(b) {
    b.onResolve({ filter: /^(node:)?crypto$/ }, () => ({ path: new URL("./crypto-shim.js", import.meta.url).pathname }));
  },
};

const englishOnly = {
  name: "english-only-data",
  setup(b) {
    b.onLoad({ filter: /warframe-worldstate-data[\\/]dist[\\/]exports-[^\\/]+\.mjs$/ }, args => {
      let src = fs.readFileSync(args.path, "utf8");
      const imports = [];
      src = src.replace(/await safeImport\("\.\/data\/([A-Za-z]+)\.json"\)/g, (_, f) => {
        imports.push(`import __${f} from "./data/${f}.json";`);
        return `__${f}`;
      });
      src = src.replace(/const locales = \[[^\]]*\];/, "const locales = [];");
      // With static imports nothing is awaited any more, so build the bundle synchronously (an IIFE can't await at top level).
      src = src.replace("const makeBundle = async () =>", "const makeBundle = () =>")
        .replace("for await (const locale of locales)", "for (const locale of locales)")
        .replace(/await safeImport\(/g, "safeImport(")
        .replace("await makeBundle()", "makeBundle()");
      if (!imports.length || !/const locales = \[\];/.test(src) || /\bawait\b/.test(src)) throw new Error("warframe-worldstate-data layout changed; update the plugin");
      return { contents: imports.join("\n") + "\n" + src, loader: "js", resolveDir: path.dirname(args.path) };
    });
  },
};

await esbuild.build({
  stdin: { contents: entry, resolveDir: process.cwd(), loader: "js" },
  bundle: true, minify: true, format: "iife", target: "es2020", platform: "browser",
  define: { "process.env": "{}" },
  banner: { js: `/* Bundled warframe-worldstate-parser ${ver("warframe-worldstate-parser")} + warframe-worldstate-data ${ver("warframe-worldstate-data")} (English), WFCD, MIT License. */` },
  plugins: [cryptoShim, englishOnly],
  outfile: out,
  metafile: true,
}).then(r => {
  const inputs = Object.keys(r.metafile.inputs).map(p => (p.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/) || [])[1]).filter(Boolean);
  console.log("packages:", [...new Set(inputs)].sort().join(", "));
  console.log("size:", fs.statSync(out).size);
});
