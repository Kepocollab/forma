<p align="center">
  <a href="https://forma-tau-ten.vercel.app/">
    <img src="assets/trait-thumbnail.png" alt="TRAIT — Circle anything on your screen or ask a question to turn it into a live OpenUI micro-app" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://forma-tau-ten.vercel.app/"><img src="https://img.shields.io/badge/Live_Demo-forma--tau--ten.vercel.app-C4532D?style=for-the-badge&labelColor=12110F" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Powered_by-OpenUI-EDE6DA?style=for-the-badge&labelColor=12110F" alt="Powered by OpenUI" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-EDE6DA?style=for-the-badge&labelColor=12110F" alt="MIT License" /></a>
</p>

<p align="center">
  <strong>Circle anything on your screen or ask a question — turn it into a live, interactive micro-app.</strong><br />
  Instead of asking an AI to rewrite its answer every time a variable changes, manipulate the answer itself.
</p>

## Try it in 30 seconds

1. Open the [live web app](https://forma-tau-ten.vercel.app/).
2. Pick a starter prompt or type a comparison, calculator, or planning request.
3. Click `</>` to inspect the reactive OpenUI interface and keep any tool in **Saved**.

## See it in action

![Trace screen content into a live OpenUI micro-app](assets/trait-trace-openui.jpg)
*Circle any region on screen to turn live data into an interactive OpenUI micro-app.*

![Linked workspace micro-apps side by side](assets/trait-monid-trio.jpg)
*Link multiple live workspace tools side by side and adjust variables in real time.*

## Core capabilities

- **Ask** — Turn a plain question into an interactive tool such as a decision matrix, bill split, budget planner, timer, checklist, or notebook.
- **Trace** (`Cmd+Shift+L` / `Ctrl+Shift+L`) — Draw a loop around screen content to capture selected data into a usable interface, or cross two regions into a single comparison tool.
- **Link & Keep** — Connect windows for shared context, attach files, and reopen any creation from **Saved** without starting over.

## Quick start

**Web** (Node.js 22+)

```sh
npm ci && npm start
```

**Desktop** (Node.js 22+ & Rust/Cargo with Tauri prerequisites)

```sh
npm run desktop:dev
```

<details>
<summary><strong>Architecture &amp; OpenUI runtime</strong></summary>

TRAIT streams OpenUI Lang through `@openuidev/react-lang` and `@openuidev/lang-core`, rendering registered components backed by reactive `$state` so interactions update immediately in place.

- [`src/openui/library.ts`](src/openui/library.ts) — Component registry and OpenUI schemas.
- [`src/engine/`](src/engine/) — Streaming transport, local routes, and reactive updates.
- [`src/desktop/lasso/`](src/desktop/lasso/) — Trace geometry, region selection, and OpenUI generation.
- [`src-tauri/`](src-tauri/) — Native macOS/Windows desktop shell and capture overlay.
- [`engine-rs/`](engine-rs/) &amp; [`api/`](api/) — Local Rust engine and hosted Vercel API routes.

</details>

<details>
<summary><strong>Tests &amp; verification</strong></summary>

```sh
npm run typecheck
npm test
npm run build
npm run guard
```

</details>

<details>
<summary><strong>Privacy, data &amp; integrations</strong></summary>

- Local tools and saved creations run and stay on your device with no account required.
- Live AI requests use your configured provider (see [`.env.example`](.env.example)); optional integrations such as Monid and read-only GitHub inspection can be enabled per workspace.

</details>

<details>
<summary><strong>Easter eggs &amp; credits</strong></summary>

TRAIT includes three playful companion easter eggs inspired by internet memes (full details in [`CREDITS.md`](CREDITS.md)):

- **Swarm It** — short voice clip homage to **xQc** ([`trait-swarm-xqc.mp3`](src/assets/audio/trait-swarm-xqc.mp3), 2.9 s).
- **Tung Tung Tung Sahur** — viral internet meme homage (visual animation, no bundled audio).
- **Mogged / Mewing** — "Bye bye" internet meme &amp; short phonk audio clip homage ([`trait-mog-bye-bye.mp3`](src/assets/audio/trait-mog-bye-bye.mp3), 4.9 s).

These short, non-commercial clips are included purely as playful homage/easter eggs. All rights remain with their respective creators and rights holders, and any clip will be removed immediately upon request via a GitHub issue.

</details>
