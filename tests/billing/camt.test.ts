import { describe, it, expect } from "vitest"
import { parseCamt, CamtParseError } from "@/lib/billing/camt"
import { qrReference } from "@/lib/billing/reference"

const QRR1 = qrReference("2027", 42)
const QRR2 = qrReference("2027", 43)
const spaced = (r: string) => `${r.slice(0, 2)} ${r.slice(2).replace(/(\d{5})/g, "$1 ").trim()}`

// camt.054 (SPS 2019, .001.04): QR-bill credits as one batch entry with two transactions.
const CAMT054 = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.054.001.04">
  <BkToCstmrDbtCdtNtfctn>
    <GrpHdr><MsgId>N-1</MsgId><CreDtTm>2027-03-05T06:00:00</CreDtTm></GrpHdr>
    <Ntfctn>
      <Id>N-1-1</Id>
      <Acct><Id><IBAN>CH4431999123000889012</IBAN></Id></Acct>
      <Ntry>
        <Amt Ccy="CHF">2480.05</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts>BOOK</Sts>
        <BookgDt><Dt>2027-03-04</Dt></BookgDt>
        <ValDt><Dt>2027-03-04</Dt></ValDt>
        <AcctSvcrRef>ZKB-20270304-0001</AcctSvcrRef>
        <NtryDtls>
          <TxDtls>
            <Refs><AcctSvcrRef>ZKB-TX-0001</AcctSvcrRef><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
            <Amt Ccy="CHF">1240.00</Amt>
            <CdtDbtInd>CRDT</CdtDbtInd>
            <RltdPties><Dbtr><Nm>Anna Muster</Nm></Dbtr></RltdPties>
            <RmtInf><Strd><CdtrRefInf><Tp><CdOrPrtry><Prtry>QRR</Prtry></CdOrPrtry></Tp><Ref>${QRR1}</Ref></CdtrRefInf></Strd></RmtInf>
          </TxDtls>
          <TxDtls>
            <Refs><AcctSvcrRef>ZKB-TX-0002</AcctSvcrRef><EndToEndId>E2E-77</EndToEndId></Refs>
            <AmtDtls><TxAmt><Amt Ccy="CHF">1240.05</Amt></TxAmt></AmtDtls>
            <RltdPties><Dbtr><Nm>Familie Keller</Nm></Dbtr></RltdPties>
            <RmtInf><Strd><CdtrRefInf><Ref>${spaced(QRR2)}</Ref></CdtrRefInf></Strd></RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
    </Ntfctn>
  </BkToCstmrDbtCdtNtfctn>
</Document>`

// camt.053 (SPS 2022, .001.08): statement with a credit, a debit, a reversal, a pending entry,
// a SCOR credit, a credit without details, and the same QR credit as in the .054 above.
const CAMT053 = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>S-1</MsgId><CreDtTm>2027-03-31T22:00:00</CreDtTm></GrpHdr>
    <Stmt>
      <Id>S-1-1</Id>
      <Acct><Id><IBAN>CH9300762011623852957</IBAN></Id></Acct>
      <Ntry>
        <Amt Ccy="CHF">1240.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2027-03-04</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><AcctSvcrRef>ZKB-TX-0001</AcctSvcrRef></Refs>
          <Amt Ccy="CHF">1240.00</Amt>
          <RltdPties><Dbtr><Pty><Nm>Anna Muster</Nm></Pty></Dbtr></RltdPties>
          <RmtInf><Strd><CdtrRefInf><Ref>${QRR1}</Ref></CdtrRefInf></Strd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="CHF">350.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2027-03-10</Dt></BookgDt><AcctSvcrRef>RENT-03</AcctSvcrRef>
      </Ntry>
      <Ntry>
        <Amt Ccy="CHF">99.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><RvslInd>true</RvslInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2027-03-11</Dt></BookgDt><AcctSvcrRef>REV-1</AcctSvcrRef>
      </Ntry>
      <Ntry>
        <Amt Ccy="CHF">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>PDNG</Cd></Sts>
        <BookgDt><Dt>2027-03-31</Dt></BookgDt><AcctSvcrRef>PEND-1</AcctSvcrRef>
      </Ntry>
      <Ntry>
        <Amt Ccy="CHF">0.10</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><DtTm>2027-03-12T10:15:00+01:00</DtTm></BookgDt><AcctSvcrRef>SCOR-1</AcctSvcrRef>
        <NtryDtls><TxDtls>
          <Amt Ccy="CHF">0.10</Amt>
          <RmtInf><Strd><CdtrRefInf><Tp><CdOrPrtry><Cd>SCOR</Cd></CdOrPrtry></Tp><Ref>rf18 5390 0754 7034</Ref></CdtrRefInf></Strd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">75.5</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <ValDt><Dt>2027-03-20</Dt></ValDt>
        <NtryDtls><TxDtls><RmtInf><Ustrd>Lunch money</Ustrd><Ustrd>March</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`

