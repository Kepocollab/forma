# Forma

[Open Forma](https://forma-tau-ten.vercel.app/)

Can I finish by six? Which quote still fits my deadline? How much is left this month?

Forma turns questions, files and manual entries into editable workspaces. Change a duration, tick a task or add an offer. The result updates as you work. Come back in the same browser to see the latest numbers on your home screen.

## Try it in a minute

Paste this into the home field in **On this device** mode. The example is in French. The app also has an English interface.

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

Save these sample rows as a CSV and drop it on the home screen.

```csv
Prestataire;Impression EUR;Livraison EUR;Délai jours
Nova;210;20;6
Atlas;245;0;3
Orbe;216;15;4
```

Ask *Je dois recevoir 300 affiches en 4 jours maximum. Qui est le moins cher, livraison comprise ?*

Orbe costs €231 in four days. Nova costs €230 and takes six days. Move the deadline to three days to see the €14 difference for Atlas. Try *Orbe vient de confirmer cinq jours de délai au lieu de quatre.* Preview the change, then apply or cancel it. A name alone is insufficient to rank an option.

## Where the data goes

- The hosted app starts **On this device**. The four tools work without a key. The local parser supports specific inputs and asks for clarification on unsupported requests.
- **With AI** is optional. Free-form prompts go to the selected provider. You can review excerpts before a source-assisted request. The live proxy can process the prompt, selected text and any personal provider key used for that request. Availability depends on provider configuration.
- Personal spaces are saved in this browser profile. Clearing site data, private browsing and storage limits can make them unavailable. Unsubmitted form drafts are scoped to the current tab. Attached documents have separate retention controls. Check the save indicator before closing.
- Use **⋯ → Export or back up → Back up this space** for a private `.forma` file. It holds values, working notes and supported drafts in plain text. Original attachments are excluded. Protect the file as you would the original data. **Settings → Open .forma or .openui file** restores a separate copy.
- Check a summary before sharing it. A summary can contain your figures and text. Public share links and raw program exports are disabled for personal spaces.

## Run locally

Use a Node.js release supported by the installed Vite version and npm. Cargo is optional for browser use.

```sh
npm ci
npm start
```

Open [the local app](http://127.0.0.1:5178/). With Cargo installed, the launcher also starts the Rust streaming service on loopback port 4319. The local service can store non-private example workspaces on disk. Without it, the in-browser tools remain available.

For a Vercel deployment, import the repository with the Vite build preset. `vercel.json` routes navigation and the live proxy. Optional server-side credentials include `THESYS_API_KEY` for OpenUI Gateway or `OPENAI_API_KEY` for an OpenAI-compatible provider. Keep credentials out of client builds and version control.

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
python3 scripts/verify-utility.py
python3 scripts/verify-context-impact.py
python3 scripts/verify-live.py
```

The utility suite exercises real controls, persistence, failed saves, multi-tab updates, backups and local-mode network isolation. It accepts case names, for example `python3 scripts/verify-utility.py studio offres manual-views`. Browser tests establish whether these tasks work. A separate study with returning users is necessary to measure retention.
