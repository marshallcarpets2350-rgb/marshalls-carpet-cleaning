/**
 * Builds the invoice PDF for a completed-but-unpaid job: reference, dates,
 * customer, address, itemised breakdown from the stored quote, total due and
 * how to pay (PayID / bank transfer / card link). Sent in the 5pm batch for
 * jobs that haven't been paid, and from the board's "Send invoice" button.
 *
 * pdfkit is loaded at runtime from node_modules rather than bundled:
 * its own `import { createRequire } from "module"` collides with the
 * esbuild bundle banner. node_modules is present wherever the server runs.
 */
import type PDFDocumentT from "pdfkit";
import { BUSINESS, paymentDueDay, rugReturnDay } from "@contracts/rates";
import { bookingReference, invoiceAddressee, workOrderNumberOf, type LeadRow } from "./messages";
import { BRAND, brandLogo, brandVan } from "./brand";

let PDFDocument: typeof PDFDocumentT | null = null;

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 56;
const CONTENT_W = PAGE_W - MARGIN * 2;
const RIGHT = PAGE_W - MARGIN;

// Payment-option title colours (30 Nov 2026, Benji: "hot pink, hot green,
// hot orange") — same trio in the invoice/job-done emails.
const HOT_GREEN = "#16A34A"; // card
const HOT_ORANGE = "#F97316"; // PayID
const HOT_PINK = "#E91E63"; // bank transfer

async function loadPdfKit(): Promise<typeof PDFDocumentT> {
  if (!PDFDocument) {
    // Indirect dynamic import so the bundler leaves pdfkit in node_modules.
    const dynamicImport = new Function("s", "return import(s)") as (s: string) => Promise<{ default: typeof PDFDocumentT }>;
    PDFDocument = (await dynamicImport("pdfkit")).default;
  }
  return PDFDocument;
}

export type InvoiceLead = Pick<
  LeadRow,
  "id" | "name" | "address" | "suburb" | "total" | "quoteJson" | "bookingJson" | "finishedAt"
> & { createdAt: Date | string };

interface Breakdown {
  lines?: { label: string; amount: number }[];
  travelFee?: number;
  total?: number;
  rugDiscount?: number;
  maintenanceDiscount?: number;
  codeDiscount?: number;
  seasonalDiscount?: number;
  seasonalPromo?: { percent: number; label: string } | null;
  volumeDiscount?: number;
  undercutDiscount?: number;
}

function money(n: number): string {
  return `$${n.toFixed(2).replace(/\.00$/, "")}`;
}

function jobDateOf(lead: InvoiceLead): Date {
  let iso: string | null = null;
  try {
    if (lead.bookingJson) iso = (JSON.parse(lead.bookingJson) as { preferredDate?: string }).preferredDate ?? null;
  } catch { /* fall through */ }
  if (iso) return new Date(`${iso}T12:00:00`);
  // No booking date (work-order invoices, converted quotes): the finished /
  // invoiced day is the job day — a quote can sit for weeks (17 Nov 2026).
  return lead.finishedAt ? new Date(lead.finishedAt) : new Date(lead.createdAt);
}

