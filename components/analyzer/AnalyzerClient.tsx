"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  BarChart3,
  Calculator,
  CheckCircle2,
  FlaskConical,
  Info,
  Plus,
  RotateCcw,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import { PlainEnglishIntake } from "@/components/analyzer/PlainEnglishIntake";
import { ReportActions } from "@/components/analyzer/ReportActions";
import { ResultsDashboard } from "@/components/results/ResultsDashboard";
import { ConfirmDialog, type ConfirmDialogState } from "@/components/ui/ConfirmDialog";
import { WorkloadLineCard, type LineField } from "@/components/workload/WorkloadLineCard";
import { calculateOptimization, validateLinesAgainstCatalogue } from "@/domain/engine/calculate";
import {
  INTAKE_FIELDS,
  type FieldStatus,
  type IntakeField,
  type IntakeResult,
} from "@/domain/intake/schema";
import type { OptimizationResult } from "@/domain/pricing/types";
import {
  DRAFT_SCHEMA_VERSION,
  DRAFT_STORAGE_KEY,
  WORKLOAD_LIMITS,
  createEmptyLine,
  createSampleLines,
  newLineId,
  isCompleteWorkloadLine,
  parseDraft,
  workloadSchema,
  type EditableWorkloadLine,
  type WorkloadLine,
} from "@/domain/workload/schema";

type ReviewEntry = {
  statuses: Partial<Record<IntakeField, FieldStatus>>;
  evidence: Partial<Record<IntakeField, string>>;
  notes: string;
};
type ErrorsByLine = Record<string, Partial<Record<LineField, string>>>;

const INITIAL_LINE = createEmptyLine({ id: "line-initial" });

const MISSING_FIELD_MESSAGES: Record<IntakeField, string> = {
  providerId: "Choose a provider before calculating.",
  modelId: "Choose a supported model before calculating.",
  requestsPerMonth: "Enter monthly requests before calculating.",
  inputTokensPerRequest: "Enter input tokens per request before calculating.",
  outputTokensPerRequest: "Enter output tokens per request before calculating.",
  taskType: "Choose a task type before calculating.",
  qualityRequirement: "Choose a quality requirement before calculating.",
  repeatedPrefixShare: "Enter a repeated-prefix share before calculating.",
  batchEligibleShare: "Enter a batch-eligible share before calculating.",
};

function isPristine(lines: EditableWorkloadLine[]): boolean {
  return lines.length === 1 && lines[0]?.id === INITIAL_LINE.id;
}

