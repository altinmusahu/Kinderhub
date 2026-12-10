import type { ResourceKey } from "@/lib/permissions/resources"

export type PathParam = "staffId" | "classId" | "familyId"

export type Authority = "view" | "edit" | "full"

// "available": the feature works today.
// "coming_soon": the page exists but is a preview / placeholder. The assistant must say the
// feature isn't available yet instead of describing buttons that don't work.
export type KnowledgeStatus = "available" | "coming_soon"

export type KnowledgeEntry = {
  id: string                       // "staff.salary.change"
  module: string                   // "Staff"
  title: string                    // "Change an employee's salary"
  // Real route. Dynamic segments use the param name, e.g. "/dashboard/staff/[staffId]?tab=Salary".
  // `?tab=` values must use the canonical casing from the page's TABS constant.
  path: string
  pathParams?: PathParam[]
  steps: string[]                  // UI click path in plain English
  permission?: { resource: ResourceKey; authority: Authority }
  notes?: string[]
  keywords?: string[]              // synonyms incl. other languages: "pay", "rroga", "plata"
  status?: KnowledgeStatus         // defaults to "available"
}
