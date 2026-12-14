import { beforeEach, describe, expect, it } from "vitest";
import type { SavedWorkspace } from "../../engine/workspaceStore";
import type { WorkspaceContextRecord } from "../types";
import {
  FUTURE_CONNECTORS, MAX_FILE_BYTES, SAMPLE_LAUNCH_BRIEF, SAMPLE_QUOTES_CSV,
  checkLocalOcrCapability, computeFingerprint, createPastedImageSource, createPastedTextSource,
  createWorkspaceMentionSource, deleteWorkspaceContext, detectMagicKind, forgetSourceInRecord,
  getSelectedExcerptsText, hasWorkspaceRevisionChanged, importLocalFile, listMentionableWorkspaces,
  loadWorkspaceContext, makeSourceId, parseCsvText, parseFrenchOrEnCurrencyToCents,
  parsePastedMessageMeta, readCsvSource, readTextSource, resetMemoryContextStoreForTests,
  saveWorkspaceContext, updateCsvSelectedColumns, updateImageExcerptText,
} from "./index";

function makeMinimalPng(width: number, height: number): Uint8Array {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52], 0);
  b[16] = (width >>> 24) & 0xff; b[17] = (width >>> 16) & 0xff;
  b[18] = (width >>> 8) & 0xff;  b[19] = width & 0xff;
  b[20] = (height >>> 24) & 0xff; b[21] = (height >>> 16) & 0xff;
  b[22] = (height >>> 8) & 0xff;  b[23] = height & 0xff;
  return b;
}

describe("CSV reader & currency cents parser", () => {
  it("parses French & English currency formats into exact integer cents and missing as null", () => {
    expect(parseFrenchOrEnCurrencyToCents("980,50")).toBe(98050);
    expect(parseFrenchOrEnCurrencyToCents("1 050,00")).toBe(105000);
    expect(parseFrenchOrEnCurrencyToCents("1050.00")).toBe(105000);
    expect(parseFrenchOrEnCurrencyToCents("85,50 €")).toBe(8550);
    expect(parseFrenchOrEnCurrencyToCents("$1,200.50")).toBe(120050);
    expect(parseFrenchOrEnCurrencyToCents("0,00 €")).toBe(0);
    expect(parseFrenchOrEnCurrencyToCents("")).toBeNull();
    expect(parseFrenchOrEnCurrencyToCents("—")).toBeNull();
    expect(parseFrenchOrEnCurrencyToCents("N/A")).toBeNull();
  });

  it("handles BOM, ;/, delimiters, multiline quotes, and excludes private columns by default", () => {
    const raw =
      "\uFEFF" +
      'Fournisseur;Prix HT;Note;Commentaire privé\n' +
      'Atelier;980,50;"Ligne 1\n""citée""";CANARI-CSV-642\n' +
      "Studio;1 050,00;Rapide;Secret interne\n\n";

    const parsed = parseCsvText(raw);
    expect(parsed.delimiter).toBe(";");
    expect(parsed.headers).toEqual(["Fournisseur", "Prix HT", "Note", "Commentaire privé"]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]?.[2]).toBe('Ligne 1\n"citée"');

    const { source, excerpts } = readCsvSource({
      ownerWorkspaceId: "ws-quotes",
      title: "devis.csv",
      rawText: raw,
      sizeBytes: raw.length,
    });
    const exc = excerpts[0]!;
    expect(source.rowCount).toBe(2);
    expect(source.columnCount).toBe(4);
    expect(exc.includedColumns).toEqual([0, 1, 2]);
    expect(exc.text).not.toContain("CANARI-CSV-642");
    expect(exc.text).not.toContain("Commentaire privé");
    expect(getSelectedExcerptsText([source], excerpts)).not.toContain("CANARI-CSV-642");

    const narrowed = updateCsvSelectedColumns(source, exc, [0, 1]);
    expect(narrowed.includedColumns).toEqual([0, 1]);
    expect(narrowed.text).toContain("Atelier;980,50");
    expect(narrowed.text).not.toContain("CANARI-CSV-642");

    const commaParsed = parseCsvText("Séance,Durée,Statut\nCourse,35,Terminé\n");
    expect(commaParsed.delimiter).toBe(",");
    expect(commaParsed.rows[0]).toEqual(["Course", "35", "Terminé"]);
  });
});

