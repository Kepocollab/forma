#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const exeSuffix = process.platform === "win32" ? ".exe" : "";
const RUST_HINT = "Install the Rust stable toolchain (https://rustup.rs) and reopen your terminal.";

function readHostTriple() {
  let output;
  try {
    output = execFileSync("rustc", ["-vV"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`rustc was not found on PATH. ${RUST_HINT}`);
    }
    const detail = String(error?.stderr ?? error?.message ?? error).trim();
    throw new Error(`rustc -vV failed: ${detail}`);
  }
  const hostLine = output.split(/\r?\n/).find((line) => line.startsWith("host: "));
  const triple = hostLine?.slice("host: ".length).trim();
  if (!triple) {
    throw new Error("Unable to read the host target triple from `rustc -vV` (missing `host:` line).");
  }
  return triple;
}

function buildEngine() {
  const manifest = join(root, "engine-rs", "Cargo.toml");
  if (!existsSync(manifest)) {
    throw new Error(`Missing Rust engine manifest: ${manifest}`);
  }
  try {
    execFileSync("cargo", ["build", "--release", "--manifest-path", manifest], {
      stdio: "inherit",
      env: process.env,
    });
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`cargo was not found on PATH. ${RUST_HINT}`);
    }
    const code = error?.status ?? "unknown";
    throw new Error(`cargo build --release failed for engine-rs (exit code ${code}).`);
  }
}

function main() {
  const triple = readHostTriple();
  buildEngine();

  const binaryName = `forma-engine${exeSuffix}`;
  const source = join(root, "engine-rs", "target", "release", binaryName);
  if (!existsSync(source)) {
    throw new Error(`Missing built engine binary: ${source}. Expected cargo to produce ${binaryName} for ${triple}.`);
  }

  const outDir = join(root, "src-tauri", "binaries");
  mkdirSync(outDir, { recursive: true });
  const target = join(outDir, `forma-engine-${triple}${exeSuffix}`);
  try {
    copyFileSync(source, target);
  } catch (error) {
    throw new Error(`Could not copy the engine sidecar to ${target}: ${error?.message ?? error}`);
  }
  if (!existsSync(target)) {
    throw new Error(`Engine sidecar was not written: ${target}`);
  }
  console.log(`Sidecar ready: ${target}`);
}

try {
  main();
} catch (error) {
  console.error(`desktop-sidecar: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
