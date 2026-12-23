"use client";

import { Copy, ExternalLink, Sparkles, Trash2 } from "lucide-react";
import { FIELD_STATUS_LABELS, type FieldStatus, type IntakeField } from "@/domain/intake/schema";
import type { CatalogueModel, ProviderId, TaskType } from "@/domain/pricing/types";
import {
  getModel,
  getModelsGroupedByProvider,
  getProviderModels,
  getTaskTier,
  PRICING_CHECKED_DATE,
} from "@/domain/pricing/catalogue";
import { MODEL_TIER_LABELS } from "@/domain/tiers/model-tiers";
import {
  QUALITY_REQUIREMENT_HELPERS,
  QUALITY_REQUIREMENT_LABELS,
  TASK_TYPE_LABELS,
  WORKLOAD_LIMITS,
  type EditableWorkloadLine,
} from "@/domain/workload/schema";
import { PROVIDER_IDS, QUALITY_REQUIREMENTS, TASK_TYPES } from "@/domain/pricing/types";

export type LineField =
  | "providerId"
  | "modelId"
  | "requestsPerMonth"
  | "inputTokensPerRequest"
  | "outputTokensPerRequest"
  | "taskType"
  | "qualityRequirement"
  | "repeatedPrefixShare"
  | "batchEligibleShare";

const PROVIDER_GROUPS = getModelsGroupedByProvider();

const STATUS_STYLES: Record<FieldStatus, string> = {
  explicit: "border-emerald-300 bg-emerald-50 text-emerald-800",
  inferred: "border-amber-300 bg-amber-50 text-amber-800",
  unknown: "border-slate-300 bg-slate-100 text-slate-700",
  needs_review: "border-rose-300 bg-rose-50 text-rose-800",
};

function FieldStatusBadge({ status, evidence }: { status?: FieldStatus; evidence?: string }) {
  if (!status) return null;
  return (
    <span
      title={evidence}
      data-field-status={status}
      className={`ml-1.5 inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 align-middle text-[10px] font-semibold tracking-wide uppercase ${STATUS_STYLES[status]}`}
    >
      {status === "inferred" || status === "needs_review" ? (
        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
      ) : null}
      {FIELD_STATUS_LABELS[status]}
    </span>
  );
}

function ErrorText({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 text-xs font-medium text-rose-700">
      {message}
    </p>
  );
}

function modelSummary(model: CatalogueModel, task: TaskType): string {
  const tier = getTaskTier(model.id, task);
  return `${model.displayName} — ${MODEL_TIER_LABELS[tier]} · $${model.pricing.inputUsdPerMillion}/$${model.pricing.outputUsdPerMillion} per 1M in/out`;
}

