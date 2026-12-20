import { roundRatio } from "@/lib/billing/money"
import { PayrollError, type Basis, type Entry, type Line, type Rates, type Staff } from "@/app/api/modules/payroll/payroll.types"

const ratio = (amount: number, numerator: number, denominator: number) =>
  roundRatio(BigInt(amount) * BigInt(numerator), BigInt(denominator))

/** Salary is the contracted amount at this person's pensum. Annual pay includes
 * any 13th salary. For monthly and hourly wages the supplement is paid pro rata. */
export function calculateSlip(month: string, employer: string, person: Staff, basis: Basis | null, input: Entry, rates: Rates) {
  if (!rates.confirmed) throw new PayrollError("Confirm this year's rates before creating a draft")
  const { terms, previous, salary } = person
  const lines: Line[] = []
  if (input.user_id !== person.user_id) throw new PayrollError("Invalid employee")
  if (basis) {
    if (!terms || !salary || salary.id !== basis.salary_id || salary.currency_id !== basis.currency_id ||
        salary.pay_period !== basis.pay_period || !Number.isSafeInteger(basis.base_minor) || basis.base_minor < 0)
      throw new PayrollError("Salary or employment details changed. Reload the month.", 409)
    if ((basis.pay_period === "hourly") !== (input.hours !== null))
      throw new PayrollError("Enter paid hours only for hourly employees")
    const annual = basis.pay_period === "yearly"
    const extra = terms.thirteenth_salary ? ratio(basis.base_minor, 1, annual ? 13 : 12) : 0
    lines.push({ kind: "earning", code: "base", amount_minor: basis.base_minor - (annual ? extra : 0) })
    if (extra) lines.push({ kind: "earning", code: "thirteenth", amount_minor: extra })
    if (terms.children_allowances) lines.push({ kind: "earning", code: "children", detail: String(terms.children_allowances),
      amount_minor: terms.children_allowances * rates.child_allowance_minor })
  } else if (terms || !previous || !input.adjustments.length || input.hours !== null) {
    throw new PayrollError("A current salary or a correction for a former employee is required")
  }
  const currency_id = basis?.currency_id ?? previous!.currency_id
  for (const adj of input.adjustments) {
    if (!previous || previous.id !== adj.corrects_payslip_id || currency_id !== previous.currency_id)
      throw new PayrollError("Corrections must reference this person's previous approved month in the same currency")
    lines.push({ kind: "adjustment", code: "correction", ...adj })
  }
  const gross_minor = lines.reduce((sum, l) => sum + (l.applies_to === "net" ? 0 : l.amount_minor), 0)
  if (gross_minor < 0 || gross_minor > 2147483647) throw new PayrollError("Gross pay is outside the supported range")
  for (const code of ["ahv", "alv", "bvg", "nbu"] as const) {
    const rate_bp = rates[`${code}_bp`]
    if (rate_bp) lines.push({ kind: "deduction", code, rate_bp, amount_minor: -ratio(gross_minor, rate_bp, 10000) })
  }
  if (terms?.withholding_tax) {
    const rate = rates.withholding.find(w => w.canton === terms.withholding_canton && w.code === terms.withholding_code)
    if (!rate) throw new PayrollError("Add a confirmed rate for the employee's withholding canton and code")
    lines.push({ kind: "deduction", code: "withholding", detail: rate.canton + " " + rate.code, rate_bp: rate.rate_bp,
      amount_minor: -ratio(gross_minor, rate.rate_bp, 10000) })
  }
  const net_minor = lines.reduce((sum, l) => sum + l.amount_minor, 0)
  if (net_minor < 0 || net_minor > 2147483647) throw new PayrollError("Net pay is outside the supported range")
  lines[0].snapshot = { employee: person.name, employer, month, hours: input.hours,
    salary_id: basis?.salary_id ?? null, pay_period: basis?.pay_period ?? null }
  return { user_id: person.user_id, currency_id, lines, gross_minor, net_minor }
}

export function previousMonth(month: string) {
  const [year, m] = month.split("-").map(Number)
  return new Date(Date.UTC(year, m - 2, 1)).toISOString().slice(0, 7)
}
