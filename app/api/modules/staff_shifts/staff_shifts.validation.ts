import { z } from "zod"
import { SHIFT_STATUSES } from "./staff_shifts.types"

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM")
const uuid = z.string().uuid()

const fields = {
  user_id: uuid,
  location_id: uuid,
  class_id: uuid.nullish().transform((v) => v ?? null),
  /** Local (Europe/Zurich) date and times. A shift ends on the day it starts. */
  date: z.string().date("Use a valid date"),
  start: time,
  end: time,
  break_minutes: z.coerce.number().int().min(0, "Break can't be negative").max(240, "Break is at most 4 hours").default(0),
  status: z.enum(SHIFT_STATUSES, { message: "Unknown shift status" }).default("planned"),
  // Shift notes are visible to everyone with roster access: no health or personal details.
  notes: z.string().trim().max(500, "Keep notes under 500 characters").nullish().transform((v) => v || null),
}

function checkTimes(v: { start?: string; end?: string; break_minutes?: number }, ctx: z.RefinementCtx) {
  if (!v.start || !v.end) return
  const [sh, sm] = v.start.split(":").map(Number)
  const [eh, em] = v.end.split(":").map(Number)
  const length = eh * 60 + em - (sh * 60 + sm)
  if (length <= 0) ctx.addIssue({ code: "custom", path: ["end"], message: "The shift must end after it starts (same day)" })
  else if ((v.break_minutes ?? 0) >= length) ctx.addIssue({ code: "custom", path: ["break_minutes"], message: "The break is longer than the shift" })
}

export const createShiftSchema = z.object(fields).superRefine(checkTimes)
export type CreateShiftInput = z.infer<typeof createShiftSchema>

export const updateShiftSchema = z.object(fields).partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update")
export type UpdateShiftInput = z.infer<typeof updateShiftSchema>

export const weekQuerySchema = z.object({
  location_id: uuid,
  week: z.string().date("Use a valid date").optional(),
})
