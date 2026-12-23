import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "320px", width: 320, height: 800 },
  { name: "360px", width: 360, height: 800 },
  { name: "375px", width: 375, height: 812 },
  { name: "390px", width: 390, height: 844 },
  { name: "414px", width: 414, height: 896 },
  { name: "768px", width: 768, height: 1024 },
  { name: "1024px", width: 1024, height: 768 },
  { name: "1440px", width: 1440, height: 900 },
];

test.describe("model catalogue responsive layout and PWA assets", () => {
  test("catalogue stays contained, readable, and stable at every breakpoint", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/#pricing-sources");
      await page.evaluate(() => document.fonts.ready);

      const layout = await page.evaluate(() => {
        const root = document.documentElement;
        const articles = Array.from(
          document.querySelectorAll<HTMLElement>("#pricing-sources article"),
        );

        return {
          clientWidth: root.clientWidth,
          scrollWidth: root.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          totalRows: articles.reduce(
            (count, article) => count + article.querySelectorAll("tbody tr").length,
            0,
          ),
          articles: articles.map((article) => {
            const articleRect = article.getBoundingClientRect();
            const region = article.querySelector<HTMLElement>('[role="region"]');
            const table = article.querySelector("table");
            const rows = Array.from(article.querySelectorAll("tbody tr"));
            if (!region || !table) throw new Error("Missing pricing table region");

            const regionRect = region.getBoundingClientRect();
            const rowChecks = rows.map((row) => {
              const cells = Array.from(row.querySelectorAll("td"));
              const name = cells[0]?.querySelector<HTMLElement>("div > span:first-child");
              const modelId = cells[0]?.querySelector<HTMLElement>("span.block");
              const cellRect = cells[0]?.getBoundingClientRect();
              const nameRect = name?.getBoundingClientRect();
              const idRect = modelId?.getBoundingClientRect();
              return {
                cellCount: cells.length,
                inputPrice: cells[2]?.textContent?.trim() ?? "",
                outputPrice: cells[3]?.textContent?.trim() ?? "",
                hasName: Boolean(name?.textContent?.trim()),
                hasModelId: Boolean(modelId?.textContent?.trim()),
                nameContained:
                  Boolean(cellRect && nameRect) &&
                  nameRect!.left >= cellRect!.left - 1 &&
                  nameRect!.right <= cellRect!.right + 1,
                idContained:
                  Boolean(cellRect && idRect && modelId) &&
                  idRect!.left >= cellRect!.left - 1 &&
                  idRect!.right <= cellRect!.right + 1 &&
                  modelId!.scrollWidth <= modelId!.clientWidth + 1,
                nameBeforeId: Boolean(nameRect && idRect) && nameRect!.bottom <= idRect!.top + 1,
              };
            });

            const firstRowInput = region.querySelector<HTMLElement>("tbody tr td:nth-child(3)");
            const firstRowOutput = region.querySelector<HTMLElement>("tbody tr td:nth-child(4)");
            region.scrollLeft = region.scrollWidth;
            const scrolledRegionRect = region.getBoundingClientRect();
            const inputRect = firstRowInput?.getBoundingClientRect();
            const outputRect = firstRowOutput?.getBoundingClientRect();

            return {
              articleContained: articleRect.left >= -1 && articleRect.right <= root.clientWidth + 1,
              regionContained: regionRect.left >= -1 && regionRect.right <= root.clientWidth + 1,
              rowCount: rows.length,
              rowChecks,
              inputAndOutputReachable:
                Boolean(inputRect && outputRect) &&
                inputRect!.left >= scrolledRegionRect.left - 1 &&
                inputRect!.right <= scrolledRegionRect.right + 1 &&
                outputRect!.left >= scrolledRegionRect.left - 1 &&
                outputRect!.right <= scrolledRegionRect.right + 1,
              top: articleRect.top,
              bottom: articleRect.bottom,
            };
          }),
        };
      });

      expect(layout.scrollWidth, `${viewport.name} document width`).toBeLessThanOrEqual(
        layout.clientWidth + 1,
      );
      expect(layout.bodyScrollWidth, `${viewport.name} body width`).toBeLessThanOrEqual(
        layout.clientWidth + 1,
      );
      expect(layout.articles, `${viewport.name} provider cards`).toHaveLength(6);
      expect(layout.totalRows, `${viewport.name} catalogue rows`).toBe(18);

      for (const article of layout.articles) {
        expect(article.articleContained, `${viewport.name} card contained`).toBe(true);
        expect(article.regionContained, `${viewport.name} table region contained`).toBe(true);
        expect(article.inputAndOutputReachable, `${viewport.name} prices reachable`).toBe(true);
        expect(article.rowCount).toBeGreaterThanOrEqual(2);
        for (const row of article.rowChecks) {
          expect(row.cellCount).toBe(4);
          expect(row.hasName).toBe(true);
          expect(row.hasModelId).toBe(true);
          expect(row.nameContained).toBe(true);
          expect(row.idContained).toBe(true);
          expect(row.nameBeforeId).toBe(true);
          expect(row.inputPrice).toMatch(/^\$\d/);
          expect(row.outputPrice).toMatch(/^\$\d/);
        }
      }

      if (viewport.width >= 1024) {
        expect(
          Math.abs(layout.articles[0].top - layout.articles[1].top),
          `${viewport.name} keeps the two-column desktop grid`,
        ).toBeLessThanOrEqual(1);
      } else {
        expect(
          layout.articles[1].top,
          `${viewport.name} stacks provider cards`,
        ).toBeGreaterThanOrEqual(layout.articles[0].bottom - 1);
      }
    }

    expect(consoleErrors).toEqual([]);
  });

  test("manifest, favicon, and install icons are linked, valid, and correctly sized", async ({
    page,
    request,
  }) => {
    await page.goto("/");

    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/manifest.webmanifest",
    );
    await expect(page.locator('link[rel="icon"][href="/favicon.svg"]')).toHaveAttribute(
      "type",
      "image/svg+xml",
    );
    await expect(page.locator('link[rel="shortcut icon"]')).toHaveAttribute("href", "/favicon.ico");
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      "href",
      "/apple-touch-icon.png",
    );

    const manifestResponse = await request.get("/manifest.webmanifest");
    expect(manifestResponse.ok()).toBe(true);
    const manifest = (await manifestResponse.json()) as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      background_color: string;
      theme_color: string;
      orientation: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
    };

    expect(manifest.name).toBe("Meterline LLM Cost Optimizer");
    expect(manifest.short_name).toBe("Meterline");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.orientation).toBe("any");
    expect(manifest.background_color).toBe("#f5f7f5");
    expect(manifest.theme_color).toBe("#0b1220");
    expect(manifest.icons.map((icon) => `${icon.src}:${icon.sizes}:${icon.purpose}`)).toEqual([
      "/icon-192.png:192x192:any",
      "/icon-512.png:512x512:any",
      "/icon-maskable-512.png:512x512:maskable",
    ]);

    const expectedSizes: Record<string, [number, number]> = {
      "/icon-192.png": [192, 192],
      "/icon-512.png": [512, 512],
      "/icon-maskable-512.png": [512, 512],
      "/apple-touch-icon.png": [180, 180],
    };

    for (const [url, expected] of Object.entries(expectedSizes)) {
      const response = await request.get(url);
      expect(response.ok(), url).toBe(true);
      expect(response.headers()["content-type"], url).toContain("image/png");
      const dimensions = await page.evaluate(
        (src) =>
          new Promise<[number, number]>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve([image.naturalWidth, image.naturalHeight]);
            image.onerror = () => reject(new Error(`Failed to load ${src}`));
            image.src = src;
          }),
        url,
      );
      expect(dimensions, url).toEqual(expected);
    }

    for (const url of ["/favicon.ico", "/favicon.svg"]) {
      const response = await request.get(url);
      expect(response.ok(), url).toBe(true);
    }
  });
});
