import { supabaseAdmin } from "@/lib/supabase-admin"
import type { SessionPayload } from "@/lib/auth"
import type { ResourceKey } from "./resources"

export type DocumentSubject = { kid_id?: string | null; family_id?: string | null; user_id?: string | null; class_id?: string | null; parent_id?: string | null }
export type ClassScoped = { class_id: string }
type OwnershipCheckArg = string | DocumentSubject | ClassScoped
type OwnershipChecker = (session: SessionPayload, arg: OwnershipCheckArg) => Promise<boolean>

export async function isClassLeadOrAssistant(session: SessionPayload, classId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("classes")
    .select("lead_user_id, assistant_user_id")
    .eq("id", classId)
    .eq("tenant_id", session.tenant_id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return false
  return data.lead_user_id === session.sub || data.assistant_user_id === session.sub
}

/** Is the caller the lead teacher of this class (not the assistant)? Incident reviewers. */
export async function isClassLead(session: SessionPayload, classId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("classes")
    .select("lead_user_id")
    .eq("id", classId)
    .eq("tenant_id", session.tenant_id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return !!data && data.lead_user_id === session.sub
}

export async function isKidInOwnClass(session: SessionPayload, kidId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("kids")
    .select("class_id")
    .eq("id", kidId)
    .eq("tenant_id", session.tenant_id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data?.class_id) return false
  return isClassLeadOrAssistant(session, data.class_id)
}

async function isParentsFamilyInOwnClass(session: SessionPayload, parentId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("parents")
    .select("family_id")
    .eq("id", parentId)
    .eq("tenant_id", session.tenant_id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data?.family_id) return false
  return isFamilyInOwnClass(session, data.family_id)
}

async function isFamilyInOwnClass(session: SessionPayload, familyId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("kids")
    .select("class_id")
    .eq("family_id", familyId)
    .eq("tenant_id", session.tenant_id)
  if (error) throw new Error(error.message)

  for (const row of data ?? []) {
    if (row.class_id && (await isClassLeadOrAssistant(session, row.class_id))) return true
  }
  return false
}

/** Families with a child in a class the caller leads or assists (own_only family scope). */
export async function ownFamilyIds(session: SessionPayload): Promise<string[]> {
  const { data: classes, error } = await supabaseAdmin
    .from("classes")
    .select("id")
    .eq("tenant_id", session.tenant_id)
    .or(`lead_user_id.eq.${session.sub},assistant_user_id.eq.${session.sub}`)
  if (error) throw new Error(error.message)
  const classIds = (classes ?? []).map((c) => c.id)
  if (classIds.length === 0) return []
  const { data: kids, error: kidsError } = await supabaseAdmin
    .from("kids")
    .select("family_id")
    .eq("tenant_id", session.tenant_id)
    .in("class_id", classIds)
  if (kidsError) throw new Error(kidsError.message)
  return [...new Set((kids ?? []).map((k) => k.family_id).filter((x): x is string => !!x))]
}

function asId(arg: OwnershipCheckArg): string {
  if (typeof arg !== "string") {
    throw new Error("Expected a plain id string for this resource's ownership check, got a document subject object.")
  }
  return arg
}

async function checkDocumentSubject(session: SessionPayload, subject: DocumentSubject): Promise<boolean> {
  if (subject.kid_id) return isKidInOwnClass(session, subject.kid_id)
  if (subject.family_id) return isFamilyInOwnClass(session, subject.family_id)
  if (subject.parent_id) return isParentsFamilyInOwnClass(session, subject.parent_id)
  if (subject.user_id) return subject.user_id === session.sub
  if (subject.class_id) return isClassLeadOrAssistant(session, subject.class_id)
  return false
}

// classes / attendance / hub / curriculum are all passed the class's own id (per the pilot wiring convention)
const checkClassOwnership: OwnershipChecker = async (session, arg) => isClassLeadOrAssistant(session, asId(arg))

const OWNERSHIP_CHECKERS: Partial<Record<ResourceKey, OwnershipChecker>> = {
  classes: checkClassOwnership,
  attendance: checkClassOwnership,
  hub: checkClassOwnership,
  curriculum: checkClassOwnership,

  // accepts either an existing incident's id (look up its kid → class), or — for the create
  // route, where no incident row exists yet — { class_id } directly, since the route already
  // knows the class from the URL.
  incidents: async (session, arg) => {
    if (typeof arg === "object" && "class_id" in arg && arg.class_id) return isClassLeadOrAssistant(session, arg.class_id)

    const incidentId = asId(arg)
    const { data, error } = await supabaseAdmin
      .from("incidents")
      .select("kid_id")
      .eq("id", incidentId)
      .eq("tenant_id", session.tenant_id)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data?.kid_id) return false
    return isKidInOwnClass(session, data.kid_id)
  },

  families: async (session, arg) => isFamilyInOwnClass(session, asId(arg)),

  // kid_health is passed the kid's id. Prefer lib/permissions/kid-access.ts over can() for it.
  kid_health: async (session, arg) => isKidInOwnClass(session, asId(arg)),
  // incident_health is passed { class_id } (the incident's class). Prefer
  // lib/permissions/incident-access.ts over can() for it.
  incident_health: async (session, arg) => {
    if (typeof arg === "object" && "class_id" in arg && arg.class_id) return isClassLeadOrAssistant(session, arg.class_id)
    return isKidInOwnClass(session, asId(arg))
  },

  staff: async (session, arg) => asId(arg) === session.sub,

  // documents accepts either an existing document's id (look up its subject), or — for upload
  // routes where no document row exists yet — the subject (kid_id/family_id/user_id/class_id) directly.
  documents: async (session, arg) => {
    if (typeof arg !== "string") return checkDocumentSubject(session, arg)

    const { data, error } = await supabaseAdmin
      .from("documents")
      .select("kid_id, user_id, family_id, class_id, parent_id")
      .eq("id", arg)
      .eq("tenant_id", session.tenant_id)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return false

    return checkDocumentSubject(session, data)
  },
}

export function getOwnershipChecker(resource: ResourceKey): OwnershipChecker | undefined {
  return OWNERSHIP_CHECKERS[resource]
}
