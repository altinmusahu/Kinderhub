import bcrypt from "bcryptjs"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { UserRepository } from "./user.repository"
import { WorkTrackingService } from "../work_tracking/work_tracking.service"
import type { CreateUserInput, UpdateUserInput } from "./user.validation"
import type { User, UserById, UserWithWorkTrackingAndDepartment } from "./user.types"
import { AddressService } from "../address/address.service"
import { LeaveBalancesRepository } from "../leave_requests/leave_requests.repository"
import { DEFAULT_ANNUAL_ENTITLEMENT_DAYS } from "../leave_requests/leave_requests.types"
import { RolesRepository } from "../roles/roles.repository"
import { maskAhv } from "@/lib/identifiers"

const TENANT_ID = "8c0785e5-83cc-4fa3-9957-75ae61b50d37"

/** Staff AHV/AVS number (stored in users.personal_number), masked unless the viewer may see it. */
export function withAhvVisibility<T extends { personal_number?: string | null }>(user: T, canView: boolean): T {
  if (canView || !user.personal_number) return user
  return { ...user, personal_number: maskAhv(user.personal_number) }
}

/** Salary figures on a directory row, removed unless the viewer may see this person's pay. */
export function withPayVisibility<T extends { salary: number | null; salary_symbol: string | null; salary_pay_period: string | null }>(row: T, canView: boolean): T {
  return canView ? row : { ...row, salary: null, salary_symbol: null, salary_pay_period: null }
}

export function userByIdWithAhvVisibility(user: UserById, canView: boolean): UserById {
  return canView ? user : { ...user, user: withAhvVisibility(user.user, false) }
}

/** Removes the current salary record unless the viewer may see this person's pay. */
export function userByIdWithPayVisibility(user: UserById, canView: boolean): UserById {
  return canView ? user : { ...user, salary: null }
}

export const UserService = {
  async getAll(tenantId: string): Promise<Omit<User, "password_hash">[]> {
    const users = await UserRepository.findAll(tenantId)
    return users.map(({ password_hash, ...u }) => u)
  },

  /** id → AHV/AVS number, for exports by someone with payroll authority. */
  async getAhvNumbers(tenantId: string): Promise<Map<string, string | null>> {
    return UserRepository.findPersonalNumbers(tenantId)
  },

  async getUsersWithWorkTrackingAndDepartment(tenantId: string): Promise<UserWithWorkTrackingAndDepartment[]> {
    return await UserRepository.findAllWithWorkTrackingAndDepartment(tenantId)
  },

  async getById(id: string, tenantId: string): Promise<UserById> {
    const user = await UserRepository.findById(id, tenantId)
    if (!user) throw new Error("User not found")
    return user
  },

  async findByEmail(email: string): Promise<Omit<User, "password_hash"> | null> {
    const user = await UserRepository.findByEmail(email)
    if (!user) return null
    const { password_hash, ...rest } = user
    return rest
  },

  async create(input: CreateUserInput, tenantId: string): Promise<Omit<User, "password_hash">> {
    const assignedRole = await RolesRepository.findById(input.role_id, tenantId)
    if (!assignedRole) throw new Error("Selected role not found for this tenant")

    const plainPassword = `${input.name}${input.lastname}`
    const password_hash = await bcrypt.hash(plainPassword, 10)

    // Create the Supabase Auth user first
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: input.email,
      password: plainPassword,
      email_confirm: true,
    })
    if (authError) throw new Error(authError.message)

    const { street, house_number, city, postal_code, country, department_id, position_name, entitled_leave_days, ...userInput } = input

    try {
      const user = await UserRepository.createWithId({
        id: authData.user.id,
        ...userInput,
        tenant_id: tenantId,
        password_hash,
        is_first_login_executed: false,
        created_at: new Date().toISOString().split("T")[0],
      })

      await WorkTrackingService.create({
        tenant_id: tenantId,
        user_id: authData.user.id,
        department_id: department_id ?? null,
        position_name: position_name ?? null,
        start_date: new Date().toISOString().split("T")[0],
        end_date: null,
        responsible_user_id: null,
      })
      await AddressService.create({
        street: street ?? null,
        house_number: house_number ?? null,
        city: city ?? null,
        postal_code: postal_code ?? null,
        country: country ?? null,
        user_id: authData.user.id,
      })
      await LeaveBalancesRepository.create(
        tenantId,
        authData.user.id,
        new Date().getFullYear(),
        entitled_leave_days ?? DEFAULT_ANNUAL_ENTITLEMENT_DAYS
      )

      const { password_hash: removedHash, ...rest } = user
      return rest
    } catch (error) {
      await Promise.allSettled([
        UserRepository.delete(authData.user.id, tenantId),
        supabaseAdmin.auth.admin.deleteUser(authData.user.id),
      ])
      throw error
    }
  },

  async createFromSignup(input: {
    name: string
    lastname: string
    email: string
    password: string
    phone_number: string
    personal_number: string
    date_of_birth: string
    role: string
    is_active: boolean
  }): Promise<Omit<User, "password_hash">> {
    const password_hash = await bcrypt.hash(input.password, 10)
    const assignedRole = await RolesRepository.findByName(input.role, TENANT_ID)

    // Create the Supabase Auth user first
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
    })
    if (authError) throw new Error(authError.message)

    const user = await UserRepository.createWithId({
      id: authData.user.id,
      name: input.name,
      lastname: input.lastname,
      email: input.email,
      password_hash,
      phone_number: input.phone_number,
      personal_number: input.personal_number,
      date_of_birth: input.date_of_birth,
      role_id: assignedRole?.id ?? null,
      is_active: input.is_active,
      tenant_id: TENANT_ID,
      is_first_login_executed: false,
      created_at: new Date().toISOString().split("T")[0],
    })

    const { password_hash: removedHash, ...rest } = user
    return rest
  },

  async update(id: string, tenantId: string, input: UpdateUserInput): Promise<Omit<User, "password_hash">> {
    const existing = await UserService.getById(id, tenantId)
    const { street, house_number, city, postal_code, country, ...userFields } = input

    if (street !== undefined || house_number !== undefined || city !== undefined || postal_code !== undefined || country !== undefined) {
      await AddressService.upsertForUser(id, { street, house_number, city, postal_code, country })
    }

    if (Object.keys(userFields).length === 0) return existing.user

    const user = await UserRepository.update(id, tenantId, userFields)
    const { password_hash: _, ...rest } = user
    return rest
  },

  async changePassword(id: string, tenantId: string, newPassword: string): Promise<void> {
    const password_hash = await bcrypt.hash(newPassword, 10)
    await UserRepository.update(id, tenantId, {
      password_hash,
      is_first_login_executed: true,
    })
    // Also update in Supabase Auth
    await supabaseAdmin.auth.admin.updateUserById(id, { password: newPassword })
  },

  async delete(id: string, tenantId: string): Promise<void> {
    await UserService.getById(id, tenantId)
    await UserRepository.delete(id, tenantId)
    await supabaseAdmin.auth.admin.deleteUser(id)
  },
}
