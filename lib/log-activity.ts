import { supabaseAdmin } from "@/lib/supabase-admin"
import { ActivitiesService } from "@/app/api/modules/activities/activities.service"
import type { SessionPayload } from "@/lib/auth"
import { formatDate } from "@/components/ui/helper"
import { activityExtraSchema, type ActivityExtra } from "@/app/api/modules/activities/activities.validation"

export type ActivityAction =
  | "added"
  | "updated"
  | "deleted"
  | "generated"
  | "exported"

export type ActivityEntity =
  | "Staff"
  | "Department"
  | "Location"
  | "Family"
  | "Parent"
  | "Child"
  | "Class"
  | "Work tracking record"
  | "Contract"
  | "ContractTemplate"
  | "Legal info"
  | "Document"
  | "Salary"
  | "Payroll run"
  | "Payroll export"
  | "Payroll terms"
  | "Payslip"
  | "Food supply"
  | "Class menu"
  | "Role"
  | "Leave request"
  | "Assistant feedback"
  | "Waitlist"
  | "Billing record"
  // Child profile. Health entries never name the allergen, medication or note — only the child.
  | "Health record"
  | "Emergency contact"
  | "Authorised pickup"
  | "Pickup restriction"
  | "Diet"
  | "Checklist progress"
  | "Notification"
  // Incidents name only the child, never the type or what happened (may be health data).
  | "Incident"
  | "Incident attachment"
  // Enrollment: enquiries are waitlists rows; bookings are a child's weekday places.
  | "Enquiry"
  | "Booking"
  | "Setting"
  | "Shift"
  | "Ratio report"
  | "Supervision report"
  // Staff checks name only the staff member, never the check type or result (D6).
  | "Staff check"
  | "New-hire report"
  // Invoicing: invoices, payments, tariffs, the monthly run, bank imports, the accounting export.
  | "Invoice"
  | "Payment"
  | "Tariff"
  | "Billing run"
  | "Bank import"
  | "Billing export"
  // Subsidies: programmes and a child's decisions (activities name the child, never amounts).
  | "Subsidy programme"
  | "Child subsidy"
  | "Child consent"
  | "Class post"
  | "Class event"

// `ref.id` is the id of the record the activity is about (the kid, parent, document…). It is
// what lets a detail page list only its own activity (ActivitiesService.getForEntities); rows
// logged without it only show in the tenant-wide feed.
// `extra` (optional): `action` is the machine-readable verb stored in activities.action (defaults
// to `action` above, e.g. "signed" for a finer verb); `metadata` is small structured detail stored
// in activities.metadata. Never sensitive data (health, child protection, payroll) — D6.
export async function logActivity(
  session: SessionPayload | { tenant_id: string; actor: "guardian" },
  action: ActivityAction,
  entity: ActivityEntity,
  entityName?: string,
  ref?: { id: string | null | undefined },
  extra?: ActivityExtra
): Promise<void> {
  try {
    // Invalid extras are dropped, never the activity row itself.
    const checked = activityExtraSchema.safeParse(extra ?? {})
    const parsedExtra = checked.success ? checked.data : {}
    // Guardian identity belongs to the consent record. executor_id references staff only.
    let fullName = "a guardian"
    if ("sub" in session) {
      const { data } = await supabaseAdmin
        .from("users")
        .select("name, lastname")
        .eq("tenant_id", session.tenant_id)
        .eq("id", session.sub)
        .single()
      fullName = data ? `${data.name} ${data.lastname}` : session.email
    }
    const date = formatDate(new Date())
    const subject = entityName ? `${entity} "${entityName}"` : entity
    const activity = `${subject} was ${action} by ${fullName} on ${date}`

    await ActivitiesService.create({
      executor_id: "sub" in session ? session.sub : null,
      activity,
      tenant_id: session.tenant_id,
      entity_type: entity,
      entity_id: ref?.id ?? null,
      action: parsedExtra.action ?? action,
      metadata: parsedExtra.metadata ?? null,
    })
  } catch {
    // Activity logging must never crash the main request
  }
}

/**
 * The only activity a child-protection record ever produces: the fixed line "Restricted record
 * updated". No child, no reporter, no category, no metadata, no executor (who reported a concern is
 * itself sensitive; the D6 access log records who did what, readable only by the Owner / leads).
 * entity_id is the concern id: opaque, and no detail page resolves it.
 */
export async function logRestrictedActivity(session: { tenant_id: string }, concernId: string): Promise<void> {
  try {
    await ActivitiesService.create({
      executor_id: null,
      activity: RESTRICTED_ACTIVITY_TEXT,
      tenant_id: session.tenant_id,
      entity_type: "Restricted record",
      entity_id: concernId,
      action: "updated",
      metadata: null,
    })
  } catch {
    // Activity logging must never crash the main request
  }
}

export const RESTRICTED_ACTIVITY_TEXT = "Restricted record updated"
