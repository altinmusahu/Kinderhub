import type { Qualification } from "@/lib/ratio-engine"
import type { UserById } from "@/app/api/modules/user/user.types"

export type { UserById }

export type ClassRow = {
  id: string
  name: string
  min_age_months: number | null
  max_age_months: number | null
  starts_at: string
  ends_at: string
  capacity: number
  locations: { name: string } | null
}

export type DocRow = {
  id: string
  file_url: string
  storage_path: string
  created_at: string
}

export type WorkTrackingRow = {
  id: string
  position_name: string | null
  start_date: string | null
  end_date: string | null
  department_id: string | null
  responsible_user_id: string | null
  department: { name: string } | null
  qualification_level: Qualification | null
  counts_toward_ratio: boolean
  employment_percentage: number | null
}

export type SalaryRow = {
  id: string
  user_id: string
  date: string
  salary: number
  pay_period: "monthly" | "hourly" | "yearly"
  is_active: boolean
  currency_id: string
  symbol: string
}
