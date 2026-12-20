export async function request(path: string, method = "GET", body?: unknown) {
  const res = await fetch("/api/payroll" + path, {
    method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new Error(data?.error || "Unable to load payroll")
  }
  return res
}

export async function saveFile(path: string, filename: string, body?: unknown) {
  const res = await request(path, body ? "POST" : "GET", body)
  const link = document.createElement("a")
  link.href = URL.createObjectURL(await res.blob())
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export const errorText = (e: unknown) => e instanceof Error ? e.message : "Please try again."
export const period = (month: string) => month.slice(5) + "/" + month.slice(0, 4)
