/**
 * The "verified dry" certificate (29 Nov 2026 late gap audit, Benji: "no
 * drying certificate"). One page the customer/agent/assessor gets once the
 * gear comes out: the drying period, the final moisture readings per area,
 * and the sign-offs. It deliberately says nothing about money — the report
 * and invoice carry that.
 *
 * pdfkit is loaded at runtime from node_modules rather than bundled (see
 * receiptPdf.ts for why).
 */
import type PDFDocumentT from "pdfkit";
import { BUSINESS } from "@contracts/rates";
import { WATER_CATEGORIES, type FloodProtocolState } from "@contracts/floodProtocol";
import { bookingReference, type LeadRow } from "./messages";
import { BRAND, brandLogo } from "./brand";
import type { FloodVisit } from "./floodVisits";
import type { FloodReportData } from "./floodReportPdf";

let PDFDocument: typeof PDFDocumentT | null = null;

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 56;
const CONTENT_W = PAGE_W - MARGIN * 2;

async function loadPdfKit(): Promise<typeof PDFDocumentT> {
  if (!PDFDocument) {
    const dynamicImport = new Function("s", "return import(s)") as (s: string) => Promise<{ default: typeof PDFDocumentT }>;
    PDFDocument = (await dynamicImport("pdfkit")).default;
  }
  return PDFDocument;
}

function fmtDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return d.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

/** pdfkit's built-in Helvetica is WinAnsi-only — map or strip the rest. */
function safe(text: string): string {
  return text.replace(/→/g, "->").replace(/[←↑↓]/g, "-").replace(/[^\x20-\x7E\u0080-\u00FF\u2018\u2019\u201C\u201D\u2013\u2014\u2026]/g, " ");
}

