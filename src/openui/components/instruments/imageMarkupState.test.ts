import { describe, expect, it } from "vitest";
import { photoId, photoKey } from "./imageVault";
import { readMarkupState, samePhoto, writeMarkupState, type Mark } from "./imageMarkupState";

const marks: Mark[] = [
  { x: 55, y: 20, label: "Porte" }, { x: 15, y: 45, label: "Bord" },
];
const oldPhoto = "file-" + "a".repeat(64);
const nextPhoto = "file-" + "b".repeat(64);

describe("image annotations are bound to the original without exporting its bytes", () => {
  it("reads legacy arrays and round-trips every visible point before the proof", () => {
    expect(readMarkupState(JSON.stringify(marks))).toEqual({ marks });
    const complete = Array.from({ length: 24 }, (_, i) => ({ ...marks[0]!, label: String(i) }));
    const raw = writeMarkupState(complete, oldPhoto);
    const stored = JSON.parse(raw) as Array<Record<string, unknown>>;
    expect(stored).toHaveLength(25);
    expect(stored.slice(0, 24)).toEqual(complete);
    expect(stored[24]).toEqual({ photo: oldPhoto });
    expect(readMarkupState(raw)).toEqual({ marks: complete, photo: oldPhoto });
  });

  it("refuses to attach a different image to old points, even when marked as locally restored", () => {
    expect(samePhoto(oldPhoto, marks.length, nextPhoto)).toBe(false);
    expect(samePhoto(oldPhoto, 0, nextPhoto)).toBe(false);
    expect(samePhoto(oldPhoto, marks.length, oldPhoto)).toBe(true);
    expect(samePhoto(undefined, marks.length, oldPhoto)).toBe(false);
    expect(samePhoto(undefined, 0, oldPhoto)).toBe(true);
  });

  it("rejects arbitrary values instead of presenting them as proof of an attachment", () => {
    expect(readMarkupState("")).toEqual({ marks: [] });
    expect(readMarkupState(JSON.stringify([...marks, { photo: "https://example.invalid/image" }]))).toEqual({ marks: [] });
    expect(() => writeMarkupState(marks, "not a proof")).toThrow();
  });

  it("hashes the exact local bytes, not name or declared MIME type", async () => {
    const first = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
    const same = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });
    const other = new Blob([new Uint8Array([1, 2, 4])], { type: "image/png" });
    const id = await photoId(first);
    expect(id).toMatch(/^file-[a-f0-9]{64}$/);
    expect(await photoId(same)).toBe(id);
    expect(await photoId(other)).not.toBe(id);
    expect(await photoId(first, true)).toBe("legacy-" + id.slice(5));
  });

  it("does not alias another tool, workspace, or previous photo revision", () => {
    const name = ["ws-1", "photo:$a"] as const;
    const key = photoKey(name, oldPhoto);
    expect(key).toEqual(["ws-1", "photo:$a", oldPhoto]);
    expect(photoKey(["ws-1", "photo:$b"], oldPhoto)).not.toEqual(key);
    expect(photoKey(["ws-2", "photo:$a"], oldPhoto)).not.toEqual(key);
    expect(photoKey(name, nextPhoto)).not.toEqual(key);
  });
});
