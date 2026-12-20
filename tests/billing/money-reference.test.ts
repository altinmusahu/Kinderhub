import { describe, it, expect } from "vitest"
import { isQRReferenceValid, isSCORReferenceValid, isQRIBAN, isIBANValid } from "swissqrbill/utils"
import { formatMinor, lineAmount, parseDecimalToMinor, percentOf, minorToDecimalString, roundMinor } from "@/lib/billing/money"
import { isQrIban, isValidIban, isValidQrReference, isValidScorReference, qrReference, scorReference } from "@/lib/billing/reference"
import { formatInvoiceNumber, numberingParts, validateNumbering } from "@/lib/billing/numbering"
import { parseSwissAddress, splitStreet } from "@/lib/billing/address"
import { derivedStatus } from "@/lib/billing/status"

describe("minor units", () => {
  it("parses decimals exactly and refuses anything else", () => {
    expect(parseDecimalToMinor("1234.5")).toBe(123450)
    expect(parseDecimalToMinor("1'234.05")).toBe(123405)
    expect(parseDecimalToMinor("0.1")).toBe(10)
    expect(parseDecimalToMinor("-12,30")).toBe(-1230)
    expect(parseDecimalToMinor("7")).toBe(700)
    expect(() => parseDecimalToMinor("1.234")).toThrow()
    expect(() => parseDecimalToMinor("1e3")).toThrow()
    expect(minorToDecimalString(-5)).toBe("-0.05")
    expect(formatMinor(123456789)).toBe("CHF 1’234’567.89")
  })
  it("rounds line amounts once, half away from zero, like Postgres round(numeric)", () => {
    expect(lineAmount(0.5, 1)).toBe(1)
    expect(lineAmount(0.5, -1)).toBe(-1)
    expect(lineAmount(1.0005, 1000)).toBe(1001) // 1000.5 → 1001 (float would give 1000.4999…)
    expect(lineAmount(21.6667, 12345)).toBe(267475) // 267475.4115
    expect(lineAmount(0.3, 3)).toBe(1)
    expect(percentOf(250, 10)).toBe(25)
    expect(percentOf(-25, 10)).toBe(-3)
    expect(roundMinor(-0.4)).toBe(0)
  })
})

describe("references (checked against swissqrbill's validators)", () => {
  it("QRR: 27 digits with a modulo-10 recursive check digit", () => {
    for (const [scope, seq] of [["2027", 1], ["2027", 42], ["all", 9_999_999_999], ["2031", 123456]] as const) {
      const ref = qrReference(scope, seq)
      expect(ref).toMatch(/^\d{27}$/)
      expect(isValidQrReference(ref)).toBe(true)
      expect(isQRReferenceValid(ref)).toBe(true)
    }
    expect(qrReference("2027", 42)).toBe("000000000000202700000000421")
    expect(isValidQrReference("000000000000202700000000428")).toBe(false)
  })
  it("SCOR: RF + ISO 7064 check digits", () => {
    for (const seq of [1, 42, 77777]) {
      const ref = scorReference("2027", seq)
      expect(isValidScorReference(ref)).toBe(true)
      expect(isSCORReferenceValid(ref)).toBe(true)
    }
    expect(isValidScorReference("RF18539007547034")).toBe(true)
    expect(isValidScorReference("RF19539007547034")).toBe(false)
  })
  it("IBAN and QR-IBAN", () => {
    expect(isValidIban("CH93 0076 2011 6238 5295 7")).toBe(true)
    expect(isQrIban("CH9300762011623852957")).toBe(false)
    expect(isQrIban("CH4431999123000889012")).toBe(true)
    expect(isQrIban("CH4431999123000889012")).toBe(isQRIBAN("CH4431999123000889012"))
    expect(isValidIban("CH4431999123000889012")).toBe(isIBANValid("CH4431999123000889012"))
    expect(isValidIban("CH9300762011623852958")).toBe(false)
  })
})

describe("invoice numbers", () => {
  it("splits the format for the database function", () => {
    expect(numberingParts({ format: "{YYYY}-{SEQ:5}", reset: "yearly" }, 2027)).toEqual({ scope: "2027", prefix: "2027-", suffix: "", pad: 5 })
    expect(numberingParts({ format: "KH{YY}/{SEQ}/A", reset: "never" }, 2027)).toEqual({ scope: "all", prefix: "KH27/", suffix: "/A", pad: 1 })
    expect(formatInvoiceNumber({ format: "{YYYY}-{SEQ:5}", reset: "yearly" }, 2027, 42)).toBe("2027-00042")
  })
  it("refuses formats that could repeat or are malformed", () => {
    expect(validateNumbering({ format: "INV-{SEQ:4}", reset: "yearly" })).toMatch(/yearly/)
    expect(validateNumbering({ format: "INV-{SEQ:4}", reset: "never" })).toBeNull()
    expect(validateNumbering({ format: "{YYYY}", reset: "never" })).toMatch(/SEQ/)
    expect(validateNumbering({ format: "{SEQ}-{SEQ}", reset: "never" })).toMatch(/exactly one/)
    expect(validateNumbering({ format: "{MM}-{SEQ}", reset: "never" })).toMatch(/Unknown token/)
  })
})

describe("structured addresses", () => {
  it("splits one-line Swiss addresses; gives up on anything else", () => {
    expect(parseSwissAddress("Bahnhofstrasse 12a, 8001 Zürich")).toEqual({ street: "Bahnhofstrasse", building_number: "12a", postal_code: "8001", city: "Zürich", country: "CH" })
    expect(parseSwissAddress("Im Gässli 3\nCH-3011 Bern")).toMatchObject({ street: "Im Gässli", building_number: "3", postal_code: "3011", city: "Bern" })
    expect(parseSwissAddress("Städtle 5, 9490 Vaduz")?.country).toBe("LI")
    expect(parseSwissAddress("Somewhere 1")).toBeNull()
    expect(parseSwissAddress("10 Downing Street, London SW1A 2AA")).toBeNull()
    expect(splitStreet("Route de Lausanne")).toEqual({ street: "Route de Lausanne", building_number: null })
  })
})

describe("status from payments", () => {
  const inv = { status: "issued" as const, total_minor: 10000, due_date: "2027-03-31" }
  it("paid / partially paid / overdue", () => {
    expect(derivedStatus({ ...inv, paid_minor: 10000 }, "2027-04-10")).toBe("paid")
    expect(derivedStatus({ ...inv, paid_minor: 12000 }, "2027-03-01")).toBe("paid")
    expect(derivedStatus({ ...inv, paid_minor: 5000 }, "2027-03-01")).toBe("partially_paid")
    expect(derivedStatus({ ...inv, paid_minor: 5000 }, "2027-04-01")).toBe("overdue")
    expect(derivedStatus({ ...inv, paid_minor: 0 }, "2027-03-31")).toBe("issued")
    expect(derivedStatus({ ...inv, status: "void", paid_minor: 0 }, "2027-05-01")).toBe("void")
  })
})
