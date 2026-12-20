import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { SubsidiesService } from "@/app/api/modules/subsidies/subsidies.service"
import { billingErrorResponse, forbidden } from "@/app/api/billing/_shared"

export const runtime = "nodejs"

// POST /api/kid-subsidies/:id/files (multipart "file") — the decision letter (PDF / photo).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const form = await req.formData().catch(() => null)
    const file = form?.get("file")
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file" }, { status: 400 })
    const out = await SubsidiesService.addFile({ tenantId: session.tenant_id, userId: session.sub }, (await params).id, file)
    logActivity(session, "updated", "Child subsidy", out.kidName, { id: out.subsidy.kid_id }, { action: "file_added", metadata: { subsidy_id: out.subsidy.id } })
    return NextResponse.json(out.file, { status: 201 })
  } catch (e) {
    return billingErrorResponse(e, "Failed to upload the letter")
  }
}
