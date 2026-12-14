import { z } from "zod";
import { createRouter } from "./middleware";
import { adminProcedure, verifyAdminPassword, setAdminPassword } from "./adminAuth";
import { publicQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { subscribers, leads, campaigns, discountCodes, availabilityBlocks, inboxMessages } from "@db/schema";
import { eq, ne, and, desc, count, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { TIME_SLOTS, SLOT_START_MINUTES, HOME_BASE, driveMinutesFor, driveBetween, serviceSummary, serviceParts, serviceKinds, conditionLine, floodPrices, floodReportCharges, computeQuote, travelFeeForTown, estimateJobMinutes, slotsNeededFor, type QuoteInput, type ServiceKind } from "@contracts/rates";
import { bookableDates, slotAllowedNow, canStart } from "@contracts/calendar";
import { quoteInputSchema, calendarLoad } from "./publicRouter";
import { getSetting, getSettings, setSetting, RATE_OVERRIDES_KEY, loadRates } from "./queries/settings";
import { getStripe } from "./payments";
import { sendReceiptFor } from "./receipts";
import { sendInvoiceFor, cardPayLink } from "./invoices";
import { invoicePdfBuffer } from "./invoicePdf";
import { sendJobCompleteFor } from "./jobComplete";
import {
  loadSmtpConfig,
  isSmtpConfigured,
  sendMail,
  campaignBodyWithFooter,
} from "./mailer";
import {
  parseBooking,
  bookingReference,
  confirmationEmail,
  confirmationEmailHtml,
  confirmationSms,
  rugPickedUpEmail,
  rugPickedUpEmailHtml,
  rugPickedUpSms,
  floodReportEmail,
  floodPlanEmail,
  floodDayOneEmail,
  floodDayOneEmailHtml,
  floodProgressEmail,
  floodProgressEmailHtml,
  dryingCertificateEmail,
  floodJobDoneEmail,
  floodJobDoneEmailHtml,
  winbackEmail,
  winbackEmailHtml,
  winbackSms,
  deliver,
} from "./messages";
import { TRPCError } from "@trpc/server";
import { getPriceWatchReport, runPriceWatch, loadBfybModel } from "./priceWatch";
import {
  saveWorkOrderDoc,
  getWorkOrderDoc as getWorkOrderDocById,
  removeWorkOrderDoc as removeWorkOrderDocDb,
} from "./workOrders";
import { addFloodPhoto, getFloodPhotos, removeFloodPhoto } from "./floodPhotos";
import { addFloodVisit, floodVisitTravel, getFloodVisits, removeFloodVisit, updateFloodVisit, type FloodVisit } from "./floodVisits";
import { getFloodProtocol, saveFloodProtocol } from "./floodProtocol";
import { floodReportPdfBuffer, type FloodReportData } from "./floodReportPdf";
import { dryingCertificatePdfBuffer } from "./dryingCertificatePdf";
import { brandedEmailHtml, EMAIL_CID } from "./emailTemplate";
import { brandLogo } from "./brand";

const SMTP_KEYS = ["smtp_host", "smtp_port", "smtp_user", "smtp_pass", "smtp_from"];

const money0 = z.number().min(0).max(100000);

/** Shape of the owner's editable rate card — mirrors RateOverrides in
 *  contracts/rates.ts. Every field optional; missing = built-in default. */
const rateOverridesSchema = z.object({
  minimumCharge: money0.optional(),
  carpetTiers: z
    .array(z.object({ upTo: money0.nullable(), perM2: money0 }))
    .max(8)
    .optional(),
  carpetMultiplier: z
    .object({ light: money0.optional(), medium: money0.optional(), heavy: money0.optional() })
    .optional(),
  loungePerSeat: z
    .object({ light: money0.optional(), medium: money0.optional(), heavy: money0.optional() })
    .optional(),
  reclinerPerSeat: money0.optional(),
  mattressBase: z
    .object({
      single: money0.optional(),
      double: money0.optional(),
      queen: money0.optional(),
      king: money0.optional(),
    })
    .optional(),
  stainCauseFee: z
    .object({
      "pet-urine": money0.optional(),
      "food-drink": money0.optional(),
      "mud-traffic": money0.optional(),
      "not-sure": money0.optional(),
    })
    .optional(),
  petTreatmentFirstRoom: money0.optional(),
  petTreatmentExtraRoom: money0.optional(),
  petTreatmentHeavyFirstRoom: money0.optional(),
  petTreatmentHeavyExtraRoom: money0.optional(),
  protectionPerRoom: money0.optional(),
  rugPrices: z
    .object({
      xs: money0.optional(),
      s: money0.optional(),
      m: money0.optional(),
      l: money0.optional(),
      xl: money0.optional(),
    })
    .optional(),
  rugBulkPercentOff: z.number().min(0).max(100).optional(),
  travelFreeRadiusKm: money0.optional(),
  travelPerKmEachWay: money0.optional(),
  travelFlatByTown: z.record(z.string(), money0).optional(),
  rugPerKm: money0.optional(),
  volumeEvery: money0.optional(),
  volumeOff: money0.optional(),
  maintenanceTwoOff: z.number().min(0).max(1).optional(),
});

/** booking_json metadata for admin-made quotes/invoices (and phoned-in agency
 *  flood jobs): work-order number, invoice addressee, agency contact — NO
 *  dates, so the calendar and the automated-message crons ignore the row. */
function bookingMetaJson(input: { workOrderNumber?: string; invoiceTo?: string; contactName?: string }): string | null {
  const meta: Record<string, string> = {};
  if (input.workOrderNumber?.trim()) meta.workOrderNumber = input.workOrderNumber.trim();
  if (input.invoiceTo?.trim()) meta.invoiceTo = input.invoiceTo.trim();
  if (input.contactName?.trim()) meta.contactName = input.contactName.trim();
  return Object.keys(meta).length ? JSON.stringify(meta) : null;
}

/** 1 Dec 2026 (Benji: "repeat visit travel should be auto added to the
 *  total"): logging or deleting a visit re-prices the job straight from the
 *  saved report — travel km + road time + on-site hours land in the total
 *  the moment the visit saves, no report re-save needed. Skipped while an
 *  invoice is out (the 29 Nov safety net freezes invoiced money). Returns
 *  the new total, or null when nothing was re-priced. */
async function repriceFloodFromVisits(leadId: number): Promise<number | null> {
  const db = getDb();
  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead || lead.invoiceSentAt) return null;
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(lead.quoteJson); } catch { return null; }
  const report = parsed.floodReport as FloodReportData | undefined;
  if (!report) return null;
  const visits = (await getFloodVisits(leadId)).map(floodVisitTravel);
  const { lines, total } = floodReportCharges(report, report.rates ?? floodPrices(await loadBfybModel()), visits);
  parsed.breakdown = { lines, travelFee: 0, total };
  await db.update(leads).set({ quoteJson: JSON.stringify(parsed), total }).where(eq(leads.id, leadId));
  return total;
}

/** Build + send + stamp the day-1 "what to expect" update (1 Dec 2026,
 *  Benji). Shared by the sidebar button (sendFloodDayOne) and the auto-send
 *  trigger (maybeAutoFloodDayOne) — callers do their own guards first.
 *  Returns the "to" list. Invoiced jobs show the frozen figure. */
async function sendFloodDayOneCore(
  lead: typeof leads.$inferSelect,
  report: FloodReportData,
  visits: FloodVisit[],
): Promise<string> {
  const db = getDb();
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
  const first = visits[0];
  const latest = visits[visits.length - 1];
  const protocol = await getFloodProtocol(lead.id);
  // Same money rule as the report send: invoiced jobs show the frozen
  // figure, otherwise the live recompute (visits bill as they're logged).
  const recomputed = floodReportCharges(report, report.rates, visits.map(floodVisitTravel));
  const invoiced = lead.invoiceSentAt != null;
  const stored = parsed.breakdown as { total?: number } | undefined;
  const total = invoiced && typeof stored?.total === "number" ? stored.total : recomputed.total;

  const dayOneChecks: string[] = [];
  if (first.checks.extractedWater) dayOneChecks.push("Standing water extracted");
  if (first.checks.underlayRemoved) dayOneChecks.push("Wet underlay lifted and removed");
  if (first.checks.antimicrobialApplied) dayOneChecks.push("Antimicrobial treatment applied");

  // Expected-final-cost projection (1 Dec 2026, Benji: "build what u think
  // is best"): the current figure plus the monitoring visits the planned
  // gear days still imply (a readings trip about every second day, each at
  // least the visit minimum), and the rough per-day cost if drying runs
  // long. Invoiced jobs skip it — the frozen figure IS the expectation.
  // The "?? FLOOD-rate" fallbacks cover reports saved before a rate existed.
  const rates = report.rates ?? floodPrices(await loadBfybModel());
  const visitFee = rates.visitMinimum ?? 150;
  const gearFans = latest.fansRunning || report.fans;
  const gearDehums = latest.dehumidifiersRunning || (report.dehumidifiers ?? 0);
  const perExtraDay = gearFans * (rates.fanPerDay ?? 45) + gearDehums * (rates.dehumidifierPerDay ?? 95);
  const plannedDays = Math.max(report.fanDays ?? 0, report.dehumidifierDays ?? 0);
  const remainingVisits = Math.max(0, Math.max(1, Math.ceil(plannedDays / 2)) - visits.length);
  const expected =
    !invoiced && perExtraDay > 0
      ? {
          total: Math.round(total + remainingVisits * visitFee),
          perExtraDay: Math.round(perExtraDay),
          visitFee,
        }
      : null;

  const info = {
    attendedAt: first.visitedAt,
    areas: (report.affectedAreas ?? []).map((a) => a.name),
    waterCategory: protocol.waterCategory,
    workDone: first.workDone || "Initial inspection, moisture readings and drying setup.",
    dayOneChecks,
    fans: gearFans,
    dehumidifiers: gearDehums,
    roomsOffLimits: first.checks.roomsOffLimits,
    noSleeping: first.checks.noSleeping,
    runningTotal: total,
    invoiced,
    expected,
  };
  const smtp = await loadSmtpConfig();
  if (!isSmtpConfigured(smtp))
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Gmail settings aren't saved yet" });
  const em = floodDayOneEmail(lead as never, info);
  const ccList = (report.ccEmails ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e.includes("@") && e.toLowerCase() !== lead.email!.toLowerCase());
  const to = [lead.email!, ...ccList].join(", ");
  await sendMail(smtp, to, em.subject, em.text, [
    { filename: "logo.png", content: brandLogo(), contentType: "image/png", cid: EMAIL_CID.logo },
  ], floodDayOneEmailHtml(lead as never, info));
  parsed.floodDayOneSentAt = new Date().toISOString();
  await db.update(leads).set({ quoteJson: JSON.stringify(parsed) }).where(eq(leads.id, lead.id));
  return to;
}

/** Build + send + stamp the mid-job drying update (1 Dec 2026, Benji: "as
 *  automated as possible … emailed when certain inputs are entered … mid
 *  job visit"). Fires from the visit save for return visits 2+; the final
 *  gear-collected visit never comes here (the job-done package goes
 *  instead). Returns the "to" list. */
async function sendFloodProgressCore(
  lead: typeof leads.$inferSelect,
  report: FloodReportData,
  visits: FloodVisit[],
): Promise<string> {
  const db = getDb();
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
  const latest = visits[visits.length - 1];
  // Same money rule as the day-1 send: invoiced jobs show the frozen
  // figure, otherwise the live recompute (visits bill as they're logged).
  const recomputed = floodReportCharges(report, report.rates, visits.map(floodVisitTravel));
  const invoiced = lead.invoiceSentAt != null;
  const stored = parsed.breakdown as { total?: number } | undefined;
  const total = invoiced && typeof stored?.total === "number" ? stored.total : recomputed.total;

  const visitChecks: string[] = [];
  if (latest.checks.extractedWater) visitChecks.push("More standing water extracted with the suction machine");
  if (latest.checks.underlayRemoved) visitChecks.push("Wet underlay lifted and removed");
  if (latest.checks.antimicrobialApplied) visitChecks.push("Antimicrobial treatment applied");
  if (latest.checks.fansRepositioned) visitChecks.push("Fans moved onto the wettest spots");
  if (latest.checks.dehumidifierEmptied) visitChecks.push("Dehumidifier emptied and drain checked");

  // Reading trend — each of today's spots against the most recent earlier
  // figure for the same spot (null when it's new today).
  const earlier = visits.slice(0, -1);
  const prevReading = (loc: string): number | null => {
    for (let i = earlier.length - 1; i >= 0; i--) {
      const hit = earlier[i].readings.find((r) => r.location.trim().toLowerCase() === loc.trim().toLowerCase());
      if (hit) return hit.percent;
    }
    return null;
  };

  // Same expected-final-cost projection as the day-1 update, refreshed to
  // today's figure and the gear the visit says is still running.
  const rates = report.rates ?? floodPrices(await loadBfybModel());
  const visitFee = rates.visitMinimum ?? 150;
  const perExtraDay = latest.fansRunning * (rates.fanPerDay ?? 45) + latest.dehumidifiersRunning * (rates.dehumidifierPerDay ?? 95);
  const plannedDays = Math.max(report.fanDays ?? 0, report.dehumidifierDays ?? 0);
  const remainingVisits = Math.max(0, Math.max(1, Math.ceil(plannedDays / 2)) - visits.length);
  const expected =
    !invoiced && perExtraDay > 0
      ? {
          total: Math.round(total + remainingVisits * visitFee),
          perExtraDay: Math.round(perExtraDay),
          visitFee,
        }
      : null;

  const info = {
    visitNumber: visits.length,
    visitedAt: latest.visitedAt,
    workDone: latest.workDone || "Moisture readings and gear checks.",
    visitChecks,
    readings: latest.readings.map((r) => ({ location: r.location, prev: prevReading(r.location), now: r.percent })),
    tempC: latest.tempC,
    rhPercent: latest.rhPercent,
    fans: latest.fansRunning,
    dehumidifiers: latest.dehumidifiersRunning,
    roomsOffLimits: latest.checks.roomsOffLimits,
    noSleeping: latest.checks.noSleeping,
    runningTotal: total,
    invoiced,
    expected,
    notes: latest.notes ?? "",
  };
  const smtp = await loadSmtpConfig();
  if (!isSmtpConfigured(smtp))
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Gmail settings aren't saved yet" });
  const em = floodProgressEmail(lead as never, info);
  const ccList = (report.ccEmails ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e.includes("@") && e.toLowerCase() !== lead.email!.toLowerCase());
  const to = [lead.email!, ...ccList].join(", ");
  await sendMail(smtp, to, em.subject, em.text, [
    { filename: "logo.png", content: brandLogo(), contentType: "image/png", cid: EMAIL_CID.logo },
  ], floodProgressEmailHtml(lead as never, info));
  // Stamp per visit id — an edit/re-save of the same visit never re-sends.
  parsed.floodProgressSentFor = latest.id;
  parsed.floodProgressSentAt = new Date().toISOString();
  await db.update(leads).set({ quoteJson: JSON.stringify(parsed) }).where(eq(leads.id, lead.id));
  return to;
}

