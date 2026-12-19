// "Custody file uploaded" is derived from documents, not stored: a guardian is covered when a
// document with category 'custody' is attached to them, or to their family without naming a
// specific parent (one file for the whole arrangement, as Add family uploads it).
// Pure — used by the families repository and its tests.

export const CUSTODY_CATEGORY = "custody" as const

export type CustodyDoc = { family_id: string | null; parent_id: string | null; category: string | null }
export type CustodyParent = { id: string; family_id: string | null; has_legal_custody: boolean | null }

export function hasCustodyFile(parent: Pick<CustodyParent, "id" | "family_id">, docs: CustodyDoc[]): boolean {
  return docs.some((d) =>
    d.category === CUSTODY_CATEGORY &&
    (d.parent_id === parent.id || (d.parent_id === null && parent.family_id !== null && d.family_id === parent.family_id)),
  )
}

/** True when a guardian with legal custody has no custody file (the "⚠ Custody file" pill). */
export function needsCustodyFile(parents: CustodyParent[], docs: CustodyDoc[]): boolean {
  return parents.some((p) => p.has_legal_custody === true && !hasCustodyFile(p, docs))
}
