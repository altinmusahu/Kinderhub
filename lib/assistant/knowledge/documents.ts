import type { KnowledgeEntry } from "./types"

export const DOCUMENT_ENTRIES: KnowledgeEntry[] = [
  {
    id: "documents.all",
    module: "Documents",
    title: "See all documents across families, staff, parents and children",
    path: "/dashboard/documents",
    steps: ["Click Documents in the left sidebar.", "Click \"View\" on a row to open a file."],
    permission: { resource: "documents", authority: "view" },
    keywords: ["files", "dokumentet", "dokumenti", "dateien"],
  },
  {
    id: "documents.upload",
    module: "Documents",
    title: "Upload a document and attach it to a family, staff member, parent or child",
    path: "/dashboard/documents",
    steps: [
      "Open Documents in the sidebar.",
      "Click \"+ Upload document\".",
      "Under \"Attach to\" choose Family, Staff, Parent or Child and pick the person.",
      "Choose the file and click \"Upload\".",
    ],
    permission: { resource: "documents", authority: "edit" },
    keywords: ["upload file", "ngarko dokument", "otpremi dokument"],
  },
]
