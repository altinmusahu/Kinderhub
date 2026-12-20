// Money is always an integer number of minor units (Rappen / cents). Never floats for amounts:
// decimals from files and forms are parsed as strings, products are rounded once.

/** Round half away from zero — the same as Postgres round(numeric) (billing_lines check). */
export function roundMinor(n: number): number {
  const r = Math.sign(n) * Math.round(Math.abs(n) + Number.EPSILON * Math.abs(n))
  return r === 0 ? 0 : r
}

/** Quantities are stored with 4 decimals (billing_lines.quantity numeric(12,4)). */
export function roundQuantity(q: number): number {
  return Math.round(q * 10_000) / 10_000
}

/**
 * quantity × unit price, rounded once, half away from zero — computed exactly in integers so it
 * always equals Postgres' round(quantity * unit_price_minor) (billing_lines check).
 */
export function lineAmount(quantity: number, unitPriceMinor: number): number {
  const q4 = Math.round(quantity * 10_000) // quantity in 1/10000
  const product = q4 * unitPriceMinor // exact while |product| < 2^53
  if (!Number.isSafeInteger(product) || !Number.isInteger(unitPriceMinor)) throw new Error("Amount out of range")
  const abs = Math.abs(product)
  const units = Math.floor(abs / 10_000)
  const rounded = abs % 10_000 >= 5_000 ? units + 1 : units
  return product < 0 ? -rounded : rounded
}

/** Percentage of an amount, rounded once. */
export function percentOf(amountMinor: number, percent: number): number {
  return roundMinor((amountMinor * percent) / 100)
}

/**
 * "1234.5" / "1'234.50" / "-12.05" → minor units, exactly (string arithmetic, no float).
 * Throws on anything that isn't a plain decimal with at most `decimals` places.
 */
export function parseDecimalToMinor(value: string, decimals = 2): number {
  const s = value.trim().replace(/['’\s]/g, "")
  const m = /^([+-])?(\d+)(?:[.,](\d+))?$/.exec(s)
  if (!m) throw new Error(`Not an amount: "${value}"`)
  const frac = (m[3] ?? "")
  if (frac.length > decimals) throw new Error(`Too many decimals: "${value}"`)
  const minor = Number(m[2]) * 10 ** decimals + Number(frac.padEnd(decimals, "0") || "0")
  if (!Number.isSafeInteger(minor)) throw new Error(`Amount too large: "${value}"`)
  return m[1] === "-" ? -minor : minor
}

/** 123456 → "1234.56" (plain, for CSV and the QR payload). */
export function minorToDecimalString(minor: number, decimals = 2): string {
  const sign = minor < 0 ? "-" : ""
  const abs = Math.abs(minor)
  const units = Math.floor(abs / 10 ** decimals)
  const frac = String(abs % 10 ** decimals).padStart(decimals, "0")
  return `${sign}${units}.${frac}`
}

/** 123456, "CHF" → "CHF 1’234.56" (Swiss grouping). */
export function formatMinor(minor: number, currency = "CHF"): string {
  const [units, frac] = minorToDecimalString(Math.abs(minor)).split(".")
  const grouped = units.replace(/\B(?=(\d{3})+(?!\d))/g, "’")
  return `${minor < 0 ? "−" : ""}${currency} ${grouped}.${frac}`
}

/** Sum without float drift (integers only). */
export function sumMinor(values: number[]): number {
  return values.reduce((a, b) => a + b, 0)
}

/**
 * num / den rounded half away from zero, computed exactly with integers (no float on the way):
 * the single rounding step for amounts derived from several factors (subsidies).
 */
export function roundRatio(num: bigint, den: bigint): number {
  if (den === BigInt(0)) throw new Error("Division by zero")
  if (den < BigInt(0)) { num = -num; den = -den }
  const neg = num < BigInt(0)
  const abs = neg ? -num : num
  let q = abs / den
  if ((abs % den) * BigInt(2) >= den) q += BigInt(1)
  const out = Number(q)
  if (!Number.isSafeInteger(out)) throw new Error("Amount out of range")
  return neg ? -out : out
}
