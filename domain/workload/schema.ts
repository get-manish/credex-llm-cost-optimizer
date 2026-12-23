import { z } from "zod";
import {
  PROVIDER_IDS,
  QUALITY_REQUIREMENTS,
  TASK_TYPES,
  type QualityRequirement,
  type TaskType,
} from "@/domain/pricing/types";

export const WORKLOAD_LIMITS = {
  maxLines: 8,
  maxRequestsPerMonth: 100_000_000,
  maxInputTokensPerRequest: 2_000_000,
  maxOutputTokensPerRequest: 2_000_000,
  minTokensPerRequest: 1,
  maxDescriptionLength: 1200,
} as const;

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  chat: "Chat / assistant",
  classification_extraction: "Classification & extraction",
  summarisation: "Summarisation",
  code_generation: "Code generation",
  rag_qa: "RAG question answering",
  agentic_multistep: "Agentic / multi-step",
};

export const QUALITY_REQUIREMENT_LABELS: Record<QualityRequirement, string> = {
  must_stay_frontier: "Must stay frontier",
  good_enough: "Good enough for this task",
  cheapest_that_works: "Cheapest that works",
};

export const QUALITY_REQUIREMENT_HELPERS: Record<QualityRequirement, string> = {
  must_stay_frontier: "Only flagship-tier models for this task are considered.",
  good_enough: "Flagship or mid-tier models for this task are considered.",
  cheapest_that_works: "Any task tier, including small models, is considered.",
};

const shareSchema = z
  .number()
  .finite()
  .min(0, "Enter a share between 0 and 100%.")
  .max(1, "Enter a share between 0 and 100%.")
  .refine((value) => Math.abs(value * 10_000 - Math.round(value * 10_000)) < 1e-6, {
    message: "Use at most four decimal places.",
  });

export const workloadLineSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "Line id contains unsupported characters."),
  providerId: z.enum(PROVIDER_IDS),
  modelId: z.string().min(1).max(128),
  requestsPerMonth: z
    .number()
    .int("Requests per month must be a whole number.")
    .min(1, "Enter at least 1 request per month.")
    .max(WORKLOAD_LIMITS.maxRequestsPerMonth, "Maximum is 100,000,000 requests per month."),
  inputTokensPerRequest: z
    .number()
    .int("Input tokens must be a whole number.")
    .min(WORKLOAD_LIMITS.minTokensPerRequest, "Enter at least 1 input token.")
    .max(WORKLOAD_LIMITS.maxInputTokensPerRequest, "Maximum is 2,000,000 input tokens."),
  outputTokensPerRequest: z
    .number()
    .int("Output tokens must be a whole number.")
    .min(WORKLOAD_LIMITS.minTokensPerRequest, "Enter at least 1 output token.")
    .max(WORKLOAD_LIMITS.maxOutputTokensPerRequest, "Maximum is 2,000,000 output tokens."),
  taskType: z.enum(TASK_TYPES),
  qualityRequirement: z.enum(QUALITY_REQUIREMENTS),
  repeatedPrefixShare: shareSchema,
  batchEligibleShare: shareSchema,
});

/**
 * Editable draft line: every workload field can be absent (`null`) until the
 * reviewer fills it in or chooses an option. Used by the builder and by
 * partial plain-English / AI drafts so unknown values are never invented.
 */
