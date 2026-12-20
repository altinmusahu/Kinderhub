import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { SubsidiesService } from "@/app/api/modules/subsidies/subsidies.service"
import { billingErrorResponse, forbidden } from "@/app/api/billing/_shared"

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const { id, documentId } = await params
    const out = await SubsidiesService.removeFile({ tenantId: session.tenant_id, userId: session.sub }, id, documentId)
    logActivity(session, "updated", "Child subsidy", out.kidName, { id: out.subsidy.kid_id }, { action: "file_removed", metadata: { subsidy_id: out.subsidy.id } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "Failed to remove the letter")
  }
}
