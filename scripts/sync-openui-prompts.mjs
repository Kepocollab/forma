import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
// Browser components colocate stylesheet imports; ignore CSS modules when extracting OpenUI specs in Node.
require.extensions[".css"] = () => {};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { createJiti } = require("jiti");

const jiti = createJiti(path.join(root, "package.json"), {
  jsx: true,
  alias: { "@": path.join(root, "src") },
});
// One shared builder pair: the synced files are always byte-identical to the app prompts.
const { buildCloudSystemPrompt, buildDirectSystemPrompt, formaSlimSpec } = jiti("./src/openui/systemPrompt.ts");
const cloudPrompt = buildCloudSystemPrompt();
const directPrompt = buildDirectSystemPrompt();

const outDir = path.join(root, "engine-rs", "prompts");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "cloud-prompt.txt"), cloudPrompt, "utf8");
fs.writeFileSync(path.join(outDir, "direct-prompt.txt"), directPrompt, "utf8");
console.log(
  `Synced OpenUI prompts -> engine-rs/prompts/ (cloud=${Buffer.byteLength(cloudPrompt)}B, direct=${Buffer.byteLength(directPrompt)}B, ${Object.keys(formaSlimSpec.components).length} components)`,
);
