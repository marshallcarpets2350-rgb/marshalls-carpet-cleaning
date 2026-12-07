/**
 * Inbound SMS from the business Twilio number (7 Dec 2026, Benji): customers
 * can reply to any confirmation/reminder/review text — Twilio POSTs the
 * message here and it lands in the owner's inbox as an email within seconds.
 * Replies are answered from Benji's own phone; nothing is auto-sent back
 * (empty TwiML). Twilio's request signature is checked against the stored
 * auth token so randoms can't post fake "customer texts" into his inbox.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { loadSmtpConfig, isSmtpConfigured, sendMail } from "./mailer";
import { getSetting } from "./queries/settings";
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
    console.error("Inbound SMS forward failed:", err);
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
