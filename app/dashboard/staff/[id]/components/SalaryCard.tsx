"use client"

import type { SalaryTracking } from "@/app/api/modules/salary_tracking/salary_tracking.types"
import { formatDateMedium, formatMoney } from "@/components/ui/helper"

export function SalaryCard({ salary }: { salary?: SalaryTracking | null }) {
  return (
    <div className="kh-card">
      <div className="kh-card-header">
        <span className="kh-card-title">Payroll</span>
        {salary && <span className="kh-card-meta">Effective {formatDateMedium(salary.date)}</span>}
      </div>

      <div style={{ padding: "16px 18px 18px" }}>
        <div style={{ fontSize: 10, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" }}>
          Base salary
        </div>
        <div style={{ fontFamily: "var(--kh-font-serif)", fontSize: 30, color: "var(--kh-ink-900)", marginTop: 4 }}>
          {salary ? formatMoney(salary.salary, salary.symbol) : "—"}
        </div>
        <div style={{ fontSize: 12, color: "var(--kh-ink-400)", marginTop: 2 }}>
          {salary ? "per year · Salary" : "no salary record on file"}
        </div>
      </div>
    </div>
  )
}
