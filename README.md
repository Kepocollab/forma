# Forma

[Open Forma](https://forma-tau-ten.vercel.app/)

Can I finish by six? Which quote still fits my deadline? How much is left this month?

Forma turns questions, files and manual entries into editable workspaces. Change a duration, tick a task or add an offer. The result updates as you work. Come back in the same browser to see the latest numbers on your home screen.

## Try the launch date in both directions

Open the app in a fresh browser profile, in **On this device** mode. The launch example is an editable OpenUI project, not a saved workspace.

1. Select **Film**, then press **+**. The film takes seven days. The launch stays on **May 25**: the parallel work still has one day to spare.
2. Select **Prototype**, then press **+** twice. Testing now starts on May 24 instead of May 22. Launch moves to **May 27**.
3. Select the underlined **May 27**. Forma previews ways to get back to **May 25**. Change the task in the dropdown to compare the trade-offs. Use **Cancel** or Escape to leave the schedule untouched.
4. Choose **Open project** to keep your version in this browser. You can rename the project, edit its dependencies and see the same dates in the other views.

Drag a tower vertically or use its arrow keys instead of the buttons. The date control looks for changes to **one unstarted task**, never moves work already underway or done, and rechecks the dependencies. It cannot tell whether your team can actually cut the work. **Apply** only if the new estimate makes sense.

## Can we still ship on May 25?

Try this in **On this device** mode with an empty home field and no attachments. The built-in example uses a fictional French brief with fixed dates in May 2027. No typing, file or API key needed.

1. Choose **+ → Try with a sample brief** (*Essayer avec un brief*), then **Créer le planning**. The first plan has eight days of testing and a **May 25** release.
2. Open **⋯ → Simulate a message** (*Simuler un message*). QA needs two more days. Select **Voir l’impact**: the preview moves to **May 27**, two days late. The original plan hasn’t changed.
3. Choose **Viser le 25 mai**. The two days of launch preparation now overlap testing. Only accept that assumption if the team can work in parallel.
4. Choose **Appliquer**, then **Annuler la mise à jour**. Watch testing go from ten days back to eight.

**Try to break the plan:** before step 4, drag the release flag to **May 24**. That is still a test day, so Forma explains the constraint and disables Apply. Move it back to May 25. With the flag focused, the left and right arrow keys work too.

### Can I finish by six?

For a different tool, return home with **Forma**. Paste this question into the empty field and press Enter:

> Je dois poster ma démo à 18 h. Il est 15 h. Montage 90 min, sous-titres 30 min, export 25 min, publication 10 min. Je suis en réunion de 16 h à 16 h 30. Est-ce que ça passe ?

You have 150 minutes available and 155 minutes of work. The projected finish is **18:05**. Change editing from 90 to 85 minutes and the finish moves to **18:00**. Export the schedule to a calendar file, or go back to **Forma** to see it on your home screen.

## Start with your own work

| Open | First action | What you can revisit |
| --- | --- | --- |
| My day | Add a task, an appointment and a deadline. | Time left, conflicts, checked tasks for that date and an editable schedule. |
| My spending | Enter an expense or import a statement with dates and amounts. | Monthly totals, budget, category corrections and potential duplicate entries. |
| My project | Set a start date and add tasks with durations and dependencies. | A finish date and six views of the same tasks, from a timeline to a calendar. |
| My quotes | Enter two offers or paste their messages. | Delivered cost, deadline, alternatives and a reply you can edit and copy. |

Select the space title to switch or rename. Under **⋯** you can add a note, create a second version, compare, export or inspect the OpenUI program. The bottom control accepts changes to the current space. Switching spaces keeps an in-progress request running while the tab stays open. Use **New space** to start something else. Sample scenarios live under **Explore examples**.

### Compare three offers

Drop [print-quotes.csv](examples/print-quotes.csv) onto the home input, or choose **+ → Add a file**. This synthetic file contains three quotes for printing posters. On GitHub, use **Download raw file** to save the CSV.

1. Leave the input empty and choose **Comparer les devis**. With no deadline, **Nova** costs the least: €230 delivered in six days.
2. Change **Réception** from **Sans limite** to **Sous** and set it to **4** days. **Orbe** wins at €231. Select its total to see the €216 print cost and €15 delivery charge.
3. Select **Gagner un jour**. **Atlas** can deliver in three days for €245, an extra €14. Choose **Annuler** to return to Orbe, or **Garder ce délai** to keep three days.

To try a supplier update, return to the four-day limit. Use **Ajouter un message** and paste *Orbe vient de confirmer cinq jours de délai au lieu de quatre.* Preview the change: Atlas now wins even at four days.

## Where the data goes

- The hosted app starts **On this device**. The four tools work without a key. The local parser supports specific inputs and asks for clarification on unsupported requests.
- **With AI** is optional. Free-form prompts go to the selected provider. You can review excerpts before a source-assisted request. The live proxy can process the prompt, selected text and any personal provider key used for that request. Availability depends on provider configuration.
- Personal spaces are saved in this browser profile. Clearing site data, private browsing and storage limits can make them unavailable. Unsubmitted form drafts are scoped to the current tab. Attached documents have separate retention controls. Check the save indicator before closing.
- Use **⋯ → Export or back up → Back up this space** for a private `.forma` file. It holds values, working notes and supported drafts in plain text. Original attachments are excluded. Protect the file as you would the original data. **Settings → Open .forma or .openui file** restores a separate copy.
- Check a summary before sharing it. A summary can contain your figures and text. Public share links and raw program exports are disabled for personal spaces.

## Run locally

Use Node.js 24.x with npm. Cargo is optional for the browser tools. From a fresh checkout:

```sh
npm ci
npm start
```

Open the URL Vite prints, normally [the local app](http://127.0.0.1:5178/). With Cargo installed, the launcher also starts the Rust streaming service on loopback port 4319. The local service can store non-private example workspaces on disk. Without it, the in-browser tools remain available.

For a local rehearsal without starting Cargo, build once and preview the compiled app:

```sh
npm run build
npm run preview -- --strictPort
```

Open [the preview](http://127.0.0.1:4178/) in a fresh browser profile so personal workspaces stay out of the demo. If port 4178 is busy, add `--port 4179` to the preview command and use the new URL. Stop with Ctrl+C. Preview is for local checks, not hosting.

For a Vercel deployment, import the repository with the Vite build preset. `vercel.json` routes navigation and the live proxy. Optional server-side credentials include `THESYS_API_KEY` for OpenUI Gateway or `OPENAI_API_KEY` for an OpenAI-compatible provider. Keep credentials out of client builds and version control.

## Try it on a real desktop

Forma Desktop is a Tauri v2 app for macOS and Windows. It opens the same Forma workspace as the browser (home, top bar, **Essayer ici** for the simulated PC). Clicking **Tester en réel** inside the app switches to a transparent overlay on your real desktop (OS detected automatically: Mac or Windows) where Trait, the OpenUI tools and the sandbox windows (Terminal, Explorer, Chrome) run over your actual desktop; **Masquer** returns to the Forma window. It needs Node.js 22+ and Rust stable.

```sh
npm ci
npm run desktop:dev
```

`desktop:dev` builds the `forma-engine` sidecar, copies it to `src-tauri/binaries/` for the host target triple, then starts Tauri. To build local installers, run `npm run desktop:build`; outputs land under `src-tauri/target/release/bundle/` (`.dmg` and `.app` on macOS, `.msi` and NSIS `.exe` on Windows).

The app opens a normal Forma window first; the transparent overlay is created only when you click **Tester en réel** (or a launch request arrives on the bridge). The overlay stays click-through everywhere except the interactive controls (Trait, dock, chat, tools, windows and menus), which publish their rectangles to the Rust shell.

On macOS, clicking **Tester en réel** captures the real Forma window and burns that image away with the twin flames to reveal your desktop; **Masquer** crossfades smoothly back to the app. Trait can link to **any real app window** behind the overlay (TextEdit, Finder, Terminal, Chrome, Electron…): once « Lâcher pour relier » appears, releasing anywhere links that window. The Rust shell lists on-screen app windows with CoreGraphics and reads their visible text blocks through the Accessibility API when Forma is granted access in *System Settings → Privacy & Security → Accessibility* (without it, linking still works and the request is told honestly that content isn't readable). A warm liquid rim wraps the linked real window, and repère pins/card and dock track its OS frame; Forma's simulated windows stay available in the dock and in **Essayer ici**.

When Forma Desktop is running, the web app’s **Tester en réel** (*Test on PC*) button finds it through the local bridge on `127.0.0.1:4323` and asks it to reveal the real-desktop overlay (`overlay.html`); inside the native app the same button enters that overlay directly. The app also starts the engine sidecar on `127.0.0.1:4319`, the same loopback port as local development. `.github/workflows/desktop.yml` builds the macOS and Windows installers on GitHub Actions for manual runs and `v*` tags, and attaches them to the release on a tag push.

## How it works

The same `@openuidev/react-lang` renderer runs local and streamed OpenUI programs. `src/openui/library.ts` declares the components. `@openuidev/lang-core` validates programs. The streaming engine applies edits with `mergeStatements`. You can inspect the program under **⋯ → Inspect OpenUI**.

- `src/day`, `src/ledger` and `src/plan` handle scheduling, money and dependencies.
- `src/context` handles source previews, quote calculations, consent and proposed changes.
- `src/engine` and `src/hooks` handle streams, per-space state, storage and recovery.
- `engine-rs` serves local streams. `api/live.ts` handles stateless hosted requests.

## Verify

```sh
npm run typecheck
npm test
npm run build
npm run hygiene
cargo test --manifest-path engine-rs/Cargo.toml -j 1
```

Browser checks use the production build, Python 3, Playwright and Chrome. The full streaming check also needs Cargo. Use synthetic data for verification.

```sh
python3 scripts/verify-launch.py
python3 scripts/verify-utility.py
python3 scripts/verify-context-impact.py
python3 scripts/verify-live.py
```

For a short rehearsal of the day and quote paths, run `python3 scripts/verify-utility.py studio calendar offres deadline follow`. The full suite also checks failed saves, multi-tab updates, backups and local-mode network isolation. Browser tests establish whether these tasks work, not whether people return.

Native desktop checks use the built app and free ports 4323/4319:

```sh
# Headless overlay UI gate (serve dist/ on 127.0.0.1:4179 first)
python3 scripts/verify-native.py http://127.0.0.1:4179
# Real release binary: host/CSRF/click-through/cleanup gate
python3 scripts/verify-native-host.py
# Real desktop proof with real OS mouse/keyboard on the overlay (macOS)
python3 scripts/verify-native-live.py
```

Set `FORMA_LIVE_SHOTS=<dir>` to keep the live proof report, raw telemetry and snapshots; add `FORMA_LIVE_SNAPSHOTS=1` to capture the transparent overlay itself (the app snapshots its own webview, so Screen Recording permission is not needed). In snapshot mode frame timings stay recorded as informational; the default clean run gates them strictly. The live harness sets `FORMA_NO_FOCUS=1` so the app does not take over the current Space or focus while measuring; its real-window step opens a temporary TextEdit note, links Trait to it with real mouse events, then closes it and restores the previous app.
