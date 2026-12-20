"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Bell } from "lucide-react"
import { formatDate } from "@/components/ui/helper"
import { Spinner } from "@/components/ui/Spinner"
import { notificationHref } from "@/lib/notification-links"
import type { Notification, NotificationList } from "@/app/api/modules/notifications/notifications.types"

const POLL_MS = 60_000

async function fetchList(): Promise<NotificationList | null> {
  try {
    const r = await fetch("/api/notifications?limit=20", { cache: "no-store" })
    return r.ok ? ((await r.json()) as NotificationList) : null
  } catch {
    return null
  }
}

export default function NotificationBell() {
  const router = useRouter()
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<NotificationList>({ items: [], unread: 0 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => fetchList().then((r) => {
    if (r) { setData(r); setError(null) } else setError("Couldn't load notifications.")
  }), [])

  useEffect(() => {
    let alive = true
    const tick = () => fetchList().then((r) => { if (alive && r) { setData(r); setError(null) } })
    tick()
    const t = setInterval(() => { if (document.visibilityState === "visible") tick() }, POLL_MS)
    return () => { alive = false; clearInterval(t) }
  }, [])

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false) }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey) }
  }, [])

  async function toggle() {
    const next = !open
    setOpen(next)
    if (next) { setLoading(true); await load(); setLoading(false) }
  }

  async function markRead(n: Notification) {
    if (!n.read_at) {
      const now = new Date().toISOString()
      setData((d) => ({ items: d.items.map((x) => (x.id === n.id ? { ...x, read_at: now } : x)), unread: Math.max(0, d.unread - 1) }))
      await fetch(`/api/notifications/${n.id}/read`, { method: "POST" }).catch(() => {})
    }
    const href = notificationHref(n.entity_type, n.entity_id)
    if (href) { setOpen(false); router.push(href) }
  }

  async function markAllRead() {
    const now = new Date().toISOString()
    setData((d) => ({ items: d.items.map((x) => ({ ...x, read_at: x.read_at ?? now })), unread: 0 }))
    await fetch("/api/notifications/read-all", { method: "POST" }).catch(() => {})
    load()
  }

  const badge = data.unread > 99 ? "99+" : String(data.unread)

  return (
    <div ref={ref} style={{ position: "relative", marginLeft: "auto", flexShrink: 0 }}>
      <button type="button" className="kh-bell-btn" onClick={toggle} aria-haspopup="true" aria-expanded={open}
        aria-label={data.unread > 0 ? `Notifications, ${data.unread} unread` : "Notifications"}>
        <Bell size={16} />
        {data.unread > 0 && <span className="kh-bell-count" aria-hidden="true">{badge}</span>}
      </button>

      {open && (
        <div className="kh-bell-panel" role="dialog" aria-label="Notifications">
          <div style={{ display: "flex", alignItems: "center", padding: "10px 14px", borderBottom: "1px solid var(--kh-border)" }}>
            <span className="kh-card-title">Notifications</span>
            {data.unread > 0 && (
              <button type="button" className="kh-btn" style={{ marginLeft: "auto", fontSize: 11.5, padding: "3px 9px" }} onClick={markAllRead}>
                Mark all read
              </button>
            )}
          </div>
          {loading && data.items.length === 0 ? (
            <div style={{ padding: 20, display: "flex", justifyContent: "center" }}><Spinner size="sm" /></div>
          ) : error ? (
            <div style={{ padding: "16px 14px", fontSize: 12.5, color: "#B42318" }}>{error}</div>
          ) : data.items.length === 0 ? (
            <div style={{ padding: "20px 14px", fontSize: 12.5, color: "var(--kh-ink-400)", textAlign: "center" }}>No notifications yet.</div>
          ) : (
            <div style={{ maxHeight: 420, overflowY: "auto" }}>
              {data.items.map((n) => (
                <button key={n.id} type="button" className="kh-search-item kh-bell-item" onClick={() => markRead(n)} data-unread={!n.read_at || undefined}>
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span className="kh-search-item-title" style={{ fontWeight: n.read_at ? 400 : 600 }}>{n.title}</span>
                    {n.body && <span style={{ fontSize: 12, color: "var(--kh-ink-500)", whiteSpace: "pre-wrap" }}>{n.body}</span>}
                    <span className="kh-search-item-sub">{formatDate(n.created_at)}</span>
                  </span>
                  {!n.read_at && <span className="kh-bell-dot" aria-label="Unread" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
