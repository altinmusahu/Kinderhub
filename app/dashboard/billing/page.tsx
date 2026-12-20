import React from "react"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { can, hasAnyAccess } from "@/lib/permissions/can"
import { BillingWorkspace } from "./components/BillingWorkspace"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import { cookies } from "next/headers"
import { cookieName, verifyToken } from "@/lib/auth"
import { redirect } from "next/navigation"

const revenueMonths = [
  { label: "N", h: 55 }, { label: "D", h: 60 }, { label: "J", h: 58 },
  { label: "F", h: 62 }, { label: "M", h: 65 }, { label: "A", h: 70 },
]

export default async function BillingPage() {

  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null

  if (!token) {
    redirect("/login")
  }

  const session = await verifyToken(token)
  if (!session) redirect("/login")

  const allowed = await hasAnyAccess(session, "billing")
  if (!allowed) return <AccessDenied />
  const [canEdit, canManage] = await Promise.all([can(session, "billing", "edit"), can(session, "billing", "full")])

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <span className="kh-breadcrumb-parent">Kinderhub</span>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Billing</span>
          </nav>
        </div>
      </header>

      <div className="kh-content">
        <div style={{ marginBottom: 14 }}>
          <h1 className="kh-h1">Billing</h1>
          <p className="kh-sub">Monthly invoices with Swiss QR-bill · bank files · reminders</p>
        </div>

        <div className="kh-stats-grid" style={{ marginBottom: 4 }}>
          {[
            { label: "Collected this month", value: "$24,960", sub: "92% of expected" },
            { label: "Outstanding",          value: "$3,960",  sub: "2 invoices"      },
            { label: "Autopay families",     value: "68",      sub: "/ 98 active"     },
            { label: "Avg. tuition",         value: "$2,740",  sub: "per family / mo" },
          ].map((s, i) => (
            <div key={i} className="kh-card kh-stat-card">
              <div className="kh-stat-label">{s.label}</div>
              <div className="kh-stat-value-row">
                <span className="kh-stat-value">{s.value}</span>
              </div>
              <div style={{ marginTop: 4, fontSize: 12, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{s.sub}</div>
            </div>
          ))}
        </div>

        {/* KPI cards above and the side cards are still demo figures; the invoice workspace is real data. */}
        <div className="kh-billing-grid">
          <BillingWorkspace canEdit={canEdit} canManage={canManage} />

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="kh-card" style={{ padding: "16px 18px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <span className="kh-card-title">Revenue · last 6 months</span>
                <span style={{ fontSize: 10, fontFamily: "var(--kh-font-mono)", color: "var(--kh-ink-400)", background: "var(--kh-ink-50)", border: "1px solid var(--kh-border)", borderRadius: 4, padding: "2px 6px" }}>MRR</span>
              </div>
              <div style={{ fontSize: 24, fontFamily: "var(--kh-font-serif)", fontWeight: 700, color: "var(--kh-ink-900)", marginBottom: 4 }}>$28,920</div>
              <div style={{ fontSize: 12, color: "#3A8C50", marginBottom: 14 }}>● +4.2% vs. March · $27,760</div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 60 }}>
                {revenueMonths.map((m, i) => (
                  <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "flex-end" }}>
                    <div style={{ width: "100%", height: m.h + "%", background: i === revenueMonths.length - 1 ? "var(--kh-peach)" : "var(--kh-ink-100)", borderRadius: "4px 4px 2px 2px" }} />
                    <span style={{ fontSize: 10, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{m.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="kh-card" style={{ padding: "14px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <span className="kh-card-title">At risk</span>
                <span style={{ fontSize: 11, fontFamily: "var(--kh-font-mono)", background: "#FDEAEA", color: "#C0392B", borderRadius: 99, padding: "1px 7px" }}>2</span>
              </div>
              {[
                { id: "C", name: "Castellanos", color: "#D97F8C", amount: "$1128", note: "14 days overdue" },
                { id: "V", name: "Volkov",       color: "#A07CB4", amount: "$448",  note: "Due in 3 days"  },
              ].map((r) => (
                <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: "1px solid var(--kh-border-soft)" }}>
                  <span className="kh-avatar" style={{ background: r.color + "22", color: r.color }}>{r.id}</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: "var(--kh-ink-800)" }}>{r.name}</div>
                    <div style={{ fontSize: 11, color: "var(--kh-ink-400)" }}>{r.note}</div>
                  </div>
                  <span style={{ fontFamily: "var(--kh-font-mono)", fontSize: 13, fontWeight: 600, color: "#C0392B" }}>{r.amount}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
