import { z } from "zod"
import { APP_LANGUAGES } from "@/lib/locale"

const date = z.iso.date("Use YYYY-MM-DD")

/** A report covers at most a year. */
export const MAX_REPORT_DAYS = 366

export const supervisionQuerySchema = z.object({
  location_id: z.string().uuid("Choose a location"),
  from: date,
  to: date,
  lang: z.enum(APP_LANGUAGES).optional(),
}).refine((q) => q.from <= q.to, { message: "The start date must be before the end date", path: ["to"] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < MAX_REPORT_DAYS, { message: "A report covers at most one year", path: ["to"] })

export type SupervisionQuery = z.infer<typeof supervisionQuerySchema>
