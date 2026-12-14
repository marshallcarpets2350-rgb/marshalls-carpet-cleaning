/**
 * AI inbox (14 Dec 2026, Benji: "ai to manage my emails or something u can
 * build"). Polls the Marshall's Gmail inbox, AI-classifies each new email,
 * drafts a reply in the business voice, and parks it on the admin Inbox tab.
 * NOTHING ever sends itself — the owner taps Approve, which sends through
 * the normal Gmail SMTP so threads stay intact in his ordinary inbox.
 *
 * Needs three settings (Admin → Settings): gmail_client_id,
 * gmail_client_secret, gmail_refresh_token — plus the AI triplet ai_api_key,
 * ai_base_url (OpenAI-compatible), ai_model. Unconfigured = poll is a no-op.
 */
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "./queries/connection";
import { inboxMessages, leads } from "@db/schema";
import { getSetting } from "./queries/settings";
import { loadSmtpConfig, isSmtpConfigured, sendMail } from "./mailer";
import { BUSINESS } from "@contracts/rates";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const BODY_CAP = 6000; // chars of body kept per email — enough to draft from
const POLL_QUERY = 'in:inbox newer_than:3d -label:mcc-handled';

// ---------------------------------------------------------------------------
// Gmail helpers
// ---------------------------------------------------------------------------

interface GmailCreds { clientId: string; clientSecret: string; refreshToken: string }

async function gmailCreds(): Promise<GmailCreds | null> {
  const [clientId, clientSecret, refreshToken] = await Promise.all([
    getSetting("gmail_client_id"),
    getSetting("gmail_client_secret"),
    getSetting("gmail_refresh_token"),
  ]);
  if (!clientId?.trim() || !clientSecret?.trim() || !refreshToken?.trim()) return null;
  return { clientId: clientId.trim(), clientSecret: clientSecret.trim(), refreshToken: refreshToken.trim() };
}

async function accessToken(c: GmailCreds): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error(`Gmail token refresh failed (${res.status})`);
  return (await res.json() as { access_token: string }).access_token;
}

function headerOf(msg: { payload?: { headers?: { name: string; value: string }[] } }, name: string): string {
  return msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
}

function bodyTextOf(part: unknown, depth = 0): string {
  if (!part || typeof part !== "object" || depth > 6) return "";
  const p = part as { mimeType?: string; body?: { data?: string }; parts?: unknown[] };
  if (p.mimeType === "text/plain" && p.body?.data) {
    return Buffer.from(p.body.data, "base64url").toString("utf8");
  }
  for (const sub of p.parts ?? []) {
    const t = bodyTextOf(sub, depth + 1);
    if (t) return t;
  }
  return "";
}

function splitFrom(raw: string): { name: string; email: string } {
  const m = raw.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>/);
  if (m) return { name: m[1].trim(), email: m[2].trim().toLowerCase() };
  return { name: "", email: raw.trim().toLowerCase() };
}

// ---------------------------------------------------------------------------
// AI classify + draft
// ---------------------------------------------------------------------------

interface AiConfig { key: string; baseUrl: string; model: string }

async function aiConfig(): Promise<AiConfig | null> {
  const [key, baseUrl, model] = await Promise.all([
    getSetting("ai_api_key"),
    getSetting("ai_base_url"),
    getSetting("ai_model"),
  ]);
  if (!key?.trim()) return null;
  return {
    key: key.trim(),
    baseUrl: (baseUrl?.trim() || "https://api.moonshot.ai/v1").replace(/\/$/, ""),
    model: model?.trim() || "kimi-k2-0711-preview",
  };
}

export interface DraftResult { category: string; summary: string; draft: string }

