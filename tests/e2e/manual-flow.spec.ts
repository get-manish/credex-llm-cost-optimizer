import { expect, test } from "@playwright/test";

test.describe("marketing and content pages", () => {
  test("landing page shows the value proposition, levers, and official sources", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Find the defensible savings",
    );
    await expect(
      page.getByRole("heading", { name: /Five levers, applied in one fixed order/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Six providers\. Published prices/i }),
    ).toBeVisible();
    // The committed-capacity assumption is labelled honestly.
    await expect(page.getByText(/assignment assumption for Meterline/i).first()).toBeVisible();
    // All six providers appear in the official pricing snapshot.
    for (const provider of [
      "OpenAI",
      "Anthropic",
      "Google Gemini",
      "Mistral",
      "DeepSeek",
      "Together AI",
    ]) {
      await expect(
        page.getByRole("heading", { name: provider, exact: true }).first(),
      ).toBeVisible();
    }
    await page.getByRole("link", { name: /Analyze my LLM spend/i }).click();
    await expect(page).toHaveURL(/\/analyze$/);
    await expect(
      page.getByRole("heading", { name: /Build a defendable LLM cost plan/i }),
    ).toBeVisible();
  });

  test("privacy page and custom 404 explain data handling", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Privacy by construction");
    await expect(page.getByText(/never copied into public payloads/i).first()).toBeVisible();

    await page.goto("/this-page-does-not-exist");
    await expect(
      page.getByRole("heading", { name: /couldn.t find that page or report/i }),
    ).toBeVisible();
  });
});

test.describe("manual workload flow (no LLM key required)", () => {
  test("sample workload calculates deterministic results, chart, alternatives, and CTA", async ({
    page,
  }) => {
    await page.goto("/analyze");
    await expect(page.getByTestId("results-empty")).toBeVisible();

    await page.getByTestId("load-sample").click();
    await expect(page.getByTestId("workload-line-0")).toBeVisible();
    await expect(page.getByTestId("workload-line-1")).toBeVisible();

    await page.getByTestId("calculate-button").click();

    await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
    await expect(page.getByTestId("results-empty")).toHaveCount(0);
    await expect(page.getByText("Today, modelled")).toBeVisible();
    await expect(page.getByText("Optimized, modelled")).toBeVisible();
    await expect(page.getByText("Monthly savings", { exact: true })).toBeVisible();
    await expect(page.getByText("Annualized savings", { exact: true })).toBeVisible();

    // High-savings state shows the honest Meterline capacity CTA.
    await expect(page.getByText(/Over \$1,000\/month modelled savings/i)).toBeVisible();
    await expect(
      page.getByRole("img", { name: /Horizontal bar chart of incremental monthly savings/i }),
    ).toBeVisible();

    // Lever table is incrementally attributed and sums to the headline.
    const leverTable = page.getByRole("table", {
      name: /Incremental savings and remaining monthly spend/i,
    });
    await expect(leverTable).toBeVisible();
    await expect(leverTable.getByRole("row")).toHaveCount(7); // header + baseline + 5 levers
    await expect(leverTable.getByText("assumption").first()).toBeVisible();

    // Line-by-line breakdown includes model path, explanations, and up to 3 alternatives.
    await expect(page.getByRole("heading", { name: "Line-by-line breakdown" })).toBeVisible();
    await expect(
      page.getByText("Why this saves money — each step incrementally").first(),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Top eligible alternatives/i }).first(),
    ).toBeVisible();
    await expect(page.getByText(/Official pricing sources/i).first()).toBeVisible();
    await expect(page.getByText(/Assumptions we made/i).first()).toBeVisible();

    // Save actions are available without an email, and persistence fails closed without Supabase.
    await page.getByTestId("save-report-button").click();
    await expect(page.getByText("Public report not saved")).toBeVisible();
    await expect(
      page.getByText(/Report persistence is unavailable|persistence is not configured/i).first(),
    ).toBeVisible();
  });

  test("validation prevents calculation until invalid fields are fixed, and editing invalidates results", async ({
    page,
  }) => {
    await page.goto("/analyze");
    const requests = page.getByLabel(/Requests per month/i).first();
    await requests.fill("0");
    await page.getByTestId("calculate-button").click();
    await expect(page.getByTestId("validation-summary")).toBeVisible();
    await expect(page.getByTestId("validation-summary")).toContainText("Fix");
    await expect(page.getByTestId("results-empty")).toBeVisible();

    await requests.fill("120000");
    await page.getByTestId("calculate-button").click();
    await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();

    // Editing an input after calculating hides stale results until recalculation.
    await requests.fill("130000");
    await expect(page.getByText(/Inputs changed — recalculate/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Results", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: /Recalculate savings/i }).click();
    await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
  });

  test("reports a low-savings state honestly instead of exaggerating", async ({ page }) => {
    await page.goto("/analyze");
    const line = page.getByTestId("workload-line-0");
    await line.getByLabel(/Requests per month/i).fill("2");
    await line.getByLabel(/Input tokens \/ request/i).fill("10");
    await line.getByLabel(/Output tokens \/ request/i).fill("10");
    await line.getByLabel(/Repeated-prefix share/i).fill("0");
    await line.getByLabel(/Batch-eligible share/i).fill("0");
    await line.getByLabel(/Quality requirement/i).selectOption("must_stay_frontier");
    await page.getByTestId("calculate-button").click();
    await expect(
      page.getByRole("heading", { name: /Honestly: there may not be much to save here/i }),
    ).toBeVisible();
    await expect(
      page.getByText(/Low-savings result: under \$50\/month or below 5%/i),
    ).toBeVisible();
  });

  test("draft persists in localStorage without email or company fields", async ({ page }) => {
    await page.goto("/analyze");
    const requests = page.getByLabel(/Requests per month/i).first();
    await requests.fill("222222");
    await expect(page.getByTestId("draft-status")).toBeVisible();
    const raw = await page.evaluate(() => window.localStorage.getItem("credex.workload-draft.v1"));
    expect(raw).toBeTruthy();
    expect(raw).toContain("222222");
    expect(raw).not.toMatch(/email|company/i);

    await page.reload();
    await expect(page.getByLabel(/Requests per month/i).first()).toHaveValue("222222");
  });
});

