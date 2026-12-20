import { describe, expect, it, vi } from "vitest"

// Pure helpers only: no database.
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))
import { pickTemplate } from "@/app/api/modules/contract_templates/contract_templates.repository"
import { createContractTemplateSchema, updateContractTemplateSchema } from "@/app/api/modules/contract_templates/contract_templates.validation"
import type { ContractTemplate } from "@/app/api/modules/contract_templates/contract_templates.types"
import { buildContractVars, describeDaysL } from "@/app/api/modules/contracts/contracts.service"
import { createLocationSchema, updateLocationSchema } from "@/app/api/modules/locations/location.validation"
import { capacityWarning, locationCapacity } from "@/lib/licensed-places"
import { renderIncidentPdf, type IncidentPdfInput } from "@/lib/incidents/pdf"
import { renderConsentPdf } from "@/lib/consent-pdf"
import { pdfSafe } from "@/lib/pdf-doc"
import { DEFAULT_PURPOSES } from "@/lib/consent"
import { APP_LANGUAGES } from "@/lib/locale"

const tpl = (id: string, language: ContractTemplate["language"]): ContractTemplate => ({
  id, tenant_id: "t", name: id, type: "Enrollment Agreement", body: "", language, is_default: true, is_active: true, created_at: id, updated_at: id,
})

describe("contract templates per language", () => {
  it("defaults new templates to German and never resets the language on a partial edit", () => {
    expect(createContractTemplateSchema.parse({ name: "A", type: "B", body: "C" }).language).toBe("de")
    expect(updateContractTemplateSchema.parse({ name: "A" })).toEqual({ name: "A" })
    expect(updateContractTemplateSchema.safeParse({ language: "al" }).success).toBe(false)
  })
  it("picks the default in the requested language, else German, else the oldest", () => {
    const list = [tpl("en1", "en"), tpl("de1", "de"), tpl("fr1", "fr")]
    expect(pickTemplate(list, "fr")?.id).toBe("fr1")
    expect(pickTemplate(list, "it")?.id).toBe("de1")
    expect(pickTemplate([tpl("en1", "en")], "it")?.id).toBe("en1")
    expect(pickTemplate([], "de")).toBeNull()
  })
  it("renders contract variables in the template's language", () => {
    const base = { family_name: "Muster", kid_name: "Mia", valid_from: "2027-01-04", valid_until: null, guardian_names: ["Anna", "Ben"],
      days: { Monday: "full", Wednesday: "half_am" } as never, care_percentage: 30 }
    const deVars = buildContractVars({ ...base, language: "de" })
    expect(deVars.valid_from).toBe("04.01.2027")
    expect(deVars.valid_until).toBe("unbefristet")
    expect(deVars.days).toBe("Montag ganzer Tag, Mittwoch Vormittag")
    expect(deVars.guardian_names).toBe("Anna und Ben")
    const frVars = buildContractVars({ ...base, language: "fr" })
    expect(frVars.days).toBe("lundi journée entière, mercredi matin")
    expect(frVars.valid_until).toBe("durée indéterminée")
    expect(describeDaysL("it", {} as never)).toBe("Nessun giorno")
    // Without a language the old (English) output stays.
    expect(buildContractVars(base).valid_until).toBe("open-ended")
  })
})

describe("licensed places", () => {
  it("validates 1–1000 whole places or empty", () => {
    const loc = { tenant_id: "t", name: "N", street: "S", city: "C", country: "CH" }
    expect(createLocationSchema.parse({ ...loc, licensed_places: "24" }).licensed_places).toBe(24)
    expect(createLocationSchema.parse({ ...loc, licensed_places: "" }).licensed_places).toBeNull()
    expect(createLocationSchema.safeParse({ ...loc, licensed_places: 0 }).success).toBe(false)
    expect(createLocationSchema.safeParse({ ...loc, licensed_places: 12.5 }).success).toBe(false)
    expect(updateLocationSchema.parse({ licensed_places: 30 })).toEqual({ licensed_places: 30 })
    // The tenant can't be moved through an update.
    expect(updateLocationSchema.parse({ tenant_id: "other", name: "X" })).toEqual({ name: "X" })
  })
  it("warns when the location's classes offer more places than licensed", () => {
    const classes = [{ location_id: "a", capacity: 12 }, { location_id: "a", capacity: "14" }, { location_id: "b", capacity: 40 }]
    const over = locationCapacity({ id: "a", licensed_places: 24 }, classes)
    expect(over).toEqual({ location_id: "a", licensed_places: 24, classes_capacity: 26, over: 2 })
    expect(capacityWarning(over)).toContain("26")
    expect(capacityWarning(locationCapacity({ id: "a", licensed_places: 26 }, classes))).toBeNull()
    expect(locationCapacity({ id: "a", licensed_places: null }, classes).over).toBe(0)
  })
})

const incident: IncidentPdfInput["incident"] = {
  kid_name: "Mia Muster", occurred_at: "2026-12-18T09:15:00Z", incident_type: "injury", severity: "minor", location_text: "Garten",
  description: "Fiel vom Klettergerüst – Schürfung am Knie.", first_aid_given: "Gekühlt, Pflaster", action_taken: null, follow_up_notes: null,
  witnesses_text: null, parent_notified: true, notified_at: "2026-12-18T12:00:00Z", reported_by_name: "Lea", reviewed_by_name: null,
  reviewed_at: null, parent_ack_at: null, parent_ack_by_name: null, parent_ack_comment: null, details_hidden: false,
}

describe("PDFs per language", () => {
  it("renders the incident report in every language", async () => {
    for (const lang of APP_LANGUAGES) {
      const pdf = await renderIncidentPdf({ incident, className: "Sonne", org: "Kita Test" }, lang)
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")
    }
    const hidden = await renderIncidentPdf({ incident: { ...incident, description: null, first_aid_given: null, details_hidden: true }, className: null, org: "K" }, "fr")
    expect(hidden.length).toBeGreaterThan(500)
  })
  it("renders the consent overview and the blank form in every language", async () => {
    const rows = DEFAULT_PURPOSES.map((p, i) => ({ purpose: p, state: i ? "missing" as const : "granted" as const, since: i ? null : "2026-09-01T08:00:00Z", by: i ? null : "Anna" }))
    for (const lang of APP_LANGUAGES) {
      for (const blank of [false, true]) {
        const pdf = await renderConsentPdf({ org: "Kita", child: "Mia", guardians: [{ name: "Anna" }], rows, blank }, lang)
        expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")
      }
    }
  })
  it("keeps German, French and Italian letters and drops what the PDF font can't draw", () => {
    expect(pdfSafe("Grüße – à côté, perché… 😀")).toBe("Grüße - à côté, perché... ")
  })
})
