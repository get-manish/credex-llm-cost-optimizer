import { z } from "zod";

export const MONTHLY_SPEND_BANDS = [
  "under_500",
  "500_2000",
  "2000_10000",
  "10000_plus",
  "prefer_not_to_say",
] as const;

export type MonthlySpendBand = (typeof MONTHLY_SPEND_BANDS)[number];

export const MONTHLY_SPEND_BAND_LABELS: Record<MonthlySpendBand, string> = {
  under_500: "Under $500 / month",
  "500_2000": "$500 – $2,000 / month",
  "2000_10000": "$2,000 – $10,000 / month",
  "10000_plus": "$10,000+ / month",
  prefer_not_to_say: "Prefer not to say",
};

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this to ${max} characters or fewer.`)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined));

export const leadRequestSchema = z.object({
  reportId: z.string().uuid("Report id is invalid."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "Email address is too long.")
    .pipe(z.email("Enter a valid email address.")),
  companyName: optionalTrimmedString(120),
  role: optionalTrimmedString(120),
  monthlySpendBand: z
    .enum(MONTHLY_SPEND_BANDS)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export type LeadRequest = z.infer<typeof leadRequestSchema>;

export const emailStatuses = ["pending", "sent", "failed", "not_configured"] as const;
export type EmailStatus = (typeof emailStatuses)[number];

export const leadSuccessSchema = z.object({
  ok: z.literal(true),
  data: z.object({
    leadId: z.string().uuid(),
    reportId: z.string().uuid(),
    publicPath: z.string(),
    emailStatus: z.enum(["sent", "failed", "not_configured"]),
    message: z.string(),
  }),
});

export type LeadSuccess = z.infer<typeof leadSuccessSchema>;

export const leadErrorCodes = [
  "invalid_request",
  "report_not_found",
  "rate_limited",
  "service_unavailable",
  "internal_error",
] as const;

export type LeadErrorCode = (typeof leadErrorCodes)[number];