export function WorkloadLineCard({
  line,
  index,
  errors,
  warnings,
  statuses,
  evidence,
  notes,
  showErrors,
  onChange,
  onRemove,
  onDuplicate,
}: {
  line: EditableWorkloadLine;
  index: number;
  errors: Partial<Record<LineField, string>>;
  warnings: string[];
  statuses?: Partial<Record<IntakeField, FieldStatus>>;
  evidence?: Partial<Record<IntakeField, string>>;
  notes?: string;
  showErrors: boolean;
  onChange: (patch: Partial<EditableWorkloadLine>, editedField?: LineField) => void;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const fieldId = (field: string) => `line-${line.id}-${field}`;
  const visibleError = (field: LineField) => (showErrors ? errors[field] : undefined);
  const fieldBadge = (field: IntakeField) => (
    <FieldStatusBadge status={statuses?.[field]} evidence={evidence?.[field]} />
  );
  const selectedModel = line.modelId ? getModel(line.modelId) : undefined;
  const providerModels = line.providerId ? getProviderModels(line.providerId as ProviderId) : [];
  const taskTier =
    selectedModel && selectedModel.providerId === line.providerId && line.taskType !== null
      ? getTaskTier(selectedModel.id, line.taskType)
      : null;
  const reviewCount = Object.values(statuses ?? {}).filter(
    (status) => status === "inferred" || status === "needs_review",
  ).length;
  const unknownCount = Object.values(statuses ?? {}).filter(
    (status) => status === "unknown",
  ).length;

  const inputClass = (field: LineField) =>
    `mt-1.5 w-full rounded-xl border bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition placeholder:text-slate-600 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none ${
      visibleError(field) ? "border-rose-400 bg-rose-50/30" : "border-slate-300"
    }`;

  const handleNumber = (
    field: "requestsPerMonth" | "inputTokensPerRequest" | "outputTokensPerRequest",
    raw: string,
  ) => {
    if (raw === "") {
      onChange({ [field]: null }, field);
      return;
    }
    const value = Number(raw);
    onChange({ [field]: Number.isFinite(value) ? Math.trunc(value) : null }, field);
  };

  const handleShare = (field: "repeatedPrefixShare" | "batchEligibleShare", raw: string) => {
    if (raw === "") {
      onChange({ [field]: null }, field);
      return;
    }
    const percent = Number(raw);
    onChange({ [field]: Number.isFinite(percent) ? percent / 100 : null }, field);
  };

  const shareValue = (value: number | null) =>
    value === null ? "" : Number((value * 100).toFixed(2));

  return (
    <article
      className="rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50"
      aria-labelledby={`line-heading-${line.id}`}
      data-testid={`workload-line-${index}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={`line-heading-${line.id}`} className="text-sm font-semibold text-slate-950">
              Workload line {index + 1}
            </h3>
            {taskTier ? (
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                Task tier: {MODEL_TIER_LABELS[taskTier]}
              </span>
            ) : null}
            {reviewCount > 0 || unknownCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Draft review · {reviewCount} to check
                {unknownCount > 0 ? ` · ${unknownCount} unknown` : ""}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-slate-600">
            All prices USD per 1M tokens · checked {PRICING_CHECKED_DATE}. Explicit, inferred,
            unknown, and needs-review fields are badged; editing a field marks it explicit.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onDuplicate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
            aria-label={`Duplicate workload line ${index + 1}`}
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            Duplicate
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
            aria-label={`Remove workload line ${index + 1}`}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Remove
          </button>
        </div>
      </div>

      <div className="space-y-5 p-4 sm:p-5">
        {notes ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-5 text-amber-900">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <p>
              <span className="font-semibold">Draft note to review:</span> {notes}
            </p>
          </div>
        ) : null}

        {/* Provider + model */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor={fieldId("providerId")} className="text-xs font-semibold text-slate-700">
              Provider
              {fieldBadge("providerId")}
            </label>
            <select
              id={fieldId("providerId")}
              value={line.providerId ?? ""}
              onChange={(event) => {
                const value = event.target.value;
                if (!value) return;
                const providerId = value as ProviderId;
                const firstModel = getProviderModels(providerId)[0];
                onChange(
                  {
                    providerId,
                    modelId: firstModel?.id ?? line.modelId,
                  },
                  "providerId",
                );
                if (firstModel) onChange({ modelId: firstModel.id }, "modelId");
              }}
              className={inputClass("providerId")}
              aria-invalid={Boolean(visibleError("providerId"))}
              aria-describedby={
                visibleError("providerId") ? fieldId("providerId-error") : undefined
              }
            >
              {line.providerId === null ? (
                <option value="">Unknown — choose a provider</option>
              ) : null}
              {PROVIDER_IDS.map((providerId) => {
                const group = PROVIDER_GROUPS.find((entry) => entry.providerId === providerId);
                return (
                  <option key={providerId} value={providerId}>
                    {group?.providerName ?? providerId}
                  </option>
                );
              })}
            </select>
            <ErrorText id={fieldId("providerId-error")} message={visibleError("providerId")} />
          </div>

          <div>
            <label htmlFor={fieldId("modelId")} className="text-xs font-semibold text-slate-700">
              Current model
              {fieldBadge("modelId")}
            </label>
            <select
              id={fieldId("modelId")}
              value={line.modelId ?? ""}
              onChange={(event) => {
                const modelId = event.target.value;
                if (!modelId) return;
                const model = getModel(modelId);
                onChange(
                  {
                    modelId,
                    ...(model ? { providerId: model.providerId } : {}),
                  },
                  "modelId",
                );
              }}
              className={inputClass("modelId")}
              aria-invalid={Boolean(visibleError("modelId"))}
              aria-describedby={fieldId("modelId-help")}
            >
              {line.modelId === null ? (
                <option value="">Unknown — choose a supported model</option>
              ) : null}
              {line.modelId !== null && !selectedModel ? (
                <option value={line.modelId}>
                  {line.modelId} — not in the verified pricing catalogue
                </option>
              ) : null}
              {providerModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {modelSummary(model, line.taskType ?? "chat")}
                </option>
              ))}
            </select>
            <ErrorText id={fieldId("modelId-error")} message={visibleError("modelId")} />
            <div
              id={fieldId("modelId-help")}
              className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-5 text-slate-600"
            >
              {selectedModel ? (
                <>
                  <span className="font-medium text-slate-800">
                    {selectedModel.pricingNotes[0]}
                  </span>
                  <br />
                  Priced context limit:{" "}
                  {selectedModel.effectiveContextTokens.toLocaleString("en-US")} tokens (input +
                  output).{" "}
                  {selectedModel.pricing.cache
                    ? "Prompt caching available."
                    : "Prompt caching not modelled."}{" "}
                  {selectedModel.pricing.batch
                    ? "Batch pricing available."
                    : "No batch pricing modelled."}{" "}
                  <a
                    href={selectedModel.pricingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 rounded font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-900"
                  >
                    Official source
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </a>
                </>
              ) : (
                "Choose a model from the catalogue."
              )}
              {selectedModel?.availabilityNote ? (
                <>
                  <br />
                  <span className="font-medium text-amber-800">
                    {selectedModel.availabilityNote}
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <div>
            <label htmlFor={fieldId("taskType")} className="text-xs font-semibold text-slate-700">
              Task type
              {fieldBadge("taskType")}
            </label>
            <select
              id={fieldId("taskType")}
              value={line.taskType ?? ""}
              onChange={(event) => {
                if (!event.target.value) return;
                onChange({ taskType: event.target.value as TaskType }, "taskType");
              }}
              className={inputClass("taskType")}
              aria-invalid={Boolean(visibleError("taskType"))}
            >
              {line.taskType === null ? (
                <option value="">Unknown — choose a task type</option>
              ) : null}
              {TASK_TYPES.map((task) => (
                <option key={task} value={task}>
                  {TASK_TYPE_LABELS[task]}
                </option>
              ))}
            </select>
            <ErrorText id={fieldId("taskType-error")} message={visibleError("taskType")} />
          </div>

          <div>
            <label
              htmlFor={fieldId("qualityRequirement")}
              className="text-xs font-semibold text-slate-700"
            >
              Quality requirement
              {fieldBadge("qualityRequirement")}
            </label>
            <select
              id={fieldId("qualityRequirement")}
              value={line.qualityRequirement ?? ""}
              onChange={(event) => {
                if (!event.target.value) return;
                onChange(
                  {
                    qualityRequirement: event.target
                      .value as EditableWorkloadLine["qualityRequirement"],
                  },
                  "qualityRequirement",
                );
              }}
              className={inputClass("qualityRequirement")}
              aria-invalid={Boolean(visibleError("qualityRequirement"))}
              aria-describedby={fieldId("qualityRequirement-help")}
            >
              {line.qualityRequirement === null ? (
                <option value="">Unknown — choose a quality requirement</option>
              ) : null}
              {QUALITY_REQUIREMENTS.map((requirement) => (
                <option key={requirement} value={requirement}>
                  {QUALITY_REQUIREMENT_LABELS[requirement]}
                </option>
              ))}
            </select>
            <p
              id={fieldId("qualityRequirement-help")}
              className="mt-1.5 text-[11px] leading-5 text-slate-600"
            >
              {line.qualityRequirement
                ? QUALITY_REQUIREMENT_HELPERS[line.qualityRequirement]
                : "Choose the minimum quality level this workload needs."}
            </p>
            <ErrorText
              id={fieldId("qualityRequirement-error")}
              message={visibleError("qualityRequirement")}
            />
          </div>
        </div>

        {/* Volume + tokens */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label
              htmlFor={fieldId("requestsPerMonth")}
              className="text-xs font-semibold text-slate-700"
            >
              Requests per month
              {fieldBadge("requestsPerMonth")}
            </label>
            <input
              id={fieldId("requestsPerMonth")}
              type="number"
              inputMode="numeric"
              min={1}
              max={WORKLOAD_LIMITS.maxRequestsPerMonth}
              step={1}
              value={line.requestsPerMonth ?? ""}
              onFocus={(event) => event.currentTarget.select()}
              placeholder="Not stated — enter a value"
              onChange={(event) => handleNumber("requestsPerMonth", event.target.value)}
              className={inputClass("requestsPerMonth")}
              aria-invalid={Boolean(visibleError("requestsPerMonth"))}
              aria-describedby={
                visibleError("requestsPerMonth") ? fieldId("requestsPerMonth-error") : undefined
              }
            />
            <ErrorText
              id={fieldId("requestsPerMonth-error")}
              message={visibleError("requestsPerMonth")}
            />
          </div>

          <div>
            <label
              htmlFor={fieldId("inputTokensPerRequest")}
              className="text-xs font-semibold text-slate-700"
            >
              Input tokens / request
              {fieldBadge("inputTokensPerRequest")}
            </label>
            <input
              id={fieldId("inputTokensPerRequest")}
              type="number"
              inputMode="numeric"
              min={1}
              max={WORKLOAD_LIMITS.maxInputTokensPerRequest}
              step={1}
              value={line.inputTokensPerRequest ?? ""}
              onFocus={(event) => event.currentTarget.select()}
              placeholder="Not stated — enter a value"
              onChange={(event) => handleNumber("inputTokensPerRequest", event.target.value)}
              className={inputClass("inputTokensPerRequest")}
              aria-invalid={Boolean(visibleError("inputTokensPerRequest"))}
              aria-describedby={
                visibleError("inputTokensPerRequest")
                  ? fieldId("inputTokensPerRequest-error")
                  : undefined
              }
            />
            <ErrorText
              id={fieldId("inputTokensPerRequest-error")}
              message={visibleError("inputTokensPerRequest")}
            />
          </div>

          <div>
            <label
              htmlFor={fieldId("outputTokensPerRequest")}
              className="text-xs font-semibold text-slate-700"
            >
              Output tokens / request
              {fieldBadge("outputTokensPerRequest")}
            </label>
            <input
              id={fieldId("outputTokensPerRequest")}
              type="number"
              inputMode="numeric"
              min={1}
              max={WORKLOAD_LIMITS.maxOutputTokensPerRequest}
              step={1}
              value={line.outputTokensPerRequest ?? ""}
              onFocus={(event) => event.currentTarget.select()}
              placeholder="Not stated — enter a value"
              onChange={(event) => handleNumber("outputTokensPerRequest", event.target.value)}
              className={inputClass("outputTokensPerRequest")}
              aria-invalid={Boolean(visibleError("outputTokensPerRequest"))}
              aria-describedby={
                visibleError("outputTokensPerRequest")
                  ? fieldId("outputTokensPerRequest-error")
                  : undefined
              }
            />
            <ErrorText
              id={fieldId("outputTokensPerRequest-error")}
              message={visibleError("outputTokensPerRequest")}
            />
          </div>
        </div>

        {/* Shares */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={fieldId("repeatedPrefixShare")}
              className="text-xs font-semibold text-slate-700"
            >
              Repeated-prefix share
              {fieldBadge("repeatedPrefixShare")}
            </label>
            <div className="relative">
              <input
                id={fieldId("repeatedPrefixShare")}
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step={1}
                value={shareValue(line.repeatedPrefixShare)}
                onFocus={(event) => event.currentTarget.select()}
                placeholder="Not stated"
                onChange={(event) => handleShare("repeatedPrefixShare", event.target.value)}
                className={`${inputClass("repeatedPrefixShare")} pr-9`}
                aria-invalid={Boolean(visibleError("repeatedPrefixShare"))}
                aria-describedby={`${fieldId("repeatedPrefixShare-help")} ${
                  visibleError("repeatedPrefixShare") ? fieldId("repeatedPrefixShare-error") : ""
                }`}
              />
              <span className="pointer-events-none absolute top-1/2 right-3.5 translate-y-[1px] text-xs text-slate-600">
                %
              </span>
            </div>
            <p
              id={fieldId("repeatedPrefixShare-help")}
              className="mt-1.5 text-[11px] leading-5 text-slate-600"
            >
              Share of input tokens that repeat across requests (system prompt, retrieved context).
              0–100%.
            </p>
            <ErrorText
              id={fieldId("repeatedPrefixShare-error")}
              message={visibleError("repeatedPrefixShare")}
            />
          </div>

          <div>
            <label
              htmlFor={fieldId("batchEligibleShare")}
              className="text-xs font-semibold text-slate-700"
            >
              Batch-eligible share
              {fieldBadge("batchEligibleShare")}
            </label>
            <div className="relative">
              <input
                id={fieldId("batchEligibleShare")}
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step={1}
                value={shareValue(line.batchEligibleShare)}
                onFocus={(event) => event.currentTarget.select()}
                placeholder="Not stated"
                onChange={(event) => handleShare("batchEligibleShare", event.target.value)}
                className={`${inputClass("batchEligibleShare")} pr-9`}
                aria-invalid={Boolean(visibleError("batchEligibleShare"))}
                aria-describedby={`${fieldId("batchEligibleShare-help")} ${
                  visibleError("batchEligibleShare") ? fieldId("batchEligibleShare-error") : ""
                }`}
              />
              <span className="pointer-events-none absolute top-1/2 right-3.5 translate-y-[1px] text-xs text-slate-600">
                %
              </span>
            </div>
            <p
              id={fieldId("batchEligibleShare-help")}
              className="mt-1.5 text-[11px] leading-5 text-slate-600"
            >
              Share of requests that can wait for asynchronous batch processing (not real-time
              chat). 0–100%.
            </p>
            <ErrorText
              id={fieldId("batchEligibleShare-error")}
              message={visibleError("batchEligibleShare")}
            />
          </div>
        </div>

        {warnings.length > 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-900">
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
}