const SYSTEM_PROMPT = `You are the email assistant for ${BUSINESS.name}, a carpet cleaning business in ${BUSINESS.area} (phone ${BUSINESS.phone}, website marshallscarpetcleaning.com.au).

Classify each inbound email into exactly one category: enquiry, payment, invoice, complaint, review, spam, other.
- enquiry: someone asking about a clean, price, availability, booking
- payment: someone saying they've paid, asking how to pay, or about money owed
- invoice: someone asking for an invoice, receipt, or a change to one
- complaint: unhappy customer
- review: anything about a Google review or feedback rating
- spam: junk, marketing to us, scams, newsletters
- other: anything else

Then draft our reply. Rules:
- Write as "we"/"us" from ${BUSINESS.name}. NEVER name the owner or any person. Sign off "Thanks,\n${BUSINESS.name}\n${BUSINESS.phone}".
- Friendly, plain Aussie tone. Short. No emojis.
- NEVER mention truck mounts, machines, or equipment brands. NEVER offer flea treatment.
- For enquiries: invite them to book or get an instant quote at the website ("Book your clean." is the call to action).
- For payment/invoice emails: be helpful and specific; if job context is supplied below, use its reference and figures exactly.
- For complaints: warm, not defensive, offer to inspect/rectify, never admit legal liability.
- For spam: draft must be empty.
- If the email is unclear, draft a short reply asking for the missing detail — never invent facts, prices, dates or promises.

Return ONLY JSON: {"category":"...","summary":"one line — what this email wants","draft":"the reply body, or empty for spam"}`;

export async function classifyAndDraft(input: {
  fromName: string;
  fromEmail: string;
  subject: string;
  bodyText: string;
}): Promise<DraftResult> {
  const ai = await aiConfig();
  if (!ai) return { category: "other", summary: "AI key not set — add it in Settings to get drafts", draft: "" };

  // Match the sender to a booking so the draft can use real job details.
  const db = getDb();
  const [lead] = await db.select().from(leads).where(eq(leads.email, input.fromEmail)).orderBy(desc(leads.id)).limit(1);
  let context = "";
  if (lead) {
    const ref = `MCC-${String(lead.id).padStart(4, "0")}`;
    context = `\n\nOur records: this email matches ${lead.name}, job ${ref}, total $${Number(lead.total).toFixed(0)}, status ${lead.status}${lead.paidOnline || lead.paidOfflineAt ? ", PAID" : lead.finishedAt ? ", completed, payment outstanding" : ""}. Use this only if relevant to their email.`;
  }

  const user = `From: ${input.fromName ? `${input.fromName} ` : ""}<${input.fromEmail}>\nSubject: ${input.subject}\n\n${input.bodyText.slice(0, BODY_CAP)}${context}`;

  try {
    const res = await fetch(`${ai.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ai.key}` },
      body: JSON.stringify({
        model: ai.model,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: user },
        ],
        temperature: 0.3,
        response_format: { type: "json_object" },
      }),
    });
    if (!res.ok) throw new Error(`AI ${res.status}`);
    const data = await res.json() as { choices?: { message?: { content?: string } }[] };
    const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "{}") as Partial<DraftResult>;
    const category = ["enquiry", "payment", "invoice", "complaint", "review", "spam", "other"].includes(parsed.category ?? "")
      ? parsed.category!
      : "other";
    return {
      category,
      summary: String(parsed.summary ?? "").slice(0, 480),
      draft: category === "spam" ? "" : String(parsed.draft ?? ""),
    };
  } catch (err) {
    console.error("Inbox AI failed:", err);
    return { category: "other", summary: "AI drafting failed — draft it yourself", draft: "" };
  }
}

// ---------------------------------------------------------------------------
// Poll Gmail → classify → store
// ---------------------------------------------------------------------------