describe("camt.054", () => {
  it("one payment per transaction of a batch entry, exact amounts, normalised QR references", () => {
    const r = parseCamt(CAMT054)
    expect(r.kind).toBe("camt.054")
    expect(r.skipped).toEqual({ debits: 0, reversals: 0, not_booked: 0 })
    expect(r.credits).toEqual([
      {
        import_key: "ZKB-TX-0001", amount_minor: 124000, currency: "CHF", booked_on: "2027-03-04", reference: QRR1,
        payer_name: "Anna Muster", message: null, end_to_end_id: null, account_iban: "CH4431999123000889012",
      },
      {
        import_key: "ZKB-TX-0002", amount_minor: 124005, currency: "CHF", booked_on: "2027-03-04", reference: QRR2,
        payer_name: "Familie Keller", message: null, end_to_end_id: "E2E-77", account_iban: "CH4431999123000889012",
      },
    ])
  })
})

describe("camt.053", () => {
  const r = parseCamt(CAMT053)

  it("keeps booked credits only; debits, reversals and pending entries are counted, not imported", () => {
    expect(r.kind).toBe("camt.053")
    expect(r.skipped).toEqual({ debits: 1, reversals: 1, not_booked: 1 })
    expect(r.credits.map((c) => c.amount_minor)).toEqual([124000, 10, 7550])
  })

  it("the same bank transaction in a .053 and a .054 has the same import key (imported once)", () => {
    expect(r.credits[0].import_key).toBe(parseCamt(CAMT054).credits[0].import_key)
    expect(r.credits[0].payer_name).toBe("Anna Muster") // <Dbtr><Pty><Nm> (SPS 2022)
  })

  it("SCOR references, date-times, other currencies, unstructured text", () => {
    expect(r.credits[1]).toMatchObject({ import_key: "SCOR-1", reference: "RF18539007547034", booked_on: "2027-03-12" })
    expect(r.credits[2]).toMatchObject({ currency: "EUR", amount_minor: 7550, booked_on: "2027-03-20", reference: null, message: "Lunch money March" })
  })

  it("an entry without any bank reference gets a stable fallback key", () => {
    expect(r.credits[2].import_key).toMatch(/^h:[0-9a-f]{32}$/)
    expect(parseCamt(CAMT053).credits[2].import_key).toBe(r.credits[2].import_key)
  })
})

describe("bad files", () => {
  it("rejects other files and broken amounts", () => {
    expect(() => parseCamt("hello")).toThrow(CamtParseError)
    expect(() => parseCamt(`<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09"><CstmrCdtTrfInitn/></Document>`)).toThrow(/camt.053/)
    expect(() => parseCamt(CAMT054.replace('Ccy="CHF">2480.05', '>2480.05'))).toThrow(/currency/)
    expect(() => parseCamt(CAMT054.replace("1240.00", "1240.001"))).toThrow(/decimals/)
    expect(() => parseCamt(CAMT054.replace("<BookgDt><Dt>2027-03-04</Dt></BookgDt>", "").replace("<ValDt><Dt>2027-03-04</Dt></ValDt>", ""))).toThrow(/date/)
  })
})
