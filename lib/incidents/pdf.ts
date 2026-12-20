// Incident report as a PDF, in the reader's language (de/fr/it/en) with Swiss formatting.
// The view comes from IncidentsService.getReport, which has already checked access, withheld
// health details without incident_health view, and logged the export. Server-only.

import { createPdf } from "@/lib/pdf-doc"
import { formatDateL, formatDateTimeL, type AppLanguage } from "@/lib/locale"
import { translator } from "@/lib/app-messages"
import type { IncidentView } from "@/app/api/modules/incidents/incidents.types"

export type IncidentPdfInput = {
  incident: Pick<IncidentView, "kid_name" | "occurred_at" | "incident_type" | "severity" | "location_text" | "description"
    | "first_aid_given" | "action_taken" | "follow_up_notes" | "witnesses_text" | "parent_notified" | "notified_at"
    | "reported_by_name" | "reviewed_by_name" | "reviewed_at" | "parent_ack_at" | "parent_ack_by_name" | "parent_ack_comment" | "details_hidden">
  className: string | null
  org: string
  now?: Date
}

export async function renderIncidentPdf(input: IncidentPdfInput, lang: AppLanguage): Promise<Buffer> {
  const t = translator(lang)
  const i = input.incident
  const pdf = createPdf(t("incidentPdf.title"))
  pdf.header(input.org, t("incidentPdf.confidential"))
  pdf.title(t("incidentPdf.title"), i.kid_name ?? undefined)
  pdf.fields([
    [t("incidentPdf.child"), i.kid_name],
    [t("incidentPdf.class"), input.className],
    [t("incidentPdf.occurredAt"), formatDateTimeL(lang, i.occurred_at)],
    [t("incidentPdf.place"), i.location_text],
    [t("incidentPdf.type"), t(`incidentTypes.${i.incident_type}`)],
    [t("incidentPdf.severity"), t(`severity.${i.severity}`)],
    [t("incidentPdf.reportedBy"), i.reported_by_name],
    [t("incidentPdf.reviewedBy"), i.reviewed_by_name ? `${i.reviewed_by_name}${i.reviewed_at ? ", " + formatDateL(lang, i.reviewed_at) : ""}` : null],
    [t("incidentPdf.parentsInformed"), i.parent_notified ? (i.notified_at ? formatDateTimeL(lang, i.notified_at) : t("consentPdf.yes")) : "—"],
    [t("incidentPdf.parentAck"), i.parent_ack_at ? `${i.parent_ack_by_name ?? ""}${i.parent_ack_by_name ? ", " : ""}${formatDateTimeL(lang, i.parent_ack_at)}` : null],
  ])
  if (i.details_hidden) pdf.note(t("incidentPdf.healthHidden"))
  pdf.section(t("incidentPdf.description"), i.description)
  pdf.section(t("incidentPdf.firstAid"), i.first_aid_given)
  pdf.section(t("incidentPdf.actionTaken"), i.action_taken)
  pdf.section(t("incidentPdf.witnesses"), i.witnesses_text)
  pdf.section(t("incidentPdf.followUp"), i.follow_up_notes)
  pdf.section(t("incidentPdf.comment"), i.parent_ack_comment)
  pdf.signatures([t("incidentPdf.signatureStaff"), t("incidentPdf.signatureParent")])
  pdf.footer(t("incidentPdf.createdOn", { date: formatDateTimeL(lang, input.now ?? new Date()) }))
  return pdf.end()
}