it("names an oversized CSV excerpt without promising all rows", () => {
  const csv = "Titre;Prix\n" + "Exemple;12\n".repeat(5001);
  const { source, excerpts } = readCsvSource({
    ownerWorkspaceId: "ws-test", title: "test.csv", rawText: csv, sizeBytes: csv.length,
  });
  expect(source.csvTruncated).toBe(true);
  expect(source.rowCount).toBe(5000);
  expect(excerpts[0]?.label).toMatch(/^Extrait/);
  expect(updateCsvSelectedColumns(source, excerpts[0]!, [0, 1]).label).toMatch(/^Extrait/);
});

describe("Text & pasted message reader", () => {
  it("parses message author & timestamp without mutating ordinary paragraphs", () => {
    const qa = parsePastedMessageMeta("Équipe QA · 09:42\nOn a trouvé un bug sur mobile.");
    expect(qa).toEqual({ author: "Équipe QA", timestamp: "09:42", body: "On a trouvé un bug sur mobile." });

    const alice = parsePastedMessageMeta("Alice - 14:15\nBudget validé.");
    expect(alice).toEqual({ author: "Alice", timestamp: "14:15", body: "Budget validé." });

    const prose = parsePastedMessageMeta("Lancement prévu en mai.\nDeuxième phrase normale.");
    expect(prose.author).toBeUndefined();
    expect(prose.body).toContain("Lancement prévu en mai.");
  });

  it("auto-excludes internal notes so canaries never enter selected excerpt text", () => {
    const raw =
      "Lancement de la bêta\nTests du 15 au 22 mai 2027 inclus.\n\n" +
      "Note interne à exclure : CANARI-LOCAL-781\n\n" +
      "Objectif de sortie le 25 mai 2027.";

    const { source, excerpts } = readTextSource({
      ownerWorkspaceId: "ws-launch",
      title: "brief.txt",
      rawText: raw,
      kind: "text",
      sizeBytes: raw.length,
    });
    expect(excerpts.map((e) => e.selected)).toEqual([true, false, true]);

    const anchor0 = excerpts[0]?.anchor;
    expect(anchor0?.kind).toBe("text");
    if (anchor0?.kind === "text") {
      expect(raw.slice(anchor0.start, anchor0.end)).toBe(excerpts[0]?.text);
    }
    const selectedText = getSelectedExcerptsText([source], excerpts);
    expect(selectedText).toContain("Tests du 15 au 22 mai 2027");
    expect(selectedText).not.toContain("CANARI-LOCAL-781");
  });
});

describe("Magic bytes, limits, images, and opaque IDs", () => {
  it("rejects deceptive .pdf / .png / .jpg / oversized inputs cleanly without throwing", async () => {
    const plainBytes = new TextEncoder().encode("Not actually a PDF document");
    expect(detectMagicKind(plainBytes, "fake.pdf", "application/pdf").ok).toBe(false);
    expect(detectMagicKind(plainBytes, "fake.png", "image/png").ok).toBe(false);
    expect(detectMagicKind(plainBytes, "fake.jpg", "image/jpeg").ok).toBe(false);
    expect(detectMagicKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 1]), "x.csv", "text/csv").ok).toBe(false);

    const pdfRes = await importLocalFile(new File([plainBytes], "rapport.pdf", { type: "application/pdf" }), "ws-1");
    expect(pdfRes.source.availability).toBe("error");
    expect(pdfRes.excerpts).toHaveLength(0);

    const oversized = createPastedTextSource({ ownerWorkspaceId: "ws-1", rawText: "a".repeat(600_000) });
    expect(oversized.source.availability).toBe("error");

    const bigFile = new File([new Uint8Array(10)], "big.txt", { type: "text/plain" });
    Object.defineProperty(bigFile, "size", { value: MAX_FILE_BYTES + 1 });
    expect((await importLocalFile(bigFile, "ws-1")).source.availability).toBe("error");
  });

  it("parses PNG dimensions, enforces 25 MP cap, reports honest OCR, and anchors region text", () => {
    const { source, excerpts } = createPastedImageSource({
      ownerWorkspaceId: "ws-img",
      title: "capture.png",
      bytes: makeMinimalPng(800, 600),
      mimeType: "image/png",
    });
    expect(source.availability).toBe("ready");
    expect(source.width).toBe(800);
    expect(source.height).toBe(600);
    expect(source.previewDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(makeSourceId("src")).not.toContain("capture.png");
    expect(computeFingerprint("abc")).toBe(computeFingerprint("abc"));

    const ocr = checkLocalOcrCapability();
    expect(ocr.available).toBe(false);
    expect(ocr.reason).toContain("OCR local non installé");

    const updated = updateImageExcerptText(source, excerpts[0]!, [0.1, 0.2, 0.5, 0.3], "Total : 980,50 €");
    expect(updated.excerpt.selected).toBe(true);
    expect(updated.excerpt.text).toBe("Total : 980,50 €");
    expect(updated.source.imageRegion).toEqual([0.1, 0.2, 0.5, 0.3]);

    const huge = createPastedImageSource({
      ownerWorkspaceId: "ws-img",
      bytes: makeMinimalPng(6000, 5000),
      mimeType: "image/png",
    });
    expect(huge.source.availability).toBe("error");
  });
});

