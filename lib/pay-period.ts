// salary_tracking.pay_period. Pure — shared by the salary module and client components.
export const PAY_PERIODS = ["monthly", "hourly", "yearly"] as const
export type PayPeriod = typeof PAY_PERIODS[number]

export const DEFAULT_PAY_PERIOD: PayPeriod = "monthly"

const LABELS: Record<PayPeriod, { option: string; per: string; short: string }> = {
  monthly: { option: "Monthly", per: "per month", short: "/ mo" },
  hourly:  { option: "Hourly",  per: "per hour",  short: "/ hr" },
  yearly:  { option: "Yearly",  per: "per year",  short: "/ yr" },
}

function normalize(period: string | null | undefined): PayPeriod {
  return (PAY_PERIODS as readonly string[]).includes(period ?? "") ? (period as PayPeriod) : DEFAULT_PAY_PERIOD
}

export function payPeriodOption(period: string | null | undefined): string { return LABELS[normalize(period)].option }
/** "per month" */
export function payPeriodPer(period: string | null | undefined): string { return LABELS[normalize(period)].per }
/** "/ mo" */
export function payPeriodShort(period: string | null | undefined): string { return LABELS[normalize(period)].short }
