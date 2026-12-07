/**
 * Inbound SMS from the business Twilio number (7 Dec 2026, Benji): customers
 * can reply to any confirmation/reminder/review text — Twilio POSTs the
 * message here and it's forwarded to Benji's own mobile as a text within
 * seconds (email fallback if the text ever fails). Replies are answered from
 * Benji's own phone; nothing is auto-sent back (empty TwiML). Twilio's
 * request signature is checked against the stored auth token so randoms
 * can't post fake "customer texts" to his phone.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { loadSmtpConfig, isSmtpConfigured, sendMail } from "./mailer";
import { getSetting, getSettings } from "./queries/settings";
import { getDb } from "./queries/connection";
import { leads } from "@db/schema";
import { BUSINESS } from "@contracts/rates";

const SMS_WEBHOOK_URL = "https://marshallscarpetcleaning.com.au/api/twilio/inbound";
const VOICE_WEBHOOK_URL = "https://marshallscarpetcleaning.com.au/api/twilio/voice";
// Calls to the business text number ring through to Benji's mobile (7 Dec
// 2026). Plain <Dial> passes the caller's own number through as caller ID.
const FORWARD_TO = "+61423581223";

/** Twilio request signing: base64 HMAC-SHA1 of the full webhook URL with
 *  every POST field appended in sorted order, keyed by the auth token. */
export function validTwilioSignature(
  token: string,
  signature: string,
  params: Record<string, string>,
  webhookUrl: string,
): boolean {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], webhookUrl);
  const expected = createHmac("sha1", token).update(data).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Match an inbound number to a past/current client's name so Benji sees WHO
 *  replied, not just a bare number (8 Dec 2026). Compares on trailing digits
 *  so stored formats ("0427…", "+61 427 …", "610427…") all match. */
async function nameForPhone(e164: string): Promise<string | null> {
  const digits = e164.replace(/\D/g, "");
  if (digits.length < 8) return null;
  const tail = digits.slice(-9);
  const rows = await getDb().select({ name: leads.name, phone: leads.phone }).from(leads);
  for (const r of rows) {
    const p = (r.phone ?? "").replace(/\D/g, "");
    if (p.length >= 8 && p.slice(-9) === tail) return r.name;
  }
  return null;
}

export async function handleInboundSms(req: Request): Promise<Response> {
  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => { params[k] = String(v); });

  const token = (await getSetting("twilio_token"))?.trim() ?? "";
  const sig = req.headers.get("x-twilio-signature") ?? "";
  if (token && !validTwilioSignature(token, sig, params, SMS_WEBHOOK_URL)) {
    console.warn("Inbound SMS webhook: bad Twilio signature — dropped");
    return new Response("forbidden", { status: 403 });
  }

  const from = (params.From ?? "").trim();
  const body = (params.Body ?? "").trim();
  const stopWords = /^\s*(stop|unsubscribe|opt\s*out|cancel)\s*[.!]?\s*$/i;
  const wantsOut = stopWords.test(body);
  // Benji's own replies back to the Twilio number would loop straight back to
  // him — drop them quietly (still 200 so Twilio doesn't retry).
  if (from === FORWARD_TO) {
    return new Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', {
      status: 200,
      headers: { "Content-Type": "text/xml" },
    });
  }

  let who = from;
  try {
    const name = await nameForPhone(from);
    if (name) who = `${name} (${from})`;
  } catch (err) {
    console.error("Name lookup failed:", err);
  }
  const fwdText = `${wantsOut ? "🚫 STOP" : "💬 Reply"} from ${who}:\n${body || "(empty / media only)"}${
    wantsOut ? "\n\nTake this number off future bulk sends." : "\n\nText them back from your own phone."}`;
  let forwarded = false;
  try {
    const t = await getSettings(["twilio_sid", "twilio_token", "twilio_from"]);
    if (t.twilio_sid && t.twilio_token && t.twilio_from && from) {
      const resp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${t.twilio_sid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${t.twilio_sid}:${t.twilio_token}`).toString("base64")}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ To: FORWARD_TO, From: t.twilio_from, Body: fwdText }),
        },
      );
      if (!resp.ok) throw new Error(`Twilio ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
      forwarded = true;
    }
  } catch (err) {
    console.error("Inbound SMS→mobile forward failed:", err);
  }
  if (!forwarded) {
    // Fallback: never lose a customer reply — land it in the owner's inbox.
    try {
      const smtp = await loadSmtpConfig();
      if (isSmtpConfigured(smtp) && from) {
        const subject = wantsOut
          ? `🚫 STOP text from ${from} — take them off bulk sends`
          : `💬 Customer text reply from ${from}`;
        const text = `A customer replied to your Marshall's text number (0489 981 525).

From: ${from}
Message:
${body || "(empty / media only)"}

${wantsOut
  ? "⚠️ They asked to STOP — do not include this number in any future bulk sends."
  : "To reply, just text them from your own phone like normal."}

— forwarded automatically by the website`;
        await sendMail(smtp, BUSINESS.email, subject, text);
      }
    } catch (err) {
      console.error("Inbound SMS email fallback failed:", err);
    }
  }

  // Empty TwiML — acknowledge, no auto-reply to the customer.
  return new Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', {
    status: 200,
    headers: { "Content-Type": "text/xml" },
  });
}

/** Voice calls to the business number: forward to Benji's mobile. Signature
 *  checked like the SMS webhook — otherwise anyone hitting the URL could read
 *  the forwarding number out of the TwiML. Missed calls fall through to his
 *  normal voicemail; Twilio bills a couple of cents per forwarded minute. */
export async function handleInboundVoice(req: Request): Promise<Response> {
  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => { params[k] = String(v); });

  const token = (await getSetting("twilio_token"))?.trim() ?? "";
  const sig = req.headers.get("x-twilio-signature") ?? "";
  if (token && !validTwilioSignature(token, sig, params, VOICE_WEBHOOK_URL)) {
    console.warn("Inbound voice webhook: bad Twilio signature — dropped");
    return new Response("forbidden", { status: 403 });
  }
  console.log(`Forwarding call from ${params.From ?? "unknown"} to owner mobile`);
  const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="25">${FORWARD_TO}</Dial></Response>`;
  return new Response(twiml, { status: 200, headers: { "Content-Type": "text/xml" } });
}
