import nodemailer from "nodemailer";
import { getSettings } from "./queries/settings";
import { BUSINESS } from "@contracts/rates";
import { EMAIL_CID } from "./emailTemplate";
import { brandLogo } from "./brand";

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

export async function loadSmtpConfig(): Promise<SmtpConfig | null> {
  const s = await getSettings([
    "smtp_host",
    "smtp_port",
    "smtp_user",
    "smtp_pass",
    "smtp_from",
  ]);
  if (!s.smtp_host || !s.smtp_user || !s.smtp_pass) return null;
  return {
    host: s.smtp_host,
    port: Number(s.smtp_port ?? "587"),
    user: s.smtp_user,
    pass: s.smtp_pass,
    from:
      s.smtp_from || `${BUSINESS.name} <${s.smtp_user}>`,
  };
}

export function isSmtpConfigured(config: SmtpConfig | null): config is SmtpConfig {
  return config !== null;
}

export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
  /** Set for inline images referenced by <img src="cid:..."> in the HTML body. */
  cid?: string;
}

function makeTransport(config: SmtpConfig, port: number) {
  return nodemailer.createTransport({
    host: config.host,
    port,
    secure: port === 465,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

export async function sendMail(
  config: SmtpConfig,
  to: string,
  subject: string,
  text: string,
  attachments?: MailAttachment[],
  html?: string,
): Promise<void> {
  // Reply-To matches the From domain (bookings@marshallscarpetcleaning.com.au),
  // which Cloudflare Email Routing forwards to the real Gmail inbox. Replying
  // still lands in the inbox, and spam filters no longer see a forged
  // freemail Reply-To (FREEMAIL_FORGED_REPLYTO).
  // Broken-CID guard (9 Dec 2026): every branded template references the logo
  // inline, but some callers passed no attachments — the email went out with
  // a dead cid: reference (broken image, and some spam filters score invalid
  // MIME refs). Attach the logo automatically whenever the HTML references
  // it and the caller hasn't already.
  const logoRef = `cid:${EMAIL_CID.logo}`;
  const fixedAttachments =
    html && html.includes(logoRef) && !(attachments ?? []).some((a) => a.cid === EMAIL_CID.logo)
      ? [
          ...(attachments ?? []),
          { filename: "logo.png", content: brandLogo(), contentType: "image/png", cid: EMAIL_CID.logo },
        ]
      : attachments;
  const message = { from: config.from, replyTo: config.from, to, subject, text, attachments: fixedAttachments, html };
  try {
    await makeTransport(config, config.port).sendMail(message);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code ?? "";
    const connectionish = ["ETIMEDOUT", "ESOCKET", "ECONNECTION", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"].includes(code)
      || /timeout|timed out/i.test((err as Error)?.message ?? "");
    // Some networks block 465 — fall back to STARTTLS on 587.
    if (config.port !== 587 && connectionish) {
      await makeTransport(config, 587).sendMail(message);
      return;
    }
    throw err;
  }
}

export function campaignBodyWithFooter(body: string, _email: string): string {
  return `${body}

—
${BUSINESS.name} · ${BUSINESS.area}
${BUSINESS.phone} · ${BUSINESS.email}

You're receiving this because you subscribed on our website.
To unsubscribe: visit the website and enter your email on the unsubscribe page, or reply "unsubscribe".`;
}