/** Auto-send the day-1 update the moment the day-one inputs are complete
 *  (1 Dec 2026, Benji: "auto sends when completed day 1 inputs") — i.e. the
 *  FIRST visit logged with the report already saved, or the report saved
 *  with one visit already logged. Silent no-op when anything's missing,
 *  already sent, or we're past the first-visit window (later visits never
 *  auto-send — the sidebar banner nags instead). Failures never break the
 *  visit/report save that triggered it. */
async function maybeAutoFloodDayOne(leadId: number): Promise<void> {
  try {
    const db = getDb();
    const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
    if (!lead || !lead.email) return;
    let parsed: Record<string, unknown> = {};
    try { parsed = JSON.parse(lead.quoteJson); } catch { return; }
    if (parsed.floodDayOneSentAt) return;
    const report = parsed.floodReport as FloodReportData | undefined;
    if (!report) return;
    const visits = await getFloodVisits(leadId);
    if (visits.length !== 1) return; // first-visit window only
    if (visits[0].checks.equipmentCollected) return; // dried same day — the job-done package covers it
    const smtp = await loadSmtpConfig();
    if (!isSmtpConfigured(smtp)) return;
    await sendFloodDayOneCore(lead, report, visits);
  } catch {
    /* a failed auto-send must never break the save that triggered it */
  }
}

/** Auto-send the mid-job drying update the moment a return visit is saved
 *  (1 Dec 2026, Benji: "as automated as possible … emailed when certain
 *  inputs are entered"). Visit 1 belongs to the day-1 update; the final
 *  gear-collected visit belongs to the job-done package — both skip this.
 *  Stamped per visit id so an edit/re-save never re-sends, and the popup's
 *  "email the drying update" tick (sendUpdate) can keep a visit quiet.
 *  Failures never break the visit save that triggered it. */
async function maybeAutoFloodProgress(leadId: number, sendUpdate: boolean): Promise<void> {
  try {
    if (!sendUpdate) return; // unticked in the visit popup — keep it quiet
    const db = getDb();
    const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
    if (!lead || !lead.email) return;
    let parsed: Record<string, unknown> = {};
    try { parsed = JSON.parse(lead.quoteJson); } catch { return; }
    const report = parsed.floodReport as FloodReportData | undefined;
    if (!report) return;
    const visits = await getFloodVisits(leadId);
    if (visits.length < 2) return; // visit 1 = the day-1 update
    const latest = visits[visits.length - 1];
    if (latest.checks.equipmentCollected) return; // final visit = the job-done package
    if (parsed.floodProgressSentFor === latest.id) return; // already told them about this visit
    const smtp = await loadSmtpConfig();
    if (!isSmtpConfigured(smtp)) return;
    await sendFloodProgressCore(lead, report, visits);
  } catch {
    /* a failed auto-send must never break the save that triggered it */
  }
}

// Saved real estates (Invoice tab). Seeds are names only — public info; Ben
// fills the contact/phone/email on the first job and they stick from then on.
interface AgencyEntry { id: string; name: string; contact: string; phone: string; email: string; }
const AGENCIES_KEY = "agencies";
const AGENCY_SEED: AgencyEntry[] = [
  { id: "town-country", name: "Town & Country Real Estate — Armidale", contact: "", phone: "", email: "" },
  { id: "mcgrath", name: "McGrath — Armidale", contact: "", phone: "", email: "" },
  { id: "ray-white", name: "Ray White — Armidale", contact: "", phone: "", email: "" },
  { id: "lj-hooker", name: "LJ Hooker — Armidale", contact: "", phone: "", email: "" },
  { id: "professionals", name: "The Professionals — Armidale", contact: "", phone: "", email: "" },
];

async function loadAgencies(): Promise<AgencyEntry[]> {
  const raw = await getSetting(AGENCIES_KEY);
  if (!raw) {
    await setSetting(AGENCIES_KEY, JSON.stringify(AGENCY_SEED));
    return AGENCY_SEED;
  }
  try {
    const list = JSON.parse(raw) as AgencyEntry[];
    return Array.isArray(list) ? list : AGENCY_SEED;
  } catch {
    return AGENCY_SEED;
  }
}

/** Upsert by name (case-insensitive) — a fresh invoice from a known agency
 *  refreshes their saved details; a new agency joins the list. */
async function upsertAgency(name: string, contact: string, phone: string, email: string): Promise<void> {
  const clean = name.trim();
  if (!clean) return;
  const list = await loadAgencies();
  const i = list.findIndex((a) => a.name.trim().toLowerCase() === clean.toLowerCase());
  const entry: AgencyEntry = { id: i >= 0 ? list[i].id : `a-${Date.now()}`, name: clean, contact, phone, email };
  if (i >= 0) list[i] = entry;
  else list.push(entry);
  await setSetting(AGENCIES_KEY, JSON.stringify(list));
}

