import { supabaseAdmin } from "@/lib/supabase-admin"

/**
 * Tenant-scoped CRUD for child sub-records (health, pickups, contacts). Every query filters on
 * tenant_id; updates and deletes also on kid_id, so an id from another child or tenant matches
 * nothing. Returns null for "not found" so services can turn it into a 404.
 */
export function tenantKidTable<Row extends { id: string }>(table: string, columns = "*", order?: { column: string; ascending: boolean }) {
  return {
    async listForKid(tenantId: string, kidId: string): Promise<Row[]> {
      let q = supabaseAdmin.from(table).select(columns).eq("tenant_id", tenantId).eq("kid_id", kidId)
      if (order) q = q.order(order.column, { ascending: order.ascending })
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return (data ?? []) as unknown as Row[]
    },

    async listForKids(tenantId: string, kidIds: string[]): Promise<Row[]> {
      if (kidIds.length === 0) return []
      const { data, error } = await supabaseAdmin.from(table).select(columns).eq("tenant_id", tenantId).in("kid_id", kidIds)
      if (error) throw new Error(error.message)
      return (data ?? []) as unknown as Row[]
    },

    async findForKid(tenantId: string, kidId: string, id: string): Promise<Row | null> {
      const { data, error } = await supabaseAdmin.from(table).select(columns)
        .eq("tenant_id", tenantId).eq("kid_id", kidId).eq("id", id).maybeSingle()
      if (error) throw new Error(error.message)
      return (data ?? null) as unknown as Row | null
    },

    async insert(row: Record<string, unknown> & { tenant_id: string; kid_id: string }): Promise<Row> {
      const { data, error } = await supabaseAdmin.from(table).insert(row).select(columns).single()
      if (error) throw new Error(error.message)
      return data as unknown as Row
    },

    async update(tenantId: string, kidId: string, id: string, patch: Record<string, unknown>): Promise<Row | null> {
      const { data, error } = await supabaseAdmin.from(table).update(patch)
        .eq("tenant_id", tenantId).eq("kid_id", kidId).eq("id", id).select(columns).maybeSingle()
      if (error) throw new Error(error.message)
      return (data ?? null) as unknown as Row | null
    },

    async remove(tenantId: string, kidId: string, id: string): Promise<boolean> {
      const { data, error } = await supabaseAdmin.from(table).delete()
        .eq("tenant_id", tenantId).eq("kid_id", kidId).eq("id", id).select("id")
      if (error) throw new Error(error.message)
      return (data ?? []).length > 0
    },
  }
}
