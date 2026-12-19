import type { PayPeriod } from "@/lib/pay-period"

export type SalaryTracking = {
  id: string
  user_id: string
  date: string
  salary: number
  pay_period: PayPeriod
  is_active: boolean
  currency_id: string
  symbol: string
}

export type CreateSalaryTrackingDto = Omit<SalaryTracking, "id" | "symbol">

export type UpdateSalaryTrackingDto = Partial<Pick<SalaryTracking, "date" | "salary" | "pay_period" | "is_active">>
