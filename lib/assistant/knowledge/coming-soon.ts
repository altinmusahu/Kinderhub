import type { KnowledgeEntry } from "./types"

// Pages that exist in the sidebar but currently show preview/sample data.
export const COMING_SOON_ENTRIES: KnowledgeEntry[] = [
  {
    id: "billing.invoices",
    module: "Billing",
    title: "Create invoices, collect payments and send payment reminders",
    path: "/dashboard/billing",
    steps: ["The Billing page is a preview with sample data. Invoicing is coming soon."],
    permission: { resource: "billing", authority: "edit" },
    status: "coming_soon",
    notes: ["A family's current balance is visible today on the family profile's Overview tab (Billing card)."],
    keywords: ["invoice", "payment", "tuition", "fees", "fatura", "pagesa", "faktura", "rechnung"],
  },
  {
    id: "messages.inbox",
    module: "Messages",
    title: "Message parents or broadcast to all families",
    path: "/dashboard/messages",
    steps: ["The Messages page is a preview with sample data. Messaging is coming soon."],
    permission: { resource: "messages", authority: "edit" },
    status: "coming_soon",
    notes: ["To share news with a class's parents today, post on the class Hub tab."],
    keywords: ["chat", "sms", "broadcast", "mesazh", "poruka", "nachricht"],
  },
  {
    id: "calendar.events",
    module: "Calendar",
    title: "Kindergarten-wide calendar of events",
    path: "/dashboard/calendar",
    steps: ["The Calendar page is a preview with sample data. It is coming soon."],
    permission: { resource: "calendar", authority: "view" },
    status: "coming_soon",
    notes: ["Class-level events can be added today on the class Hub tab (\"New event\")."],
    keywords: ["events", "kalendari", "kalendar", "termine"],
  },
  {
    id: "overview.dashboard",
    module: "Overview",
    title: "Overview dashboard with live stats (kids present, staff on shift, ratios)",
    path: "/dashboard",
    steps: ["The Overview dashboard is coming soon."],
    status: "coming_soon",
    keywords: ["home", "statistics", "kpi", "statistika"],
  },
]
