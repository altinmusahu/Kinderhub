// Shown for every link that can't be used: unknown, expired, already used, or not available yet.
// One message for all of them, so the page doesn't reveal whether a token ever existed.
export function LinkUnavailable() {
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, background: "var(--kh-bg)" }}>
      <div className="kh-card" style={{ width: "100%", maxWidth: 440, padding: "28px 24px", textAlign: "center" }}>
        <h1 className="kh-h1" style={{ fontSize: 26 }}>This link is no longer valid</h1>
        <p className="kh-sub" style={{ marginTop: 10, lineHeight: 1.5 }}>
          It has expired or has already been used. Please contact your Kita and ask for a new link.
        </p>
      </div>
    </main>
  )
}
