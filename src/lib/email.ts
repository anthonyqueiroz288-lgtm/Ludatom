/**
 * Email delivery abstraction.
 * Configure RESEND_API_KEY + LUDATOM_MAIL_FROM to actually send messages.
 * Without a provider the API reports `delivered: false` so the UI can tell the
 * truth instead of pretending an email was sent.
 */
export interface MailInput {
  to: string;
  subject: string;
  text: string;
}

export interface MailResult {
  delivered: boolean;
  provider: string;
  error?: string;
}

export function mailProviderName(): string {
  if (process.env.RESEND_API_KEY) return "resend";
  return "unconfigured";
}

export async function sendMail({ to, subject, text }: MailInput): Promise<MailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.LUDATOM_MAIL_FROM;
  if (!apiKey || !from) {
    console.info(`[ludatom][mail:unconfigured] to=${to} subject=${subject}\n${text}`);
    return { delivered: false, provider: "unconfigured" };
  }
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error("[ludatom] mail provider error", response.status, detail.slice(0, 300));
      return { delivered: false, provider: "resend", error: `HTTP ${response.status}` };
    }
    return { delivered: true, provider: "resend" };
  } catch (error) {
    console.error("[ludatom] mail transport failure", error);
    return { delivered: false, provider: "resend", error: "network" };
  }
}
