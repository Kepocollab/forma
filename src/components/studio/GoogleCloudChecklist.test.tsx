import { readFileSync } from "node:fs";
import { describe, expect, it, beforeEach } from "vitest";
import { sanitizeExternalHttpUrl } from "@/engine/externalUrl";
import { buildOutilMenuItems } from "@/openui/components/outils/cadre/OutilContextMenu";
import {
  closeGoogleChecklist, getGoogleChecklistState, isGoogleChecklistOpen,
  openGoogleChecklist, resetGoogleChecklistStore,
} from "./googleChecklistStore";

describe("Google Cloud Console singleton & non-saveable checklist", () => {
  beforeEach(() => resetGoogleChecklistStore());

  it("opens once, refuses duplicate opens while open, and re-opens cleanly only after close", () => {
    expect(isGoogleChecklistOpen()).toBe(false);

    expect(openGoogleChecklist("https://forma.example.com/")).toBe(true);
    const first = getGoogleChecklistState();
    expect(first.open).toBe(true);
    expect(first.seq).toBe(1);
    expect(first.redirectUri).toBe("https://forma.example.com/");
    expect(first.focusPulse).toBe(0);

    // Second click while still open MUST NOT open a second instance or bump seq.
    expect(openGoogleChecklist("https://forma.example.com/")).toBe(false);
    const second = getGoogleChecklistState();
    expect(second.open).toBe(true);
    expect(second.seq).toBe(1);
    expect(second.focusPulse).toBe(1);

    // Close -> now a subsequent click can open a fresh checklist.
    closeGoogleChecklist();
    expect(isGoogleChecklistOpen()).toBe(false);

    expect(openGoogleChecklist("tauri://localhost/")).toBe(true);
    const third = getGoogleChecklistState();
    expect(third.open).toBe(true);
    expect(third.seq).toBe(2);
    // tauri:// is normalized to the Google-accepted local callback URI.
    expect(third.redirectUri).toBe("http://127.0.0.1:4319/api/google/auth/callback");
  });

  it("omits Save and OpenUI Lang from context menu when allowSave={false}", () => {
    const items = buildOutilMenuItems({
      scale: 1, hasSelection: true, canPaste: false, canInspectCode: false, canSave: false, canClose: true, lang: "fr",
    });
    expect(items.map((i) => i.id)).toEqual(["grow", "shrink", "copy", "paste", "close"]);
    expect(items.some((i) => i.id === "save")).toBe(false);

    const src = readFileSync(new URL("./GoogleCloudChecklist.tsx", import.meta.url), "utf8");
    expect(src).toContain("allowSave={false}");
    expect(src).not.toContain("OUTIL_SAVE_EVENT");
    expect(src).not.toContain("saveCreation");
  });

  it("validates external http(s) URLs strictly", () => {
    expect(sanitizeExternalHttpUrl("https://console.cloud.google.com/apis/credentials")).toBe("https://console.cloud.google.com/apis/credentials");
    expect(sanitizeExternalHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalHttpUrl("file:///etc/passwd")).toBeNull();
    expect(sanitizeExternalHttpUrl("")).toBeNull();
  });
});
