import OpenGraphImage from "./opengraph-image";

export const runtime = "nodejs";
export const alt = "Meterline LLM cost optimization report";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Twitter/X card image. Reuses the same privacy-safe OG renderer, which reads
 * only the allowlisted public report totals.
 */
export default async function TwitterImage({ params }: { params: Promise<{ reportId: string }> }) {
  return OpenGraphImage({ params });
}
