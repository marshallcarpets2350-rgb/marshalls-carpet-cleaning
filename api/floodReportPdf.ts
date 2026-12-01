/**
 * Builds the flood & water damage job report PDF: what happened, what was
 * done, moisture/drying status, and the itemised charges at our published
 * flood rates. Written for the customer's insurer — registered business
 * name and ABN on the header, no marketing furniture.
 *
 * pdfkit is loaded at runtime from node_modules rather than bundled (see
 * receiptPdf.ts for why).
 */
import type PDFDocumentT from "pdfkit";
import { BUSINESS, money as moneyFmt, type FloodPrices } from "@contracts/rates";
import { FLOOD_PROTOCOL_STAGES, protocolItemsFor, WATER_CATEGORIES, type FloodProtocolState } from "@contracts/floodProtocol";
import { bookingReference, type FloodRequest, type LeadRow } from "./messages";
import { BRAND, brandLogo } from "./brand";
import type { FloodVisit } from "./floodVisits";

/** A photo page cell: caption overrides the plain "Photo N" so visit shots
 *  read "30 Nov · thermal" in the report. */
export interface ReportPhoto {
  fileName: string;
  dataUrl: string;
  caption?: string;
}

let PDFDocument: typeof PDFDocumentT | null = null;

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 56;
const CONTENT_W = PAGE_W - MARGIN * 2;
const RIGHT = PAGE_W - MARGIN;

async function loadPdfKit(): Promise<typeof PDFDocumentT> {
  if (!PDFDocument) {
    const dynamicImport = new Function("s", "return import(s)") as (s: string) => Promise<{ default: typeof PDFDocumentT }>;
    PDFDocument = (await dynamicImport("pdfkit")).default;
  }
  return PDFDocument;
}

/** The report blob stored inside the lead's quoteJson.floodReport. */
export interface FloodReportData {
  attendedAt: string; // yyyy-mm-dd
  technicians: number;
  standardHours: number;
  afterHoursHours: number;
  saturdayHours?: number; // weekend bands added 12 Nov 2026
  sundayHours?: number;
  travelKm?: number; // distance from Armidale, insurer-itemised
  travelHours?: number; // technician time on the road
  adminCharged?: boolean; // administration & coordination fee
  reportCharged?: boolean; // written insurer report fee
  privateCustomerDiscount?: boolean; // private customer — admin + report fees bill at 50% (added 30 Nov 2026, Benji)
  fans: number;
  fanDays: number;
  dehumidifiers?: number; // dehumidifiers left on site (added 29 Nov 2026 late)
  dehumidifierDays?: number; // days they stayed
  inspectionCharged: boolean;
  extractionCallout?: boolean; // flat first-attendance extraction, 2 techs × 2h (added 29 Nov 2026)
  returnCleanM2?: number; // after-flood recovery clean, m² (added 15 Nov 2026)
  returnCleanDate?: string; // yyyy-mm-dd the crew went back for the recovery clean (added 17 Nov 2026)
  antimicroAreas?: number; // anti-microbial areas treated on the return visit
  probableCause?: string; // our assessed likely source of the water (added 1 Dec 2026, Benji — insurers always ask it)
  affectedAreas?: { name: string; detail: string }[]; // rooms/cabinets hit by the water (added 29 Nov 2026, Benji)
  contentsDamage?: { item: string; detail: string }[]; // contents the water damaged — bed legs, furniture etc (added 29 Nov 2026, Benji)
  summary: string; // what we found on arrival
  workDone: string; // extraction, drying, treatment
  readings: string; // moisture readings / drying status
  insurerNotes: string; // optional, for the assessor
  ccEmails?: string; // extra report recipients — agent, assessor (comma separated, added 29 Nov 2026 late)
  rates: FloodPrices; // prices in force when the report was saved
  savedAt: string;
  emailedAt?: string;
}

function fmtDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

/** pdfkit's built-in Helvetica is WinAnsi-only — arrows and emoji would
 *  render as garbage, so map or strip them before they hit the page. */