export const editableWorkloadLineSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "Line id contains unsupported characters."),
  providerId: z.enum(PROVIDER_IDS).nullable(),
  modelId: z.string().min(1).max(128).nullable(),
  requestsPerMonth: z
    .number()
    .int("Requests per month must be a whole number.")
    .min(1, "Enter at least 1 request per month.")
    .max(WORKLOAD_LIMITS.maxRequestsPerMonth, "Maximum is 100,000,000 requests per month.")
    .nullable(),
  inputTokensPerRequest: z
    .number()
    .int("Input tokens must be a whole number.")
    .min(WORKLOAD_LIMITS.minTokensPerRequest, "Enter at least 1 input token.")
    .max(WORKLOAD_LIMITS.maxInputTokensPerRequest, "Maximum is 2,000,000 input tokens.")
    .nullable(),
  outputTokensPerRequest: z
    .number()
    .int("Output tokens must be a whole number.")
    .min(WORKLOAD_LIMITS.minTokensPerRequest, "Enter at least 1 output token.")
    .max(WORKLOAD_LIMITS.maxOutputTokensPerRequest, "Maximum is 2,000,000 output tokens.")
    .nullable(),
  taskType: z.enum(TASK_TYPES).nullable(),
  qualityRequirement: z.enum(QUALITY_REQUIREMENTS).nullable(),
  repeatedPrefixShare: shareSchema.nullable(),
  batchEligibleShare: shareSchema.nullable(),
});

export type EditableWorkloadLine = z.infer<typeof editableWorkloadLineSchema>;

export const workloadSchema = z.object({
  lines: z
    .array(workloadLineSchema)
    .min(1, "Add at least one workload line to calculate savings.")
    .max(WORKLOAD_LIMITS.maxLines, `You can add up to ${WORKLOAD_LIMITS.maxLines} workload lines.`),
});

export type WorkloadLine = z.infer<typeof workloadLineSchema>;
export type WorkloadInput = z.infer<typeof workloadSchema>;

export const DRAFT_STORAGE_KEY = "credex.workload-draft.v1";
export const DRAFT_SCHEMA_VERSION = 1;

export const draftSchema = z.object({
  version: z.literal(DRAFT_SCHEMA_VERSION),
  lines: z.array(editableWorkloadLineSchema).max(WORKLOAD_LIMITS.maxLines),
  savedAt: z.string().optional(),
});

export type WorkloadDraft = z.infer<typeof draftSchema>;

export function parseDraft(raw: string | null): EditableWorkloadLine[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = draftSchema.safeParse(parsed);
    if (!result.success) return null;
    return result.data.lines;
  } catch {
    return null;
  }
}

export function isCompleteWorkloadLine(line: EditableWorkloadLine): line is WorkloadLine {
  return workloadLineSchema.safeParse(line).success;
}

/** Create a new line with a collision-resistant, schema-safe id. */
export function newLineId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `line-${crypto.randomUUID()}`;
  }
  return `line-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyLine(defaults?: Partial<WorkloadLine>): WorkloadLine {
  return {
    id: newLineId(),
    providerId: "openai",
    modelId: "openai:gpt-6.3-astra",
    requestsPerMonth: 100_000,
    inputTokensPerRequest: 1_500,
    outputTokensPerRequest: 400,
    taskType: "rag_qa",
    qualityRequirement: "good_enough",
    repeatedPrefixShare: 0.4,
    batchEligibleShare: 0.2,
    ...defaults,
  };
}

/** Example used by the "Load sample workload" action and tests. */
export function createSampleLines(): WorkloadLine[] {
  return [
    {
      id: "sample-support-rag",
      providerId: "openai",
      modelId: "openai:gpt-6.3-astra",
      requestsPerMonth: 300_000,
      inputTokensPerRequest: 1_800,
      outputTokensPerRequest: 450,
      taskType: "rag_qa",
      qualityRequirement: "good_enough",
      repeatedPrefixShare: 0.45,
      batchEligibleShare: 0.25,
    },
    {
      id: "sample-ticket-triage",
      providerId: "anthropic",
      modelId: "anthropic:claude-sonnet-5.6",
      requestsPerMonth: 250_000,
      inputTokensPerRequest: 2_400,
      outputTokensPerRequest: 250,
      taskType: "classification_extraction",
      qualityRequirement: "cheapest_that_works",
      repeatedPrefixShare: 0.6,
      batchEligibleShare: 0.5,
    },
  ];
}

export function getLineErrors(line: WorkloadLine): string[] {
  const result = workloadLineSchema.safeParse(line);
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.message);
}

export { shareSchema };
