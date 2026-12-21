/* Crisp Warm Vellum bilingual 4-in-1 everyday showcase sheet for Explorer preview & Chrome starter bookmark. */
import type { JSX } from "react";
import "@/styles/dailyNotesSheet.css";

interface BenchRow { readonly model: string; readonly cost: string; readonly score: string; readonly speed: string; }

const BENCH_ROWS: readonly BenchRow[] = [
  { model: "Flash-4", cost: "0.35", score: "74", speed: "240" },
  { model: "Pro-Lite", cost: "1.20", score: "86", speed: "145" },
  { model: "Legacy-M", cost: "3.40", score: "76", speed: "70" },
  { model: "Ultra-XL", cost: "6.00", score: "93", speed: "58" },
];

/** Same-origin 4-block Warm Vellum 2x2 sheet: directly circleable with Lasso and readable by Link Trait. */
export function DailyNotesSheet({ lang }: { readonly lang: "fr" | "en" }): JSX.Element {
  const fr = lang === "fr";
  return (
    <div className="wd-daily-sheet-host">
      <article className="wd-daily-sheet" data-testid="daily-notes-sheet" data-lasso-circleable="true">
        <section className="wd-daily-card" data-block="01">
          <div className="wd-daily-head">
            <strong className="wd-daily-k">01 · {fr ? "Note & cuisson" : "Note & baking"}</strong>
            <span className="wd-daily-unit">{fr ? "425°F · 22 min" : "220°C · 22 min"}</span>
          </div>
          <p className="wd-daily-text">
            {fr
              ? "“We should ship the prototype before over-engineering the billing layer.”"
              : "« On devrait livrer le prototype avant de complexifier la facturation. »"}
          </p>
        </section>

        <section className="wd-daily-card" data-block="02">
          <strong className="wd-daily-k">02 · {fr ? "Effet Doppler" : "Doppler effect"}</strong>
          <p className="wd-daily-text">
            {fr
              ? "Pourquoi une sirène semble plus aiguë en approche puis plus grave en s’éloignant : ondes comprimées devant, étirées derrière."
              : "Why a passing siren sounds higher approaching and lower receding: compressed wave fronts ahead, stretched behind."}
          </p>
        </section>

        <section className="wd-daily-card" data-block="03">
          <strong className="wd-daily-k">03 · {fr ? "Comparatif IA" : "AI Benchmark"}</strong>
          <table className="wd-daily-table">
            <thead>
              <tr>
                <th>{fr ? "Modèle" : "Model"}</th>
                <th>$/1M</th>
                <th>Score</th>
                <th>tok/s</th>
              </tr>
            </thead>
            <tbody>
              {BENCH_ROWS.map((row) => (
                <tr key={row.model}>
                  <td>{row.model}</td>
                  <td>{row.cost}</td>
                  <td>{row.score}</td>
                  <td>{row.speed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="wd-daily-card" data-block="04">
          <strong className="wd-daily-k">04 · {fr ? "Trajet & Clause" : "Trip & Clause"}</strong>
          <div className="wd-daily-trip">
            <div className="wd-daily-opt">
              <div className="wd-daily-opt-name">Train Direct</div>
              <div className="wd-daily-opt-meta">{fr ? "42 € · 2h15" : "$42 · 2h15"}</div>
              <div className="wd-daily-opt-meta">{fr ? "Centre-ville" : "City center"}</div>
            </div>
            <div className="wd-daily-opt">
              <div className="wd-daily-opt-name">Bus Express</div>
              <div className="wd-daily-opt-meta">{fr ? "19 € · 4h40" : "$19 · 4h40"}</div>
              <div className="wd-daily-opt-meta">{fr ? "Wi-Fi inclus" : "Free Wi-Fi"}</div>
            </div>
          </div>
          <p className="wd-daily-clause">
            {fr
              ? "Clause 8.2 — Reconduction tacite de 12 mois sauf résiliation écrite 90 jours avant l’échéance."
              : "Clause 8.2 — Subscription auto-renews for 12 months unless canceled in writing 90 days before renewal."}
          </p>
        </section>
      </article>
    </div>
  );
}