describe("@workspace mention snapshots & contextDb retention", () => {
  beforeEach(() => {
    resetMemoryContextStoreForTests();
  });

  it("creates isolated @workspace snapshots and detects revision drift", () => {
    const wsBudget: SavedWorkspace = {
      id: "ws-budget",
      scenarioId: "quotes",
      title: "Budget Q2",
      code: "",
      state: { plafond: "1200 €", rawSecretFile: "ignored", winner: "Atelier" },
      patchCount: 3,
      updatedAt: 1000,
      status: "locked",
      note: "Plafond validé",
    };

    const mentionable = listMentionableWorkspaces([wsBudget], "ws-launch");
    expect(mentionable).toHaveLength(1);
    expect(mentionable[0]?.summaryFields).not.toHaveProperty("rawSecretFile");

    const { source, excerpts } = createWorkspaceMentionSource({
      ownerWorkspaceId: "ws-launch",
      targetWorkspace: wsBudget,
      targetRevision: 3,
      selectedFields: { plafond: "1200 €", winner: "Atelier" },
    });
    expect(source.referencedWorkspaceId).toBe("ws-budget");
    expect(source.referencedRevision).toBe(3);
    expect(excerpts).toHaveLength(2);
    expect(hasWorkspaceRevisionChanged(source, wsBudget, 3)).toBe(false);
    expect(hasWorkspaceRevisionChanged(source, { ...wsBudget, patchCount: 4 }, 4)).toBe(true);
  });

  it("enforces memory vs device retention, forgets sources cleanly, and deletes records", async () => {
    const mem = readTextSource({
      ownerWorkspaceId: "ws-ctx",
      title: "brief-memoire.txt",
      rawText: SAMPLE_LAUNCH_BRIEF,
      kind: "text",
      sizeBytes: SAMPLE_LAUNCH_BRIEF.length,
      retention: "memory",
    });
    const dev = readCsvSource({
      ownerWorkspaceId: "ws-ctx",
      title: "devis-local.csv",
      rawText: SAMPLE_QUOTES_CSV,
      sizeBytes: SAMPLE_QUOTES_CSV.length,
      retention: "device",
    });

    const record: WorkspaceContextRecord = {
      workspaceId: "ws-ctx",
      revision: 2,
      sources: [mem.source, dev.source],
      excerpts: [...mem.excerpts, ...dev.excerpts],
      facts: [{
        id: "f-1", key: "releaseDate", label: "Sortie", rawValue: "25 mai 2027",
        normalizedValue: "2027-05-25", origin: "observed", excerptIds: [mem.excerpts[0]!.id], userValidated: true,
      }],
      provenance: {
        releaseDate: {
          refId: "releaseDate", label: "Sortie", valueDisplay: "25 mai 2027", origin: "observed",
          sourceId: mem.source.id, sourceTitle: mem.source.title, quote: "Objectif de sortie le 25 mai 2027",
        },
      },
      appliedFingerprints: [mem.source.fingerprint],
      hasPrivateSources: true,
      updatedAt: Date.now(),
    };

    await saveWorkspaceContext(record);
    const reloaded = await loadWorkspaceContext("ws-ctx");
    expect(reloaded).not.toBeNull();

    const reloadedMem = reloaded!.sources.find((s) => s.id === mem.source.id);
    const reloadedDev = reloaded!.sources.find((s) => s.id === dev.source.id);
    expect(reloadedMem?.availability).toBe("detached");
    expect(reloadedMem?.rawText).toBeUndefined();
    expect(reloaded!.excerpts.some((e) => e.sourceId === mem.source.id)).toBe(false);

    expect(reloadedDev?.availability).toBe("ready");
    expect(reloadedDev?.csvRows?.length).toBe(3);
    expect(reloaded!.excerpts.some((e) => e.sourceId === dev.source.id)).toBe(true);
    expect(reloaded!.facts).toHaveLength(1);

    const forgotten = forgetSourceInRecord(record, mem.source.id);
    expect(forgotten.sources.some((s) => s.id === mem.source.id)).toBe(false);
    expect(forgotten.provenance.releaseDate?.unavailable).toBe(true);
    expect(forgotten.provenance.releaseDate?.quote).toBeUndefined();
    expect(forgotten.facts).toHaveLength(1);

    await deleteWorkspaceContext("ws-ctx");
    expect(await loadWorkspaceContext("ws-ctx")).toBeNull();
    expect(FUTURE_CONNECTORS.map((c) => c.id)).toEqual(["calendar", "drive", "gmail", "notion"]);
  });
});

