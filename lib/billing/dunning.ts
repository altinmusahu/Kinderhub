// Which reminder level an overdue invoice reaches today. One level at a time: level n+1 needs
// both the level's days after the due date AND, since the previous reminder, the gap between
// the two levels (so switching dunning on for an old invoice doesn't send 1, 2, 3 on three days).

import type { DunningLevel } from "./settings"

export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)))
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)))
  return Math.round((b - a) / 86_400_000)
}

export function nextReminderLevel(
  inv: { due_date: string | null; reminder_level: number; open_minor: number },
  levels: readonly DunningLevel[],
  today: string,
  lastReminderOn: string | null,
): number | null {
  if (!inv.due_date || inv.open_minor <= 0 || inv.reminder_level >= levels.length) return null
  const next = inv.reminder_level + 1
  const level = levels[next - 1]
  if (daysBetween(inv.due_date, today) < level.days_after_due) return null
  if (next > 1 && lastReminderOn) {
    const gap = level.days_after_due - levels[next - 2].days_after_due
    if (daysBetween(lastReminderOn, today) < gap) return null
  }
  return next
}
