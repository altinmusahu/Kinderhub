import { z } from "zod"
import { pickedUpBySchema } from "../kid_care/kid_care.validation"

// check_out_to / back_up_check_out_to are no longer accepted from the client: check-out records
// the person chosen from the authorised list (picked_up_by), re-checked on the server.
export const upsertKidAttendanceSchema = z.object({
  kid_id: z.string().min(1, "Child is required"),
  action: z.enum(["check_in", "check_out", "absent"]),
  picked_up_by: pickedUpBySchema.nullable().optional().default(null),
  pickup_note: z.string().trim().max(500).nullable().optional().default(null),
  absent_reason: z.string().nullable().optional().default(null),
}).refine((v) => v.action !== "check_out" || v.picked_up_by, {
  message: "Select who picked the child up", path: ["picked_up_by"],
})

export type UpsertKidAttendanceInput = z.infer<typeof upsertKidAttendanceSchema>