describe("Real-world bank exports and legacy encodings", () => {
  it("skips BNP-style metadata rows, reads TSV, UTF-16 and Windows-1252 accents", async () => {
    const bank = "Compte courant;FR76 3000\nSolde au;01/12/2026;1 234,56\n\nDate;Libellé;Montant\n02/12/2026;Boulangerie;-4,50\n03/12/2026;Crème fraîche;-2,10";
    const parsed = parseCsvText(bank);
    expect([parsed.headers, parsed.rows.length, parsed.rows[1]]).toEqual([["Date", "Libellé", "Montant"], 2, ["03/12/2026", "Crème fraîche", "-2,10"]]);
    expect(parseCsvText("Date\tLibellé\tMontant\n02/12/2026\tCafé\t-3,20").delimiter).toBe("\t");
    const utf16 = new Uint8Array([0xff, 0xfe, ..."Date;Libellé\n01/12/2026;Café".split("").flatMap((char) => [char.charCodeAt(0) & 0xff, char.charCodeAt(0) >> 8])]);
    const unicode = await importLocalFile(new File([utf16], "fr.csv", { type: "text/csv" }), "ws-enc");
    expect([unicode.source.availability, unicode.source.csvHeaders]).toEqual(["ready", ["Date", "Libellé"]]);
    const cp1252 = Uint8Array.from([...new TextEncoder().encode("Date;Libell"), 0xe9, ...new TextEncoder().encode("\n01/12/2026;Caf")]);
    const legacy = await importLocalFile(new File([cp1252], "legacy.csv", { type: "text/csv" }), "ws-enc");
    expect(legacy.source.csvHeaders).toEqual(["Date", "Libellé"]);
  });
  it("extracts saved email and HTML text without base64 attachments or scripts", async () => {
    const head = "Subject: =?UTF-8?Q?Re=C3=A7u_devis?=\nFrom: Camille <c@example.fr>\nContent-Type: multipart/mixed; boundary=XYZ\n\n";
    const body = "--XYZ\nContent-Type: text/html; charset=utf-8\n\n<p>Total&nbsp;: <b>980,50 &euro;</b></p><table><tr><td>A</td><td>B</td></tr></table>\n" +
      "--XYZ\nContent-Type: image/png\nContent-Transfer-Encoding: base64\nContent-Disposition: inline\n\niVBORw0KGgo=\n--XYZ--\n";
    const eml = await importLocalFile(new File([head + body], "devis.eml", { type: "message/rfc822" }), "ws-enc", "memory", "en");
    expect([eml.source.availability, eml.source.rawText?.includes("Subject: Reçu devis"),
      eml.source.rawText?.includes("Total"), eml.source.rawText?.includes("iVBORw0KGgo")]).toEqual(["ready", true, true, false]);
    const html = await importLocalFile(new File(["<style>p{}</style><p>Ligne&nbsp;1</p><table><tr><td>A</td><td>B</td></tr></table><script>x()</script>"], "recu.html"), "ws-enc");
    expect([html.source.rawText?.includes("Ligne 1"), html.source.rawText?.includes("x()")]).toEqual([true, false]);
  });
});
