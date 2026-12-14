import { currencySign, localeCurrency } from "@/utils/localeCurrency";
import type { ContextLang } from "@/context/types";

const NNBSP = "\u202F";
const QUALIFIED = /^([$€£¥₩₹₽₺₴₫₪₱฿])[A-Za-z]{1,3}$/;

/**
 * Example prompts for the home dial, all in the one currency the browser's
 * region already uses. Numbers and grouping separators come from Intl so the
 * chips stay honest with French narrow no-break spaces and English commas.
 */
export function homeDialChips(lang: ContextLang, currency = localeCurrency()): string[] {
  const fr = lang === "fr";
  const numbers = new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 0 });
  const sign = currencySign(currency, fr ? "fr" : "en");
  // Short chips keep the symbol itself: fr-FR qualifies GBP as "£GB", USD as "$US".
  const chip = QUALIFIED.exec(sign)?.[1] ?? sign;
  const amount = (value: number) => {
    const grouped = numbers.format(value).replace(/[\u00A0\u202F]/g, NNBSP);
    return fr ? `${grouped}${NNBSP}${chip}` : `${chip}${grouped}`;
  };
  return [
    `${amount(2500)} ${fr ? "fonds d’urgence" : "emergency fund"}`,
    `${amount(4500)} ${fr ? "voyage Japon" : "Japan trip"}`,
    fr ? "45 min concentration" : "45 min focus",
  ];
}