/** The signature-pad PNG from a visit, decoded for doc.image. */
function signatureBuffer(dataUrl: string | null | undefined): Buffer | null {
  if (!dataUrl) return null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!m) return null;
  try {
    const buf = Buffer.from(m[1].replace(/\s/g, ""), "base64");
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

export async function dryingCertificatePdfBuffer(
  lead: Pick<LeadRow, "id" | "name" | "address" | "suburb" | "phone" | "email">,
  report: FloodReportData | null,
  visits: FloodVisit[],
  protocol: FloodProtocolState | null,
): Promise<Buffer> {
  const PDF = await loadPdfKit();
  const ref = bookingReference({ id: lead.id } as never);
  const where = [report?.propertyAddress || lead.address, lead.suburb].filter(Boolean).join(", ");
  const first = visits[0];
  const last = visits[visits.length - 1];
  // Final readings come from the freshest visit that actually has some.
  const readingVisit = [...visits].reverse().find((v) => v.readings.length > 0);
  const signedVisit = [...visits].reverse().find((v) => v.signedBy.trim() || v.signatureDataUrl);
  const fans = report?.fans ?? Math.max(0, ...visits.map((v) => v.fansRunning));
  const dehums = report?.dehumidifiers ?? Math.max(0, ...visits.map((v) => v.dehumidifiersRunning));
  const collected = last?.checks.equipmentCollected === true;
  const cat = protocol ? WATER_CATEGORIES.find((c) => c.value === protocol.waterCategory) : undefined;

  return new Promise((resolve, reject) => {
    const doc = new PDF({ size: "A4", margin: MARGIN, info: { Title: `Drying certificate ${ref} — ${BUSINESS.legalName}` } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    // ── Branded header band (matches the flood report) ──────────────
    doc.rect(0, 0, PAGE_W, 108).fill(BRAND.light);
    doc.image(brandLogo(), 44, 18, { height: 72 });
    doc.font("Helvetica-Bold").fontSize(20).fillColor(BRAND.charcoal)
      .text("DRYING CERTIFICATE", 132, 24, { width: PAGE_W - 132 - 40 });
    doc.font("Helvetica-Bold").fontSize(12).fillColor(BRAND.blue)
      .text(`${BUSINESS.legalName} — Armidale NSW`, 132, 54, { width: PAGE_W - 132 - 40 });
    doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.grey)
      .text(`${BUSINESS.abn}  ·  ${BUSINESS.phone}  ·  ${BUSINESS.email}`, 132, 72, { width: PAGE_W - 132 - 40 });
    doc.rect(0, 108, PAGE_W, 3).fill(BRAND.blue);

    let y = 136;
    const row = (label: string, value: string) => {
      doc.font("Helvetica-Bold").fontSize(10).fillColor(BRAND.grey).text(label, MARGIN, y, { width: 130, lineBreak: false });
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(safe(value), MARGIN + 140, y, { width: CONTENT_W - 140 });
      y = doc.y + 5;
    };

    row("Certificate ref.", ref);
    row("Date issued", fmtDate(new Date().toISOString()));
    row("Customer", lead.name);
    if (where) row("Property", where);
    if (cat) row("Water category", `${cat.label} (${cat.hint})`);
    if (first && last) {
      row("Drying period", first.visitedAt === last.visitedAt
        ? `${fmtDate(first.visitedAt)} (${visits.length} visit${visits.length > 1 ? "s" : ""})`
        : `${fmtDate(first.visitedAt)} to ${fmtDate(last.visitedAt)} (${visits.length} visit${visits.length > 1 ? "s" : ""})`);
    }
    const gear: string[] = [];
    if (fans > 0) gear.push(`${fans} drying fan${fans > 1 ? "s" : ""}`);
    if (dehums > 0) gear.push(`${dehums} dehumidifier${dehums > 1 ? "s" : ""}`);
    if (gear.length > 0) row("Drying equipment", gear.join("  ·  "));
    y += 14;

    // ── Final moisture readings ─────────────────────────────────────
    if (readingVisit) {
      doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue)
        .text(`Final moisture readings — ${fmtDate(readingVisit.visitedAt)}`, MARGIN, y, { width: CONTENT_W });
      y = doc.y + 8;
      doc.rect(MARGIN, y, CONTENT_W, 22).fill(BRAND.light);
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(BRAND.grey)
        .text("AREA", MARGIN + 12, y + 7, { width: CONTENT_W - 140, lineBreak: false });
      doc.text("MOISTURE", MARGIN + CONTENT_W - 110, y + 7, { width: 100, lineBreak: false });
      y += 26;
      for (const r of readingVisit.readings) {
        const dry = r.percent <= 16;
        doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal)
          .text(safe(r.location), MARGIN + 12, y, { width: CONTENT_W - 140, lineBreak: false });
        doc.font("Helvetica-Bold").fillColor(dry ? "#15803D" : "#B91C1C")
          .text(`${r.percent}%${dry ? "  dry" : ""}`, MARGIN + CONTENT_W - 110, y, { width: 100, lineBreak: false });
        y = doc.y + 4;
      }
      y += 12;
    }

    // ── The statement ───────────────────────────────────────────────
    doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(
      safe(
        `The affected areas at the property were dried with air movement and dehumidification and verified with moisture readings on each visit. Readings of 16% moisture content or below are within the normal dry range for carpet, underlay and structural timbers. ${collected
          ? "Drying was confirmed complete and all drying equipment was removed from the property on " + fmtDate(last.visitedAt) + "."
          : "Drying equipment remains on site and will be removed once the readings hold in the dry range."}`,
      ),
      MARGIN, y, { width: CONTENT_W, lineGap: 2 },
    );
    y = doc.y + 10;
    doc.font("Helvetica").fontSize(9).fillColor(BRAND.grey).text(
      safe(`This certificate covers the structural drying only. The full job record — findings, work performed, visit log and charges — is in the flood report ${ref}.`),
      MARGIN, y, { width: CONTENT_W, lineGap: 2 },
    );
    y = doc.y + 26;

    // ── Sign-offs ───────────────────────────────────────────────────
    if (y > PAGE_H - 200) { doc.addPage(); y = MARGIN; }
    doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Sign-off", MARGIN, y, { width: CONTENT_W });
    y = doc.y + 10;
    const colW = (CONTENT_W - 40) / 2;
    const sigTop = y + 4;
    // Left: the business. No personal names — the company signs.
    doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.grey)
      .text(`For ${BUSINESS.legalName}`, MARGIN, sigTop, { width: colW });
    doc.moveTo(MARGIN, sigTop + 64).lineTo(MARGIN + colW, sigTop + 64).lineWidth(1).strokeColor(BRAND.charcoal).stroke();
    doc.font("Helvetica").fontSize(9).fillColor(BRAND.grey)
      .text("Technician signature  ·  Date", MARGIN, sigTop + 70, { width: colW });
    // Right: the occupant — the on-site signature rides in if they signed.
    const rightX = MARGIN + colW + 40;
    doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.grey)
      .text("Occupant / agent", rightX, sigTop, { width: colW });
    const sig = signatureBuffer(signedVisit?.signatureDataUrl);
    if (sig) {
      try { doc.image(sig, rightX, sigTop + 14, { fit: [colW, 46], align: "left" }); } catch { /* a bad PNG shouldn't kill the certificate */ }
    }
    doc.moveTo(rightX, sigTop + 64).lineTo(rightX + colW, sigTop + 64).lineWidth(1).strokeColor(BRAND.charcoal).stroke();
    doc.font("Helvetica").fontSize(9).fillColor(BRAND.grey)
      .text(
        safe(signedVisit?.signedBy.trim()
          ? `${signedVisit.signedBy.trim()} — signed on site ${new Date(`${signedVisit.visitedAt}T12:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}`
          : "Occupant / agent signature  ·  Date"),
        rightX, sigTop + 70, { width: colW },
      );

    doc.end();
  });
}
