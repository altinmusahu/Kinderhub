import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { ParentActionTokensService } from "@/app/api/modules/parent_action_tokens/parent_action_tokens.service"
import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import { ConsentConflict } from "@/app/api/modules/kid_consents/kid_consents.types"
import { linkSubmissionSchema } from "@/app/api/modules/kid_consents/kid_consents.validation"

const gone = () => NextResponse.json({ error: "This link is no longer valid." }, { status: 410 })

export async function POST(req: Request) {
  try {
    const body = linkSubmissionSchema.parse(await req.json().catch(() => null))
    const verified = await ParentActionTokensService.verify(body.token)
    if (verified.status !== "valid" || !(await ConsentService.parentView(verified.record))) return gone()
    const saved = await ConsentService.submit({
      ...body, tenantId: verified.record.tenant_id, kidId: verified.record.entity_id,
      context: { ip: req.headers.get("x-forwarded-for")?.split(",")[0], userAgent: req.headers.get("user-agent") },
    })
    return saved ? NextResponse.json({ ok: true }) : gone()
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: "Check your selections." }, { status: 400 })
    if (e instanceof ConsentConflict) return NextResponse.json({ error: e.message }, { status: 409 })
    return NextResponse.json({ error: "Could not save your choices. Please try again." }, { status: 500 })
  }
}
