// Small fetch wrapper for the child profile tabs: always resolves, never throws.
export async function send<T = unknown>(url: string, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE" = "GET", body?: unknown): Promise<{ ok: boolean; data: T | null; error: string | null }> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined || body instanceof FormData ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    })
    const data = res.status === 204 ? null : await res.json().catch(() => null)
    if (!res.ok) return { ok: false, data: null, error: (data as { error?: string } | null)?.error ?? "Something went wrong" }
    return { ok: true, data: data as T, error: null }
  } catch {
    return { ok: false, data: null, error: "Network error. Please try again." }
  }
}