export async function pollGmail(): Promise<{ polled: number; newMessages: number; detail?: string }> {
  const creds = await gmailCreds();
  if (!creds) return { polled: 0, newMessages: 0, detail: "Gmail not connected yet" };
  const db = getDb();
  try {
    const token = await accessToken(creds);
    const list = await fetch(`${GMAIL_API}/messages?${new URLSearchParams({ q: POLL_QUERY, maxResults: "20" })}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!list.ok) throw new Error(`Gmail list ${list.status}`);
    const ids = ((await list.json() as { messages?: { id: string }[] }).messages ?? []).map((m) => m.id);
    let added = 0;
    for (const id of ids) {
      const [existing] = await db.select({ id: inboxMessages.id }).from(inboxMessages).where(eq(inboxMessages.gmailId, id)).limit(1);
      if (existing) continue;
      const res = await fetch(`${GMAIL_API}/messages/${id}?format=full`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) continue;
      const msg = await res.json() as {
        threadId?: string; snippet?: string; internalDate?: string;
        payload?: { headers?: { name: string; value: string }[] };
      };
      const from = splitFrom(headerOf(msg, "From"));
      const subject = headerOf(msg, "Subject") || "(no subject)";
      const bodyText = bodyTextOf(msg.payload).slice(0, BODY_CAP);
      // Skip our own outbound mail and the site's own notifications.
      if (from.email === BUSINESS.email.toLowerCase() || from.email.endsWith("@marshallscarpetcleaning.com.au")) continue;
      const result = await classifyAndDraft({ fromName: from.name, fromEmail: from.email, subject, bodyText });
      const [lead] = await db.select({ id: leads.id }).from(leads).where(eq(leads.email, from.email)).orderBy(desc(leads.id)).limit(1);
      await db.insert(inboxMessages).values({
        gmailId: id,
        threadId: msg.threadId ?? null,
        rfcMessageId: headerOf(msg, "Message-ID") || null,
        fromName: from.name || null,
        fromEmail: from.email,
        subject,
        snippet: (msg.snippet ?? "").slice(0, 480),
        bodyText,
        receivedAt: new Date(Number(msg.internalDate ?? Date.now())),
        category: result.category,
        summary: result.summary,
        draft: result.draft,
        leadId: lead?.id ?? null,
        status: "drafted",
      });
      added++;
    }
    return { polled: ids.length, newMessages: added };
  } catch (err) {
    console.error("Inbox poll failed:", err);
    return { polled: 0, newMessages: 0, detail: String(err).slice(0, 120) };
  }
}

// ---------------------------------------------------------------------------
// Approve & send — the ONLY way mail goes out, and it's owner-tapped.
// ---------------------------------------------------------------------------

export async function sendApproved(id: number): Promise<{ sent: boolean; detail: string }> {
  const db = getDb();
  const [row] = await db.select().from(inboxMessages).where(eq(inboxMessages.id, id)).limit(1);
  if (!row) return { sent: false, detail: "Not found" };
  if (row.status === "sent") return { sent: false, detail: "Already sent" };
  if (!row.draft?.trim()) return { sent: false, detail: "No draft to send" };
  const smtp = await loadSmtpConfig();
  if (!isSmtpConfigured(smtp) || !smtp) return { sent: false, detail: "Gmail settings aren't saved" };
  const subject = row.subject && /^re:/i.test(row.subject) ? row.subject : `Re: ${row.subject ?? ""}`;
  const headers: Record<string, string> = {};
  if (row.rfcMessageId) {
    headers["In-Reply-To"] = row.rfcMessageId;
    headers["References"] = row.rfcMessageId;
  }
  await sendMail(smtp, row.fromEmail, subject, row.draft, undefined, undefined, headers);
  await db.update(inboxMessages).set({ status: "sent", sentAt: new Date() }).where(eq(inboxMessages.id, id));
  return { sent: true, detail: `Sent to ${row.fromEmail}` };
}

/** Every 5 minutes from boot — cheap no-op until Gmail is connected. */
export function scheduleInbox() {
  setInterval(() => {
    void pollGmail().catch((err) => console.error("Inbox poll tick failed:", err));
  }, 5 * 60 * 1000).unref();
}
