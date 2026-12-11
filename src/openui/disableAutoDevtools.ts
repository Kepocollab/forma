// Forma ships its own OpenUI Lang inspector (`</>`) in TopBar; suppress the dev-only
// floating @openuidev/devtools bubble so it never obscures mobile controls or inspector UI.
(globalThis as Record<symbol, unknown>)[Symbol.for("openui.devtools.autoMount")] = true;
