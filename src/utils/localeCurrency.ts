const BY_REGION: Record<string, string> = {
  US: "USD", GB: "GBP", CH: "CHF", LI: "CHF", CA: "CAD", AU: "AUD", NZ: "NZD", SE: "SEK", NO: "NOK", DK: "DKK",
  PL: "PLN", JP: "JPY", CZ: "CZK", HU: "HUF", RO: "RON", IS: "ISK",
  FR: "EUR", DE: "EUR", ES: "EUR", IT: "EUR", PT: "EUR", NL: "EUR", BE: "EUR", LU: "EUR", AT: "EUR", IE: "EUR",
  FI: "EUR", GR: "EUR", SK: "EUR", SI: "EUR", EE: "EUR", LV: "EUR", LT: "EUR", MT: "EUR", CY: "EUR", HR: "EUR", MC: "EUR",
};
const BY_ZONE: Record<string, string> = {
  "Europe/London": "GBP", "Europe/Zurich": "CHF", "Europe/Oslo": "NOK", "Europe/Stockholm": "SEK",
  "Europe/Copenhagen": "DKK", "Europe/Warsaw": "PLN", "Europe/Prague": "CZK", "Europe/Budapest": "HUF",
  "America/Toronto": "CAD", "America/Vancouver": "CAD", "Asia/Tokyo": "JPY",
};
const NON_EURO = new Set(["Europe/Moscow", "Europe/Istanbul", "Europe/Kiev", "Europe/Kyiv", "Europe/Bucharest", "Europe/Minsk"]);

function browserLanguages(): readonly string[] {
  return typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language];
}

function browserZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone ?? ""; } catch { return ""; }
}

/** The ISO 4217 currency a new local ledger should start in, read from the browser's region, never the UI language. */
export function localeCurrency(languages: readonly string[] = browserLanguages(), timeZone: string = browserZone()): string {
  for (const tag of languages) {
    const region = /^[a-z]{2,3}(?:-[A-Za-z]{4})?-([A-Z]{2})\b/i.exec(tag)?.[1]?.toUpperCase();
    if (region && BY_REGION[region]) return BY_REGION[region];
  }
  if (BY_ZONE[timeZone]) return BY_ZONE[timeZone];
  if (timeZone.startsWith("Europe/") && !NON_EURO.has(timeZone)) return "EUR";
  if (timeZone.startsWith("Australia/")) return "AUD";
  return "USD";
}

/** Symbol for short chips ("€", "$", "£"), from Intl so locales stay consistent. */
export function currencySign(currency: string, lang: "fr" | "en"): string {
  const parts = new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", { style: "currency", currency }).formatToParts(0);
  return parts.find((part) => part.type === "currency")?.value ?? currency;
}
