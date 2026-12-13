import { z } from "zod";

const mark = z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), label: z.string().max(120) });
const marks = z.array(mark).max(24);
const imageId = z.string().regex(/^(?:file|legacy)-[a-f0-9]{64}$/);
const receipt = z.object({ photo: imageId }).strict();

export type Mark = z.infer<typeof mark>;

export function readMarkupState(raw: unknown): { marks: Mark[]; photo?: string } {
  try {
    const value: unknown = typeof raw === "string" && raw.length <= 20_000 ? JSON.parse(raw) : null;
    if (!Array.isArray(value)) return { marks: [] };
    const last = receipt.safeParse(value.at(-1));
    const result = marks.safeParse(last.success ? value.slice(0, -1) : value);
    return result.success ? { marks: result.data, ...(last.success && { photo: last.data.photo }) } : { marks: [] };
  } catch { return { marks: [] }; }
}

/** Keep the old ordered array, with optional metadata after the visible marks.
 * Old home thumbnails count only records with x/y, never this local proof.
 */
export function writeMarkupState(items: Mark[], photo: string): string {
  return JSON.stringify([...marks.parse(items), { photo: imageId.parse(photo) }]);
}

export function samePhoto(expected: string | undefined, legacyMarks: number, proposed: string): boolean {
  return expected ? expected === proposed : legacyMarks === 0;
}
