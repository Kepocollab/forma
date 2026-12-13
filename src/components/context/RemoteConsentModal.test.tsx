import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildRemoteConsentRequest } from "@/context/impact/privacyGate";
import { readCsvSource, createPastedTextSource } from "@/context/sources";
import type { ContextLang, RemoteConsentRequest } from "@/context/types";
import { RemoteConsentModal } from "./RemoteConsentModal";

function preview(lang: ContextLang, intent: RemoteConsentRequest["intent"]) {
  const table = readCsvSource({ title:"registre.csv", ownerWorkspaceId:"s", rawText:"ID,Value,secret\nA,5,NEVER", sizeBytes:32 });
  const text = createPastedTextSource({ ownerWorkspaceId:"s", rawText:"OLD-HIDDEN-NOTE" });
  const request = buildRemoteConsentRequest({ workspaceId:"s", actionLabel:"", prompt:"Inspect", destination:"Example",
    sources:[table.source,text.source], excerpts:[...table.excerpts,{...text.excerpts[0]!, label:"OLD-HIDDEN-NOTE", text:"Revised excerpt"}] });
  return renderToStaticMarkup(<RemoteConsentModal request={{ ...request,intent }} lang={lang}
    onRefuseLocal={() => undefined} onApproveSelection={() => undefined} />);
}

describe("the review says what will happen to the current workspace", () => {
  it("identifies a new workspace instead of promising an edit", () => {
    const html = preview("fr", "variant");
    expect(html).toContain("autre espace");
    expect(html).toContain("reste intact");
    expect(html).toContain("Envoyer et créer");
  });
  it("distinguishes a retry in place, no old label or French column count leaks into English", () => {
    const html = preview("en","retry");
    expect(html).toContain("Retry here");
    expect(html).not.toMatch(/Demande|sélectionnées|NEVER|OLD-HIDDEN-NOTE/);
    expect(html).toContain("Revised excerpt");
    expect(html).toContain("ID,Value\nA,5");
  });
  it("the first send has one label per section, even before toggling an excerpt", () => {
    const html = preview("fr","create");
    expect(html.match(/>Demande</g)).toHaveLength(1);
    expect(html).toContain("registre.csv");
    expect(html).not.toContain("OLD-HIDDEN-NOTE");
  });
});
