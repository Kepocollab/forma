# TRAIT

**Circle something. Turn it into an interactive tool.**

![TRAIT — circle something, turn it into an interactive tool](assets/trait-thumbnail.png)

TRAIT turns everyday questions, files and selected screen content into micro-apps you can manipulate, adjust and keep. Instead of asking an AI to rewrite its answer every time a variable changes, change the answer itself.

[**Try TRAIT in your browser**](https://forma-tau-ten.vercel.app/) · [Try it on a real desktop (TRAIT Desktop)](#try-it-on-a-real-desktop-trait-desktop)

Built for [Burn The Chat](https://www.burnthechat.com/) · Application track · Powered by OpenUI.

## A quick walkthrough for judges

1. Open the [web app](https://forma-tau-ten.vercel.app/). No account is required for the local examples.
2. Ask: `Compare a $40 train taking 3 hours with a $25 bus taking 5 hours.` Try the generated controls and see how changing your priorities changes the outcome. Or choose the built-in dinner split and edit a participant or price.
3. Click `</>` on a micro-app to inspect its OpenUI program and reactive state.
4. Save the tool, return to Home, and reopen it from **Saved** to see your changes again.

Live AI generation uses the configured provider and is subject to its quotas. If a live request is unavailable, the app may offer **Open locally** for supported tools. This is a local fallback, not proof of live AI generation.

## Three ways to work

| Feature | What it does |
| --- | --- |
| **Ask** | Turn a question into an interactive object, such as a bill split, decision matrix, timer, checklist or notebook. |
| **Trace (Tracé)** | Draw a loop around screen content to turn selected data into a usable interface. The source also supports crossing two selected regions into one tool. |
| **Link & keep** | Link windows for context, attach a file, and revisit saved creations instead of starting from scratch. |

### Trace on a desktop

In the desktop workspace, use **Trace** or press **Cmd + Shift + L** on macOS (**Ctrl + Shift + L** on Windows/Linux), circle the relevant content and follow the capture UI. For a useful test, select two fictional offers, then adjust the resulting comparison.

The browser provides a **simulated desktop**. Capturing content from actual OS windows requires the native application and relevant system permissions. Web tests do not establish native capture correctness; available release builds may differ from the current source on `main`.

## How OpenUI is used

OpenUI is the interface runtime, not a decorative chat widget. TRAIT streams OpenUI Lang through `@openuidev/react-lang` and `@openuidev/lang-core`, renders registered components and uses reactive `$state` to update values without asking the model for another answer for every interaction.

- [Component library](src/openui/library.ts): supported schemas and components.
- [Streaming and generation](src/engine/): live transport, local routes and updates.
- [Trace](src/desktop/lasso/): gesture geometry, region selection, privacy checks and OpenUI generation.
- [Native desktop](src-tauri/): macOS/Windows integration and overlay.
- [Rust engine](engine-rs/) and [Vercel API](api/): local and hosted live routes.

### Your data and integrations

Interactive local tools can run without an API key. Live requests may send the selected prompt, context or approved capture to a configured AI provider. Only use content you intend to share. Saved creations are stored locally; integrations may require authorization or credentials. Git/GitHub inspection is read-only. Optional provider configuration is documented in [`.env.example`](.env.example); never commit API keys.

Monid integration is available for supported live signals, subject to configuration.

## Run from source

Node.js 22+ and npm are required. Rust/Cargo is optional for browser-only development and required for the native application and local live engine.

```sh
npm ci
npm start
```

Open the URL printed by the launcher (normally `http://127.0.0.1:5178/`). With Cargo installed, the launcher also starts the local engine on port `4319`.

### Try it on a real desktop (TRAIT Desktop)

For the native app, install the platform-specific Tauri build prerequisites and build from source:

```sh
npm run desktop:dev
npm run desktop:build
```

Packaged TRAIT installers for macOS and Windows are pending; build from source using the commands above in the meantime.

## Verification

```sh
npm run typecheck
npm test
npm run build
npm run guard
cargo test --manifest-path engine-rs/Cargo.toml -j 1
```

The repository includes [English prompt QA](scripts/qa_en_40.py), [Trace QA](scripts/qa_lasso_20.py), [native host checks](scripts/verify-native-host.py) and [macOS live checks](scripts/verify-native-live.py). The prompt and Trace suites have distinct offline and live modes. A case definition or passing offline test is not a guarantee of live AI or native behavior.

The current build can be evaluated directly with the commands above.

*The repository and Vercel URL retain the original `forma` name for link continuity; the product is now TRAIT.*
