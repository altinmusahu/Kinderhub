import { z } from "zod"
import { QUALIFICATION_LEVELS, type RatioRules } from "@/lib/ratio-engine"

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM")

const bandSchema = z.object({
  label: z.string().trim().min(1, "Name the age band").max(80),
  min_months: z.number().int().min(0).max(216),
  max_months: z.number().int().min(0).max(216).nullable(),
  children_per_staff: z.number().min(0.5, "At least 0.5 children per staff").max(30),
  weight: z.number().min(0.1).max(5),
}).strict()

/**
 * Bands are sorted, start at 0 months, follow each other without gaps or overlaps, and the last
 * one has no upper limit: every child falls into exactly one band.
 */
export const bandsSchema = z.array(bandSchema).min(1, "Add at least one age band").max(10).superRefine((bands, ctx) => {
  if (bands[0]?.min_months !== 0) ctx.addIssue({ code: "custom", message: "The first age band must start at 0 months" })
  bands.forEach((b, i) => {
    if (b.max_months !== null && b.max_months < b.min_months) {
      ctx.addIssue({ code: "custom", path: [i, "max_months"], message: `${b.label}: the end is before the start` })
    }
    const next = bands[i + 1]
    if (next && (b.max_months === null || next.min_months !== b.max_months + 1)) {
      ctx.addIssue({ code: "custom", path: [i + 1, "min_months"], message: `${next.label} must start the month after ${b.label} ends` })
    }
  })
  if (bands[bands.length - 1]?.max_months !== null) {
    ctx.addIssue({ code: "custom", message: "The last age band must have no upper limit" })
  }
})

export const ratioRulesSchema = z.object({
  bands: bandsSchema,
  location_overrides: z.array(z.object({ location_id: z.string().uuid(), bands: bandsSchema }).strict()).max(50)
    .refine((o) => new Set(o.map((x) => x.location_id)).size === o.length, "One override per location"),
  tight_threshold: z.number().min(0.5).max(1),
  half_day: z.object({ am_until: time, pm_from: time }).strict(),
  staff_factors: z.object(Object.fromEntries(QUALIFICATION_LEVELS.map((q) => [q, z.number().min(0).max(2)])) as Record<(typeof QUALIFICATION_LEVELS)[number], z.ZodNumber>).strict(),
  require_qualified: z.boolean(),
  default_hours: z.object({ opens: time, closes: time }).strict()
    .refine((h) => h.closes > h.opens, "Closing time must be after opening time"),
}).strict() satisfies z.ZodType<RatioRules>
