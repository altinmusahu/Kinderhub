import { z } from "zod"
import { DEFAULT_PAY_PERIOD, PAY_PERIODS } from "@/lib/pay-period"

export const createSalaryTrackingSchema = z.object({
  date: z.string().min(1, "Date is required"),
  salary: z.coerce.number().positive("Salary must be greater than 0"),
  currency_id: z.string().min(1, "Currency is required"),
  pay_period: z.enum(PAY_PERIODS, { message: "Pay period must be monthly, hourly or yearly" }).default(DEFAULT_PAY_PERIOD),
})

export type CreateSalaryTrackingInput = z.infer<typeof createSalaryTrackingSchema>
