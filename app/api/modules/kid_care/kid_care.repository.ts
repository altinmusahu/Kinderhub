import { supabaseAdmin } from "@/lib/supabase-admin"
import { tenantKidTable } from "@/lib/tenant-table"
import type { Guardian, KidAuthorisedPickup, KidEmergencyContact, KidPickupRestriction } from "./kid_care.types"

const BUCKET = "documents" // private; photos under pickups/<tenant>/<kid>/
const SIGNED_URL_TTL = 60 * 60

export const KidCareRepository = {
  contacts: tenantKidTable<KidEmergencyContact>("kid_emergency_contacts", "*", { column: "priority", ascending: true }),
  authorised: tenantKidTable<KidAuthorisedPickup>("kid_authorised_pickups", "*", { column: "name", ascending: true }),
  restrictions: tenantKidTable<KidPickupRestriction>("kid_pickup_restrictions", "*", { column: "created_at", ascending: true }),

  async findGuardians(tenantId: string, familyId: string): Promise<Guardian[]> {
    const { data, error } = await supabaseAdmin
      .from("parents")
      .select("id, firstname, lastname, phone_number, pick_up, has_legal_custody")
      .eq("tenant_id", tenantId)
      .eq("family_id", familyId)
      .order("firstname", { ascending: true })
    if (error) throw new Error(error.message)
    return (data ?? []).map((p) => ({
      id: p.id, name: `${p.firstname} ${p.lastname}`, phone_number: p.phone_number ?? null,
      pick_up: p.pick_up !== false, has_legal_custody: p.has_legal_custody ?? null,
    }))
  },

  /** A document usable as evidence for this child: same tenant, attached to the child or its family. */
  async documentBelongsToKid(tenantId: string, documentId: string, kidId: string, familyId: string | null): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("documents")
      .select("id, kid_id, family_id")
      .eq("tenant_id", tenantId)
      .eq("id", documentId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return !!data && (data.kid_id === kidId || (!!familyId && data.family_id === familyId))
  },

  photoPath(tenantId: string, kidId: string, fileName: string): string {
    return `pickups/${tenantId}/${kidId}/${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`
  },

  async uploadPhoto(path: string, file: File): Promise<void> {
    const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
    if (error) throw new Error(error.message)
  },

  async removePhoto(path: string): Promise<void> {
    await supabaseAdmin.storage.from(BUCKET).remove([path])
  },

  async signPhotos(paths: string[]): Promise<Map<string, string>> {
    if (paths.length === 0) return new Map()
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_TTL)
    if (error) throw new Error(error.message)
    return new Map((data ?? []).flatMap((d, i) => (d?.signedUrl ? [[paths[i], d.signedUrl] as const] : [])))
  },
}
