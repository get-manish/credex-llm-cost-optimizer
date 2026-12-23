import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as intakePost } from "@/app/api/intake/route";
import { POST as reportsPost } from "@/app/api/reports/route";
import { resetConfigCacheForTests } from "@/server/config";
import { resetSupabaseClientsForTests } from "@/server/db/supabase";
import { resetDevRateLimiterForTests } from "@/server/security/rate-limit";
import { createSampleLines } from "@/domain/workload/schema";

const MANAGED_ENV = [
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "AI_PRIMARY_PROVIDER",
  "AI_SECONDARY_PROVIDER",
  "AI_FALLBACK_PROVIDER",
  "AI_ENABLE_AUTO_FALLBACK",
  "AI_MAX_RETRIES",
  "AI_RETRY_BASE_DELAY_MS",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_ANON_KEY",
  "ALLOW_IN_MEMORY_RATE_LIMIT",
  "RATE_LIMIT_MAX_REQUESTS",
  "RATE_LIMIT_WINDOW_SECONDS",
  "LLM_DAILY_BUDGET_MICROS",
] as const;

const savedEnv: Partial<Record<(typeof MANAGED_ENV)[number], string>> = {};

function clearManagedEnv() {
  for (const key of MANAGED_ENV) delete process.env[key];
  resetConfigCacheForTests();
  resetSupabaseClientsForTests();
  resetDevRateLimiterForTests();
}

function intakeRequest(description: string, ip = "203.0.113.10") {
  return new Request("http://localhost/api/intake", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-real-ip": ip,
    },
    body: JSON.stringify({ description }),
  });
}

describe("API fail-closed behaviour without credentials", () => {
  beforeEach(() => {
    for (const key of MANAGED_ENV) savedEnv[key] = process.env[key];
    clearManagedEnv();
  });

  afterEach(() => {
    for (const key of MANAGED_ENV) {
      const value = savedEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    clearManagedEnv();
  });

  it("rejects an invalid intake request before checking services", async () => {
    const response = await intakePost(intakeRequest("too short"));
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.fallback).toBe("manual");
  });

  it("fails closed with a manual fallback when no shared rate limiter is configured", async () => {
    const response = await intakePost(
      intakeRequest("A detailed description of a RAG workload that is long enough to validate."),
    );
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error.fallback).toBe("manual");
    expect(body.error.message).toMatch(/manual form/i);
  });

  it("reports AI intake as not configured when Gemini is missing and auto fallback is disabled", async () => {
    process.env.ALLOW_IN_MEMORY_RATE_LIMIT = "true";
    process.env.AI_ENABLE_AUTO_FALLBACK = "false";
    resetConfigCacheForTests();
    const response = await intakePost(
      intakeRequest("A detailed description of a RAG workload that is long enough to validate."),
    );
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("ai_not_configured");
    expect(body.error.fallback).toBe("manual");
  });

  it("uses the deterministic extractive fallback when Gemini is missing and explicit facts are present", async () => {
    process.env.ALLOW_IN_MEMORY_RATE_LIMIT = "true";
    resetConfigCacheForTests();
    const response = await intakePost(
      intakeRequest(
        "Support RAG on GPT-6.3 Astra with 300k requests per month, 1800 input tokens and 450 output tokens per request. 45% repeated prefix and 25% batch eligible.",
      ),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.provider).toMatchObject({
      provider: "extractive",
      fallbackUsed: true,
      model: "extractive",
    });
    expect(body.data.lines).toHaveLength(1);
    expect(body.data.lines[0].line).toMatchObject({
      providerId: "openai",
      modelId: "openai:gpt-6.3-astra",
      requestsPerMonth: 300_000,
      inputTokensPerRequest: 1_800,
      outputTokensPerRequest: 450,
      repeatedPrefixShare: 0.45,
      batchEligibleShare: 0.25,
    });
    // Inferred fields are exposed for review, and no paid LLM budget was needed.
    expect(body.data.lines[0].inferredFields).toContain("taskType");
    expect(body.data.warnings.join(" ")).toMatch(/deterministic parsing/i);
  });

  it("returns 422 ai_insufficient_context when fallback cannot find explicit workload facts", async () => {
    process.env.ALLOW_IN_MEMORY_RATE_LIMIT = "true";
    resetConfigCacheForTests();
    const response = await intakePost(
      intakeRequest("We run a support assistant for our customers every day."),
    );
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("ai_insufficient_context");
    expect(body.error.fallback).toBe("manual");
    expect(body.error.message).toMatch(/does not explicitly include/i);
    expect(body.error.message).toMatch(/No values were invented/i);
  });

  it("fails closed before any LLM call when budget accounting (Supabase) is unavailable", async () => {
    process.env.ALLOW_IN_MEMORY_RATE_LIMIT = "true";
    process.env.GEMINI_API_KEY = "test-gemini-key-not-real";
    resetConfigCacheForTests();
    const response = await intakePost(
      intakeRequest("A detailed description of a RAG workload that is long enough to validate."),
    );
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("budget_unavailable");
    expect(body.error.fallback).toBe("manual");
    expect(body.error.message).toMatch(/no AI request was made/i);
  });

  it("rate-limits repeated intake requests per IP and returns Retry-After", async () => {
    process.env.ALLOW_IN_MEMORY_RATE_LIMIT = "true";
    process.env.RATE_LIMIT_MAX_REQUESTS = "1";
    resetConfigCacheForTests();
    const description =
      "Support RAG on GPT-6.2 Sol, 100k requests a month, 1200 input tokens and 250 output tokens.";
    const first = await intakePost(intakeRequest(description, "203.0.113.20"));
    expect(first.status).toBe(200); // passes rate limit and uses extractive fallback
    const second = await intakePost(intakeRequest(description, "203.0.113.20"));
    expect(second.status).toBe(429);
    expect(second.headers.get("retry-after")).toBeTruthy();
    const secondBody = await second.json();
    expect(secondBody.error.code).toBe("rate_limited");
    expect(secondBody.error.fallback).toBe("manual");

    // A different IP has its own bucket.
    const otherIp = await intakePost(intakeRequest(description, "203.0.113.21"));
    expect(otherIp.status).toBe(200);
  });

  it("returns 422 for invalid report payloads and 503 when persistence is not configured", async () => {
    const invalid = await reportsPost(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lines: [] }),
      }),
    );
    expect(invalid.status).toBe(422);
    expect((await invalid.json()).error.code).toBe("invalid_request");

    const valid = await reportsPost(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lines: createSampleLines() }),
      }),
    );
    expect(valid.status).toBe(503);
    const body = await valid.json();
    expect(body.error.code).toBe("persistence_unavailable");
  });
});
