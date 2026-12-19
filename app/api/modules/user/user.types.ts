import { SalaryTracking } from "../salary_tracking/salary_tracking.types"
import { Address } from "../address/address.types"

export type User = {
  id: string
  name: string
  lastname: string
  phone_number: string
  personal_number: string
  role: string
  role_id: string | null
  created_at: string
  is_active: boolean
  date_of_birth: string
  tenant_id: string
  email: string
  password_hash: string
  is_first_login_executed: boolean
}

export type UserById = {
  user: Omit<User, "password_hash">
  // The permissions role actually in effect: null when users.role_id is empty or points at a
  // role outside the user's tenant (can() then resolves every resource to "none").
  permission_role: { id: string; name: string; color: string | null } | null
  position_name: string | null
  tenant_name: string | null
  department_name: string | null
  responsible_user_id: string | null
  responsible_user_name: string | null
  start_date: string | null
  salary: SalaryTracking | null
  address: Address | null
}

export type UserWithWorkTrackingAndDepartment = {
  id: string
  name: string
  lastname: string
  phone_number: string
  created_at: string
  is_active: boolean
  date_of_birth: string
  email: string
  department_id: string | null
  department_name: string | null
  position_name: string | null
  profile_picture_url: string | null
  salary: number | null
  salary_symbol: string | null
  salary_pay_period: string | null
}

export type CreateUserDto = Omit<User, "id" | "role">
export type UserRecord = Omit<User, "role">

export type UpdateUserDto = Partial<Omit<User, "id" | "tenant_id" | "created_at" | "role">>