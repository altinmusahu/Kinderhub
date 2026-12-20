// Outgoing email, behind one interface so a provider can be plugged in later without touching
// callers. Until then the default sender is a stub: it sends nothing and says so.
// Never put sensitive data (health, child protection, payroll) in an email: link to the record.

export type EmailMessage = {
  to: string
  subject: string
  text: string
  /** Tenant the email is sent for (logging / per-tenant sender later). */
  tenantId: string
}

export type EmailResult = { sent: true; id: string } | { sent: false; reason: "not_configured" | "failed" }

export interface EmailSender {
  send(message: EmailMessage): Promise<EmailResult>
}

const stubSender: EmailSender = {
  async send() {
    return { sent: false, reason: "not_configured" }
  },
}

let sender: EmailSender = stubSender

/** Swap the sender (a real provider, or a fake in tests). Pass nothing to restore the stub. */
export function setEmailSender(next?: EmailSender): void {
  sender = next ?? stubSender
}

/** Sends one email. Never throws: a failure comes back as { sent: false }. */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  try {
    return await sender.send(message)
  } catch {
    return { sent: false, reason: "failed" }
  }
}
