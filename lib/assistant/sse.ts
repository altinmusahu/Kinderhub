// Minimal parser for the Server-Sent Events emitted by POST /api/assistant.
// Feed it the accumulated buffer; it returns complete events plus the unparsed remainder.

export type SseEvent = { event: string; data: unknown }

export function parseSseBuffer(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = []
  const normalized = buffer.replace(/\r\n/g, "\n")
  const parts = normalized.split("\n\n")
  const rest = parts.pop() ?? ""
  for (const part of parts) {
    let event = "message"
    const dataLines: string[] = []
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim()
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart())
    }
    if (!dataLines.length) continue
    try {
      events.push({ event, data: JSON.parse(dataLines.join("\n")) })
    } catch {
      // ignore malformed event
    }
  }
  return { events, rest }
}
