import { ArrowRight } from "lucide-react";
import { useState } from "react";
import type { AmbiguityChoice, ImpactProposal } from "@/context/types";
import { getImpactCopy } from "./contextLabels";

export interface ImpactResolutionCardProps {
  proposal: ImpactProposal;
  onResolveChoice?: (choice: AmbiguityChoice) => void;
  onRevert: () => void;
}

export function ImpactResolutionCard({
  proposal,
  onResolveChoice,
  onRevert,
}: ImpactResolutionCardProps) {
  const copy = getImpactCopy(proposal.lang);
  const choices = proposal.choices ?? [];
  const taskChoices = choices.filter(
    (c) => c.taskId !== undefined && c.daysDelta === undefined && c.endDateIso === undefined,
  );
  const deltaChoices = choices.filter((c) => c.daysDelta !== undefined && c.taskId === undefined);
  const compositeMode = taskChoices.length > 0 && deltaChoices.length > 0;

  const [pickedTask, setPickedTask] = useState<string>(
    proposal.selectedTaskId ?? taskChoices[0]?.taskId ?? "",
  );
  const [pickedDelta, setPickedDelta] = useState<number>(
    proposal.selectedDaysDelta ?? deltaChoices[0]?.daysDelta ?? 2,
  );

  function submitComposite(): void {
    const taskObj = taskChoices.find((c) => c.taskId === pickedTask);
    const deltaObj = deltaChoices.find((c) => c.daysDelta === pickedDelta);
    onResolveChoice?.({
      id: `${pickedTask}:${pickedDelta}`,
      label: [taskObj?.label, deltaObj?.label].filter(Boolean).join(" · "),
      taskId: pickedTask,
      daysDelta: pickedDelta,
    });
  }

  return (
    <section
      data-testid="impact-resolution-card"
      data-kind={proposal.kind}
      className="fc-impact-shell"
    >
      <div className="fc-message-card">
        <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--fg-muted)]">
          <span className="font-medium text-[var(--fg)]">
            {proposal.kind === "contradiction" ? copy.contradictionTitle : copy.ambiguityTitle}
          </span>
          <span>{proposal.authorLine ?? ""}</span>
        </div>

        <p className="mt-2 text-[13px] leading-relaxed text-[var(--fg)]">{proposal.messageText}</p>
        <p className="mt-1.5 text-[12.5px] text-[var(--fg-muted)]">{copy.resolvePrompt}</p>

        {compositeMode ? (
          <div className="mt-3 space-y-2.5">
            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--fg-muted)]">
                {copy.taskChoiceLabel}
              </span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={copy.taskChoiceLabel}>
                {taskChoices.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={pickedTask === c.taskId}
                    data-testid={`impact-choice-${c.id}`}
                    data-selected={pickedTask === c.taskId}
                    onClick={() => setPickedTask(c.taskId ?? "")}
                    className="fc-choice-chip forma-press"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--fg-muted)]">
                {copy.deltaChoiceLabel}
              </span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={copy.deltaChoiceLabel}>
                {deltaChoices.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={pickedDelta === c.daysDelta}
                    data-testid={`impact-choice-${c.id}`}
                    data-selected={pickedDelta === c.daysDelta}
                    onClick={() => setPickedDelta(c.daysDelta ?? 2)}
                    className="fc-choice-chip forma-press tabular-nums"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="fc-message-actions">
              <button type="button" onClick={onRevert} className="fc-btn-revert forma-press">
                {copy.backToPlan}
              </button>
              <button
                type="button"
                data-testid="impact-resolve-submit"
                onClick={submitComposite}
                className="fc-btn-primary forma-press ms-auto"
              >
                <span>{copy.simulateChoice}</span>
                <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            {choices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                data-testid={`impact-choice-${choice.id}`}
                onClick={() => onResolveChoice?.(choice)}
                className="fc-choice-row forma-press"
              >
                <span className="min-w-0 flex-1 text-left">
                  <span className="block text-[13px] font-medium tabular-nums text-[var(--fg)]">
                    {choice.label}
                  </span>
                  {choice.sourceQuote || choice.detail ? (
                    <span className="mt-0.5 block truncate text-[12px] text-[var(--fg-muted)]">
                      {choice.sourceQuote ?? choice.detail}
                    </span>
                  ) : null}
                </span>
                <ArrowRight size={14} strokeWidth={2} className="shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