function safe(text: string): string {
  return text.replace(/→/g, "->").replace(/[←↑↓]/g, "-").replace(/[^\x20-\x7E\u0080-\u00FF\u2018\u2019\u201C\u201D\u2013\u2014\u2026]/g, " ");
}

/** The visit signature-pad PNG, decoded for doc.image (null when absent or
 *  malformed — the visit line still prints without it). */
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

export async function floodReportPdfBuffer(
  lead: Pick<LeadRow, "id" | "name" | "address" | "suburb" | "phone" | "email">,
  flood: FloodRequest | null,
  report: FloodReportData,
  lines: { label: string; amount: number }[],
  total: number,
  photos: ReportPhoto[] = [],
  visits: FloodVisit[] = [],
  protocol?: FloodProtocolState | null,
): Promise<Buffer> {
  const PDF = await loadPdfKit();
  const ref = bookingReference({ id: lead.id } as never);
  const where = [lead.address, lead.suburb].filter(Boolean).join(", ");

  return new Promise((resolve, reject) => {
    const doc = new PDF({ size: "A4", margin: MARGIN, info: { Title: `Flood report ${ref} — ${BUSINESS.legalName}` } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    // ── Branded header band ─────────────────────────────────────────
    doc.rect(0, 0, PAGE_W, 108).fill(BRAND.light);
    doc.image(brandLogo(), 44, 18, { height: 72 });
    doc.font("Helvetica-Bold").fontSize(20).fillColor(BRAND.charcoal)
      .text("FLOOD & WATER DAMAGE REPORT", 132, 24, { width: PAGE_W - 132 - 40 });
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
    const section = (title: string, body: string) => {
      if (!body.trim()) return;
      if (y > PAGE_H - 160) { doc.addPage(); y = MARGIN; }
      doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text(title, MARGIN, y, { width: CONTENT_W });
      y = doc.y + 6;
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(safe(body.trim()), MARGIN, y, { width: CONTENT_W, lineGap: 2 });
      y = doc.y + 14;
    };

    // ── Details block ───────────────────────────────────────────────
    row("Report ref.", ref);
    row("Report date", fmtDate(report.savedAt.slice(0, 10)));
    row("Date attended", fmtDate(report.attendedAt));
    if (report.probableCause) row("Probable cause", report.probableCause);
    if (report.returnCleanDate) row("Return-visit clean", fmtDate(report.returnCleanDate));
    row("Customer", lead.name);
    if (where) row("Property", where);
    row("Contact", [lead.phone, lead.email].filter(Boolean).join("  ·  "));
    y += 12;

    // ── Emergency details (from the customer's request) ─────────────
    if (flood) {
      doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Emergency details", MARGIN, y, { width: CONTENT_W });
      y = doc.y + 8;
      row("Cause of water", flood.cause);
      row("Area affected", flood.rooms);
      row("Leak on arrival", flood.activeLeak);
      row("Insurance claim", flood.insurance);
      if (flood.notes) row("Reported notes", flood.notes);
      y += 12;
    }

    // ── Areas affected — the room/cabinet register the drying log
    //    readings are keyed to (29 Nov 2026, Benji).
    const areas = (report.affectedAreas ?? []).filter((a) => a && typeof a.name === "string" && a.name.trim());
    if (areas.length > 0) {
      if (y > PAGE_H - 160) { doc.addPage(); y = MARGIN; }
      doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Areas affected", MARGIN, y, { width: CONTENT_W });
      y = doc.y + 6;
      for (const a of areas) {
        if (y > PAGE_H - 80) { doc.addPage(); y = MARGIN; }
        doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal)
          .text(safe(a.detail.trim() ? `${a.name} — ${a.detail}` : a.name), MARGIN + 12, y, { width: CONTENT_W - 24 });
        y = doc.y + 3;
      }
      y += 8;
    }

    // ── Contents damage — furniture/belongings the water touched
    //    (29 Nov 2026, Benji: "photos of damage on bed stands, bed legs").
    //    Itemised for the assessor's contents claim; photos print at the
    //    end of this report.
    const contents = (report.contentsDamage ?? []).filter((c) => c && typeof c.item === "string" && c.item.trim());
    if (contents.length > 0) {
      if (y > PAGE_H - 160) { doc.addPage(); y = MARGIN; }
      doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Contents damage noted", MARGIN, y, { width: CONTENT_W });
      y = doc.y + 6;
      for (const c of contents) {
        if (y > PAGE_H - 80) { doc.addPage(); y = MARGIN; }
        doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal)
          .text(safe(c.detail.trim() ? `${c.item} — ${c.detail}` : c.item), MARGIN + 12, y, { width: CONTENT_W - 24 });
        y = doc.y + 3;
      }
      y += 8;
    }

    // ── Safety & occupant measures — the on-site protocol ticks, so the
    //    assessor sees duty-of-care was followed (water category, occupant
    //    warnings, containment, cord safety) with the dates they happened.
    if (protocol && (protocol.waterCategory || Object.keys(protocol.ticks).length > 0)) {
      if (y > PAGE_H - 200) { doc.addPage(); y = MARGIN; }
      doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Safety & occupant measures", MARGIN, y, { width: CONTENT_W });
      y = doc.y + 6;
      const cat = WATER_CATEGORIES.find((c) => c.value === protocol.waterCategory);
      if (cat) {
        doc.font("Helvetica-Bold").fontSize(10).fillColor(BRAND.charcoal)
          .text(safe(`Water category on arrival: ${cat.label} (${cat.hint})`), MARGIN + 12, y, { width: CONTENT_W - 24 });
        y = doc.y + 4;
      }
      // CAT 3 (black water): porous materials are generally NOT restorable —
      // put the replacement recommendation in writing for the assessor
      // (29 Nov 2026 late gap audit).
      if (protocol.waterCategory === 3) {
        if (y > PAGE_H - 120) { doc.addPage(); y = MARGIN; }
        doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal)
          .text(safe("Category 3 (black water) contact: porous materials the water reached — carpet, underlay, plasterboard and soft furnishings — are generally not restorable under the IICRC S500 standard. Removal and replacement is recommended for those materials rather than drying; affected areas have been documented in this report."), MARGIN + 12, y, { width: CONTENT_W - 24, lineGap: 2 });
        y = doc.y + 6;
      }
      for (const stage of FLOOD_PROTOCOL_STAGES) {
        const done = protocolItemsFor(stage, protocol.waterCategory).filter((i) => protocol.ticks[i.key]);
        if (done.length === 0) continue;
        for (const i of done) {
          if (y > PAGE_H - 80) { doc.addPage(); y = MARGIN; }
          const when = new Date(protocol.ticks[i.key]).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
          doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal)
            .text(safe(`- ${i.label} (${when})`), MARGIN + 12, y, { width: CONTENT_W - 24 });
          y = doc.y + 3;
        }
      }
      y += 8;
    }

    // ── Narrative sections ──────────────────────────────────────────
    section("What we found", report.summary);
    section("Work performed", report.workDone);
    section("Moisture readings & drying status", report.readings);
    section("Notes for the insurer", report.insurerNotes);

    // ── Drying log — every return visit, day by day (28 Nov 2026,
    //    Benji). The assessor sees the moisture curve fall visit by
    //    visit, with the checks performed each time.
    if (visits.length > 0) {
      if (y > PAGE_H - 260) { doc.addPage(); y = MARGIN; }
      doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Drying log — visit record", MARGIN, y, { width: CONTENT_W });
      y = doc.y + 10;
      const CHECK_LABELS: [keyof FloodVisit["checks"], string][] = [
        ["underlayRemoved", "underlay removed"],
        ["antimicrobialApplied", "anti-microbial applied"],
        ["windowsClosed", "windows/doors shut"],
        ["fansRepositioned", "fans repositioned"],
        ["dehumidifierEmptied", "dehumidifier emptied"],
        ["extractedWater", "water re-extracted (suction)"],
        ["equipmentCollected", "equipment collected"],
        // 1 Dec 2026 (Benji): occupant safety instructions — printed as
        // proof the occupant was told on the day.
        ["roomsOffLimits", "wet rooms off-limits — occupant told"],
        ["noSleeping", "no sleeping in affected rooms — occupant told"],
      ];
      visits.forEach((v, i) => {
        // Each visit is one bordered CARD (30 Nov 2026, Benji: "make it look
        // really professional") — header band, work + conditions, ticked
        // checks, then the moisture readings as a proper table with a
        // DRY/WET status column (≤16% = dry, same as the certificate).
        const workLines = v.workDone?.trim() ? Math.ceil(v.workDone.trim().length / 80) : 0;
        const noteLines = v.notes.trim() ? Math.ceil(v.notes.trim().length / 80) : 0;
        const est =
          40 +
          (workLines ? workLines * 13 + 6 : 0) +
          18 +
          (CHECK_LABELS.some(([k]) => v.checks[k]) ? 18 : 0) +
          (v.readings.length > 0 ? 24 + v.readings.length * 15 + 10 : 0) +
          (noteLines ? noteLines * 13 + 4 : 0) +
          (v.photos.length > 0 ? 16 : 0) +
          (v.signedBy?.trim() || v.signatureDataUrl ? 42 : 0) +
          20;
        if (y + est > PAGE_H - 60) { doc.addPage(); y = MARGIN; }
        const cardTop = y;
        doc.rect(MARGIN, y, CONTENT_W, 24).fill(BRAND.light);
        doc.rect(MARGIN, y, 3, 24).fill(BRAND.blue);
        doc.font("Helvetica-Bold").fontSize(10.5).fillColor(BRAND.charcoal)
          .text(`Visit ${i + 1} — ${fmtDate(v.visitedAt)}`, MARGIN + 12, y + 7, { width: CONTENT_W - 24, lineBreak: false });
        y += 30;
        if (v.workDone && v.workDone.trim()) {
          doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(safe(`Work done: ${v.workDone.trim()}`), MARGIN + 12, y, { width: CONTENT_W - 24, lineGap: 2 });
          y = doc.y + 6;
        }
        const cond: string[] = [];
        if (v.minutesOnSite > 0) cond.push(`${v.minutesOnSite} min on site`);
        if ((v.technicians ?? 1) > 1) cond.push(`${v.technicians} technicians`);
        if (v.travelKm > 0) {
          cond.push(`travel ${v.travelKm} km round trip${v.travelMinutes > 0 ? ` (${Math.round(v.travelMinutes)} min on the road)` : ""}`);
        }
        if (v.tempC !== null) cond.push(`room ${v.tempC}°C`);
        if (v.rhPercent !== null) cond.push(`humidity ${v.rhPercent}% RH`);
        if (v.fansRunning > 0) cond.push(`${v.fansRunning} fan${v.fansRunning > 1 ? "s" : ""} running`);
        if (v.dehumidifiersRunning > 0) cond.push(`${v.dehumidifiersRunning} dehumidifier${v.dehumidifiersRunning > 1 ? "s" : ""} running`);
        if (cond.length > 0) {
          doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.grey).text(safe(cond.join("  ·  ")), MARGIN + 12, y, { width: CONTENT_W - 24 });
          y = doc.y + 6;
        }
        const done = CHECK_LABELS.filter(([k]) => v.checks[k]).map(([, label]) => label);
        if (done.length > 0) {
          doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.charcoal).text(safe(`Checks: ${done.join(", ")}`), MARGIN + 12, y, { width: CONTENT_W - 24 });
          y = doc.y + 6;
        }
        if (v.readings.length > 0) {
          const colArea = MARGIN + 12;
          const colRead = RIGHT - 168;
          const colStatus = RIGHT - 96;
          const ty = y;
          doc.font("Helvetica-Bold").fontSize(8.5).fillColor(BRAND.blue)
            .text("MOISTURE READINGS", colArea, ty, { lineBreak: false })
            .font("Helvetica-Bold").fillColor(BRAND.grey)
            .text("READING", colRead, ty, { width: 66, align: "right", lineBreak: false })
            .text("STATUS", colStatus, ty, { width: 72, align: "right", lineBreak: false });
          y = ty + 14;
          doc.moveTo(colArea, y - 3).lineTo(RIGHT - 12, y - 3).lineWidth(0.75).stroke(BRAND.blue);
          v.readings.forEach((r, ri) => {
            const ry = y;
            const dry = r.percent <= 16;
            if (ri % 2 === 0) doc.rect(colArea - 4, ry - 2, RIGHT - 8 - (colArea - 4), 14).fill("#F2F7FC");
            doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.charcoal)
              .text(safe(r.location), colArea, ry, { width: colRead - colArea - 10, lineBreak: false })
              .text(`${r.percent}%`, colRead, ry, { width: 66, align: "right", lineBreak: false })
              .font("Helvetica-Bold").fillColor(dry ? "#15803D" : "#B45309")
              .text(dry ? "DRY" : "WET", colStatus, ry, { width: 72, align: "right", lineBreak: false });
            y = ry + 14;
          });
          y += 4;
        }
        if (v.notes.trim()) {
          doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(safe(v.notes.trim()), MARGIN + 12, y, { width: CONTENT_W - 24, lineGap: 2 });
          y = doc.y + 4;
        }
        if (v.photos.length > 0) {
          doc.font("Helvetica").fontSize(9).fillColor(BRAND.grey)
            .text(`${v.photos.length} photo${v.photos.length > 1 ? "s" : ""} from this visit — see photo pages at the end.`, MARGIN + 12, y, { width: CONTENT_W - 24 });
          y = doc.y + 4;
        }
        // Occupant sign-off on the day — the signature-pad PNG prints next
        // to the name so the assessor sees the tenant agreed (29 Nov 2026
        // late gap audit).
        if (v.signedBy?.trim() || v.signatureDataUrl) {
          const sig = signatureBuffer(v.signatureDataUrl);
          if (sig) {
            try { doc.image(sig, MARGIN + 12, y, { fit: [110, 30], align: "left" }); } catch { /* bad PNG — name line still prints */ }
            doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.charcoal)
              .text(safe(`Signed on site: ${v.signedBy.trim() || "occupant"}`), MARGIN + 130, y + 10, { width: CONTENT_W - 142 });
            y += 38;
          } else {
            doc.font("Helvetica").fontSize(9.5).fillColor(BRAND.charcoal)
              .text(safe(`Signed on site: ${v.signedBy.trim()}`), MARGIN + 12, y, { width: CONTENT_W - 24 });
            y = doc.y + 4;
          }
        }
        // Card border wraps the whole visit (drawn last, over the band).
        doc.roundedRect(MARGIN, cardTop, CONTENT_W, y - cardTop + 6, 6).lineWidth(1).stroke("#C9D4DE");
        y += 16;
      });
    }


    // ── Attendance & equipment summary ──────────────────────────────
    if (y > PAGE_H - 200) { doc.addPage(); y = MARGIN; }
    doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Attendance & equipment", MARGIN, y, { width: CONTENT_W });
    y = doc.y + 8;
    row("Technicians on site", String(report.technicians));
    row("Standard hours", `${report.standardHours}h`);
    if (report.afterHoursHours > 0) row("After-hours (Mon–Fri 7 PM – 7 AM)", `${report.afterHoursHours}h`);
    if ((report.saturdayHours ?? 0) > 0) row("Saturday hours", `${report.saturdayHours}h`);
    if ((report.sundayHours ?? 0) > 0) row("Sunday hours", `${report.sundayHours}h`);
    if ((report.travelKm ?? 0) > 0) {
      row("Travel", `${report.travelKm} km from Armidale${(report.travelHours ?? 0) > 0 ? ` · ${report.travelHours}h on the road` : ""}`);
    }
    if (report.fans > 0) row("Drying fans", `${report.fans} fan${report.fans > 1 ? "s" : ""} × ${report.fanDays} day${report.fanDays > 1 ? "s" : ""}`);
    // 1 Dec 2026 (Benji, magicplan checklist): naming the exact instruments
    // lifts the report's credibility with assessors — gear we own only.
    row("Equipment used", "Protimeter moisture survey meter  ·  thermal imaging camera  ·  digital temperature/humidity meter  ·  water extraction equipment  ·  Thorair LGR dehumidifier  ·  high-velocity air movers");
    y += 12;

    // ── Charges ─────────────────────────────────────────────────────
    if (y > PAGE_H - 220) { doc.addPage(); y = MARGIN; }
    doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Charges", MARGIN, y, { width: CONTENT_W });
    y = doc.y + 10;
    for (const l of lines) {
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(safe(l.label), MARGIN, y, { width: 360 });
      const labelBottom = doc.y;
      doc.font("Helvetica").fontSize(10).fillColor(BRAND.charcoal).text(moneyFmt(l.amount), RIGHT - 103, y, { width: 103, align: "right" });
      y = Math.max(labelBottom, doc.y) + 6;
    }
    y += 6;
    doc.rect(MARGIN, y, CONTENT_W, 30).fill(BRAND.light);
    doc.rect(MARGIN, y, 3, 30).fill(BRAND.blue);
    doc.font("Helvetica-Bold").fontSize(12).fillColor(BRAND.charcoal).text("Total", MARGIN + 14, y + 9, { width: 300, lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(12).fillColor(BRAND.blue).text(moneyFmt(total), RIGHT - 117, y + 9, { width: 103, align: "right" });
    y += 48;

    doc.font("Helvetica").fontSize(9).fillColor(BRAND.grey)
      .text("Charged at our published flood restoration rates. No GST has been charged — not registered for GST.", MARGIN, y, { width: CONTENT_W });
    y = doc.y + 8;
    doc.font("Helvetica").fontSize(9).fillColor(BRAND.grey)
      .text("Questions about this report: " + `${BUSINESS.phone}  ·  ${BUSINESS.email}`, MARGIN, y, { width: CONTENT_W });

    // ── Job photos (16 Nov 2026, Ben) — the visual evidence an assessor
    //    signs off on: two per row, numbered, own page(s) at the end.
    if (photos.length > 0) {
      doc.addPage();
      let py = MARGIN;
      doc.font("Helvetica-Bold").fontSize(11).fillColor(BRAND.blue).text("Job photos", MARGIN, py, { width: CONTENT_W });
      py = doc.y + 10;
      const CELL_W = (CONTENT_W - 14) / 2;
      const IMG_H = 168;
      const ROW_H = IMG_H + 26;
      for (let i = 0; i < photos.length; i++) {
        if (i > 0 && i % 2 === 0) {
          py += ROW_H;
          if (py + ROW_H > PAGE_H - MARGIN) { doc.addPage(); py = MARGIN; }
        }
        const px = MARGIN + (i % 2) * (CELL_W + 14);
        const m = /^data:(image\/(?:jpeg|jpg|png));base64,(.+)$/s.exec(photos[i].dataUrl);
        if (m) {
          try {
            doc.image(Buffer.from(m[2].replace(/\s/g, ""), "base64"), px, py, { fit: [CELL_W, IMG_H], align: "center" });
          } catch { /* a corrupt photo shouldn't kill the report */ }
        }
        doc.font("Helvetica").fontSize(8.5).fillColor(BRAND.grey)
          .text(safe(photos[i].caption ?? `Photo ${i + 1}`), px, py + IMG_H + 4, { width: CELL_W, align: "center" });
      }
    }

    doc.end();
  });
}
