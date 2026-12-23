import { z } from "zod";
import { WORKLOAD_LIMITS, workloadLineSchema } from "@/domain/workload/schema";
import { PROVIDER_IDS, QUALITY_REQUIREMENTS, TASK_TYPES } from "@/domain/pricing/types";

export const INTAKE_FIELDS = [
  "providerId",
  "modelId",
  "requestsPerMonth",
  "inputTokensPerRequest",
  "outputTokensPerRequest",
  "taskType",
  "qualityRequirement",
  "repeatedPrefixShare",
  "batchEligibleShare",
] as const;

export type IntakeField = (typeof INTAKE_FIELDS)[number];

export const FIELD_STATUSES = ["explicit", "inferred", "unknown", "needs_review"] as const;

export type FieldStatus = (typeof FIELD_STATUSES)[number];

export const FIELD_STATUS_LABELS: Record<FieldStatus, string> = {
  explicit: "Explicit",
  inferred: "Inferred",
  unknown: "Unknown",
  needs_review: "Needs review",
};

/**
 * What the LLM must return. Numeric fields are validated by Zod after
 * extraction; the model is instructed to flag every estimated field.
 */
export const llmIntakeLineSchema = z.strictObject({
  segment: z.string().min(1).max(240),
  providerId: z.enum(["openai", "anthropic", "google", "mistral", "deepseek", "together"]),
  modelId: z.string().min(1).max(128),
  requestsPerMonth: z.number().finite().int(),
  inputTokensPerRequest: z.number().finite().int(),
  outputTokensPerRequest: z.number().finite().int(),
  taskType: z.enum([
    "chat",
    "classification_extraction",
    "summarisation",
    "code_generation",
    "rag_qa",
    "agentic_multistep",
  ]),
  qualityRequirement: z.enum(["must_stay_frontier", "good_enough", "cheapest_that_works"]),
  repeatedPrefixShare: z.number().finite(),
  batchEligibleShare: z.number().finite(),
  inferredFields: z.array(z.enum(INTAKE_FIELDS)).max(INTAKE_FIELDS.length * 2),
  notes: z.string().max(400),
});

export const llmIntakeOutputSchema = z.strictObject({
  lines: z.array(llmIntakeLineSchema).min(1).max(8),
  warnings: z.array(z.string().max(300)).max(6),
});

export type LlmIntakeOutput = z.infer<typeof llmIntakeOutputSchema>;

const shareSchema = z
  .number()
  .finite()
  .min(0)
  .max(1)
  .refine((value) => Math.abs(value * 10_000 - Math.round(value * 10_000)) < 1e-6, {
    message: "Use at most four decimal places.",
  });

/**
 * Editable draft line. Any field the extractor could not support is left
 * `null` so the reviewer fills it in; nothing is silently defaulted.
 */
export const intakeDraftLineSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "Line id contains unsupported characters."),
  providerId: z.enum(PROVIDER_IDS).nullable(),
  modelId: z.string().min(1).max(128).nullable(),
  requestsPerMonth: z.number().int().min(1).max(WORKLOAD_LIMITS.maxRequestsPerMonth).nullable(),
  inputTokensPerRequest: z
    .number()
    .int()
    .min(1)
    .max(WORKLOAD_LIMITS.maxInputTokensPerRequest)
    .nullable(),
  outputTokensPerRequest: z
    .number()
    .int()
    .min(1)
    .max(WORKLOAD_LIMITS.maxOutputTokensPerRequest)
    .nullable(),
  taskType: z.enum(TASK_TYPES).nullable(),
  qualityRequirement: z.enum(QUALITY_REQUIREMENTS).nullable(),
  repeatedPrefixShare: shareSchema.nullable(),
  batchEligibleShare: shareSchema.nullable(),
});

export type IntakeDraftLine = z.infer<typeof intakeDraftLineSchema>;

export const intakeFieldMetaSchema = z.object({
  value: z.union([z.string(), z.number(), z.null()]),
  status: z.enum(FIELD_STATUSES),
  confidence: z.number().min(0).max(1),
  evidence: z.string().max(200).optional(),
});

export type IntakeFieldMeta = z.infer<typeof intakeFieldMetaSchema>;

/** One extracted line with normalized draft values and review metadata. */
export const intakeLineSchema = z.object({
  line: intakeDraftLineSchema,
  label: z.string().max(240).optional(),
  inferredFields: z.array(z.enum(INTAKE_FIELDS)),
  fieldStatuses: z.record(z.string(), z.enum(FIELD_STATUSES)).optional(),
  fieldMeta: z.record(z.string(), intakeFieldMetaSchema).optional(),
  notes: z.string().max(400),
});

export type IntakeResultLine = z.infer<typeof intakeLineSchema>;

export const intakeResultSchema = z.object({
  lines: z.array(intakeLineSchema).min(1).max(8),
  warnings: z.array(z.string().max(300)).max(8),
});

export type IntakeResult = z.infer<typeof intakeResultSchema>;

export const intakeRequestSchema = z.object({
  description: z
    .string()
    .trim()
    .min(20, "Describe the workload in at least 20 characters.")
    .max(1200, "Keep the description to 1,200 characters or fewer."),
});

export type IntakeRequest = z.infer<typeof intakeRequestSchema>;

export const intakeErrorCodes = [
  "invalid_request",
  "rate_limited",
  "budget_exhausted",
  "budget_unavailable",
  "ai_unavailable",
  "ai_timeout",
  "ai_invalid_output",
  "ai_not_configured",
  "ai_insufficient_context",
  "internal_error",
] as const;

export type IntakeErrorCode = (typeof intakeErrorCodes)[number];

export const apiErrorSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.enum(intakeErrorCodes),
    message: z.string(),
    fallback: z.literal("manual"),
    requestId: z.string().optional(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

export const intakeProviderMetaSchema = z.object({
  provider: z.enum(["gemini", "extractive"]),
  providerLabel: z.string().min(1).max(80),
  fallbackUsed: z.boolean(),
  model: z.string().min(1).max(128).optional(),
});

export type IntakeProviderMeta = z.infer<typeof intakeProviderMetaSchema>;

export const intakeSuccessSchema = z.object({
  ok: z.literal(true),
  data: intakeResultSchema,
  requestId: z.string().optional(),
  provider: intakeProviderMetaSchema.optional(),
});

export type IntakeSuccess = z.infer<typeof intakeSuccessSchema>;
export type IntakeApiResponse = IntakeSuccess | ApiError;

export function isIntakeField(value: string): value is IntakeField {
  return (INTAKE_FIELDS as readonly string[]).includes(value);
}

export function isFieldStatus(value: unknown): value is FieldStatus {
  return typeof value === "string" && (FIELD_STATUSES as readonly string[]).includes(value);
}

export { workloadLineSchema };
