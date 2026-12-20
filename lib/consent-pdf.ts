// Consent overview / blank consent form as a PDF, in the family's language (de/fr/it/en).
// The purpose wording is the Kita's own text in that language. Server-only.

import { createPdf } from "@/lib/pdf-doc"
import { formatDateL, formatDateTimeL, type AppLanguage } from "@/lib/locale"
import { translator } from "@/lib/app-messages"
import type { ConsentState, Purpose } from "@/lib/consent"

export type ConsentPdfInput = {
  org: string
  child: string
  guardians: { name: string }[]
  rows: { purpose: Purpose; state: ConsentState; since: string | null; by: string | null }[]
  /** A blank form to sign (yes/no boxes) instead of the current decisions. */
  blank: boolean
  now?: Date
}

/** The Kita's wording in the reader's language, else German, else English. */
export const purposeText = (p: Purpose, lang: AppLanguage) => p.text[lang]?.trim() || p.text.de?.trim() || p.text.en?.trim() || p.key

export async function renderConsentPdf(input: ConsentPdfInput, lang: AppLanguage): Promise<Buffer> {
  const t = translator(lang)
  const title = input.blank ? t("consentPdf.formTitle") : t("consentPdf.title")
  const pdf = createPdf(title)
  pdf.header(input.org)
  pdf.title(title, input.child)
  pdf.fields([
    [t("consentPdf.child"), input.child],
    [t("consentPdf.guardian"), input.guardians.map((g) => g.name).join(", ") || null],
  ])
  if (input.blank) {
    pdf.note(t("consentPdf.formIntro"))
    pdf.table(
      [{ label: t("consentPdf.purpose"), width: 375 }, { label: t("consentPdf.yes"), width: 60 }, { label: t("consentPdf.no"), width: 60 }],
      input.rows.map((r) => [purposeText(r.purpose, lang), "[   ]", "[   ]"]),
    )
    pdf.signatures([t("consentPdf.placeDate"), t("consentPdf.signature")])
  } else {
    pdf.note(t("consentPdf.intro", { child: input.child }))
    pdf.table(
      [{ label: t("consentPdf.purpose"), width: 265 }, { label: t("consentPdf.decision"), width: 130 }, { label: t("consentPdf.since"), width: 100 }],
      input.rows.map((r) => [
        purposeText(r.purpose, lang),
        t(`consentPdf.status.${r.state}`) + (r.by && r.state !== "missing" ? ` (${r.by})` : ""),
        r.since ? formatDateL(lang, r.since) : "—",
      ]),
    )
  }
  pdf.footer(t("consentPdf.createdOn", { date: formatDateTimeL(lang, input.now ?? new Date()) }))
  return pdf.end()
}
