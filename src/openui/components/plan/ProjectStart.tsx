import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, formatDay, monthLabel, parseIsoDay, weekdayIndex } from "@/plan/planDates";
import type { PlanLang } from "@/plan/planTypes";

interface Props {
  lang: PlanLang;
  value: string;
  onChange: (day: string) => void;
}

const WEEK = {
  fr: ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

/** The date input supports arbitrary dates. The seven buttons handle nearby changes in one click. */
export function ProjectStart({ lang, value, onChange }: Props) {
  const fr = lang === "fr";
  const valid = parseIsoDay(value);
  const title = fr ? "Date de début" : "Start date";
  const monday = addDays(value, -weekdayIndex(value));
  return (
    <div className="fp-project-start">
      <div className="fp-project-date">
        <label>
          {title}
          <input type="date" name="start" min="0100-01-01" max="9999-12-31" required
            value={value} onChange={(event) => onChange(event.target.value)} />
        </label>
        {valid ? (
          <span>
            <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center" aria-label={fr ? "Reculer d’une semaine" : "Move back one week"}
              onClick={() => onChange(addDays(value, -7))} disabled={!parseIsoDay(addDays(value, -7))}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span aria-live="polite">{monthLabel(value, lang)}</span>
            <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center" aria-label={fr ? "Avancer d’une semaine" : "Move forward one week"}
              onClick={() => onChange(addDays(value, 7))} disabled={!parseIsoDay(addDays(value, 7))}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </span>
        ) : null}
      </div>
      {valid ? (
        <div className="fp-project-week" role="group" aria-label={fr ? "Jour de départ" : "Starting day"}>
          {WEEK[lang].map((label, index) => {
            const iso = addDays(monday, index);
            const date = parseIsoDay(iso);
            return (
              <button key={label} type="button" aria-pressed={iso === value} disabled={!date}
                aria-label={`${label} ${formatDay(iso, lang)} ${iso.slice(0, 4)}`}
                onClick={() => onChange(iso)}>
                <span>{label}</span>
                <strong key={iso}>{date?.day}</strong>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
