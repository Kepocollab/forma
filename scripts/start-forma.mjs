#!/usr/bin/env node
/**
 * Forma — one-command local launcher.
 *
 *   node scripts/start-forma.mjs
 *
 * Starts the zero-crate Rust SSE engine (when cargo exists) and Vite together,
 * or falls straight back to Instant OpenUI mode with zero setup. SIGINT/SIGTERM
 * always reap both children so no orphan processes are left behind.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const RUST_PORT = Number(process.env.FORMA_RUST_PORT ?? 4319);
const RUST_URL = `http://127.0.0.1:${RUST_PORT}`;
const HEALTH_URL = `${RUST_URL}/api/health`;
const NPX = process.platform === "win32" ? "npx.cmd" : "npx";

const children = new Set();
let shuttingDown = false;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasCargo() {
  const result = spawnSync("cargo", ["--version"], { stdio: "ignore" });
  return !result.error && result.status === 0;
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(350);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function waitForHealth(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(700) });
      if (response.ok) return true;
    } catch {
      // Engine is still compiling/booting — keep waiting.
    }
    await delay(250);
  }
  return false;
}

function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    child.kill("SIGTERM");
  } catch {
    // Already gone.
  }
}

function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[forma] ${reason} — stopping ${children.size} child process(es)…`);
  for (const child of children) stopChild(child);

  const deadline = Date.now() + 1500;
  const reaper = setInterval(() => {
    const alive = [...children].filter(
      (child) => child.exitCode === null && child.signalCode === null,
    );
    if (alive.length === 0 || Date.now() > deadline) {
      for (const child of alive) {
        try {
          child.kill("SIGKILL");
        } catch {
          // Already gone.
        }
      }
      clearInterval(reaper);
      process.exit(0);
    }
  }, 100);

  if (children.size === 0) {
    clearInterval(reaper);
    process.exit(0);
  }
}

function track(child, name) {
  children.add(child);
  child.once("exit", (code, signal) => {
    children.delete(child);
    if (shuttingDown) return;
    const detail = signal ?? `code ${code ?? 0}`;
    console.log(`[forma] ${name} exited (${detail}) — shutting down.`);
    shutdown(`${name} exit`);
  });
  child.once("error", (error) => {
    children.delete(child);
    if (shuttingDown) return;
    console.error(`[forma] could not start ${name}: ${error.message}`);
    shutdown(`${name} error`);
  });
}

async function main() {
  const manifest = path.join(ROOT, "engine-rs", "Cargo.toml");
  const engineAlreadyUp = await isPortOpen(RUST_PORT);

  if (engineAlreadyUp) {
    console.log(`[forma] Rust engine already listening on ${RUST_URL} — reusing it.`);
  } else if (hasCargo() && existsSync(manifest)) {
    console.log(`[forma] cargo found — starting Rust SSE engine on ${RUST_URL}`);
    track(
      spawn("cargo", ["run", "--manifest-path", manifest], {
        cwd: ROOT,
        stdio: "inherit",
        env: { ...process.env, FORMA_RUST_PORT: String(RUST_PORT) },
      }),
      "rust engine",
    );
    const healthy = await waitForHealth(8000);
    if (!healthy) {
      console.warn(
        "[forma] Rust engine did not report healthy in 8s — continuing in Instant OpenUI mode.",
      );
    }
  } else {
    console.log("[forma] cargo not installed — Instant OpenUI mode, zero setup required.");
  }

  console.log("[forma] starting web app on http://127.0.0.1:5178");
  track(
    spawn(NPX, ["vite", "--host", "127.0.0.1"], {
      cwd: ROOT,
      stdio: "inherit",
      env: { ...process.env, FORMA_RUST_URL: RUST_URL },
    }),
    "vite",
  );
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

main().catch((error) => {
  console.error("[forma] launcher failed:", error);
  shutdown("launcher error");
});
