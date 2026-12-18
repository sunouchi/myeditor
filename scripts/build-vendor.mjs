// 部品（CodeMirror 6）を 1 つのファイルにまとめて、app/vendor/ に置く。
// 部品の版を上げたときだけ動かす: npm run vendor
import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outFile = join(root, "app/vendor/codemirror.js");

const entry = `
export * from "@codemirror/state";
export * from "@codemirror/view";
export * from "@codemirror/commands";
export * from "@codemirror/search";
`;

const packages = ["@codemirror/state", "@codemirror/view", "@codemirror/commands", "@codemirror/search"];
const versions = [];
for (const name of packages) {
  const pkg = JSON.parse(await readFile(join(root, "node_modules", name, "package.json"), "utf8"));
  versions.push(`${name} ${pkg.version}`);
}

await mkdir(dirname(outFile), { recursive: true });
const result = await build({
  stdin: { contents: entry, resolveDir: root, sourcefile: "vendor-entry.js" },
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  write: false,
  legalComments: "none",
});

const banner =
  "// 生成物。手で直さない。作り直すときは npm run vendor\n" +
  "// 中身: " + versions.join(", ") + "（どれも MIT ライセンス。著作権は Marijn Haverbeke ほか）\n";
await writeFile(outFile, banner + result.outputFiles[0].text);
console.log("書き出した:", outFile, Math.round(result.outputFiles[0].text.length / 1024) + " KB");
