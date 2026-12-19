"use client"

import { Printer } from "lucide-react"

export function PrintButton() {
  return (
    <button type="button" className="kh-btn" onClick={() => window.print()} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <Printer size={13} /> Print
    </button>
  )
}
