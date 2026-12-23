import { z } from "zod";

const envSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).optional(),
  // Provider routing: this project's pre-existing AI provider is Gemini, so
  // "existing" is accepted as an alias for "gemini"; resolved duplicates are
  // skipped when building the failover chain.
  AI_PRIMARY_PROVIDER: z.enum(["existing", "gemini", "extractive", "none"]).default("existing"),
  AI_SECONDARY_PROVIDER: z.enum(["existing", "gemini", "extractive", "none"]).default("gemini"),
  AI_FALLBACK_PROVIDER: z.enum(["existing", "gemini", "extractive", "none"]).default("extractive"),
  AI_ENABLE_AUTO_FALLBACK: z.enum(["true", "false"]).default("true"),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(1),
  AI_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(0).max(5_000).default(250),
  AI_MAX_MESSAGE_CHARS: z.coerce.number().int().min(20).max(20_000).default(4_000),
  AI_MAX_HISTORY_MESSAGES: z.coerce.number().int().min(0).max(100).default(20),
  AI_MAX_HISTORY_CHARS: z.coerce.number().int().min(0).max(100_000).default(16_000),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(1).optional(),
  RATE_LIMIT_SALT: z.string().optional(),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).max(10_000).default(10),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(10).max(86_400).default(600),
  LLM_DAILY_BUDGET_MICROS: z.coerce.bigint().default(5_000_000n),
  LLM_INPUT_USD_PER_MILLION: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .default("0.30"),
  LLM_OUTPUT_USD_PER_MILLION: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .default("2.50"),
  LLM_MAX_INPUT_CHARS: z.coerce.number().int().min(20).max(1200).default(1200),
  LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(100).max(2000).default(1200),
  LLM_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30_000).default(20_000),
  ALLOW_IN_MEMORY_RATE_LIMIT: z.enum(["true", "false"]).default("false"),
  TRUST_PROXY_HEADERS: z.enum(["true", "false"]).default("false"),
});

export type AppConfig = z.infer<typeof envSchema>;

let cached: AppConfig | null = null;

/** Parse and cache environment configuration. Throws on malformed values. */
export function getConfig(): AppConfig {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`,
    );
  }
  cached = parsed.data;
  return cached;
}

/** Test helper; never call from request handlers. */
export function resetConfigCacheForTests(): void {
  cached = null;
}

export function getAppUrl(config: AppConfig = getConfig()): string {
  const raw = config.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export function getMissingServiceConfiguration(config: AppConfig = getConfig()): string[] {
  const missing: string[] = [];
  if (!config.SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!config.SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!config.GEMINI_API_KEY) missing.push("GEMINI_API_KEY");
  if (!config.RESEND_API_KEY) missing.push("RESEND_API_KEY");
  if (!config.EMAIL_FROM) missing.push("EMAIL_FROM");
  return missing;
}
