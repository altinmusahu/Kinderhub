import { formatDate } from "@/components/ui/helper"

const pad = (n: number) => String(n).padStart(2, "0")

/** DD/MM/YYYY HH:MM (local time). */
export function formatDateTimeDMY(value: string | null | undefined, fallback = "—"): string {
  if (!value) return fallback
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return fallback
  return `${formatDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Local date (yyyy-mm-dd) and time (HH:MM) of an ISO timestamp, for the form inputs. */
export function splitLocal(iso: string): { date: string; time: string } {
  const d = new Date(iso)
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}

/** ISO timestamp from a local date + time, or null if incomplete. */
export function joinLocal(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const d = new Date(`${date}T${time}:00`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