export const adminRouter = createRouter({
  // Saved real estates for the Invoice tab (17 Nov 2026, Ben): pick the
  // agency once, their contact details autofill; every agency invoice
  // upserts the entry so the next job from them is one click.
  listAgencies: adminProcedure.query(async () => await loadAgencies()),
  login: publicQuery
    .input(z.object({ password: z.string().min(1).max(200) }))
    .mutation(async ({ input }) => {
      const token = await verifyAdminPassword(input.password);
      if (!token) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Wrong password" });
      }
      return { token };
    }),

  stats: adminProcedure.query(async () => {
    const db = getDb();
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [activeSubs] = await db
      .select({ n: count() })
      .from(subscribers)
      .where(eq(subscribers.status, "active"));
    const [totalSubs] = await db.select({ n: count() }).from(subscribers);
    // 1 Dec 2026 (Benji: "21 quote leads? that was 60 yesterday"): the old
    // "New quote leads" tile counted EVERY lead in status "new" — upcoming
    // booked jobs and mid-run rug jobs included — so it read like a pile of
    // fresh quotes. Split it: genuine new enquiries (nothing booked yet) vs
    // booked jobs still to come.
    // Note: web enquiries that skip the date step keep a booking_json with
    // preferredDate:null — they count as new enquiries, not booked jobs
    // (JSON_TYPE guards the JSON-null vs SQL-null trap).
    const [newEnquiries] = await db
      .select({ n: count() })
      .from(leads)
      .where(
        and(
          eq(leads.status, "new"),
          sql`(${leads.bookingJson} IS NULL OR JSON_TYPE(JSON_EXTRACT(${leads.bookingJson}, '$.preferredDate')) != 'STRING')`,
        ),
      );
    const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
    const [bookedUpcoming] = await db
      .select({ n: count() })
      .from(leads)
      .where(
        and(
          isNotNull(leads.bookingJson),
          ne(leads.status, "completed"),
          sql`JSON_TYPE(JSON_EXTRACT(${leads.bookingJson}, '$.preferredDate')) = 'STRING'`,
          sql`JSON_UNQUOTE(JSON_EXTRACT(${leads.bookingJson}, '$.preferredDate')) >= ${todayIso}`,
        ),
      );
    const [monthLeads] = await db
      .select({ n: count() })
      .from(leads)
      .where(gte(leads.createdAt, monthStart));
    const [campaignCount] = await db.select({ n: count() }).from(campaigns);

    const smtp = await loadSmtpConfig();

    return {
      activeSubscribers: activeSubs.n,
      totalSubscribers: totalSubs.n,
      newEnquiries: newEnquiries.n,
      bookedUpcoming: bookedUpcoming.n,
      leadsThisMonth: monthLeads.n,
      campaignsSent: campaignCount.n,
      smtpConfigured: isSmtpConfigured(smtp),
    };
  }),

  // 1 Dec 2026 (Benji: "an internal tracker that tracks which months are our
  // best for leads bookings etc"): per-calendar-month business numbers so the
  // busy and quiet seasons are visible at a glance. Bucketed in JS on Sydney
  // time — the row count is small and UTC bucketing would mislabel jobs that
  // land within ~11 hours of a month boundary.
  monthlyStats: adminProcedure.query(async () => {
    const db = getDb();
    const rows = await db
      .select({
        id: leads.id,
        createdAt: leads.createdAt,
        finishedAt: leads.finishedAt,
        paidOfflineAt: leads.paidOfflineAt,
        receiptSentAt: leads.receiptSentAt,
        total: leads.total,
        bookingJson: leads.bookingJson,
      })
      .from(leads);

    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Australia/Sydney",
      year: "numeric",
      month: "2-digit",
    });
    const mkey = (d: Date | null | undefined): string | null => (d ? fmt.format(d) : null);

    type Bucket = {
      key: string;
      leadsIn: number;
      jobsDone: number;
      rugsDone: number;
      banked: number;
      paidJobs: number;
    };
    const buckets = new Map<string, Bucket>();
    const bucket = (key: string): Bucket => {
      let b = buckets.get(key);
      if (!b) {
        b = { key, leadsIn: 0, jobsDone: 0, rugsDone: 0, banked: 0, paidJobs: 0 };
        buckets.set(key, b);
      }
      return b;
    };

    let earliest: string | null = null;
    for (const r of rows) {
      const ck = mkey(r.createdAt);
      if (ck) {
        bucket(ck).leadsIn += 1;
        if (!earliest || ck < earliest) earliest = ck;
      }
      const fk = mkey(r.finishedAt);
      if (fk) {
        const b = bucket(fk);
        b.jobsDone += 1;
        try {
          const bj = JSON.parse(r.bookingJson ?? "{}");
          if (bj?.rugPickup === true) b.rugsDone += 1;
        } catch { /* ignore */ }
      }
      // Money in the bank: offline mark date wins, else the receipt send date
      // (online card payments stamp it at verifyPayment).
      const pk = mkey(r.paidOfflineAt ?? r.receiptSentAt);
      if (pk) {
        const b = bucket(pk);
        b.banked += r.total;
        b.paidJobs += 1;
      }
    }

    // Fill every month from the first lead to now so quiet months show as 0.
    const nowKey = fmt.format(new Date());
    const months: Bucket[] = [];
    if (earliest) {
      let [y, m] = earliest.split("-").map(Number);
      const [ny, nm] = nowKey.split("-").map(Number);
      while (y < ny || (y === ny && m <= nm)) {
        const key = `${y}-${String(m).padStart(2, "0")}`;
        months.push(bucket(key));
        m += 1;
        if (m > 12) { m = 1; y += 1; }
      }
    }

    const label = (key: string): string => {
      const [y, m] = key.split("-").map(Number);
      return new Date(y, m - 1, 1).toLocaleDateString("en-AU", { month: "short", year: "numeric" });
    };

    return {
      nowKey,
      months: months.map((b) => ({ ...b, banked: Math.round(b.banked), label: label(b.key) })).reverse(),
    };
  }),

  // --- BFYB price watch ---
  priceWatch: adminProcedure.query(async () => {
    return getPriceWatchReport();
  }),

  priceWatchRun: adminProcedure.mutation(async () => {
    return runPriceWatch();
  }),

  listLeads: adminProcedure.query(async () => {
    return getDb().select().from(leads).orderBy(desc(leads.createdAt)).limit(500);
  }),

  // ── AI inbox (14 Dec 2026) — drafted replies wait here for the owner's
  //  tap; nothing sends itself. ─────────────────────────────────────────
  inboxList: adminProcedure.query(async () => {
    const rows = await getDb().select().from(inboxMessages).orderBy(desc(inboxMessages.receivedAt)).limit(100);
    const gmailReady = Boolean((await getSetting("gmail_refresh_token"))?.trim());
    const aiReady = Boolean((await getSetting("ai_api_key"))?.trim());
    return { rows, gmailReady, aiReady };
  }),

  inboxPollNow: adminProcedure.mutation(async () => {
    const { pollGmail } = await import("./inbox");
    return pollGmail();
  }),

  inboxUpdateDraft: adminProcedure
    .input(z.object({ id: z.number(), draft: z.string().max(20000) }))
    .mutation(async ({ input }) => {
      await getDb().update(inboxMessages).set({ draft: input.draft }).where(eq(inboxMessages.id, input.id));
      return { ok: true as const };
    }),

  inboxApprove: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const { sendApproved } = await import("./inbox");
      return sendApproved(input.id);
    }),

  inboxFile: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await getDb().update(inboxMessages).set({ status: "filed" }).where(eq(inboxMessages.id, input.id));
      return { ok: true as const };
    }),

  // Paste any raw email in to see the classifier + draft without Gmail
  // connected — handy for testing and for emails that arrive elsewhere.
  inboxTest: adminProcedure
    .input(z.object({ fromEmail: z.string().trim().email(), fromName: z.string().trim().max(255).optional().or(z.literal("")), subject: z.string().trim().max(500), body: z.string().trim().max(8000) }))
    .mutation(async ({ input }) => {
      const { classifyAndDraft } = await import("./inbox");
      const result = await classifyAndDraft({
        fromName: input.fromName || "",
        fromEmail: input.fromEmail.toLowerCase(),
        subject: input.subject,
        bodyText: input.body,
      });
      return result;
    }),

  updateLeadStatus: adminProcedure
    .input(
      z.object({
        id: z.number(),
        status: z.enum(["new", "contacted", "booked", "completed"]),
      }),
    )
    .mutation(async ({ input }) => {
      await getDb()
        .update(leads)
        .set({ status: input.status })
        .where(eq(leads.id, input.id));
      // Marking a job done fires the customer's receipt (once per job) — but
      // only when it's actually paid. Unpaid jobs get the invoice instead,
      // either from the 5pm batch or the board's "Send invoice" button.
      let receipt = null;
      if (input.status === "completed") {
        const [row] = await getDb().select().from(leads).where(eq(leads.id, input.id)).limit(1);
        if (row && (row.paidOnline || row.paidOfflineAt)) receipt = await sendReceiptFor(input.id);
      }
      return { ok: true as const, receipt };
    }),

  // PayID / bank / cash landed — tick it off on the board (or untick on a mistake).
  // Ticking paid fires the receipt (once per job); unticking leaves any sent
  // receipt alone — the customer already has it, no take-backs by email.
  markLeadPaid: adminProcedure
    .input(z.object({ id: z.number(), paid: z.boolean() }))
    .mutation(async ({ input }) => {
      await getDb()
        .update(leads)
        .set({ paidOfflineAt: input.paid ? new Date() : null })
        .where(eq(leads.id, input.id));
      const receipt = input.paid ? await sendReceiptFor(input.id) : null;
      return { ok: true as const, receipt };
    }),

  // Agency jobs (owner call 12 Nov 2026): the booking contact is the real
  // estate, but the invoice/receipt is made out to the tenant or owner and
  // just passes through the agency for payment. Stored as invoiceTo on the
  // booking JSON — blank clears it back to the booking name. Works on leads
  // with no booking JSON too (quote-only jobs being booked by phone).
  setInvoiceTo: adminProcedure
    .input(z.object({ id: z.number(), invoiceTo: z.string().max(160) }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      let b: Record<string, unknown> = {};
      try {
        if (row.bookingJson) b = JSON.parse(row.bookingJson) as Record<string, unknown>;
      } catch { /* fall through — start fresh */ }
      const to = input.invoiceTo.trim();
      if (to) b.invoiceTo = to;
      else delete b.invoiceTo;
      await db.update(leads).set({ bookingJson: JSON.stringify(b) }).where(eq(leads.id, input.id));
      return { ok: true as const, invoiceTo: to || null };
    }),

  // Swap or clear the email on a job (30 Nov 2026, Benji) — for when the
  // invoice needs to go to someone else (the agency's accounts dept, a
  // property manager, the actual tenant). Blank clears it; anything that
  // emails the customer is gated on a saved email anyway.
  setLeadEmail: adminProcedure
    .input(z.object({ id: z.number(), email: z.string().trim().toLowerCase().max(320).email().or(z.literal("")) }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      await db.update(leads).set({ email: input.email }).where(eq(leads.id, input.id));
      return { ok: true as const, email: input.email || null };
    }),

  // Agency work orders (owner call 12 Nov 2026): the PropertyTree-style
  // work-order number prints on the invoice/receipt so the agency accounts
  // team can match the payment; the document itself (photo or PDF) is stored
  // under a settings key and fetched on demand — see api/workOrders.ts.
  setWorkOrderNumber: adminProcedure
    .input(z.object({ id: z.number(), number: z.string().max(80) }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      let b: Record<string, unknown> = {};
      try {
        if (row.bookingJson) b = JSON.parse(row.bookingJson) as Record<string, unknown>;
      } catch { /* fall through — start fresh */ }
      const num = input.number.trim();
      if (num) b.workOrderNumber = num;
      else delete b.workOrderNumber;
      await db.update(leads).set({ bookingJson: JSON.stringify(b) }).where(eq(leads.id, input.id));
      return { ok: true as const, workOrderNumber: num || null };
    }),

  uploadWorkOrderDoc: adminProcedure
    .input(z.object({ id: z.number(), fileName: z.string().max(140), dataUrl: z.string().max(7_500_000) }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      let fileName: string;
      try {
        fileName = await saveWorkOrderDoc(input.id, input.fileName, input.dataUrl);
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e instanceof Error ? e.message : "Couldn't store that file" });
      }
      let b: Record<string, unknown> = {};
      try {
        if (row.bookingJson) b = JSON.parse(row.bookingJson) as Record<string, unknown>;
      } catch { /* fall through — start fresh */ }
      b.workOrderDoc = fileName;
      await db.update(leads).set({ bookingJson: JSON.stringify(b) }).where(eq(leads.id, input.id));
      return { ok: true as const, fileName };
    }),

  removeWorkOrderDoc: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      await removeWorkOrderDocDb(input.id);
      let b: Record<string, unknown> = {};
      try {
        if (row.bookingJson) b = JSON.parse(row.bookingJson) as Record<string, unknown>;
      } catch { /* fall through — start fresh */ }
      delete b.workOrderDoc;
      await db.update(leads).set({ bookingJson: JSON.stringify(b) }).where(eq(leads.id, input.id));
      return { ok: true as const };
    }),

  getWorkOrderDoc: adminProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      return await getWorkOrderDocById(input.id);
    }),

  // Manual invoice for a completed-but-unpaid job (the 5pm batch also sends
  // these automatically — this is the mid-day "send it now" button).
  // force=true resends an already-sent invoice with a fresh card link —
  // used from the "Awaiting payment" board when chasing money.
  sendInvoice: adminProcedure
    .input(z.object({ id: z.number(), force: z.boolean().optional() }))
    .mutation(async ({ input }) => {
      const invoice = await sendInvoiceFor(input.id, input.force ?? false);
      return { ok: true as const, invoice };
    }),

  // Convert a quote-only job into a real booking (17 Nov 2026, Ben: quotes
  // should flow quote → booked in → job done → invoiced → paid). Picks a
  // date + slot, validates it against the live calendar exactly like the
  // public form does, keeps any booking meta (work order / invoiceTo), and
  // sends the customer their booking confirmation unless unticked.
  convertQuoteToBooking: adminProcedure
    .input(
      z.object({
        id: z.number(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        slot: z.number().int().min(0).max(TIME_SLOTS.length - 1),
        sendConfirmation: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Quote not found" });
      if (row.finishedAt)
        throw new TRPCError({ code: "BAD_REQUEST", message: "That job's already finished or invoiced" });
      let quote: { quoteOnly?: boolean; input?: QuoteInput; notes?: string; payment?: "pay-now" | "payid" | "bank-transfer" | "cash" | null } = {};
      try { quote = JSON.parse(row.quoteJson); } catch { /* fall through */ }
      if (!quote.quoteOnly || !quote.input)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Only a quote-only job can be booked in" });
      let meta: Record<string, unknown> = {};
      try { if (row.bookingJson) meta = JSON.parse(row.bookingJson); } catch { /* fall through */ }
      if (meta.preferredDate)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Already booked in" });
      const town = row.suburb || "";
      const jobMinutes = estimateJobMinutes(quote.input);
      const span = slotsNeededFor(jobMinutes);
      const load = await calendarLoad();
      if (
        !bookableDates().includes(input.date) ||
        !slotAllowedNow(input.date, input.slot) ||
        !canStart(input.date, input.slot, span, town, load.blocked, load.spans)
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "That time doesn't fit around the other jobs — pick another slot",
        });
      }
      const booking = {
        ...meta,
        purpose: meta.purpose ?? null,
        propertyType: meta.propertyType ?? null,
        condition: meta.condition ?? {},
        recommended: meta.recommended ?? null,
        access: meta.access ?? { method: null, agency: "", spot: "", code: "", name: "", mobile: "", parking: null },
        // 1 Dec 2026: the payment method picked when the quote was built
        // rides into the booking (was always null before).
        payment: meta.payment ?? quote.payment ?? null,
        preferredDate: input.date,
        preferredSlot: input.slot,
        confirmBy: "either",
        notes: meta.notes ?? quote.notes ?? "",
        town,
        jobMinutes,
        rugPickup: false,
        secondVisit: null,
      };
      await db
        .update(leads)
        .set({ bookingJson: JSON.stringify(booking), status: "booked" })
        .where(eq(leads.id, row.id));
      // Confirmation email/SMS unless unticked — same path as the board's
      // "Send confirmation" button. A mail hiccup must never lose the
      // booking — it's already saved.
      let confirmation: { emailSent?: boolean; smsSent?: boolean; detail?: string } = {};
      if (input.sendConfirmation !== false) {
        try {
          const [fresh] = await db.select().from(leads).where(eq(leads.id, row.id)).limit(1);
          const lead = fresh as never as Parameters<typeof confirmationEmail>[0];
          const sent = await deliver(lead, confirmationEmail(lead), confirmationSms(lead), {
            attachTerms: true,
            html: confirmationEmailHtml(lead),
          });
          const channel = [sent.emailSent && "email", sent.smsSent && "SMS"].filter(Boolean).join(" + ");
          await db
            .update(leads)
            .set({
              confirmationSentAt: sent.emailSent || sent.smsSent ? new Date() : row.confirmationSentAt,
              confirmationDetail: channel
                ? `Sent by ${channel}${sent.detail ? ` — ${sent.detail}` : ""}`
                : sent.detail || "Not sent",
            })
            .where(eq(leads.id, row.id));
          confirmation = sent;
        } catch (err) {
          console.error("Convert-quote confirmation failed:", err);
          confirmation = { detail: String(err).slice(0, 120) };
        }
      }
      const reference = `MCC-${String(row.id).padStart(4, "0")}`;
      return { ok: true as const, reference, date: input.date, slot: input.slot, confirmation };
    }),

  // Move an existing booking to a new day/slot (19 Nov 2026, Benji: "should
  // have a button I click to reschedule someone"). Same calendar validation
  // as convertQuoteToBooking, except the lead's own current span is excluded
  // so it can't block its own move. Everything else in booking_json (payment,
  // notes, work order, stored jobMinutes) carries over untouched; the
  // customer gets a fresh confirmation with the new time unless unticked.
  rescheduleLead: adminProcedure
    .input(
      z.object({
        id: z.number(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        slot: z.number().int().min(0).max(TIME_SLOTS.length - 1),
        sendConfirmation: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Booking not found" });
      if (row.finishedAt)
        throw new TRPCError({ code: "BAD_REQUEST", message: "That job's already finished or invoiced" });
      let meta: Record<string, unknown> = {};
      try { if (row.bookingJson) meta = JSON.parse(row.bookingJson); } catch { /* fall through */ }
      // A booking with no preferredDate has been pulled off the run sheet
      // (customer postponed, date TBA) — reschedule books it back in.
      if (!row.bookingJson || meta.quoteOnly)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Only a booked-in job can be rescheduled" });
      if (meta.rugPickup)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Rug pickups stay on the Friday run — book the job for the next available Friday instead" });
      const town = (meta.town as string) || row.suburb || "";
      const jobMinutes = (meta.jobMinutes as number) ?? 60; // existing bookings keep their stored minutes
      const span = slotsNeededFor(jobMinutes);
      const load = await calendarLoad(input.id);
      if (
        !bookableDates().includes(input.date) ||
        !slotAllowedNow(input.date, input.slot) ||
        !canStart(input.date, input.slot, span, town, load.blocked, load.spans)
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "That time doesn't fit around the other jobs — pick another slot",
        });
      }
      const booking = { ...meta, preferredDate: input.date, preferredSlot: input.slot };
      await db
        .update(leads)
        .set({ bookingJson: JSON.stringify(booking) })
        .where(eq(leads.id, row.id));
      // Fresh confirmation with the new date unless unticked — a mail hiccup
      // must never lose the move; it's already saved.
      let confirmation: { emailSent?: boolean; smsSent?: boolean; detail?: string } = {};
      if (input.sendConfirmation !== false) {
        try {
          const [fresh] = await db.select().from(leads).where(eq(leads.id, row.id)).limit(1);
          const lead = fresh as never as Parameters<typeof confirmationEmail>[0];
          const sent = await deliver(lead, confirmationEmail(lead), confirmationSms(lead), {
            attachTerms: true,
            html: confirmationEmailHtml(lead),
          });
          const channel = [sent.emailSent && "email", sent.smsSent && "SMS"].filter(Boolean).join(" + ");
          await db
            .update(leads)
            .set({
              confirmationSentAt: sent.emailSent || sent.smsSent ? new Date() : row.confirmationSentAt,
              confirmationDetail: channel
                ? `Reschedule sent by ${channel}${sent.detail ? ` — ${sent.detail}` : ""}`
                : sent.detail || "Not sent",
            })
            .where(eq(leads.id, row.id));
          confirmation = sent;
        } catch (err) {
          console.error("Reschedule confirmation failed:", err);
          confirmation = { detail: String(err).slice(0, 120) };
        }
      }
      const reference = `MCC-${String(row.id).padStart(4, "0")}`;
      return { ok: true as const, reference, date: input.date, slot: input.slot, confirmation };
    }),

  // Manual freshen-up email to a past customer, sent from the Clients tab.
  // Season-aware copy (pre-Christmas version November → 18 Dec). Stamps
  // nudgeSentAt so the automatic 6-month sweep won't email them again
  // straight after, and refuses a re-send within 90 days.
  sendWinback: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Client not found" });
      if (!row.email && !row.phone) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "No email or phone on file for this client." });
      }
      if (row.nudgeSentAt && Date.now() - +new Date(row.nudgeSentAt) < 90 * 86400000) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "They got a freshen-up email less than 90 days ago — give it a bit longer.",
        });
      }
      const lead = row as never as Parameters<typeof winbackEmail>[0];
      const r = await deliver(lead, winbackEmail(lead), winbackSms(lead), { html: winbackEmailHtml(lead) });
      if (r.emailSent || r.smsSent) {
        await db.update(leads).set({ nudgeSentAt: new Date() }).where(eq(leads.id, input.id));
      }
      return { ok: true as const, sent: r };
    }),

  // Rug jobs tick off in two stages — Friday's "picked up" (this one) and
  // the Monday return (finishLead). Stamping the pickup also tells the
  // customer their rugs are in the wash and when they're back.
  markRugPickedUp: adminProcedure
    .input(z.object({ id: z.number(), pickedUp: z.boolean() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      const b = parseBooking(row as never);
      if (!b?.rugPickup) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "That's not a rug pickup job — only rug runs get a pickup tick.",
        });
      }
      await db
        .update(leads)
        .set({ pickedUpAt: input.pickedUp ? new Date() : null })
        .where(eq(leads.id, input.id));
      let sent: { emailSent: boolean; smsSent: boolean; detail: string } | null = null;
      if (input.pickedUp) {
        const lead = row as never as Parameters<typeof rugPickedUpEmail>[0];
        sent = await deliver(lead, rugPickedUpEmail(lead), rugPickedUpSms(lead), { html: rugPickedUpEmailHtml(lead) });
      }
      return { ok: true as const, sent };
    }),

  // Tick-off: the job's done, the money side is sorted (paid, or at least
  // invoiced), and it moves off the Jobs board into Finished jobs.
  finishLead: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      const b = parseBooking(row as never);
      // Rug runs: the pickup tick (stage 1) has to happen first — the final
      // tick means "rugs returned", which can't be before they're collected.
      if (b?.rugPickup && !row.pickedUpAt) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Not ready — tick the rugs as picked up first (the Friday run). The final tick is for the Monday return.",
        });
      }
      const paid = row.paidOnline || row.paidOfflineAt;
      if (!paid && !row.invoiceSentAt) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Not ready to tick off — the customer hasn't paid and no invoice has gone out. Send the invoice or mark it paid first.",
        });
      }
      await db
        .update(leads)
        .set({ finishedAt: new Date(), status: "completed" })
        .where(eq(leads.id, input.id));
      // Rug jobs: the 5pm cron skips them (their done moment is the return,
      // not the pickup), so the final tick sends the single job-complete
      // email — receipt (paid) or invoice (unpaid) + review ask in one.
      let thankYou: string | null = null;
      if (b?.rugPickup && !row.followUpSentAt) {
        const res = await sendJobCompleteFor(input.id);
        await db.update(leads).set({ followUpSentAt: new Date() }).where(eq(leads.id, input.id));
        thankYou = res.emailSent
          ? res.paid
            ? "job-complete + receipt emailed"
            : "job-complete + invoice emailed"
          : res.smsSent
            ? "job-complete texted"
            : `job-complete not sent${res.detail ? ` — ${res.detail}` : ""}`;
      }
      return { ok: true as const, thankYou };
    }),

  // A flood job phoned in — Ben takes the details over the phone and starts
  // the job card himself, so it lands in Flood reports ready for the report.
  createFloodLead: adminProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(255),
        phone: z.string().trim().min(6).max(40),
        email: z.string().trim().toLowerCase().email().max(320).optional().or(z.literal("")),
        address: z.string().trim().min(3).max(500),
        suburb: z.string().trim().max(255).optional(),
        cause: z.string().trim().max(100).optional(),
        rooms: z.string().trim().max(100).optional(),
        activeLeak: z.string().trim().max(30).optional(),
        insurance: z.string().trim().max(30).optional(),
        notes: z.string().trim().max(2000).optional(),
        // Agency flow (17 Nov 2026) — same fields as saveQuote/saveInvoice.
        workOrderNumber: z.string().trim().max(80).optional().or(z.literal("")),
        invoiceTo: z.string().trim().max(255).optional().or(z.literal("")),
        contactName: z.string().trim().max(255).optional().or(z.literal("")),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const model = await loadBfybModel();
      const inspectionPrice = floodPrices(model).inspection;
      const result = await db.insert(leads).values({
        name: input.name,
        email: input.email || "",
        phone: input.phone,
        address: input.address,
        suburb: input.suburb ?? null,
        distanceKm: null,
        travelFee: 0,
        total: inspectionPrice,
        quoteJson: JSON.stringify({
          input: null,
          breakdown: {
            lines: [
              {
                label: "Flood & water damage — emergency inspection & assessment",
                amount: inspectionPrice,
              },
            ],
            travelFee: 0,
            total: inspectionPrice,
          },
          flood: {
            name: input.name,
            phone: input.phone,
            email: input.email || undefined,
            address: input.address,
            suburb: input.suburb ?? "",
            cause: input.cause || "Phoned in",
            rooms: input.rooms || "Not sure",
            activeLeak: input.activeLeak || "Not sure",
            insurance: input.insurance || "Not sure",
            notes: input.notes || undefined,
          },
        }),
        bookingJson: bookingMetaJson(input),
        status: "new",
      });
      const id = Number((result[0] as { insertId?: number }).insertId ?? 0);
      return { ok: true as const, id, reference: `MCC-${String(id).padStart(4, "0")}` };
    }),

  // ── Quote-only leads ──────────────────────────────────────────────
  // Ben prices a job for someone (over the phone, on site, wherever) and
  // saves it WITHOUT a booking date. No calendar slot is blocked, no
  // automated emails fire — it's just a saved price, ready to convert to a
  // booking when the customer says yes.
  saveQuote: adminProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(255),
        phone: z.string().trim().max(40).optional().or(z.literal("")),
        email: z.string().trim().toLowerCase().email().max(320).optional().or(z.literal("")),
        address: z.string().trim().max(500).optional().or(z.literal("")),
        suburb: z.string().trim().max(255).optional().or(z.literal("")),
        town: z.string().trim().max(100).optional().or(z.literal("")),
        notes: z.string().trim().max(2000).optional().or(z.literal("")),
        // Agency work-order number (17 Nov 2026, Ben) — typed straight into
        // the admin wizard; rides in booking_json (same shape setWorkOrderNumber
        // writes) so it prints on the invoice/receipt automatically. No dates,
        // so the calendar and the crons ignore it.
        workOrderNumber: z.string().trim().max(80).optional().or(z.literal("")),
        // Agency flow (17 Nov 2026, Ben: "who's this for — customer or real
        // estate"): invoiceTo = who the paperwork is addressed to (e.g. the
        // tenants); contactName = the person Ben deals with at the agency.
        invoiceTo: z.string().trim().max(255).optional().or(z.literal("")),
        contactName: z.string().trim().max(255).optional().or(z.literal("")),
        // Invoice tab: upsert the agency into the saved list for next time.
        saveAgency: z.boolean().optional(),
        quote: quoteInputSchema,
        sendEmail: z.boolean().optional(),
        // 1 Dec 2026 (Benji): how the customer will pay — picked in the
        // admin builder, stored on the quote, carried into booking_json
        // when the quote converts to a booking.
        payment: z.enum(["pay-now", "payid", "bank-transfer", "cash"]).nullable().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const rates = await loadRates();
      const town = input.town || input.suburb || "";
      const quote: QuoteInput = {
        ...input.quote,
        travelFee: travelFeeForTown(town || null, 0, rates),
        discountPercent: 0,
      };
      const breakdown = computeQuote(quote, rates, await loadBfybModel());
      const result = await db.insert(leads).values({
        name: input.name,
        email: input.email || "",
        phone: input.phone || "",
        address: input.address || null,
        suburb: input.suburb || town || null,
        distanceKm: null,
        travelFee: breakdown.travelFee,
        total: breakdown.total,
        quoteJson: JSON.stringify({
          input: quote,
          breakdown,
          quoteOnly: true,
          payment: input.payment ?? null,
          notes: input.notes || undefined,
        }),
        bookingJson: bookingMetaJson(input),
        status: "new",
      });
      const id = Number((result[0] as { insertId?: number }).insertId ?? 0);
      const reference = `MCC-${String(id).padStart(4, "0")}`;

      // Optional: email the quote to the customer straight away. A hiccup
      // here must never lose the saved quote — it's already in the system.
      let emailed = false;
      if (input.sendEmail && input.email) {
        try {
          const { quoteEmailForCustomer } = await import("./messages");
          const { quoteEmailHtmlForCustomer } = await import("./emailTemplate");
          const smtp = await loadSmtpConfig();
          if (isSmtpConfigured(smtp)) {
            const discounts: { label: string; amount: number }[] = [];
            if (breakdown.volumeDiscount > 0) discounts.push({ label: "Volume discount", amount: breakdown.volumeDiscount });
            if (breakdown.maintenanceDiscount > 0) discounts.push({ label: "Maintenance plan", amount: breakdown.maintenanceDiscount });
            if (breakdown.codeDiscount > 0) discounts.push({ label: "Discount code", amount: breakdown.codeDiscount });
            if ((breakdown.seasonalDiscount ?? 0) > 0)
              discounts.push({ label: breakdown.seasonalPromo?.label ?? "Seasonal offer", amount: breakdown.seasonalDiscount ?? 0 });
            if (breakdown.rugDiscount > 0) discounts.push({ label: "3+ rugs discount", amount: breakdown.rugDiscount });
            if (breakdown.undercutDiscount > 0) discounts.push({ label: "Local price-beat guarantee", amount: breakdown.undercutDiscount });
            const quoteMail = {
              name: input.name,
              reference,
              lines: breakdown.lines,
              discounts,
              total: breakdown.total,
              travelFee: breakdown.travelFee,
              town,
              address: input.address || null,
              suburb: input.suburb || town || null,
              issuedAt: new Date(),
            };
            const msg = quoteEmailForCustomer(quoteMail);
            await sendMail(smtp, input.email, msg.subject, msg.text, undefined, quoteEmailHtmlForCustomer(quoteMail));
            emailed = true;
          }
        } catch (err) {
          console.error("Quote email failed:", err);
        }
      }
      return { ok: true as const, id, reference, total: breakdown.total, emailed };
    }),

  // Work-order invoicing (16 Nov 2026, Ben): real-estate jobs where the
  // work's already done — price it in the wizard, hit invoice, and the job
  // lands straight on Awaiting payment (finished_at set, no calendar block,
  // no automated customer messages) with the invoice emailed.
  saveInvoice: adminProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(255),
        phone: z.string().trim().max(40).optional().or(z.literal("")),
        email: z.string().trim().toLowerCase().email().max(320).optional().or(z.literal("")),
        address: z.string().trim().max(500).optional().or(z.literal("")),
        suburb: z.string().trim().max(255).optional().or(z.literal("")),
        town: z.string().trim().max(100).optional().or(z.literal("")),
        notes: z.string().trim().max(2000).optional().or(z.literal("")),
        // Agency work-order number (17 Nov 2026, Ben) — typed straight into
        // the admin wizard; rides in booking_json (same shape setWorkOrderNumber
        // writes) so it prints on the invoice/receipt automatically. No dates,
        // so the calendar and the crons ignore it.
        workOrderNumber: z.string().trim().max(80).optional().or(z.literal("")),
        // Agency flow (17 Nov 2026, Ben: "who's this for — customer or real
        // estate"): invoiceTo = who the paperwork is addressed to (e.g. the
        // tenants); contactName = the person Ben deals with at the agency.
        invoiceTo: z.string().trim().max(255).optional().or(z.literal("")),
        contactName: z.string().trim().max(255).optional().or(z.literal("")),
        // Invoice tab: upsert the agency into the saved list for next time.
        saveAgency: z.boolean().optional(),
        quote: quoteInputSchema,
        sendEmail: z.boolean().optional(),
        // 1 Dec 2026 (Benji): how the customer will pay — picked in the
        // admin builder, stored on the quote, carried into booking_json
        // when the quote converts to a booking.
        payment: z.enum(["pay-now", "payid", "bank-transfer", "cash"]).nullable().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const rates = await loadRates();
      const town = input.town || input.suburb || "";
      const quote: QuoteInput = {
        ...input.quote,
        travelFee: travelFeeForTown(town || null, 0, rates),
        discountPercent: 0,
      };
      const breakdown = computeQuote(quote, rates, await loadBfybModel());
      const result = await db.insert(leads).values({
        name: input.name,
        email: input.email || "",
        phone: input.phone || "",
        address: input.address || null,
        suburb: input.suburb || town || null,
        distanceKm: null,
        travelFee: breakdown.travelFee,
        total: breakdown.total,
        quoteJson: JSON.stringify({
          input: quote,
          breakdown,
          quoteOnly: true,
          invoiced: true,
          payment: input.payment ?? null,
          notes: input.notes || undefined,
        }),
        bookingJson: bookingMetaJson(input),
        finishedAt: new Date(),
        status: "new",
      });
      const id = Number((result[0] as { insertId?: number }).insertId ?? 0);
      const reference = `MCC-${String(id).padStart(4, "0")}`;
      // Save/refresh the agency's details so the next invoice from them is
      // one click. A hiccup here must never lose the job — it's already saved.
      if (input.saveAgency) {
        try {
          await upsertAgency(input.name, input.contactName || "", input.phone || "", input.email || "");
        } catch (err) {
          console.error("Agency save failed:", err);
        }
      }
      // Email the invoice (PDF + card link) unless the box was unticked. A
      // mail hiccup must never lose the job — it's already saved.
      let emailed = false;
      let invoiceDetail = "";
      if (input.sendEmail !== false && input.email) {
        try {
          const inv = await sendInvoiceFor(id);
          emailed = inv.sent;
          invoiceDetail = inv.detail;
        } catch (err) {
          console.error("Work-order invoice failed:", err);
          invoiceDetail = String(err).slice(0, 120);
        }
      }
      return { ok: true as const, id, reference, total: breakdown.total, emailed, invoiceDetail };
    }),

  // ── Flood job reports ─────────────────────────────────────────────
  // Ben logs what happened on a flood callout; the report prices itself off
  // the published flood rates (live BFYB model when the watch has one) and
  // produces the insurer-ready PDF.
  floodReportData: adminProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const db = getDb();
      const [lead] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!lead) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      let parsed: { flood?: unknown; floodReport?: FloodReportData; floodDayOneSentAt?: unknown } = {};
      try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
      let booking: { workOrderNumber?: string; workOrderDoc?: string; invoiceTo?: string; contactName?: string } = {};
      try { if (lead.bookingJson) booking = JSON.parse(lead.bookingJson); } catch { /* fall through */ }
      const prices = floodPrices(await loadBfybModel());
      const photoCount = (await getFloodPhotos(lead.id)).length;
      return {
        lead: {
          id: lead.id,
          name: lead.name,
          email: lead.email,
          phone: lead.phone,
          address: lead.address,
          suburb: lead.suburb,
          status: lead.status,
          total: lead.total,
          invoiceSentAt: lead.invoiceSentAt,
          createdAt: lead.createdAt,
          workOrderNumber: booking.workOrderNumber ?? null,
          workOrderDoc: booking.workOrderDoc ?? null,
          // 30 Nov 2026 — agency/insurer job (real estate picked, work
          // order/invoice-to on file) vs private customer. Drives the
          // default for the half-price admin/report fees on the form.
          isAgency: Boolean(booking.workOrderNumber || booking.invoiceTo || booking.contactName),
        },
        flood: parsed.flood ?? null,
        report: parsed.floodReport ?? null,
        // 1 Dec 2026 — the day-1 "what to expect" email stamp (button state).
        dayOneSentAt: typeof parsed.floodDayOneSentAt === "string" ? parsed.floodDayOneSentAt : null,
        photoCount,
        prices,
      };
    }),

  // Work-done photos on a flood job (16 Nov 2026, Ben) — stored against the
  // lead, embedded at the end of the insurer PDF when the report is emailed.
  floodPhotos: adminProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      return await getFloodPhotos(input.id);
    }),

  addFloodPhoto: adminProcedure
    .input(z.object({ id: z.number(), fileName: z.string().max(140), dataUrl: z.string().max(7_500_000) }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      try {
        const count = await addFloodPhoto(input.id, input.fileName, input.dataUrl);
        return { ok: true as const, count };
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e instanceof Error ? e.message : "Couldn't store that photo" });
      }
    }),

  removeFloodPhoto: adminProcedure
    .input(z.object({ id: z.number(), index: z.number().int().min(0) }))
    .mutation(async ({ input }) => {
      try {
        const count = await removeFloodPhoto(input.id, input.index);
        return { ok: true as const, count };
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e instanceof Error ? e.message : "Couldn't remove that photo" });
      }
    }),

  // ── Flood site visits (28 Nov 2026, Benji) ─────────────────────────
  // Every return to a flood job gets logged as its own visit — conditions,
  // checklist, moisture readings per spot, meter/thermal photos. They print
  // as the drying-log section of the insurer report PDF.
  floodVisits: adminProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      return await getFloodVisits(input.id);
    }),

  addFloodVisit: adminProcedure
    .input(
      z.object({
        id: z.number(),
        visitedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        workDone: z.string().trim().max(2000).optional(),
        minutesOnSite: z.number().int().min(0).max(600),
        // This trip's travel (round-trip) — auto-worked from the address in
        // the popup, editable. Bills as its own dated line (29 Nov 2026).
        travelKm: z.number().min(0).max(2000).optional(),
        travelMinutes: z.number().int().min(0).max(1440).optional(),
        technicians: z.number().int().min(1).max(6).optional(),
        tempC: z.number().min(-20).max(60).nullable(),
        rhPercent: z.number().min(0).max(100).nullable(),
        fansRunning: z.number().int().min(0).max(40),
        dehumidifiersRunning: z.number().int().min(0).max(20),
        checks: z.object({
          underlayRemoved: z.boolean(),
          antimicrobialApplied: z.boolean(),
          windowsClosed: z.boolean(),
          fansRepositioned: z.boolean(),
          dehumidifierEmptied: z.boolean(),
          extractedWater: z.boolean(),
          equipmentCollected: z.boolean(),
          roomsOffLimits: z.boolean(),
          noSleeping: z.boolean(),
        }),
        readings: z
          .array(z.object({ location: z.string().trim().min(1).max(120), percent: z.number().min(0).max(100) }))
          .max(24),
        notes: z.string().trim().max(2000),
        // Occupant sign-off on the day — name + the signature-pad PNG
        // (29 Nov 2026 late gap audit).
        signedBy: z.string().trim().max(120).optional(),
        signatureDataUrl: z.string().max(500_000).nullable().optional(),
        photos: z
          .array(
            z.object({
              fileName: z.string().max(140),
              dataUrl: z.string().max(7_500_000),
              kind: z.enum(["meter", "thermal", "general"]),
            }),
          )
          .max(6),
        // "Email the drying update" tick in the popup (1 Dec 2026, Benji) —
        // default on for mid-job visits 2+; false keeps this visit quiet.
        sendUpdate: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      try {
        const { id: _leadId, sendUpdate, ...visit } = input;
        const visits = await addFloodVisit(input.id, {
          ...visit,
          workDone: visit.workDone ?? "",
          travelKm: visit.travelKm ?? 0,
          travelMinutes: visit.travelMinutes ?? 0,
          technicians: visit.technicians ?? 1,
          signedBy: visit.signedBy ?? "",
          signatureDataUrl: visit.signatureDataUrl ?? null,
        });
        // The new visit's travel + time lands in the job total straight
        // away (1 Dec 2026, Benji) — null when no saved report yet or the
        // invoice's already out (frozen).
        const newTotal = await repriceFloodFromVisits(input.id);
        // First visit just logged with the report already saved? The day-1
        // "what to expect" update fires itself (1 Dec 2026, Benji) — silent
        // no-op unless the window's right.
        await maybeAutoFloodDayOne(input.id);
        // Mid-job visit 2+? The drying update (readings trend, today's work,
        // running total) fires itself unless the popup tick said keep quiet
        // (1 Dec 2026, Benji). Final gear-collected visits skip it — the
        // job-done package covers them.
        await maybeAutoFloodProgress(input.id, sendUpdate !== false);
        return { ok: true as const, count: visits.length, total: newTotal };
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e instanceof Error ? e.message : "Couldn't save that visit" });
      }
    }),

  // Edit a logged visit in place (1 Dec 2026, Benji: "we need an edit button
  // for the visits for floods"). Same fields as add plus the visit id; the
  // travel/time edit re-prices the job total just like adding a visit.
  updateFloodVisit: adminProcedure
    .input(
      z.object({
        id: z.number(),
        visitId: z.string().min(1).max(40),
        visitedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        workDone: z.string().trim().max(2000).optional(),
        minutesOnSite: z.number().int().min(0).max(600),
        travelKm: z.number().min(0).max(2000).optional(),
        travelMinutes: z.number().int().min(0).max(1440).optional(),
        technicians: z.number().int().min(1).max(6).optional(),
        tempC: z.number().min(-20).max(60).nullable(),
        rhPercent: z.number().min(0).max(100).nullable(),
        fansRunning: z.number().int().min(0).max(40),
        dehumidifiersRunning: z.number().int().min(0).max(20),
        checks: z.object({
          underlayRemoved: z.boolean(),
          antimicrobialApplied: z.boolean(),
          windowsClosed: z.boolean(),
          fansRepositioned: z.boolean(),
          dehumidifierEmptied: z.boolean(),
          extractedWater: z.boolean(),
          equipmentCollected: z.boolean(),
          roomsOffLimits: z.boolean(),
          noSleeping: z.boolean(),
        }),
        readings: z
          .array(z.object({ location: z.string().trim().min(1).max(120), percent: z.number().min(0).max(100) }))
          .max(24),
        notes: z.string().trim().max(2000),
        signedBy: z.string().trim().max(120).optional(),
        signatureDataUrl: z.string().max(500_000).nullable().optional(),
        photos: z
          .array(
            z.object({
              fileName: z.string().max(140),
              dataUrl: z.string().max(7_500_000),
              kind: z.enum(["meter", "thermal", "general"]),
            }),
          )
          .max(6),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      try {
        const { id: _leadId, visitId, ...visit } = input;
        const visits = await updateFloodVisit(input.id, visitId, {
          ...visit,
          workDone: visit.workDone ?? "",
          travelKm: visit.travelKm ?? 0,
          travelMinutes: visit.travelMinutes ?? 0,
          technicians: visit.technicians ?? 1,
          signedBy: visit.signedBy ?? "",
          signatureDataUrl: visit.signatureDataUrl ?? null,
        });
        const newTotal = await repriceFloodFromVisits(input.id);
        return { ok: true as const, count: visits.length, total: newTotal };
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e instanceof Error ? e.message : "Couldn't save that visit" });
      }
    }),

  removeFloodVisit: adminProcedure
    .input(z.object({ id: z.number(), visitId: z.string().min(1).max(40) }))
    .mutation(async ({ input }) => {
      try {
        const visits = await removeFloodVisit(input.id, input.visitId);
        // Deleting a visit pulls its travel + time back out of the total
        // (1 Dec 2026, Benji) — same auto-reprice as adding one.
        const newTotal = await repriceFloodFromVisits(input.id);
        return { ok: true as const, count: visits.length, total: newTotal };
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e instanceof Error ? e.message : "Couldn't remove that visit" });
      }
    }),

  // ── Gear watch (1 Dec 2026, Benji: "build what u think is best") ─────
  // Flood jobs with drying gear still on site that haven't had a visit
  // logged in the last 24 hours — the amber "readings due" nag at the top
  // of the admin Overview. A job drops off the list when it's finished,
  // invoiced or flood-completed, or the latest visit says the gear's off
  // (fans/dehums at 0, or the equipment-collected tick). Jobs with a saved
  // report but no visit yet use the report's gear counts + save time.
  floodGearWatch: adminProcedure.query(async () => {
    const db = getDb();
    const rows = await db
      .select({ id: leads.id, name: leads.name, address: leads.address, suburb: leads.suburb, quoteJson: leads.quoteJson })
      .from(leads)
      .where(
        and(
          isNull(leads.finishedAt),
          isNull(leads.invoiceSentAt),
          sql`JSON_EXTRACT(${leads.quoteJson}, '$.floodReport') IS NOT NULL`,
          sql`JSON_EXTRACT(${leads.quoteJson}, '$.floodCompletedAt') IS NULL`,
        ),
      )
      .limit(100);
    const out: {
      id: number;
      name: string;
      where: string;
      fans: number;
      dehumidifiers: number;
      lastVisitAt: string | null;
      hoursAgo: number;
    }[] = [];
    const now = Date.now();
    for (const row of rows) {
      let report: FloodReportData | null = null;
      try {
        report = (JSON.parse(row.quoteJson) as { floodReport?: FloodReportData }).floodReport ?? null;
      } catch {
        continue;
      }
      if (!report) continue;
      const visits = await getFloodVisits(row.id);
      const latest = visits[visits.length - 1];
      if (latest?.checks.equipmentCollected) continue; // gear's pulled out
      const fans = latest ? latest.fansRunning : (report.fans ?? 0);
      const dehums = latest ? latest.dehumidifiersRunning : (report.dehumidifiers ?? 0);
      if (fans + dehums <= 0) continue; // latest visit says the gear's off
      const lastAt = latest ? latest.createdAt || `${latest.visitedAt}T12:00:00` : report.savedAt;
      const hoursAgo = Math.floor((now - new Date(lastAt).getTime()) / 3600000);
      if (hoursAgo < 24) continue;
      out.push({
        id: row.id,
        name: row.name,
        where: row.address || row.suburb || "",
        fans,
        dehumidifiers: dehums,
        lastVisitAt: latest ? latest.visitedAt : null,
        hoursAgo,
      });
    }
    // Stalest first — the job that's waited longest for readings leads.
    return out.sort((a, b) => b.hoursAgo - a.hoursAgo);
  }),

  // ── On-site flood protocol (29 Nov 2026, Benji) ──────────────────────
  // The tick-off checklist worked through on the phone at the job: water
  // category + safety/setup/pack-up items. Whole-blob save — ticks come
  // fast on site and the server strips unknown keys.
  floodProtocol: adminProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      return await getFloodProtocol(input.id);
    }),

  saveFloodProtocol: adminProcedure
    .input(
      z.object({
        id: z.number(),
        waterCategory: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable(),
        ticks: z.record(z.string().max(40), z.string().max(40)),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      const state = await saveFloodProtocol(input.id, { waterCategory: input.waterCategory, ticks: input.ticks });
      return { ok: true as const, state };
    }),

  // Flood job done — gear collected, boards dry, invoice out (28 Nov 2026,
  // Benji: "flood jobs when they get finished they get put into a new page
  // called completed floods"). A stamp on the lead's quoteJson moves it
  // between the active list and the Completed floods tab; nothing is
  // deleted, so it can move back if the job reopens.
  setFloodComplete: adminProcedure
    .input(z.object({ id: z.number(), complete: z.boolean() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [lead] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!lead) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
      if (input.complete) parsed.floodCompletedAt = new Date().toISOString();
      else delete parsed.floodCompletedAt;
      await db.update(leads).set({ quoteJson: JSON.stringify(parsed) }).where(eq(leads.id, input.id));
      return { ok: true as const };
    }),

  saveFloodReport: adminProcedure
    .input(
      z.object({
        id: z.number(),
        attendedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        technicians: z.number().int().min(1).max(6),
        standardHours: z.number().min(0).max(200),
        afterHoursHours: z.number().min(0).max(200),
        saturdayHours: z.number().min(0).max(200).optional(),
        sundayHours: z.number().min(0).max(200).optional(),
        travelKm: z.number().min(0).max(2000).optional(),
        travelHours: z.number().min(0).max(100).optional(),
        adminCharged: z.boolean().optional(),
        reportCharged: z.boolean().optional(),
        // 30 Nov 2026 (Benji): private customers pay the admin + report
        // fees at half — insurer/agency jobs pay them in full.
        privateCustomerDiscount: z.boolean().optional(),
        fans: z.number().int().min(0).max(40),
        fanDays: z.number().int().min(0).max(60),
        dehumidifiers: z.number().int().min(0).max(20).optional(),
        dehumidifierDays: z.number().int().min(0).max(60).optional(),
        inspectionCharged: z.boolean(),
        extractionCallout: z.boolean().optional(),
        returnCleanM2: z.number().min(0).max(2000).optional(),
        returnCleanDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
        antimicroAreas: z.number().int().min(0).max(50).optional(),
        // 1 Dec 2026 (Benji, magicplan checklist): our assessed likely
        // source of the water — prints near the top of the insurer report.
        probableCause: z.string().trim().max(160).optional(),
        summary: z.string().trim().max(4000),
        workDone: z.string().trim().max(4000),
        readings: z.string().trim().max(4000),
        insurerNotes: z.string().trim().max(4000),
        // Extra report recipients — agent, assessor (comma separated).
        ccEmails: z.string().trim().max(300).optional(),
        // Owner-confirmed re-price of an already-invoiced job. Without this
        // flag the invoiced total is frozen (29 Nov 2026 safety net).
        repriceInvoiced: z.boolean().optional(),
        // 29 Nov 2026 (Benji): the property address + the affected-room
        // register every visit's readings key off.
        propertyAddress: z.string().trim().max(300).optional(),
        affectedAreas: z
          .array(z.object({ name: z.string().trim().min(1).max(80), detail: z.string().trim().max(160) }))
          .max(30)
          .optional(),
        // 29 Nov 2026 (Benji): contents the water damaged — bed legs,
        // furniture — itemised for the assessor's contents claim.
        contentsDamage: z
          .array(z.object({ item: z.string().trim().min(1).max(80), detail: z.string().trim().max(160) }))
          .max(40)
          .optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [lead] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!lead) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      const prices = floodPrices(await loadBfybModel());
      // Logged visits carry their own travel — fold them into the bill so
      // every drive out shows as its own dated line (29 Nov 2026, Benji).
      const visits = (await getFloodVisits(lead.id)).map(floodVisitTravel);
      const { lines, total } = floodReportCharges(input, prices, visits);
      // Invoiced job? The money is frozen at whatever the invoice says — a
      // re-save must never silently change what the customer owes (29 Nov
      // 2026: a re-save inflated MCC-30002 from the invoiced $360 to $766
      // AFTER the invoice went out). Report content still saves; the bill
      // only moves with the owner's explicit reprice flag.
      const invoiced = lead.invoiceSentAt != null;
      const reprice = input.repriceInvoiced === true;
      if (total <= 0 && (!invoiced || reprice)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing to charge — add hours, fans or the inspection" });
      }
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
      const prev = parsed.floodReport as FloodReportData | undefined;
      const report: FloodReportData = {
        attendedAt: input.attendedAt,
        technicians: input.technicians,
        standardHours: input.standardHours,
        afterHoursHours: input.afterHoursHours,
        saturdayHours: input.saturdayHours ?? 0,
        sundayHours: input.sundayHours ?? 0,
        travelKm: input.travelKm ?? 0,
        travelHours: input.travelHours ?? 0,
        adminCharged: input.adminCharged ?? false,
        reportCharged: input.reportCharged ?? false,
        privateCustomerDiscount: input.privateCustomerDiscount ?? false,
        fans: input.fans,
        fanDays: input.fanDays,
        dehumidifiers: input.dehumidifiers ?? 0,
        dehumidifierDays: input.dehumidifierDays ?? 0,
        inspectionCharged: input.inspectionCharged,
        extractionCallout: input.extractionCallout ?? false,
        returnCleanM2: input.returnCleanM2 ?? 0,
        returnCleanDate: input.returnCleanDate || undefined,
        antimicroAreas: input.antimicroAreas ?? 0,
        probableCause: (input.probableCause ?? "").trim() || undefined,
        affectedAreas: (input.affectedAreas ?? []).filter((a) => a.name.trim().length > 0),
        contentsDamage: (input.contentsDamage ?? []).filter((c) => c.item.trim().length > 0),
        summary: input.summary,
        workDone: input.workDone,
        readings: input.readings,
        insurerNotes: input.insurerNotes,
        ccEmails: (input.ccEmails ?? "").trim() || undefined,
        rates: prices,
        savedAt: new Date().toISOString(),
        emailedAt: prev?.emailedAt,
      };
      parsed.floodReport = report;
      if (!invoiced || reprice) parsed.breakdown = { lines, travelFee: 0, total };
      // The flood-property address lives on the lead row too — keep it in
      // sync when the form edits it (the PDF and invoices read lead.address).
      const newAddress = (input.propertyAddress ?? "").trim();
      await db.update(leads)
        .set({ quoteJson: JSON.stringify(parsed), ...(!invoiced || reprice ? { total } : {}), ...(newAddress && newAddress !== lead.address ? { address: newAddress } : {}) })
        .where(eq(leads.id, input.id));
      // Report saved with one visit already logged (visit logged on-site
      // first, report written after)? The day-1 update fires itself
      // (1 Dec 2026, Benji) — silent no-op outside the first-visit window.
      await maybeAutoFloodDayOne(input.id);
      return { ok: true as const, total, lockedTotal: invoiced && !reprice ? lead.total : null };
    }),

  emailFloodReport: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [lead] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!lead) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
      const report = parsed.floodReport as FloodReportData | undefined;
      if (!report) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Save the report first" });
      if (!lead.email) throw new TRPCError({ code: "BAD_REQUEST", message: "No customer email on this job" });
      const smtp = await loadSmtpConfig();
      if (!isSmtpConfigured(smtp)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Gmail settings aren't saved yet" });
      }
      const photos = await getFloodPhotos(lead.id);
      const visits = await getFloodVisits(lead.id);
      // Recompute the bill at send time with the report's own saved rates —
      // a visit logged after the last save still bills its travel, so the
      // emailed PDF always matches the visit log (29 Nov 2026, Benji).
      const recomputed = floodReportCharges(report, report.rates, visits.map(floodVisitTravel));
      // Invoiced job? The PDF's charges must match the invoice the customer
      // is holding — use the frozen breakdown, never today's recompute.
      const invoiced = lead.invoiceSentAt != null;
      const stored = parsed.breakdown as { lines?: { label: string; amount: number }[]; total?: number } | undefined;
      const lines = invoiced && stored?.lines?.length ? stored.lines : recomputed.lines;
      const total = invoiced && typeof stored?.total === "number" ? stored.total : recomputed.total;
      if (!invoiced) parsed.breakdown = { lines, travelFee: 0, total };
      const visitPhotos = visits.flatMap((v) => {
        const day = new Date(`${v.visitedAt}T12:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
        return v.photos.map((p) => ({
          fileName: p.fileName,
          dataUrl: p.dataUrl,
          caption: `${day} · ${p.kind === "meter" ? "moisture meter" : p.kind === "thermal" ? "thermal" : "visit photo"}`,
        }));
      });
      const protocol = await getFloodProtocol(lead.id);
      const pdf = await floodReportPdfBuffer(lead, (parsed.flood as never) ?? null, report, lines, total, [...photos, ...visitPhotos], visits, protocol);
      const em = floodReportEmail(lead as never, total, report.attendedAt);
      const ref = bookingReference(lead as never);
      // Agent/assessor CCs ride along in the one send (nodemailer takes a
      // comma-separated `to`) — 29 Nov 2026 late gap audit.
      const ccList = (report.ccEmails ?? "")
        .split(",")
        .map((e) => e.trim())
        .filter((e) => e.includes("@") && e.toLowerCase() !== lead.email!.toLowerCase());
      const to = [lead.email!, ...ccList].join(", ");
      await sendMail(smtp, to, em.subject, em.text, [
        { filename: `Flood-Report-${ref}.pdf`, content: pdf, contentType: "application/pdf" },
        { filename: "logo.png", content: brandLogo(), contentType: "image/png", cid: EMAIL_CID.logo },
      ], brandedEmailHtml(em.text));
      report.emailedAt = new Date().toISOString();
      await db.update(leads).set({ quoteJson: JSON.stringify(parsed), ...(invoiced ? {} : { total }) }).where(eq(leads.id, input.id));
      return { ok: true as const, emailedTo: to };
    }),

  /** Send the tenant/agent the "drying plan" — gear stays ON, rooms
   *  off-limits, we come back (29 Nov 2026 late gap audit). Gear counts
   *  come from the freshest source: latest logged visit, else the saved
   *  report; water category from the on-site protocol (CAT 2/3 adds the
   *  nobody-sleeps-in-those-rooms line). */
  sendFloodPlan: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [lead] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!lead) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      if (!lead.email) throw new TRPCError({ code: "BAD_REQUEST", message: "No email on this job — add one first" });
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
      const report = parsed.floodReport as FloodReportData | undefined;
      const visits = await getFloodVisits(lead.id);
      const latest = visits[visits.length - 1];
      const protocol = await getFloodProtocol(lead.id);
      const em = floodPlanEmail(lead as never, {
        fans: latest?.fansRunning ?? report?.fans ?? 0,
        dehumidifiers: latest?.dehumidifiersRunning ?? report?.dehumidifiers ?? 0,
        waterCategory: protocol.waterCategory,
      });
      const smtp = await loadSmtpConfig();
      if (!smtp) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Gmail settings aren't saved yet" });
      const ccList = (report?.ccEmails ?? "")
        .split(",")
        .map((e) => e.trim())
        .filter((e) => e.includes("@") && e.toLowerCase() !== lead.email!.toLowerCase());
      const to = [lead.email!, ...ccList].join(", ");
      await sendMail(smtp, to, em.subject, em.text, [
        { filename: "logo.png", content: brandLogo(), contentType: "image/png", cid: EMAIL_CID.logo },
      ], brandedEmailHtml(em.text));
      return { ok: true as const, emailedTo: to };
    }),

  /** The day-1 "what to expect" update (1 Dec 2026, Benji: "after the first
   *  day of a flood job the real estate or customer or owner of the home
   *  should get a quote or something on what to expect of the water
   *  restoration"). One click after visit 1 is logged: what we found, what
   *  we did today, gear on site, what happens next, and the running total
   *  (frozen figure if the job's already invoiced). Goes to the customer +
   *  report CCs; stamps quoteJson.floodDayOneSentAt so the button shows
   *  sent. Nothing else changes — no invoice stamps, no total writes. */
  sendFloodDayOne: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [lead] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!lead) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      if (!lead.email) throw new TRPCError({ code: "BAD_REQUEST", message: "No email on this job — add one first" });
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
      const report = parsed.floodReport as FloodReportData | undefined;
      if (!report) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Save the report first — the update builds from it" });
      const visits = await getFloodVisits(lead.id);
      if (visits.length === 0)
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Log the first visit first — the update builds from it" });
      const to = await sendFloodDayOneCore(lead, report, visits);
      return { ok: true as const, emailedTo: to };
    }),

  /** Email the one-page "verified dry" certificate (29 Nov 2026 late gap
   *  audit) — needs at least one logged visit so there are readings and a
   *  drying period to certify. Goes to the customer plus any report CCs. */
  emailDryingCertificate: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [lead] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!lead) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      if (!lead.email) throw new TRPCError({ code: "BAD_REQUEST", message: "No email on this job — add one first" });
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
      const report = (parsed.floodReport as FloodReportData | undefined) ?? null;
      const visits = await getFloodVisits(lead.id);
      if (visits.length === 0) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Log a visit first — the certificate needs the drying record" });
      const protocol = await getFloodProtocol(lead.id);
      const smtp = await loadSmtpConfig();
      if (!smtp) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Gmail settings aren't saved yet" });
      const pdf = await dryingCertificatePdfBuffer(lead, report, visits, protocol);
      const em = dryingCertificateEmail(lead as never);
      const ref = bookingReference(lead as never);
      const ccList = (report?.ccEmails ?? "")
        .split(",")
        .map((e) => e.trim())
        .filter((e) => e.includes("@") && e.toLowerCase() !== lead.email!.toLowerCase());
      const to = [lead.email!, ...ccList].join(", ");
      await sendMail(smtp, to, em.subject, em.text, [
        { filename: `Drying-Certificate-${ref}.pdf`, content: pdf, contentType: "application/pdf" },
        { filename: "logo.png", content: brandLogo(), contentType: "image/png", cid: EMAIL_CID.logo },
      ], brandedEmailHtml(em.text));
      return { ok: true as const, emailedTo: to };
    }),

  /** THE flood send (30 Nov 2026, Benji: "a button saying job done … sends
   *  the certificate etc and everything all in one pdf … all at once when
   *  the job's done"). One click = one email to the customer + report CCs
   *  with a SINGLE merged PDF (invoice → full insurer report → drying
   *  certificate), the drying/aftercare instructions in the body, a fresh
   *  card link, and the job stamped invoiced + done. Replaces the old
   *  separate report/plan/certificate buttons. */
  floodJobDone: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [lead] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!lead) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found" });
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(lead.quoteJson); } catch { /* fall through */ }
      const report = parsed.floodReport as FloodReportData | undefined;
      if (!report) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Save the report first" });
      if (!lead.email) throw new TRPCError({ code: "BAD_REQUEST", message: "No email on this job — add one first" });
      const visits = await getFloodVisits(lead.id);
      if (visits.length === 0)
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Log a visit first — the drying certificate needs the drying record" });
      const smtp = await loadSmtpConfig();
      if (!isSmtpConfigured(smtp))
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Gmail settings aren't saved yet" });

      // Same bill maths as the old report send: recompute at today's rates,
      // but an already-invoiced job stays frozen at what the customer holds.
      const recomputed = floodReportCharges(report, report.rates, visits.map(floodVisitTravel));
      const invoiced = lead.invoiceSentAt != null;
      const stored = parsed.breakdown as { lines?: { label: string; amount: number }[]; total?: number } | undefined;
      const lines = invoiced && stored?.lines?.length ? stored.lines : recomputed.lines;
      const total = invoiced && typeof stored?.total === "number" ? stored.total : recomputed.total;
      if (!invoiced) parsed.breakdown = { lines, travelFee: 0, total };

      const photos = await getFloodPhotos(lead.id);
      const visitPhotos = visits.flatMap((v) => {
        const day = new Date(`${v.visitedAt}T12:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
        return v.photos.map((p) => ({
          fileName: p.fileName,
          dataUrl: p.dataUrl,
          caption: `${day} · ${p.kind === "meter" ? "moisture meter" : p.kind === "thermal" ? "thermal" : "visit photo"}`,
        }));
      });
      const protocol = await getFloodProtocol(lead.id);
      const ref = bookingReference(lead as never);

      // Stamp BEFORE building the PDFs so the invoice's job/due dates and
      // line items match what's stored. finishedAt puts it on the Awaiting
      // payment board; floodCompletedAt marks the flood done. The 5pm batch
      // can't double-send — it needs booking.preferredDate, which flood
      // jobs don't have.
      const now = new Date();
      report.emailedAt = now.toISOString();
      parsed.floodCompletedAt = now.toISOString();
      await db
        .update(leads)
        .set({
          quoteJson: JSON.stringify(parsed),
          ...(invoiced ? {} : { total }),
          invoiceSentAt: lead.invoiceSentAt ?? now,
          finishedAt: lead.finishedAt ?? now,
        })
        .where(eq(leads.id, input.id));

      const leadForPdfs = { ...lead, total, quoteJson: JSON.stringify(parsed), finishedAt: lead.finishedAt ?? now };
      // Card link BEFORE the invoice PDF so the link is printed (tappable)
      // in the PDF itself, not just in the email (30 Nov 2026, Benji).
      const payUrl = await cardPayLink(lead.id, lead.email!, total, ref);
      const [invPdf, repPdf, certPdf] = await Promise.all([
        invoicePdfBuffer(leadForPdfs as never, payUrl),
        floodReportPdfBuffer(lead as never, (parsed.flood as never) ?? null, report, lines, total, [...photos, ...visitPhotos], visits, protocol),
        dryingCertificatePdfBuffer(lead as never, report, visits, protocol),
      ]);
      // One PDF — invoice first (how to pay), then the report, then the
      // certificate. pdf-lib loads from node_modules at runtime like pdfkit
      // (the esbuild banner can't collide with it that way).
      const dynamicImport = new Function("s", "return import(s)") as (s: string) => Promise<typeof import("pdf-lib")>;
      const { PDFDocument } = await dynamicImport("pdf-lib");
      const merged = await PDFDocument.create();
      for (const buf of [invPdf, repPdf, certPdf]) {
        const src = await PDFDocument.load(buf);
        const pages = await merged.copyPages(src, src.getPageIndices());
        for (const p of pages) merged.addPage(p);
      }
      const allPdf = Buffer.from(await merged.save());

      const ccList = (report.ccEmails ?? "")
        .split(",")
        .map((e) => e.trim())
        .filter((e) => e.includes("@") && e.toLowerCase() !== lead.email!.toLowerCase());
      const to = [lead.email!, ...ccList].join(", ");
      const em = floodJobDoneEmail(lead as never, payUrl, total);
      await sendMail(smtp, to, em.subject, em.text, [
        { filename: `Flood-Job-Complete-${ref}.pdf`, content: allPdf, contentType: "application/pdf" },
        { filename: "logo.png", content: brandLogo(), contentType: "image/png", cid: EMAIL_CID.logo },
      ], floodJobDoneEmailHtml(lead as never, payUrl, total));
      return { ok: true as const, emailedTo: to, total };
    }),

  listSubscribers: adminProcedure.query(async () => {
    return getDb()
      .select()
      .from(subscribers)
      .orderBy(desc(subscribers.createdAt))
      .limit(2000);
  }),

  setSubscriberStatus: adminProcedure
    .input(z.object({ id: z.number(), status: z.enum(["active", "unsubscribed"]) }))
    .mutation(async ({ input }) => {
      await getDb()
        .update(subscribers)
        .set({ status: input.status })
        .where(eq(subscribers.id, input.id));
      return { ok: true as const };
    }),

  listDiscountCodes: adminProcedure.query(async () => {
    return getDb()
      .select()
      .from(discountCodes)
      .orderBy(desc(discountCodes.createdAt))
      .limit(200);
  }),

  createDiscountCode: adminProcedure
    .input(
      z.object({
        code: z
          .string()
          .trim()
          .min(3)
          .max(50)
          .regex(/^[A-Za-z0-9]+$/, "Letters and numbers only"),
        percentOff: z.number().int().min(1).max(100),
      }),
    )
    .mutation(async ({ input }) => {
      await getDb()
        .insert(discountCodes)
        .values({ code: input.code.toUpperCase(), percentOff: input.percentOff })
        .onDuplicateKeyUpdate({
          set: { percentOff: input.percentOff, active: true },
        });
      return { ok: true as const };
    }),

  setDiscountActive: adminProcedure
    .input(z.object({ id: z.number(), active: z.boolean() }))
    .mutation(async ({ input }) => {
      await getDb()
        .update(discountCodes)
        .set({ active: input.active })
        .where(eq(discountCodes.id, input.id));
      return { ok: true as const };
    }),

  // Bin a code entirely — for mistakes. A code that's been used but should
  // stop working is better switched Off (keeps the history line).
  deleteDiscountCode: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await getDb()
        .delete(discountCodes)
        .where(eq(discountCodes.id, input.id));
      return { ok: true as const };
    }),

  listBlocks: adminProcedure.query(async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
    return getDb()
      .select()
      .from(availabilityBlocks)
      .where(gte(availabilityBlocks.date, today))
      .orderBy(availabilityBlocks.date, availabilityBlocks.slot)
      .limit(500);
  }),

  blockSlot: adminProcedure
    .input(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        slot: z.number().int().min(0).max(TIME_SLOTS.length - 1),
      }),
    )
    .mutation(async ({ input }) => {
      await getDb()
        .insert(availabilityBlocks)
        .values({ date: input.date, slot: input.slot })
        .onDuplicateKeyUpdate({ set: { date: input.date } });
      return { ok: true as const };
    }),

  unblockSlot: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await getDb()
        .delete(availabilityBlocks)
        .where(eq(availabilityBlocks.id, input.id));
      return { ok: true as const };
    }),

  // Holiday / time off — block every slot on each day in a date range, or
  // clear a whole day back open. Customers stop seeing the day immediately.
  blockRange: adminProcedure
    .input(
      z.object({
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const start = new Date(`${input.from}T00:00:00`);
      const end = new Date(`${input.to}T00:00:00`);
      if (end < start) return { ok: true as const, days: 0 };
      let days = 0;
      for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        if (d.getDay() === 0) continue; // Sundays are never offered anyway
        const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        for (let slot = 0; slot < TIME_SLOTS.length; slot++) {
          await db
            .insert(availabilityBlocks)
            .values({ date, slot })
            .onDuplicateKeyUpdate({ set: { date } });
        }
        days++;
      }
      return { ok: true as const, days };
    }),

  unblockDay: adminProcedure
    .input(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .mutation(async ({ input }) => {
      await getDb()
        .delete(availabilityBlocks)
        .where(eq(availabilityBlocks.date, input.date));
      return { ok: true as const };
    }),

  // Remove a booking/enquiry entirely — for accidental double-ups and test
  // bookings. The calendar frees the time straight away.
  deleteLead: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await getDb().delete(leads).where(eq(leads.id, input.id));
      return { ok: true as const };
    }),

  listCampaigns: adminProcedure.query(async () => {
    return getDb()
      .select()
      .from(campaigns)
      .orderBy(desc(campaigns.sentAt))
      .limit(200);
  }),

  sendCampaign: adminProcedure
    .input(
      z.object({
        subject: z.string().trim().min(1).max(500),
        body: z.string().trim().min(1).max(20000),
        testTo: z.string().trim().toLowerCase().email().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const smtp = await loadSmtpConfig();
      if (!isSmtpConfigured(smtp)) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "Email sending isn't set up yet. Add your SMTP details in the Settings tab first.",
        });
      }

      const db = getDb();

      // Test send — one address, no campaign record
      if (input.testTo) {
        await sendMail(
          smtp,
          input.testTo,
          `[TEST] ${input.subject}`,
          campaignBodyWithFooter(input.body, input.testTo),
        );
        return { ok: true as const, sent: 1, failed: 0, test: true };
      }

      const audience = await db
        .select()
        .from(subscribers)
        .where(eq(subscribers.status, "active"));

      let sent = 0;
      let failed = 0;
      for (const sub of audience) {
        try {
          await sendMail(
            smtp,
            sub.email,
            input.subject,
            campaignBodyWithFooter(input.body, sub.email),
          );
          sent++;
        } catch {
          failed++;
        }
      }

      await db.insert(campaigns).values({
        subject: input.subject,
        body: input.body,
        audienceCount: audience.length,
        sentCount: sent,
        failCount: failed,
        status: failed === audience.length && audience.length > 0 ? "failed" : "sent",
      });

      return { ok: true as const, sent, failed, test: false };
    }),

  // --- Prices (Admin → Settings) -------------------------------------------
  // The owner's rate card overrides. Null resets everything to the built-in
  // figures; quotes already sent keep the price the customer saw.
  getRateOverrides: adminProcedure.query(async () => {
    const raw = await getSetting(RATE_OVERRIDES_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }),

  saveRateOverrides: adminProcedure
    .input(z.object({ overrides: rateOverridesSchema.nullable() }))
    .mutation(async ({ input }) => {
      await setSetting(
        RATE_OVERRIDES_KEY,
        input.overrides ? JSON.stringify(input.overrides) : "",
      );
      return { ok: true as const };
    }),

  // --- Before/after gallery (Admin → Settings) ------------------------------
  addGalleryItem: adminProcedure
    .input(
      z.object({
        caption: z.string().trim().max(120).default(""),
        suburb: z.string().trim().max(60).default(""),
        beforeDataUrl: z.string().max(7_500_000),
        afterDataUrl: z.string().max(7_500_000).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const { addGalleryItem } = await import("./gallery");
      return addGalleryItem(input);
    }),

  removeGalleryItem: adminProcedure
    .input(z.object({ id: z.string().min(1).max(40) }))
    .mutation(async ({ input }) => {
      const { removeGalleryItem } = await import("./gallery");
      await removeGalleryItem(input.id);
      return { ok: true as const };
    }),

  getStripeSettings: adminProcedure.query(async () => {
    const key = (await getSettings(["stripe_secret_key"])).stripe_secret_key ?? "";
    return {
      configured: Boolean(key.trim()),
      // show just the tail so the owner can tell which key is saved      keyHint: key.trim() ? `…${key.trim().slice(-4)}` : "",
    };
  }),

  saveStripeSettings: adminProcedure
    .input(z.object({ stripe_secret_key: z.string().trim().max(255) }))
    .mutation(async ({ input }) => {
      if (input.stripe_secret_key) {
        if (!/^(sk_live_|sk_test_|rk_live_|rk_test_)/.test(input.stripe_secret_key)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "That doesn't look like a Stripe secret key — it starts with sk_live_ or sk_test_.",
          });
        }
        await setSetting("stripe_secret_key", input.stripe_secret_key);
      }
      // Sanity-check the key by making a harmless API call
      const stripe = await getStripe();
      if (!stripe) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "No key saved." });
      }
      try {
        await stripe.balance.retrieve();
      } catch {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Stripe rejected that key — check you copied the whole secret key.",
        });
      }
      return { ok: true as const };
    }),

  getGoogleSettings: adminProcedure.query(async () => {
    const { googleReviewsStatus } = await import("./googleReviews");
    return googleReviewsStatus();
  }),

  saveGoogleSettings: adminProcedure
    .input(z.object({ google_api_key: z.string().trim().max(255) }))
    .mutation(async ({ input }) => {
      if (!input.google_api_key) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Paste the Google API key first." });
      }
      const { saveGoogleApiKey } = await import("./googleReviews");
      try {
        const data = await saveGoogleApiKey(input.google_api_key);
        return { ok: true as const, rating: data?.rating ?? null, count: data?.userRatingCount ?? null };
      } catch (err) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: err instanceof Error ? err.message : "Google rejected that key — check it and try again.",
        });
      }
    }),

  refreshGoogleReviews: adminProcedure.mutation(async () => {
    const { refreshGoogleReviews } = await import("./googleReviews");    try {
      const data = await refreshGoogleReviews();
      if (!data) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Save a Google API key first." });
      }
      return { ok: true as const, rating: data.rating, count: data.userRatingCount, fetchedAt: data.fetchedAt };
    } catch (err) {
      if (err instanceof TRPCError) throw err;
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: err instanceof Error ? err.message : "Refresh failed — try again in a minute.",
      });
    }
  }),

  // Manual rating + count — the homepage badge runs off these until the
  // Places API is connected (and as a fallback if the key ever stops working).
  saveGoogleManual: adminProcedure
    .input(z.object({ rating: z.number().min(1).max(5), count: z.number().int().min(1).max(100000) }))
    .mutation(async ({ input }) => {
      const { saveGoogleManual } = await import("./googleReviews");
      await saveGoogleManual(input.rating, input.count);
      return { ok: true as const };
    }),

  getSmtpSettings: adminProcedure.query(async () => {
    const s = await getSettings(SMTP_KEYS);    return {
      smtp_host: s.smtp_host ?? "",
      smtp_port: s.smtp_port ?? "587",
      smtp_user: s.smtp_user ?? "",
      smtp_from: s.smtp_from ?? "",
      hasPassword: Boolean(s.smtp_pass),
    };
  }),

  saveSmtpSettings: adminProcedure
    .input(
      z.object({
        smtp_host: z.string().trim().max(255),
        smtp_port: z.string().trim().max(10),
        smtp_user: z.string().trim().max(320),
        smtp_from: z.string().trim().max(320),
        smtp_pass: z.string().max(255).optional(), // empty = keep existing
      }),
    )
    .mutation(async ({ input }) => {
      await setSetting("smtp_host", input.smtp_host);
      await setSetting("smtp_port", input.smtp_port);
      await setSetting("smtp_user", input.smtp_user);
      await setSetting("smtp_from", input.smtp_from);
      if (input.smtp_pass) await setSetting("smtp_pass", input.smtp_pass);
      return { ok: true as const };
    }),

  testSmtp: adminProcedure
    .input(z.object({ to: z.string().trim().toLowerCase().email() }))
    .mutation(async ({ input }) => {
      const smtp = await loadSmtpConfig();
      if (!isSmtpConfigured(smtp)) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Save your SMTP settings first.",
        });
      }
      try {
        await sendMail(
          smtp,
          input.to,
          "Marshall's Carpet Cleaning — email setup test",
          "Your newsletter email settings are working. You can now send campaigns from the admin dashboard.",
        );
        return { ok: true as const };
      } catch (err) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `Send failed: ${err instanceof Error ? err.message : "unknown error"}`,
        });
      }
    }),

  changePassword: adminProcedure
    .input(
      z.object({
        current: z.string().min(1).max(200),
        next: z.string().min(8).max(200),
      }),
    )
    .mutation(async ({ input }) => {
      const token = await verifyAdminPassword(input.current);
      if (!token) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Current password is wrong" });
      }
      await setAdminPassword(input.next);
      // Old tokens are invalidated automatically (they derive from the hash)
      return { ok: true as const };
    }),

  // --- The run sheet: one day, every job, drives mapped around them ---
  daySchedule: adminProcedure
    .input(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .query(async ({ input }) => {
      const db = getDb();
      const rows = await db.select().from(leads).where(isNotNull(leads.bookingJson));
      type Job = {
        id: number;
        ref: string;
        name: string;
        phone: string;
        where: string;
        town: string;
        lines: string[]; // main work items, one per line
        extras: string[]; // treatment/extras the customer chose
        condition: string | null; // stains/pets/smell/vacuum at a glance
        warning: string | null; // e.g. pet stains without stain treatment
        notes: string | null;
        kinds: ServiceKind[];
        total: number;
        paidOnline: boolean;
        payment: string | null;
        slot: number;
        startMin: number;
        endMin: number;
        status: string;
      };
      const jobs: Job[] = [];
      // 5 Dec 2026 (Benji): rug pickups now carry their price + paid flag so
      // the run sheet can highlight what each customer is worth, same as the
      // normal job cards.
      const pickups: { id: number; ref: string; name: string; phone: string; where: string; rugs: string; collection: string; note: string; total: number; paid: boolean }[] = [];
      for (const row of rows) {
        const b = parseBooking(row as never) ;
        if (!b || b.preferredDate !== input.date) continue;
        // Full street address for the run sheet — the suburb is only added
        // when the address line doesn't already end with it (Google-style
        // addresses like "…, Armidale, New South Wales, 2350" already do).
        const addr = (row.address ?? "").trim();
        const sub = (row.suburb ?? "").trim();
        const where = addr
          ? sub && !addr.toLowerCase().includes(sub.toLowerCase())
            ? `${addr}, ${sub}`
            : addr
          : sub;
        if (b.rugPickup) {
          const q = JSON.parse(row.quoteJson) as { input: Parameters<typeof serviceSummary>[0] };
          const collection =
            b.access?.method === "leave-out"
              ? `left out — ${b.access.spot || "spot on the notes"}`
              : "someone home to hand them over";
          pickups.push({
            id: row.id,
            ref: bookingReference(row as never),
            name: row.name,
            phone: row.phone,
            where,
            rugs: serviceSummary(q.input, true),
            collection,
            note: b.notes ?? "",
            total: row.total,
            paid: row.paidOnline || row.paidOfflineAt !== null,
          });
          continue;
        }
        if (b.preferredSlot === null || b.preferredSlot === undefined) continue;
        const startMin = (SLOT_START_MINUTES[b.preferredSlot] ?? 480) + (b.startOffsetMinutes ?? 0);
        const q = JSON.parse(row.quoteJson) as { input: Parameters<typeof serviceSummary>[0] };
        const quoteInput = q.input;
        const sp = serviceParts(quoteInput, false);
        // Plain-English flag: pet stains on the job but no stain treatment
        // paid for — so the operator knows not to reach for stain chemicals.
        const treatmentBooked = Boolean(
          quoteInput && (quoteInput.stainPackage || quoteInput.enzymePreSpray || quoteInput.stainTypes.length > 0),
        );
        const cond = b.condition;
        const stainsNoted = Boolean(cond?.stains && cond.stains !== "none");
        const petStain = Boolean(
          cond?.stainTypes?.includes("pet-urine") ||
            (cond?.pets === "inside" && stainsNoted) ||
            /pet|dog|cat|puppy|urine/i.test(b.notes ?? ""),
        );
        jobs.push({
          id: row.id,
          ref: bookingReference(row as never),
          name: row.name,
          phone: row.phone,
          where,
          town: b.town || row.suburb || "Armidale",
          lines: sp.main,
          extras: sp.extras,
          condition: conditionLine(cond ?? null),
          warning:
            petStain && !treatmentBooked
              ? "Pet stains on this one, but no stain treatment booked — straight clean only, no stain chemicals."
              : null,
          notes: b.notes || null,
          kinds: serviceKinds(q.input),
          total: row.total,
          paidOnline: row.paidOnline,
          paidOfflineAt: row.paidOfflineAt,
          payment: b.payment,
          slot: b.preferredSlot,
          startMin,
          endMin: startMin + (b.jobMinutes || 60),
          status: row.status,
        });
      }
      jobs.sort((a, b) => a.startMin - b.startMin);

      // Drive legs: home → job 1 → job 2 → … → home. In-town hops still take
      // ~10 minutes real road time, so same-town legs get a 10-minute floor.
      const IN_TOWN_MIN = 10;
      const legs: { from: string; to: string; minutes: number; slackMin: number | null }[] = [];
      let prevTown: string = HOME_BASE.town;
      let prevEnd: number | null = null;
      for (const j of jobs) {
        const minutes = Math.max(
          IN_TOWN_MIN,
          prevEnd === null
            ? driveMinutesFor(j.town)
            : driveBetween(prevTown, j.town),
        );
        legs.push({
          from: prevEnd === null ? "Home" : prevTown,
          to: j.town,
          minutes,
          slackMin: prevEnd === null ? null : j.startMin - prevEnd - minutes,
        });
        prevTown = j.town;
        prevEnd = j.endMin;
      }
      const homeDrive = jobs.length ? Math.max(IN_TOWN_MIN, driveMinutesFor(prevTown)) : 0;
      const leaveHomeMin = jobs.length
        ? jobs[0].startMin - legs[0].minutes - 10 // 10 min to load up & breathe
        : null;
      const arriveHomeMin = jobs.length ? (prevEnd ?? 0) + homeDrive : null;

      const waypointAddresses = jobs.map((j) => j.where || j.town);
      const mapsUrl =
        jobs.length > 0
          ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(HOME_BASE.address)}&destination=${encodeURIComponent(HOME_BASE.address)}&waypoints=${encodeURIComponent(waypointAddresses.join("|"))}&travelmode=driving`
          : null;

      return { date: input.date, jobs, legs, pickups, leaveHomeMin, arriveHomeMin, homeDrive, mapsUrl };
    }),

  // --- Customer messages from the board ---
  sendConfirmationFor: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Booking not found" });
      const lead = row as never as Parameters<typeof confirmationEmail>[0];
      const sent = await deliver(lead, confirmationEmail(lead), confirmationSms(lead), { attachTerms: true, html: confirmationEmailHtml(lead) });
      const channel = [sent.emailSent && "email", sent.smsSent && "SMS"].filter(Boolean).join(" + ");
      await db
        .update(leads)
        .set({
          confirmationSentAt: sent.emailSent || sent.smsSent ? new Date() : row.confirmationSentAt,
          confirmationDetail: channel
            ? `Sent by ${channel}${sent.detail ? ` — ${sent.detail}` : ""}`
            : sent.detail || "Not sent",
        })
        .where(eq(leads.id, row.id));
      return { ok: true as const, ...sent };
    }),

  completeAndThank: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [row] = await db.select().from(leads).where(eq(leads.id, input.id)).limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Booking not found" });
      const reviewUrl = (await getSetting("google_review_url"))?.trim() || null;
      const paid = !!(row.paidOnline || row.paidOfflineAt);
      // One job-complete email for everyone — receipt section (PDF attached
      // when it hasn't gone out yet) for paid, invoice + pay options for
      // unpaid; review ask rides in both.
      const res = await sendJobCompleteFor(input.id);
      // Kept in the same shape the board UI reads: `invoice` set for unpaid
      // jobs, `receipt` for paid ones.
      const receipt = paid
        ? { sent: res.sent, alreadySent: !res.receiptAttached, detail: res.detail }
        : null;
      const invoice = paid
        ? null
        : { sent: res.sent, alreadySent: false as const, payUrl: res.payUrl ?? null, detail: res.detail };
      const sent = { emailSent: res.emailSent, smsSent: res.smsSent, detail: res.detail };
      await db
        .update(leads)
        .set({ status: "completed", followUpSentAt: new Date() })
        .where(eq(leads.id, row.id));
      return { ok: true as const, ...sent, receipt, invoice, reviewUrlSet: Boolean(reviewUrl) };
    }),

  getMessagingSettings: adminProcedure.query(async () => {
    const s = await getSettings(["google_review_url", "twilio_sid", "twilio_from", "twilio_token"]);
    return {
      google_review_url: s.google_review_url ?? "",
      twilio_sid: s.twilio_sid ?? "",
      twilio_from: s.twilio_from ?? "",
      hasTwilioToken: Boolean(s.twilio_token),
    };
  }),

  saveMessagingSettings: adminProcedure
    .input(
      z.object({
        google_review_url: z.string().trim().max(500),
        twilio_sid: z.string().trim().max(100),
        twilio_from: z.string().trim().max(40),
        twilio_token: z.string().max(100).optional(), // empty = keep existing
      }),
    )
    .mutation(async ({ input }) => {
      if (input.google_review_url && !/^https?:\/\//.test(input.google_review_url)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "The review link needs to be the full https:// link from your Google Business profile.",
        });
      }
      await setSetting("google_review_url", input.google_review_url);
      await setSetting("twilio_sid", input.twilio_sid);
      await setSetting("twilio_from", input.twilio_from);
      if (input.twilio_token) await setSetting("twilio_token", input.twilio_token);
      return { ok: true as const };
    }),
});
