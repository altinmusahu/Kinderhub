// Minimal PostgREST query-builder fake: every chain resolves through `resolve(table, op, filters)`.
// Records each query so tests can assert on selected columns and tenant filters.
export type Query = {
  table: string
  op: "select" | "insert" | "delete" | "update" | "upsert"
  columns?: string
  payload?: unknown
  eq: Record<string, unknown>
  in?: Record<string, unknown[]>
  contains?: Record<string, unknown>
  or?: string
  is?: Record<string, unknown>
  gt?: Record<string, unknown>
  neq?: Record<string, unknown>
  options?: unknown
}
export type Resolver = (q: Query) => { data: unknown; error: null | { message: string } }

export function fakeSupabase(resolve: Resolver) {
  const queries: Query[] = []
  const client = {
    queries,
    from(table: string) {
      const q: Query = { table, op: "select", eq: {} }
      queries.push(q)
      const run = () => resolve(q)
      const b: Record<string, unknown> = {
        select(columns?: string) { q.columns = columns ?? "*"; return b },
        insert(payload: unknown) { q.op = "insert"; q.payload = payload; return b },
        update(payload: unknown) { q.op = "update"; q.payload = payload; return b },
        upsert(payload: unknown, options?: unknown) { q.op = "upsert"; q.payload = payload; q.options = options; return b },
        delete() { q.op = "delete"; return b },
        eq(col: string, v: unknown) { q.eq[col] = v; return b },
        in(col: string, v: unknown[]) { (q.in ??= {})[col] = v; return b },
        contains(col: string, v: unknown) { (q.contains ??= {})[col] = v; return b },
        is(col: string, v: unknown) { (q.is ??= {})[col] = v; return b },
        gt(col: string, v: unknown) { (q.gt ??= {})[col] = v; return b },
        neq(col: string, v: unknown) { (q.neq ??= {})[col] = v; return b },
        not() { return b }, order() { return b }, limit() { return b },
        or(filter: string) { q.or = filter; return b },
        gte() { return b }, lte() { return b }, ilike() { return b }, range() { return b },
        maybeSingle: async () => run(),
        single: async () => run(),
        then(ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) {
          return Promise.resolve(run()).then(ok, fail)
        },
      }
      return b
    },
    storage: {
      from: () => ({
        remove: async () => ({ error: null }),
        upload: async () => ({ error: null }),
        createSignedUrl: async (p: string) => ({ data: { signedUrl: `signed:${p}` }, error: null }),
        createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ signedUrl: `signed:${p}` })), error: null }),
      }),
    },
  }
  return client
}
