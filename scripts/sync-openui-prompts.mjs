import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
// Browser components colocate stylesheet imports; ignore CSS modules when extracting OpenUI specs in Node.
require.extensions[".css"] = () => {};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { createJiti } = require("jiti");
const { generateSystemPrompt } = require("@openuidev/lang-core");

const jiti = createJiti(path.join(root, "package.json"), {
  jsx: true,
  alias: { "@": path.join(root, "src") },
});
const { formaLibrary, formaPromptOptions } = jiti("./src/openui/library.ts");
const spec = formaLibrary.toSpec();

const cloudPrompt = generateSystemPrompt({
  cloud: true,
  library: spec,
  promptOptions: formaPromptOptions,
});
const directPrompt = generateSystemPrompt({
  library: spec,
  promptOptions: formaPromptOptions,
});

const outDir = path.join(root, "engine-rs", "prompts");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "cloud-prompt.txt"), cloudPrompt, "utf8");
fs.writeFileSync(path.join(outDir, "direct-prompt.txt"), directPrompt, "utf8");
console.log(
  `Synced OpenUI prompts -> engine-rs/prompts/ (cloud=${cloudPrompt.length}B, direct=${directPrompt.length}B)`,
);