test.describe("plain-English intake without external AI", () => {
  test("creates a reviewable local draft with field statuses and editable badges", async ({
    page,
  }) => {
    await page.goto("/analyze");
    const textarea = page.getByLabel(/Workload description/i);
    await textarea.fill(
      "We run a support RAG assistant on GPT-6.3 Astra with about 300k requests per month, 1800 input and 450 output tokens each. Around 45% is repeated prefix and 25% could be batched. Quality needs to be good enough.",
    );
    await page.getByRole("button", { name: /Draft fields from description/i }).click();

    await expect(page.getByTestId("intake-draft-notice")).toBeVisible();
    await expect(page.getByTestId("intake-draft-notice")).toContainText(/Draft ready/i);
    await expect(page.getByTestId("provider-indicator")).toContainText(
      /Local deterministic extraction/i,
    );
    await expect(page.getByTestId("intake-error")).toHaveCount(0);

    const line = page.getByTestId("workload-line-0");
    await expect(line.getByLabel(/Requests per month/i)).toHaveValue("300000");
    await expect(line.getByLabel(/Input tokens \/ request/i)).toHaveValue("1800");
    await expect(line.getByLabel(/Output tokens \/ request/i)).toHaveValue("450");
    await expect(line.getByLabel(/Repeated-prefix share/i)).toHaveValue("45");
    await expect(line.getByLabel(/Batch-eligible share/i)).toHaveValue("25");
    await expect(line.getByLabel(/Quality requirement/i)).toHaveValue("good_enough");

    // The provider was inferred from the model and is badged; explicit values are not.
    await expect(line.locator('[data-field-status="inferred"]')).toHaveCount(1);
    await expect(line.locator('[data-field-status="explicit"]').first()).toBeVisible();

    // Editing the inferred provider clears its inferred badge.
    const providerSelect = line.locator('select[id$="-providerId"]');
    await providerSelect.selectOption("anthropic");
    await expect(line.locator('[data-field-status="inferred"]')).toHaveCount(0);
    await providerSelect.selectOption("openai");

    // Description is preserved and the draft calculates normally.
    await expect(textarea).toHaveValue(/support RAG assistant/);
    await page.getByTestId("calculate-button").click();
    await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
  });

  test("keeps unknown fields empty and the manual form available for partial drafts", async ({
    page,
  }) => {
    await page.goto("/analyze");
    await page
      .getByLabel(/Workload description/i)
      .fill("We run a support assistant for our customers.");
    await page.getByRole("button", { name: /Draft fields from description/i }).click();
    await expect(page.getByTestId("intake-draft-notice")).toBeVisible();

    const line = page.getByTestId("workload-line-0");
    await expect(line.getByLabel(/Requests per month/i)).toHaveValue("");
    await expect(line.getByLabel(/Input tokens \/ request/i)).toHaveValue("");
    await expect(line.getByLabel(/Output tokens \/ request/i)).toHaveValue("");
    await expect(line.locator('[data-field-status="unknown"]').first()).toBeVisible();

    await page.getByRole("button", { name: /Skip AI/i }).click();
    await expect(page.getByTestId("manual-builder")).toBeVisible();
    await page.getByTestId("load-sample").click();
    await page.getByTestId("calculate-button").click();
    await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
  });
});

test.describe("public report routes without persistence configured", () => {
  test("invalid report ids render the 404 page", async ({ page }) => {
    const response = await page.goto("/report/not-a-valid-report-id");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: /couldn.t find that page or report/i }),
    ).toBeVisible();
  });

  test("valid report ids fail gracefully when Supabase is not configured", async ({ page }) => {
    await page.goto("/report/00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { name: /temporarily unavailable/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Run a new analysis/i })).toBeVisible();
  });
});
