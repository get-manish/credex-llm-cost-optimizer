import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as leadsPost } from "@/app/api/leads/route";
import { GET as reportGet } from "@/app/api/reports/[reportId]/route";
import { resetConfigCacheForTests } from "@/server/config";
import { resetSupabaseClientsForTests } from "@/server/db/supabase";
import { resetDevRateLimiterForTests } from "@/server/security/rate-limit";

const MANAGED_ENV = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_ANON_KEY",
  "ALLOW_IN_MEMORY_RATE_LIMIT",
  "RATE_LIMIT_MAX_REQUESTS",
  "RATE_LIMIT_WINDOW_SECONDS",
  "RESEND_API_KEY",
  "EMAIL_FROM",
] as const;

const savedEnv: Partial<Record<(typeof MANAGED_ENV)[number], string>> = {};

function reset(): void {
  for (const key of MANAGED_ENV) delete process.env[key];
  resetConfigCacheForTests();
  resetSupabaseClientsForTests();
  resetDevRateLimiterForTests();
}

const REPORT_ID = "6f0f0c5e-7a1e-4a9b-9d2e-1a2b3c4d5e6f";

function leadRequest(overrides: Record<string, unknown> = {}, ip = "203.0.113.30") {
  return new Request("http://localhost/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": ip },
    body: JSON.stringify({
      reportId: REPORT_ID,
      email: "private.person@example-corp.test",
      companyName: "Secret Widgets Incorporated",
      ...overrides,
    }),
  });
}

describe("lead capture and public report API routes", () => {
  beforeEach(() => {
    for (const key of MANAGED_ENV) savedEnv[key] = process.env[key];
    reset();
  });

  afterEach(() => {
    for (const key of MANAGED_ENV) {
      const value = savedEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    reset();
  });

  it("rejects invalid lead payloads with 422 before rate limiting or persistence", async () => {
    const badEmail = await leadsPost(leadRequest({ email: "not-an-email" }));
    expect(badEmail.status).toBe(422);
    expect((await badEmail.json()).error.code).toBe("invalid_request");

    const badId = await leadsPost(leadRequest({ reportId: "not-a-uuid" }));
    expect(badId.status).toBe(422);

    const badBand = await leadsPost(leadRequest({ monthlySpendBand: "unlimited" }));
    expect(badBand.status).toBe(422);
  });

  it("fails closed when no shared rate limiter is configured", async () => {
    const response = await leadsPost(leadRequest());
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("service_unavailable");
    expect(body.error.message).toMatch(/abuse protection/i);
  });

  it("rate-limits repeated lead submissions per IP before checking the report", async () => {
    process.env.ALLOW_IN_MEMORY_RATE_LIMIT = "true";
    process.env.RATE_LIMIT_MAX_REQUESTS = "2";
    resetConfigCacheForTests();

    // First two pass the limiter, then fail closed because Supabase is absent.
    const first = await leadsPost(leadRequest({}, "203.0.113.40"));
    expect(first.status).toBe(503);
    const second = await leadsPost(leadRequest({}, "203.0.113.40"));
    expect(second.status).toBe(503);
    const third = await leadsPost(leadRequest({}, "203.0.113.40"));
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBeTruthy();
    const body = await third.json();
    expect(body.error.code).toBe("rate_limited");
    // The response never echoes the submitted email or company.
    expect(JSON.stringify(body)).not.toContain("private.person");
    expect(JSON.stringify(body)).not.toContain("Secret Widgets");

    // A different IP has its own bucket.
    const other = await leadsPost(leadRequest({}, "203.0.113.41"));
    expect(other.status).toBe(503);
  });

  it("returns 404 for malformed report ids and 503 for valid ids without persistence", async () => {
    const malformed = await reportGet(new Request("http://localhost/api/reports/not-a-uuid"), {
      params: Promise.resolve({ reportId: "not-a-uuid" }),
    });
    expect(malformed.status).toBe(404);
    expect((await malformed.json()).error.code).toBe("report_not_found");

    const valid = await reportGet(new Request(`http://localhost/api/reports/${REPORT_ID}`), {
      params: Promise.resolve({ reportId: REPORT_ID }),
    });
    expect(valid.status).toBe(503);
    expect((await valid.json()).error.code).toBe("persistence_unavailable");
  });
});
