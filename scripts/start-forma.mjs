#!/usr/bin/env node
/**
 * TRAIT — one-command local launcher.
 *
 *   node scripts/start-forma.mjs
 *
 * Starts the zero-crate Rust SSE engine (when cargo exists) and Vite together,
 * or opens the page with explicit offline mode in Settings. SIGINT/SIGTERM
 * always reap both children so no orphan processes are left behind.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const RUST_PORT = Number(process.env.FORMA_RUST_PORT ?? 4319);
const WEB_PORT = Number(process.env.FORMA_WEB_PORT ?? 5178);
const RUST_URL = `http://127.0.0.1:${RUST_PORT}`;
const HEALTH_URL = `${RUST_URL}/api/health`;
const VITE_BIN = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");

/**
 * Prefer Node + Vite's own bin: no .cmd shim, no shell, no EINVAL on Windows
 * (Node 20.12+ refuses to spawn .cmd files without a shell).
 */
function viteCommand(args) {
  if (existsSync(VITE_BIN)) {
    const cliArgs = args[0] === "vite" ? args.slice(1) : args;
    return { command: process.execPath, args: [VITE_BIN, ...cliArgs], shell: false };
  }
  const win = process.platform === "win32";
  return { command: win ? "npx.cmd" : "npx", args, shell: win };
}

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

function signalChild(child, signal) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform !== "win32" && child.pid) {
      process.kill(-child.pid, signal);
    } else {
      child.kill(signal);
    }
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Already gone.
    }
  }
}

function stopChild(child) {
  signalChild(child, "SIGTERM");
}

function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[trait] ${reason} — stopping ${children.size} child process(es)…`);
  for (const child of children) stopChild(child);

  const deadline = Date.now() + 1500;
  const reaper = setInterval(() => {
    const alive = [...children].filter(
      (child) => child.exitCode === null && child.signalCode === null,
    );
    if (alive.length === 0 || Date.now() > deadline) {
      for (const child of alive) signalChild(child, "SIGKILL");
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
  const optional = name === "rust engine";
  child.once("exit", (code, signal) => {
    children.delete(child);
    if (shuttingDown) return;
    if (optional) {
      console.log("[trait] Rust engine stopped — reconnect the engine or choose Work offline in Settings.");
      return;
    }
    const detail = signal ?? `code ${code ?? 0}`;
    console.log(`[trait] ${name} exited (${detail}) — shutting down.`);
    shutdown(`${name} exit`);
  });
  child.once("error", (error) => {
    children.delete(child);
    if (shuttingDown) return;
    if (optional) {
      console.log("[trait] Rust engine stopped — reconnect the engine or choose Work offline in Settings.");
      return;
    }
    console.error(`[trait] could not start ${name}: ${error.message}`);
    shutdown(`${name} error`);
  });
}

async function main() {
  const manifest = path.join(ROOT, "engine-rs", "Cargo.toml");
  const engineAlreadyUp = await isPortOpen(RUST_PORT);

  if (engineAlreadyUp) {
    console.log(`[trait] Rust engine already listening on ${RUST_URL} — reusing it.`);
  } else if (hasCargo() && existsSync(manifest)) {
    console.log(`[trait] cargo found — starting Rust SSE engine on ${RUST_URL}`);
    track(
      spawn("cargo", ["run", "--manifest-path", manifest], {
        cwd: ROOT,
        stdio: ["ignore", "inherit", "inherit"],
        detached: process.platform !== "win32",
        env: { ...process.env, FORMA_RUST_PORT: String(RUST_PORT) },
      }),
      "rust engine",
    );
    const healthy = await waitForHealth(8000);
    if (!healthy) {
      console.warn(
        "[trait] Rust engine did not report healthy in 8s — the AI connection may still be starting.",
      );
    }
  } else {
    console.log("[trait] cargo not installed — connect an AI key or choose Work offline in Settings.");
  }

  console.log(`[trait] starting web app on http://127.0.0.1:${WEB_PORT}`);
  const viteArgs = ["vite", "--host", "127.0.0.1", "--port", String(WEB_PORT)];
  if (process.env.FORMA_WEB_PORT) viteArgs.push("--bypass-lock");
  const vite = viteCommand(viteArgs);
  track(
    spawn(vite.command, vite.args, {
      cwd: ROOT,
      stdio: ["ignore", "inherit", "inherit"],
      detached: process.platform !== "win32",
      shell: vite.shell,
      env: { ...process.env, FORMA_RUST_URL: RUST_URL },
    }),
    "vite",
  );
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

main().catch((error) => {
  console.error("[trait] launcher failed:", error);
  shutdown("launcher error");
});