export function AnalyzerClient() {
  const [lines, setLines] = useState<EditableWorkloadLine[]>([INITIAL_LINE]);
  const [reviewByLine, setReviewByLine] = useState<Record<string, ReviewEntry>>({});
  const [draftNotice, setDraftNotice] = useState<{ count: number; warnings: string[] } | null>(
    null,
  );
  const [hydrated, setHydrated] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [result, setResult] = useState<OptimizationResult | null>(null);
  const [resultStale, setResultStale] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const builderRef = useRef<HTMLDivElement>(null);
  const manualInputRef = useRef<HTMLDivElement>(null);

  // Load a browser-local draft (workload lines only; never email or company).
  useEffect(() => {
    try {
      const parsed = parseDraft(window.localStorage.getItem(DRAFT_STORAGE_KEY));
      if (parsed && parsed.length > 0) {
        // One-time, post-mount hydration from localStorage. Reading storage in
        // the initial state would cause an SSR/client hydration mismatch.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLines(parsed);
      }
    } catch {
      // Ignore storage access errors (private mode, blocked storage).
    }
    setHydrated(true);
  }, []);

  // Persist workload lines only, after hydration so we never overwrite saved drafts.
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ version: DRAFT_SCHEMA_VERSION, lines, savedAt: new Date().toISOString() }),
      );
    } catch {
      // Storage may be full or blocked; the analyzer still works in memory.
    }
  }, [lines, hydrated]);

  const completeLines = useMemo(() => lines.filter(isCompleteWorkloadLine), [lines]);

  const validation = useMemo(() => {
    const parsedWorkload = workloadSchema.safeParse({ lines });
    const allComplete = completeLines.length === lines.length;
    const catalogue = allComplete
      ? validateLinesAgainstCatalogue(completeLines)
      : { valid: false, errorsByLineId: {}, warningsByLineId: {} };
    const errorsByLine: ErrorsByLine = {};
    const warningsByLine: Record<string, string[]> = { ...catalogue.warningsByLineId };
    const formErrors: string[] = [];

    if (lines.length === 0) {
      formErrors.push("Add at least one workload line to calculate savings.");
    } else {
      for (const line of lines) {
        const current = errorsByLine[line.id] ?? {};
        for (const field of INTAKE_FIELDS) {
          if (line[field] === null) current[field] = MISSING_FIELD_MESSAGES[field];
        }
        if (Object.keys(current).length > 0) errorsByLine[line.id] = current;
      }
      parsedWorkload.error?.issues.forEach((issue) => {
        const [index, field] = issue.path;
        if (typeof index !== "number" || typeof field !== "string") {
          formErrors.push(issue.message);
          return;
        }
        const line = lines[index];
        if (!line) return;
        const current = errorsByLine[line.id] ?? {};
        const fieldKey = field as LineField;
        if (!current[fieldKey]) current[fieldKey] = issue.message;
        errorsByLine[line.id] = current;
      });
    }

    for (const [lineId, messages] of Object.entries(catalogue.errorsByLineId)) {
      const current = errorsByLine[lineId] ?? {};
      if (!current.modelId) current.modelId = messages[0];
      errorsByLine[lineId] = current;
    }

    const valid =
      lines.length > 0 && parsedWorkload.success && catalogue.valid && formErrors.length === 0;
    return { valid, errorsByLine, warningsByLine, formErrors };
  }, [completeLines, lines]);

  const errorCount = useMemo(() => {
    let count = validation.formErrors.length;
    for (const lineErrors of Object.values(validation.errorsByLine)) {
      count += Object.keys(lineErrors).length;
    }
    return count;
  }, [validation]);

  const updateLine = useCallback(
    (lineId: string, patch: Partial<EditableWorkloadLine>, editedField?: LineField) => {
      setLines((prev) => prev.map((line) => (line.id === lineId ? { ...line, ...patch } : line)));
      setResultStale(true);
      if (editedField) {
        const hasPatch = Object.prototype.hasOwnProperty.call(patch, editedField);
        const patchedValue = (patch as Record<string, unknown>)[editedField];
        const nextStatus: FieldStatus = hasPatch && patchedValue === null ? "unknown" : "explicit";
        setReviewByLine((prev) => {
          const entry = prev[lineId];
          if (!entry) return prev;
          return {
            ...prev,
            [lineId]: {
              ...entry,
              statuses: { ...entry.statuses, [editedField]: nextStatus },
            },
          };
        });
      }
    },
    [],
  );

  const removeLine = useCallback((lineId: string) => {
    setLines((prev) => prev.filter((line) => line.id !== lineId));
    setReviewByLine((prev) => {
      if (!(lineId in prev)) return prev;
      const next = { ...prev };
      delete next[lineId];
      return next;
    });
    setResultStale(true);
  }, []);

  const duplicateLine = useCallback(
    (lineId: string) => {
      if (lines.length >= WORKLOAD_LIMITS.maxLines) return;
      const index = lines.findIndex((line) => line.id === lineId);
      if (index < 0) return;
      const source = lines[index]!;
      const copyId = newLineId();
      const copy: EditableWorkloadLine = { ...source, id: copyId };
      setLines((prev) => {
        if (prev.length >= WORKLOAD_LIMITS.maxLines) return prev;
        const at = prev.findIndex((line) => line.id === lineId);
        if (at < 0) return prev;
        const next = [...prev];
        next.splice(at + 1, 0, copy);
        return next;
      });
      setReviewByLine((entries) => {
        const entry = entries[lineId];
        if (!entry) return entries;
        return {
          ...entries,
          [copyId]: {
            statuses: { ...entry.statuses },
            evidence: { ...entry.evidence },
            notes: entry.notes,
          },
        };
      });
      setResultStale(true);
    },
    [lines],
  );

  const addLine = useCallback(() => {
    setLines((prev) =>
      prev.length >= WORKLOAD_LIMITS.maxLines
        ? prev
        : [...prev, createEmptyLine({ id: newLineId() })],
    );
    setResultStale(true);
  }, []);

  const loadSample = useCallback(() => {
    setLines(createSampleLines());
    setReviewByLine({});
    setDraftNotice(null);
    setShowErrors(false);
    setResultStale(true);
  }, []);

  const resetWorkload = useCallback(() => {
    setLines([createEmptyLine({ id: newLineId() })]);
    setReviewByLine({});
    setDraftNotice(null);
    setShowErrors(false);
    setResultStale(true);
  }, []);

  const applyIntake = useCallback((intake: IntakeResult) => {
    const nextLines: EditableWorkloadLine[] = intake.lines.map((entry) => ({ ...entry.line }));
    const reviews: Record<string, ReviewEntry> = {};
    for (const entry of intake.lines) {
      const statuses: Partial<Record<IntakeField, FieldStatus>> = {};
      const evidence: Partial<Record<IntakeField, string>> = {};
      for (const field of INTAKE_FIELDS) {
        const meta = entry.fieldMeta?.[field];
        const supplied = entry.fieldStatuses?.[field] ?? meta?.status;
        const status: FieldStatus =
          supplied ??
          (entry.inferredFields.includes(field)
            ? "inferred"
            : entry.line[field] === null
              ? "unknown"
              : "explicit");
        statuses[field] = status;
        if (meta?.evidence) evidence[field] = meta.evidence;
      }
      reviews[entry.line.id] = { statuses, evidence, notes: entry.notes };
    }
    setLines(nextLines);
    setReviewByLine(reviews);
    setDraftNotice({
      count: intake.lines.length,
      warnings: intake.warnings,
    });
    setShowErrors(false);
    setResult(null);
    setResultStale(false);
    window.setTimeout(() => {
      builderRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }, []);

  const handleDraftReceived = useCallback(
    (intake: IntakeResult) => {
      if (isPristine(lines) || lines.length === 0) {
        applyIntake(intake);
        return;
      }
      setConfirmState({
        title: "Replace your current workload draft?",
        description:
          "The extracted draft will replace the workload lines currently in the builder. Nothing is calculated until you press “Calculate savings”.",
        confirmLabel: "Replace with draft",
        cancelLabel: "Keep current draft",
        onConfirm: () => applyIntake(intake),
      });
    },
    [applyIntake, lines],
  );

  const handleCalculate = useCallback(() => {
    if (!validation.valid) {
      setShowErrors(true);
      window.setTimeout(() => {
        builderRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 30);
      return;
    }
    if (completeLines.length !== lines.length) return;
    const computed = calculateOptimization(completeLines);
    setResult(computed);
    setResultStale(false);
    setShowErrors(false);
    window.setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }, [completeLines, lines.length, validation.valid]);

  const scrollTo = (ref: React.RefObject<HTMLDivElement | null>) => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const totalReview = Object.values(reviewByLine).reduce(
    (sum, entry) =>
      sum +
      Object.values(entry.statuses).filter(
        (status) => status === "inferred" || status === "needs_review",
      ).length,
    0,
  );

  return (
    <>
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />

      <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        {/* Page intro */}
        <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">
              Workload analyzer
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-balance text-slate-950 sm:text-4xl">
              Build a defendable LLM cost plan.
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-pretty text-slate-600">
              Use the optional plain-English draft, or enter the numbers yourself. Review every
              inferred field, then run the deterministic engine. Nothing leaves your browser until
              you choose to save a report or use AI intake.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => scrollTo(manualInputRef)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
              Jump to manual form
            </button>
            <button
              type="button"
              onClick={loadSample}
              data-testid="load-sample"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
              Load sample workload
            </button>
          </div>
        </div>

        <div className="space-y-6">
          <PlainEnglishIntake
            onUseManual={() => scrollTo(manualInputRef)}
            onDraftReceived={handleDraftReceived}
          />

          {/* Manual builder */}
          <section
            ref={manualInputRef}
            aria-labelledby="manual-builder-heading"
            className="scroll-mt-24 rounded-2xl border border-slate-200 bg-slate-100/70 p-3 sm:p-4"
            data-testid="manual-builder"
          >
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-950 text-white">
                    <Calculator className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2
                      id="manual-builder-heading"
                      className="text-lg font-semibold tracking-tight text-slate-950"
                    >
                      Option B · Workload builder{" "}
                      {totalReview > 0 ? `· ${totalReview} fields to review` : ""}
                    </h2>
                    <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
                      Works with no AI key. Enter up to {WORKLOAD_LIMITS.maxLines} workload lines.
                      Input and output tokens are counted per request; shares are applied only to
                      the relevant tokens or requests.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={addLine}
                    disabled={lines.length >= WORKLOAD_LIMITS.maxLines}
                    data-testid="add-line"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add line
                  </button>
                  <button
                    type="button"
                    onClick={resetWorkload}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset
                  </button>
                </div>
              </div>

              {draftNotice ? (
                <div
                  role="status"
                  data-testid="intake-draft-notice"
                  className="animate-rise mt-4 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <Sparkles
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-sm font-semibold text-emerald-950">
                        Draft ready: {draftNotice.count} workload{" "}
                        {draftNotice.count === 1 ? "line" : "lines"} added for review.
                      </p>
                      <p className="mt-1 text-xs leading-5 text-emerald-900/90">
                        Field badges show whether a value was explicitly stated, inferred, unknown,
                        or needs review. Nothing was priced or invented; fill in any empty fields,
                        check the values against your own data, then calculate.
                      </p>
                      {draftNotice.warnings.length > 0 ? (
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-amber-900">
                          {draftNotice.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraftNotice(null)}
                    aria-label="Dismiss AI draft notice"
                    className="rounded-lg p-1 text-emerald-800/60 transition hover:bg-emerald-100 hover:text-emerald-950"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {hydrated ? (
                <p
                  className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-600"
                  data-testid="draft-status"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Draft saved in this browser only (workload lines, no email or company data).
                </p>
              ) : null}

              {showErrors && errorCount > 0 ? (
                <div
                  role="alert"
                  data-testid="validation-summary"
                  className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4"
                >
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-rose-900">
                    <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                    Fix {errorCount} {errorCount === 1 ? "issue" : "issues"} before calculating
                  </p>
                  {validation.formErrors.length > 0 ? (
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-rose-800">
                      {validation.formErrors.map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs leading-5 text-rose-800">
                      Invalid fields are highlighted below with their error message. Common causes:
                      fewer than 1 token, a share above 100%, or input + output tokens exceeding the
                      selected model&apos;s priced context limit.
                    </p>
                  )}
                </div>
              ) : null}
            </div>

            <div ref={builderRef} className="scroll-mt-24 space-y-4 px-0.5 pt-4 pb-0.5 sm:px-1">
              {lines.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
                    <Calculator className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-slate-900">
                    No workload lines yet
                  </h3>
                  <p className="mt-1 max-w-sm text-sm leading-6 text-slate-600">
                    Add a line to describe one AI workload, or load the two-line sample to see the
                    full calculation.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={addLine}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add workload line
                    </button>
                    <button
                      type="button"
                      onClick={loadSample}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      <FlaskConical className="h-4 w-4" aria-hidden="true" />
                      Load sample workload
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {lines.map((line, index) => (
                    <WorkloadLineCard
                      key={line.id}
                      line={line}
                      index={index}
                      errors={showErrors ? (validation.errorsByLine[line.id] ?? {}) : {}}
                      warnings={validation.warningsByLine[line.id] ?? []}
                      statuses={reviewByLine[line.id]?.statuses}
                      evidence={reviewByLine[line.id]?.evidence}
                      notes={reviewByLine[line.id]?.notes}
                      showErrors={showErrors}
                      onChange={(patch, editedField) => updateLine(line.id, patch, editedField)}
                      onRemove={() => removeLine(line.id)}
                      onDuplicate={() => duplicateLine(line.id)}
                    />
                  ))}
                  {lines.length >= WORKLOAD_LIMITS.maxLines ? (
                    <p className="px-1 text-xs text-slate-600">
                      Maximum of {WORKLOAD_LIMITS.maxLines} workload lines reached.
                    </p>
                  ) : null}
                </>
              )}
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-4 sm:px-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="flex items-start gap-2 text-xs leading-5 text-slate-600">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  The engine applies five levers in order — eligible downgrade, caching, batch,
                  easy-request routing, then the labelled 20% committed-capacity assumption. Savings
                  never double-count.
                </p>
                <button
                  type="button"
                  onClick={handleCalculate}
                  data-testid="calculate-button"
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3.5 text-sm font-semibold text-white shadow-sm shadow-emerald-900/20 transition hover:bg-emerald-800"
                >
                  <Calculator className="h-4 w-4" aria-hidden="true" />
                  Calculate savings
                </button>
              </div>
            </div>
          </section>

          {/* Results */}
          <div ref={resultsRef} id="results" className="scroll-mt-24" aria-live="polite">
            {result && !resultStale ? (
              <div className="animate-rise space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">
                      Your cost plan
                    </p>
                    <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
                      Results
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => scrollTo(manualInputRef)}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Edit workload inputs
                  </button>
                </div>
                <ResultsDashboard result={result} mode="app" />
                <ReportActions lines={completeLines as WorkloadLine[]} />
              </div>
            ) : result && resultStale ? (
              <section className="rounded-2xl border border-amber-300 bg-amber-50 p-6 text-center sm:p-10">
                <TriangleAlert className="mx-auto h-8 w-8 text-amber-700" aria-hidden="true" />
                <h2 className="mt-3 text-xl font-semibold tracking-tight text-amber-950">
                  Inputs changed — recalculate to refresh the report
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-amber-900/90">
                  The previous result is hidden so you never share or save a report that does not
                  match the workload on screen.
                </p>
                <button
                  type="button"
                  onClick={handleCalculate}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800"
                >
                  <Calculator className="h-4 w-4" aria-hidden="true" />
                  Recalculate savings
                </button>
              </section>
            ) : (
              <section
                data-testid="results-empty"
                className="dot-grid flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/80 px-6 py-16 text-center"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-950 text-emerald-300">
                  <BarChart3 className="h-7 w-7" aria-hidden="true" />
                </span>
                <h2 className="mt-5 text-xl font-semibold tracking-tight text-slate-950">
                  Your cost plan will appear here
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-600">
                  Enter at least one workload line above and press{" "}
                  <strong>Calculate savings</strong>. You will get current vs. optimized monthly
                  spend, monthly and annual savings, per-line reasons, top eligible alternatives, a
                  lever chart, and every pricing source with its checked date.
                </p>
                <ul className="mt-5 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs text-slate-600">
                  {[
                    "No login or email to calculate",
                    "Low savings reported honestly",
                    "Over $1,000/month unlocks the Meterline conversation",
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
