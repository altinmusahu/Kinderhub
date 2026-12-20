import { describe, it, expect } from "vitest"
import { createEnquirySchema, pipelineFilterSchema, updateEnquirySchema } from "@/app/api/modules/waitlist/waitlist.validation"

const KID = "55555555-5555-4555-8555-555555555555"
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const prospect = (dob: string) => ({ family_name: "Meier", kid_firstname: "Lou", kid_lastname: "Meier", kid_date_of_birth: dob })

describe("enquiry validation", () => {
  it("needs either an existing child or a new prospect, not both", () => {
    expect(createEnquirySchema.safeParse({ kid_id: KID }).success).toBe(true)
    expect(createEnquirySchema.safeParse({ prospect: prospect("2025-03-01") }).success).toBe(true)
    expect(createEnquirySchema.safeParse({}).success).toBe(false)
    expect(createEnquirySchema.safeParse({ kid_id: KID, prospect: prospect("2025-03-01") }).success).toBe(false)
  })
  it("accepts an expected date of birth up to a year ahead", () => {
    expect(createEnquirySchema.safeParse({ prospect: prospect(inDays(90)) }).success).toBe(true)
    expect(createEnquirySchema.safeParse({ prospect: prospect(inDays(400)) }).success).toBe(false)
  })
  it("defaults to stage 'enquiry' and rejects unknown stages and sources", () => {
    expect(createEnquirySchema.parse({ kid_id: KID }).stage).toBe("enquiry")
    expect(createEnquirySchema.safeParse({ kid_id: KID, stage: "maybe" }).success).toBe(false)
    expect(createEnquirySchema.safeParse({ kid_id: KID, source: "tiktok" }).success).toBe(false)
  })
  it("an update must change something", () => {
    expect(updateEnquirySchema.safeParse({}).success).toBe(false)
    expect(updateEnquirySchema.safeParse({ stage: "tour_booked" }).success).toBe(true)
  })
  it("reads include_closed from the query string correctly", () => {
    expect(pipelineFilterSchema.parse({ include_closed: "false" }).include_closed).toBe(false)
    expect(pipelineFilterSchema.parse({ include_closed: "1" }).include_closed).toBe(true)
    expect(pipelineFilterSchema.parse({}).include_closed).toBe(false)
  })
})
