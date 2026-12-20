// Structured addresses for the QR-bill (IG v2.3 only allows structured "S" addresses):
// street, building number, postal code, town, country. Kinderhub stores some addresses as one
// line (parents.address, tenant_legal_info.street): these helpers split them when they can.

export type StructuredAddress = { name: string; street: string; building_number: string | null; postal_code: string; city: string; country: string }

/** "Bahnhofstrasse 12a" → street + number; a street without a number keeps number null. */
export function splitStreet(line: string): { street: string; building_number: string | null } {
  const s = line.trim().replace(/\s+/g, " ")
  const m = /^(.*?[^\d\s])\s+(\d+\s?[a-zA-Z]?(?:[-/]\d+[a-zA-Z]?)?)$/.exec(s)
  return m ? { street: m[1].trim(), building_number: m[2].replace(/\s/g, "") } : { street: s, building_number: null }
}

/**
 * "Bahnhofstrasse 12, 8001 Zürich" (or with a line break, or "CH-8001") → parts, else null.
 * Only Swiss / Liechtenstein 4-digit postal codes are recognised.
 */
export function parseSwissAddress(text: string | null | undefined): Omit<StructuredAddress, "name"> | null {
  if (!text) return null
  const parts = text.split(/\n|,/).map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return null
  const last = parts[parts.length - 1]
  const m = /^(?:(CH|LI)[-\s]?)?(\d{4})\s+(.+)$/i.exec(last)
  if (!m) return null
  const street = splitStreet(parts.slice(0, -1).join(" "))
  if (!street.street) return null
  const postal = Number(m[2])
  const country = m[1]?.toUpperCase() ?? (postal >= 9485 && postal <= 9498 ? "LI" : "CH")
  return { ...street, postal_code: m[2], city: m[3].trim(), country }
}
