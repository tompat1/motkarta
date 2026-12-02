import { useEffect, useState } from "react";
import { CaretDown, CaretUp, CheckCircle, CircleNotch, Sparkle, Stop } from "@phosphor-icons/react";
import type { Language } from "../app/shared";
import { getConciergeProgressSteps, type ConciergeProgressStep } from "../app/concierge-progress";

export { getConciergeProgressSteps, type ConciergeProgressStep };

/**
 * Advances through the concierge progress steps on a realistic cadence while
 * `asking` is true, resetting whenever a new query starts.
 */
export function useConciergeProgressStep(asking: boolean, queryText: string, lang: Language) {
  const steps = getConciergeProgressSteps(lang, queryText);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (!asking) {
      setStepIndex(0);
      return;
    }

    setStepIndex(0);
    // Cadence mirrors typical RAG latency: quick first step, then steady visual updates
    const scheduleMs = [550, 1400, 2600, 4200, 6200];
    const timers = scheduleMs.map((delayMs, idx) =>
      window.setTimeout(() => {
        setStepIndex(Math.min(idx + 1, steps.length - 1));
      }, delayMs),
    );

    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
    };
  }, [asking, queryText, steps.length]);

  const safeIndex = Math.min(stepIndex, steps.length - 1);
  return {
    steps,
    stepIndex: safeIndex,
    currentStep: steps[safeIndex],
    stepCount: safeIndex + 1,
  };
}

export function ConciergeProgressIndicator({
  queryText,
  lang = "sv",
  stepIndex,
  steps,
  onCancel,
  compact = false,
}: {
  queryText?: string;
  lang?: Language;
  stepIndex: number;
  steps: ConciergeProgressStep[];
  onCancel?: () => void;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const sv = lang === "sv";
  const safeIndex = Math.min(Math.max(0, stepIndex), steps.length - 1);
  const currentStep = steps[safeIndex] ?? steps[0];
  const stepCount = safeIndex + 1;
  const workingLabel = sv
    ? `Arbetar · ${stepCount} steg`
    : `Working · ${stepCount} ${stepCount === 1 ? "step" : "steps"}`;

  return (
    <div
      className={`concierge-progress-card${compact ? " is-compact" : ""}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="concierge-progress-indicator"
    >
      {queryText?.trim() && !compact ? (
        <div className="concierge-progress-query-row">
          <span className="concierge-progress-query-bubble">{queryText.trim()}</span>
        </div>
      ) : null}

      <div className="concierge-progress-top-row">
        <button
          type="button"
          className="concierge-progress-steps-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          <span>{workingLabel}</span>
          {expanded ? <CaretUp size={12} weight="bold" aria-hidden="true" /> : <CaretDown size={12} weight="bold" aria-hidden="true" />}
        </button>

        {onCancel ? (
          <button
            type="button"
            className="concierge-progress-stop-btn"
            onClick={onCancel}
            aria-label={sv ? "Avbryt fråga" : "Stop request"}
            title={sv ? "Avbryt" : "Stop"}
          >
            <Stop size={11} weight="fill" aria-hidden="true" />
            <span>{sv ? "Avbryt" : "Stop"}</span>
          </button>
        ) : null}
      </div>

      <div className="concierge-progress-live-line">
        <span className="concierge-progress-orb" aria-hidden="true">
          <CircleNotch size={15} weight="bold" className="animate-spin concierge-progress-spinner" />
          <Sparkle size={9} weight="fill" className="concierge-progress-sparkle" />
        </span>
        <span className="concierge-progress-shimmer-text">{currentStep.label}</span>
      </div>

      {expanded ? (
        <ol className="concierge-progress-step-list">
          {steps.slice(0, stepCount).map((step, idx) => {
            const isDone = idx < safeIndex;
            const isActive = idx === safeIndex;
            return (
              <li
                key={step.id}
                className={`concierge-progress-step-item${isDone ? " is-done" : ""}${isActive ? " is-active" : ""}`}
              >
                {isDone ? (
                  <CheckCircle size={13} weight="fill" className="concierge-progress-step-check" aria-hidden="true" />
                ) : (
                  <CircleNotch size={13} weight="bold" className="animate-spin concierge-progress-step-spin" aria-hidden="true" />
                )}
                <span>{step.label}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
