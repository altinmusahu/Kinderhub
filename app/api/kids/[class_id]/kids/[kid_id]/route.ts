import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { can } from "@/lib/permissions/can"
import { formatAgeRange } from "@/lib/age-range"
import {
  ClassEnrollmentService, EnrollmentBlockedError, EnrollmentNotFoundError,
} from "@/app/api/modules/class_enrollment/class_enrollment.service"
import { enrollKidSchema } from "@/app/api/modules/class_enrollment/class_enrollment.validation"

type Params = {
  params: Promise<{
    class_id: string;
    kid_id: string;
  }>;
};

// Enroll a kid in a class. Body (optional): { override_age_range?: boolean, override_reason?: string }.
// 409 { code: "CLASS_FULL" | "AGE_OUT_OF_RANGE" | "OVERRIDE_NOT_ALLOWED", details } when blocked.
export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const session = await getTenant();
    const { class_id, kid_id } = await params;

    // classes:edit both allows the enrollment and authorizes an age-range override.
    const allowed = await can(session, "classes", "edit", class_id);
    if (!allowed) return NextResponse.json({ error: "You don't have permission to assign kids to this class" }, { status: 403 });

    const raw = await request.text();
    const input = enrollKidSchema.parse(raw ? JSON.parse(raw) : {});

    const { cls, kid, decision } = await ClassEnrollmentService.enroll({
      tenantId: session.tenant_id,
      userId: session.sub,
      classId: class_id,
      kidId: kid_id,
      input,
      canOverrideAge: allowed,
    });

    if (!decision.already_enrolled) {
      // The override reason stays in class_enrollment_overrides: it can describe the child's
      // development or health, so it is not copied into the tenant-wide activity feed.
      const note = decision.override ? ` (age range ${formatAgeRange(cls)} overridden)` : "";
      logActivity(session, "updated", "Child", `${kid.firstname} ${kid.lastname} → ${cls.name}${note}`, { id: kid.id });
    }

    return NextResponse.json({ success: true, overridden: Boolean(decision.override), already_enrolled: decision.already_enrolled });
  } catch (err) {
    if (err instanceof EnrollmentBlockedError) {
      return NextResponse.json({ error: err.message, code: err.code, details: err.details }, { status: 409 });
    }
    if (err instanceof EnrollmentNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message ?? "Validation error" }, { status: 400 });
    }
    if (err instanceof SyntaxError) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const status =
      err instanceof Error && err.message === "Unauthorized"
        ? 401
        : 500;

    return NextResponse.json(
      { error: "Failed to assign kid to class" },
      { status }
    );
  }
}