function auDate(d: Date): string {
  return d.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export function invoiceDueDate(lead: InvoiceLead): Date {
  // 5-day terms (owner call 6 Nov 2026, was 7) — rug runs: 5 days from the
  // Monday return, via the shared paymentDueDay helper.
  let b: { preferredDate: string | null; rugPickup?: boolean } | null = null;
  try {
    if (lead.bookingJson) b = JSON.parse(lead.bookingJson) as typeof b;
  } catch { /* fall through */ }
  const iso = b ? paymentDueDay(b) : null;
  if (iso) return new Date(`${iso}T12:00:00`);
  const d = jobDateOf(lead);
  d.setDate(d.getDate() + 5);
  return d;
}

export async function invoicePdfBuffer(lead: InvoiceLead, payUrl: string | null = null): Promise<Buffer> {
  const PDF = await loadPdfKit();
  const ref = bookingReference(lead as never);
  let breakdown: Breakdown = {};
  try {
    // quoteJson is stored as a wrapper: { input: {...}, breakdown: {...} }
    const parsed = JSON.parse(lead.quoteJson) as { breakdown?: Breakdown } & Breakdown;
    breakdown = parsed.breakdown ?? parsed;
  } catch { /* fall through */ }
  const lines = [...(breakdown.lines ?? [])];
  const travelFee = breakdown.travelFee ?? 0;
  const where = [lead.address, lead.suburb].filter(Boolean).join(", ");
  // Every discount shows as its own line, so the invoice always adds up
  // exactly to the total due. (Discounts live on the breakdown, not in
  // `lines`, apart from the cross-sell line which is already there.)
  if (breakdown.rugDiscount) lines.push({ label: "Bulk rug discount", amount: -breakdown.rugDiscount });
  if (breakdown.maintenanceDiscount) lines.push({ label: "2-cleans-a-year plan discount", amount: -breakdown.maintenanceDiscount });
  if (breakdown.codeDiscount) lines.push({ label: "Discount code", amount: -breakdown.codeDiscount });
  if (breakdown.seasonalDiscount) lines.push({ label: `${breakdown.seasonalPromo?.label ?? "Seasonal deal"} — ${breakdown.seasonalPromo?.percent ?? ""}% off`.replace(" — %", ""), amount: -breakdown.seasonalDiscount });
  if (breakdown.volumeDiscount) lines.push({ label: "Volume discount ($10 off every $150)", amount: -breakdown.volumeDiscount });
  if (breakdown.undercutDiscount) lines.push({ label: "Price-beat discount", amount: -breakdown.undercutDiscount });
  // If the minimum charge lifted the total past the listed lines, show the
  // top-up as its own line.
  const listed = lines.reduce((s, l) => s + l.amount, 0) + travelFee;
  const gap = Math.round((lead.total - listed) * 100) / 100;
  if (gap > 0.009) lines.push({ label: "Minimum charge adjustment", amount: gap });
  if (lines.length === 0) lines.push({ label: "Cleaning services", amount: lead.total });

  return new Promise((resolve, reject) => {
    const doc = new PDF({ size: "A4", margin: MARGIN, info: { Title: `Invoice ${ref} — ${BUSINESS.legalName}` } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    // ── Branded header band ─────────────────────────────────────────
    doc.rect(0, 0, PAGE_W, 108).fill(BRAND.light);
    doc.image(brandLogo(), 44, 18, { height: 72 });
    doc.font("Helvetica-Bold").fontSize(24).fillColor(BRAND.charcoal)
      .text("INVOICE", 132, 24, { width: PAGE_W - 132 - 40 });
    doc.font("Helvetica-Bold").fontSize(12).fillColor(BRAND.blue)
      .text(`${BUSINESS.legalName} — Armidale NSW`, 132, 54, { width: PAGE_W - 132 - 40 });
    doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.grey)
      .text(`${BUSINESS.abn}  ·  ${BUSINESS.phone}  ·  ${BUSINESS.email}`, 132, 72, { width: PAGE_W - 132 - 40 });
    doc.rect(0, 108, PAGE_W, 3).fill(BRAND.blue);

    // Every row uses explicit coordinates and a cursor we control —
    // pdfkit's continued/flow positioning is too fragile for forms.
    let y = 136;
    const row = (label: string, value: string, opts?: { bold?: boolean; valueGrey?: boolean }) => {
      doc.font("Helvetica-Bold").fontSize(10).fillColor(BRAND.grey).text(label, MARGIN, y, { width: 130, lineBreak: false });
      doc.font(opts?.bold ? "Helvetica-Bold" : "Helvetica").fontSize(10)
        .fillColor(opts?.valueGrey ? BRAND.grey : BRAND.charcoal)
        .text(value, MARGIN + 140, y, { width: CONTENT_W - 140 });
      y = doc.y + 5;
    };

    // ── Details block ───────────────────────────────────────────────
    row("Invoice no.", ref);
    row("Invoice date", auDate(new Date()));
    row("Job date", auDate(jobDateOf(lead)));
    // Agency work-order number (12 Nov 2026) — their accounts team matches
    // the payment to this, so it sits up in the details block.
    const wo = workOrderNumberOf(lead);
    if (wo) row("Work order", wo, { bold: true });
    y += 8;

    // ── Properly addressed to the customer (owner call 11 Nov 2026 —
    //  "the invoice needs to be addressed better") — a real addressee
    //  block, not a flat "Customer:" row. ─────────────────────────────
    doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Invoice to", MARGIN, y, { width: CONTENT_W });
    y = doc.y + 3;
    // Agency jobs: made out to the tenant/owner (booking.invoiceTo), not the
    // agency contact the email went to (12 Nov 2026).
    doc.font("Helvetica-Bold").fontSize(12).fillColor(BRAND.charcoal).text(invoiceAddressee(lead), MARGIN, y, { width: CONTENT_W });
    y = doc.y + 1;
    if (where) {
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(where, MARGIN, y, { width: CONTENT_W });
      y = doc.y + 1;
    }
    y += 12;

    // ── Line items ──────────────────────────────────────────────────
    doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("What was done", MARGIN, y, { width: CONTENT_W });
    y = doc.y + 10;
    for (const l of lines) {
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(l.label, MARGIN, y, { width: 360 });
      const labelBottom = doc.y;
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(money(l.amount), RIGHT - 103, y, { width: 103, align: "right" });
      y = Math.max(labelBottom, doc.y) + 6;
    }
    if (travelFee > 0) {
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text("Travel", MARGIN, y, { width: 360 });
      const travelBottom = doc.y;
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(money(travelFee), RIGHT - 103, y, { width: 103, align: "right" });
      y = Math.max(travelBottom, doc.y) + 6;
    }
    y += 6;

    // ── Total-due box ───────────────────────────────────────────────
    doc.rect(MARGIN, y, CONTENT_W, 30).fill(BRAND.light);
    doc.rect(MARGIN, y, 3, 30).fill(BRAND.blue);
    doc.font("Helvetica-Bold").fontSize(12).fillColor(BRAND.charcoal).text("Total due", MARGIN + 14, y + 9, { width: 300, lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(12).fillColor(BRAND.blue).text(money(lead.total), RIGHT - 117, y + 9, { width: 103, align: "right" });
    y += 44;

    // ── How to pay (bordered panel, matches the email) ──────────────
    const payTop = y;
    y += 12;
    doc.font("Helvetica-Bold").fontSize(10).fillColor(BRAND.blue)
      .text("HOW TO PAY", MARGIN + 14, y, { width: CONTENT_W - 28, lineBreak: false });
    y = doc.y + 8;
    // Coloured option titles (hot green card / hot orange PayID / hot pink
    // bank), plain detail after — matches the email HOW TO PAY boxes.
    const payLines: { label: string; color: string; text: string }[] = [
      { label: "PayID (instant bank transfer)", color: HOT_ORANGE, text: BUSINESS.payId },
      {
        label: "Bank transfer",
        color: HOT_PINK,
        text: BUSINESS.bankBsb
          ? `BSB ${BUSINESS.bankBsb} · Account ${BUSINESS.bankAccount} (${BUSINESS.bankName})`
          : `contact us for the account details`,
      },
    ];
    for (const p of payLines) {
      doc.font("Helvetica-Bold").fontSize(10).fillColor(p.color)
        .text(`•  ${p.label}:`, MARGIN + 14, y, { width: CONTENT_W - 28, continued: true })
        .font("Helvetica").fillColor(BRAND.charcoal)
        .text(` ${p.text}`, { width: CONTENT_W - 28 });
      y = doc.y + 4;
    }
    // Card — the pay link listed right in the PDF, tappable on the phone
    // (30 Nov 2026, Benji: "for the card payment it should be listed there
    // as well and on the email"). Falls back to pointing at the email when
    // there's no link (e.g. internal print).
    doc.font("Helvetica-Bold").fontSize(10).fillColor(HOT_GREEN)
      .text("•  Card:", MARGIN + 14, y, { width: CONTENT_W - 28, continued: true });
    if (payUrl) {
      doc.font("Helvetica-Bold").fillColor(HOT_GREEN)
        .text(` Pay ${money(lead.total)} by card now — tap here`, { width: CONTENT_W - 28, link: payUrl, underline: true });
    } else {
      doc.font("Helvetica").fillColor(BRAND.charcoal)
        .text(" use the secure payment link in the email this invoice came with", { width: CONTENT_W - 28 });
    }
    y = doc.y + 4;
    y += 8;
    doc.roundedRect(MARGIN, payTop, CONTENT_W, y - payTop, 8).lineWidth(1.25).stroke(BRAND.blue);
    y += 8;
    // Loud payment reference — customers paying by PayID/bank quote this in
    // the description, so it has to be unmissable: big, red, underlined.
    doc.rect(MARGIN, y, CONTENT_W, 48).fill("#FEF2F2");
    doc.rect(MARGIN, y, 3, 48).fill("#B91C1C");
    doc.font("Helvetica-Bold").fontSize(9).fillColor(BRAND.grey)
      .text("PAYMENT REFERENCE — PUT THIS IN THE PAYMENT DESCRIPTION", MARGIN + 14, y + 8, { width: CONTENT_W - 28, lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(19).fillColor("#B91C1C")
      .text(ref, MARGIN + 14, y + 21, { width: CONTENT_W - 28, lineBreak: false, underline: true });
    y += 48 + 10;
    row("Terms", `5 days — due ${auDate(invoiceDueDate(lead))}`, { bold: true });
    y += 10;
    doc.font("Helvetica").fontSize(9).fillColor(BRAND.grey)
      .text("No GST has been charged — not registered for GST.", MARGIN, y, { width: CONTENT_W });

    // ── Van banner anchored to the bottom of the page ───────────────
    // Sized to the space actually left after the content (30 Nov 2026 —
    // long invoices pushed the Terms/GST lines into the tagline). Shrinks
    // proportionally; skipped entirely when the page is genuinely full.
    const natH = Math.round((CONTENT_W * 753) / 1400);
    const availH = PAGE_H - 40 - (y + 34); // 34px: tagline + breathing room
    const scale = Math.min(1, availH / natH);
    if (scale > 0.45) {
      const vanW = Math.round(CONTENT_W * scale);
      const vanH = Math.round(natH * scale);
      const vanX = MARGIN + Math.round((CONTENT_W - vanW) / 2);
      const vanY = PAGE_H - 40 - vanH;
      doc.font("Helvetica-Oblique").fontSize(10).fillColor(BRAND.blue)
        .text("Thanks for having us — see you next clean.", MARGIN, vanY - 20, { width: CONTENT_W, align: "center" });
      doc.image(brandVan(), vanX, vanY, { width: vanW });
    }
    doc.end();
  });
}
