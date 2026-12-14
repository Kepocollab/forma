import { cleanQuery, commonsSearchUrl, parseCommonsImageSearch } from "../src/engine/webImageSearch.js";

/**
 * Keyless public photo search for MediaBoard (Vercel Web Standard function).
 * Only the short sanitized query leaves Forma; every returned URL is an
 * https://upload.wikimedia.org/ asset and non-bitmaps are dropped.
 */
const USER_AGENT = "FormaAtelier/1.0 (https://forma.app)";
const TIMEOUT_MS = 8000;
const MAX_LIMIT = 8;

function json(status: number, payload: unknown, maxAge: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": maxAge > 0 ? `public, max-age=${maxAge}` : "no-store",
    },
  });
}

function parseLimit(raw: string | null): number {
  const value = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(value) ? Math.min(MAX_LIMIT, Math.max(1, value)) : 4;
}

/** `GET /api/images?q=kyoto%20cedar%20room&limit=4` */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const query = cleanQuery(params.get("q") ?? "");
  const limit = parseLimit(params.get("limit"));
  if (query.length < 2) return json(400, { ok: false, error: "query_too_short" }, 0);
  let upstream: Response;
  try {
    upstream = await fetch(commonsSearchUrl(query, limit, false), {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return json(504, { ok: false, error: "upstream_timeout" }, 0);
  }
  if (!upstream.ok) return json(502, { ok: false, error: "upstream_unavailable" }, 0);
  try {
    const items = parseCommonsImageSearch(await upstream.json(), limit);
    return json(200, { ok: true, items }, 3600);
  } catch {
    return json(502, { ok: false, error: "upstream_invalid" }, 0);
  }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: { Allow: "GET, OPTIONS", "Cache-Control": "no-store" } });
}
