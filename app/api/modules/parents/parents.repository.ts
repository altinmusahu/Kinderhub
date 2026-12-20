import { supabaseAdmin } from "@/lib/supabase-admin"
import { CreateParentsDto, Parents, UpdateParentsDto } from "./parents.types"
import { CreateParentInput } from "./parents.validation"

// Explicit list, never "*": legacy columns (has_legal_custody_file_uploaded) must not leak into
// responses, and the list matches the Parents type.
export const PARENT_COLUMNS =
  "id, family_id, firstname, lastname, date_of_birth, personal_number, is_active, phone_number, address, pick_up, tenant_id, created_at, email, work_phone_number, has_legal_custody, custody_notes, preferred_language"

export const ParentsRepository = {
  async findAll(tenantId: string): Promise<Parents[]> {
    const { data, error } = await supabaseAdmin
      .from("parents")
      .select(PARENT_COLUMNS)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return data
  },

  async findById(id: string, tenantId: string): Promise<Parents | null> {
    const { data, error } = await supabaseAdmin
      .from("parents")
      .select(PARENT_COLUMNS)
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async create(payload: CreateParentsDto): Promise<Parents> {
    const { data, error } = await supabaseAdmin
      .from("parents")
      .insert([payload])
      .select(PARENT_COLUMNS)
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  async update(id: string, tenantId: string, payload: UpdateParentsDto): Promise<Parents> {
    const { data, error } = await supabaseAdmin
      .from("parents")
      .update(payload)
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .select(PARENT_COLUMNS)
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  async delete(id: string, tenantId: string): Promise<void> {
    const { error } = await supabaseAdmin
      .from("parents")
      .delete()
      .eq("id", id)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
  },
}