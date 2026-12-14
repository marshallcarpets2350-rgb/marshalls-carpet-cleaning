import { useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router";
import { trpc } from "@/providers/trpc";
import FloodReports from "@/pages/admin/FloodReports";
import { LeadEmailEditor } from "@/components/LeadEmailEditor";
import Quote from "@/pages/Quote";
import {
  BFYB_UNDERCUT_PERCENT,
  BFYB_UNDERCUT_MIN_PERCENT,
  BFYB_UNDERCUT_TAPER_FROM,
  BUSINESS,
  money,
  TIME_SLOTS,
  PURPOSE_LABELS,
  ACCESS_LABELS,
  RUG_PICKUP_LABELS,
  PAYMENT_LABELS,
  CONFIRM_LABELS,
  clockLabel,
  longDateLabel,
  HOME_BASE,
  SLOT_START_MINUTES,
  driveMinutesFor,
  slotsNeededFor,
  estimateJobMinutes,
  rugReturnDay,
  paymentDueDay,
  resolveRates,
  DEFAULT_RATES,
  RUG_SIZES,
  serviceSummary,
  serviceKinds,
  conditionLine,
  type BookingDetails,
  type QuoteInput,
  type Rates,
  type RateOverrides,
  type ServiceKind,
} from "@contracts/rates";

/** Job-list colour dots — yellow = rugs, blue = carpets, green = lounges. */
const DOT_COLORS: Record<ServiceKind, string> = {
  rug: "#EAB308",
  carpet: "#1A6FD1",
  lounge: "#15803D",
};
const DOT_LABELS: Record<ServiceKind, string> = {
  rug: "Rugs",
  carpet: "Carpets",
  lounge: "Lounges",
};

function ServiceDots({ kinds }: { kinds: ServiceKind[] }) {
  if (!kinds.length) return null;
  return (
    <span className="inline-flex translate-y-[1px] items-center gap-1" aria-label={kinds.map((k) => DOT_LABELS[k]).join(", ")}>
      {kinds.map((k) => (
        <span
          key={k}
          title={DOT_LABELS[k]}
          className="inline-block h-2.5 w-2.5 rounded-full ring-1 ring-charcoal/20"
          style={{ background: DOT_COLORS[k] }}
        />
      ))}
    </span>
  );
}
/** Flood jobs stamp `floodCompletedAt` on the quote JSON (Flood reports →
 *  Mark complete) instead of the regular finishedAt — the money tabs
 *  (Awaiting payment, Finished jobs) key off either stamp. */
function floodStampOf(quoteJson: string): string | null {
  try {
    return (JSON.parse(quoteJson) as { floodCompletedAt?: string }).floodCompletedAt ?? null;
  } catch {
    return null;
  }
}

/** The day the flood job was attended, from the saved report. */
function floodAttendedOf(quoteJson: string): string | null {
  try {
    const a = (JSON.parse(quoteJson) as { floodReport?: { attendedAt?: string } }).floodReport?.attendedAt;
    return a && /^\d{4}-\d{2}-\d{2}$/.test(a) ? a : null;
  } catch {
    return null;
  }
}

/** One-line "what was it" for a flood lead — cause + rooms from the
 *  emergency form. */
function floodWhatOf(quoteJson: string): string {
  try {
    const q = JSON.parse(quoteJson) as { flood?: { cause?: string; rooms?: string } };
    const bits = [q.flood?.cause, q.flood?.rooms].map((s) => (s ?? "").trim()).filter(Boolean);
    return bits.length ? `Flood — ${bits.join(" · ")}` : "Flood restoration";
  } catch {
    return "Flood restoration";
  }
}

/** Bright red FLOOD tag — red is deliberately unused by the service dots
 *  (yellow rugs / blue carpets / green lounges) so flood jobs pop. */
function FloodBadge() {
  return (
    <span className="ml-1.5 inline-block -translate-y-[1px] bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-white ring-1 ring-[#DC2626]">
      🌊 Flood
    </span>
  );
}
// Red count badge on the "Awaiting payment" nav tab. Deliberately a
// MODULE-LEVEL component with its own query subscription: if the Admin
// parent subscribed to listLeads, every leads update would re-render Admin —
// and because the tab components are nested function declarations, a parent
// re-render remounts the active tab and wipes its state (the Nov 2026
// "can't expand a job" bug). A child re-render is harmless.
function OwingBadge() {
  const leads = trpc.admin.listLeads.useQuery();
  const count = (leads.data ?? []).filter(
    (r) => (r.finishedAt || floodStampOf(r.quoteJson)) && !r.paidOnline && !r.paidOfflineAt,
  ).length;
  if (!count) return null;
  return (
    <span className="ml-1.5 inline-block bg-red-600 px-1.5 py-0.5 text-xs font-bold text-white">
      {count}
    </span>
  );
}

// Month-by-month tracker (1 Dec 2026, Benji: "an internal tracker that tracks
// which months are our best for leads bookings etc") — leads in, jobs done and
// $ banked per calendar month, with a ★ on the best month so far, so the busy
// and quiet seasons are visible at a glance. Module-level with its own
// subscription — see the OwingBadge note.
function MonthlyTracker() {
  const q = trpc.admin.monthlyStats.useQuery();
  if (q.isPending) return <p className="mt-8 text-charcoal/70">Loading months…</p>;
  if (q.isError || !q.data) return null;
  const months = q.data.months;
  if (months.length === 0) return null;
  const bestLeads = Math.max(...months.map((m) => m.leadsIn));
  const bestJobs = Math.max(...months.map((m) => m.jobsDone));
  const bestBanked = Math.max(...months.map((m) => m.banked));
  const star = " ★";
  return (
    <div className="mt-8 border-[1.5px] border-charcoal bg-background">
      <div className="border-b-[1.5px] border-charcoal p-5">
        <h2 className="font-display text-xl font-black text-charcoal">Which months are best</h2>
        <p className="mt-1 text-sm text-charcoal/70">
          Leads in = enquiries that arrived · Jobs done = ticked off · Banked = payments
          received that month. ★ marks your best month so far.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b-[1.5px] border-charcoal bg-creamlight text-xs font-black uppercase tracking-wide text-charcoal/70">
              <th className="px-5 py-3">Month</th>
              <th className="px-3 py-3 text-right">Leads in</th>
              <th className="px-3 py-3 text-right">Jobs done</th>
              <th className="px-3 py-3 text-right">$ banked</th>
              <th className="px-5 py-3 text-right">Avg job</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => {
              const isCurrent = m.key === q.data.nowKey;
              return (
                <tr key={m.key} className="border-b border-charcoal/10 last:border-0">
                  <td className="px-5 py-3 font-bold text-charcoal">
                    {m.label}
                    {isCurrent && <span className="ml-1 text-xs font-semibold text-charcoal/50">(so far)</span>}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-charcoal">
                    {m.leadsIn}
                    {bestLeads > 0 && m.leadsIn === bestLeads && <span className="text-amber-500">{star}</span>}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-charcoal">
                    {m.jobsDone}
                    {m.rugsDone > 0 && (
                      <span className="text-xs font-normal text-charcoal/50"> ({m.rugsDone} rug{m.rugsDone === 1 ? "" : "s"})</span>
                    )}
                    {bestJobs > 0 && m.jobsDone === bestJobs && <span className="text-amber-500">{star}</span>}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-forest">
                    ${m.banked.toLocaleString()}
                    {bestBanked > 0 && m.banked === bestBanked && <span className="text-amber-500">{star}</span>}
                  </td>
                  <td className="px-5 py-3 text-right text-charcoal/70">
                    {m.paidJobs > 0 ? `$${Math.round(m.banked / m.paidJobs).toLocaleString()}` : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Gear-running nag on the Overview (1 Dec 2026, Benji: "build what u think
// is best") — flood jobs with fans/dehumidifiers still on site and no visit
// logged in 24 hours, so the daily moisture readings never slip. A job drops
// off when the gear's collected or the job wraps up. Module-level with its
// own subscription — the OwingBadge rule, so it never re-renders the Admin
// parent.
function FloodGearWatch({ onGo }: { onGo: (t: Tab) => void }) {
  const q = trpc.admin.floodGearWatch.useQuery();
  const jobs = q.data ?? [];
  if (jobs.length === 0) return null;
  return (
    <div className="mb-6 border-[1.5px] border-[#B45309] bg-[#FFFBEB] p-5" role="alert">
      <p className="font-bold text-[#92400E]">
        🌊 {jobs.length === 1 ? "1 flood job has" : `${jobs.length} flood jobs have`} gear still running — readings due.
      </p>
      <ul className="mt-2 space-y-1 text-sm font-semibold text-[#92400E]">
        {jobs.map((j) => (
          <li key={j.id}>
            • MCC-{String(j.id).padStart(4, "0")} · {j.name}
            {j.where ? ` — ${j.where}` : ""} ·{" "}
            {[
              j.fans > 0 ? `${j.fans} fan${j.fans > 1 ? "s" : ""}` : "",
              j.dehumidifiers > 0 ? `${j.dehumidifiers} dehumidifier${j.dehumidifiers > 1 ? "s" : ""}` : "",
            ]
              .filter(Boolean)
              .join(" + ")}
            {" · "}last visit{" "}
            {j.lastVisitAt
              ? new Date(`${j.lastVisitAt}T12:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short" })
              : "not logged yet"}
          </li>
        ))}
      </ul>
      <button type="button" className="btn-pill-dark mt-3 !px-5 !py-2 text-sm" onClick={() => onGo("flood")}>
        Open Flood reports
      </button>
    </div>
  );
}

// Quote / Invoice picker above the admin wizard (16 Nov 2026, Ben): real-estate
// work-order jobs are done first and invoiced after — "Invoice" mode prices the
// job in the same wizard and emails the invoice straight out. Module-level on
// purpose (see OwingBadge note): keeps its state off the Admin parent.
// 19 Nov 2026, Benji: New quote was customer-only — agency QUOTES (pick the
// real estate, tenant "addressed to", work order #) were impossible here even
// though the wizard + saveQuote already supported them (Invoice tab only).
// Added the Customer / Real estate toggle with the same saved-agency picker.
function NewQuotePanel({ onStartOver }: { onStartOver: () => void }) {
  const [forAgency, setForAgency] = useState(false);
  const agencies = trpc.admin.listAgencies.useQuery(undefined, { enabled: forAgency });
  const [selId, setSelId] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const toggle = (
    <div className="mb-5 flex gap-2">
      {([["customer", "Customer"], ["agency", "Real estate"]] as const).map(([k, label]) => (
        <button
          key={k}
          type="button"
          onClick={() => { setForAgency(k === "agency"); setSelId(null); }}
          className={`border-[1.5px] px-4 py-2 text-sm font-bold ${
            forAgency === (k === "agency")
              ? "border-forest bg-forest text-background"
              : "border-charcoal/40 text-charcoal/60 hover:text-charcoal"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  if (!forAgency) {
    return (
      <div>
        {toggle}
        <Quote adminMode onStartOver={onStartOver} />
      </div>
    );
  }
  const list = agencies.data ?? [];
  const sel = selId === "new" ? null : (list.find((a) => a.id === selId) ?? null);
  if (selId === null) {
    return (
      <div className="max-w-lg">
        {toggle}
        <p className="mb-4 font-display text-2xl font-black text-charcoal">Which real estate?</p>
        <div className="space-y-2">
          {list.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setSelId(a.id)}
              className="block w-full border-[1.5px] border-charcoal bg-background px-4 py-3 text-left font-bold text-charcoal hover:bg-creamlight"
            >
              {a.name}
              {a.contact && <span className="ml-2 text-sm font-normal text-charcoal/60">{a.contact}</span>}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelId("new")}
            className="block w-full border-[1.5px] border-dashed border-charcoal/50 px-4 py-3 text-left font-bold text-charcoal/60 hover:text-charcoal"
          >
            + New real estate (not listed)
          </button>
        </div>
      </div>
    );
  }
  return (
    <div>
      {toggle}
      <p className="mb-4 text-sm text-charcoal/60">
        Real estate: <span className="font-bold text-charcoal">{sel ? sel.name : "New (type it in below)"}</span>
        {" · "}
        <button type="button" onClick={() => setSelId(null)} className="font-semibold text-forest underline-offset-2 hover:underline">
          change
        </button>
      </p>
      <Quote
        adminMode
        adminAgency
        invoicePreset={{
          agency: sel?.name ?? "",
          contactName: sel?.contact ?? "",
          email: sel?.email ?? "",
          phone: sel?.phone ?? "",
        }}
        key={`${selId}-${nonce}`}
        onStartOver={() => setNonce((n) => n + 1)}
      />
    </div>
  );
}

// Quote-only job actions (17 Nov 2026, Ben: quotes flow quote → booked in →
// job done → invoiced → paid). Module-level with its own subscriptions (the
// OwingBadge rule — never subscribe inside the Admin parent). "Book it in"
// converts to a real booking (calendar blocks, confirmation email optional);
// "Send invoice" skips straight to invoicing a job that's already done.
function QuoteOnlyActions({
  id,
  suburb,
  quoteJson,
  invoiceSentAt,
}: {
  id: number;
  suburb: string | null;
  quoteJson: string;
  invoiceSentAt: Date | string | null;
}) {
  const utils = trpc.useUtils();
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState<number | null>(null);
  const [emailConf, setEmailConf] = useState(true);
  let jobMinutes = 60;
  try {
    const q = JSON.parse(quoteJson) as { input?: QuoteInput };
    if (q?.input) jobMinutes = estimateJobMinutes(q.input);
  } catch { /* default hour */ }
  const avail = trpc.public.listAvailability.useQuery({ town: suburb ?? "", jobMinutes });
  const invalidate = () => utils.admin.listLeads.invalidate();
  const sendInv = trpc.admin.sendInvoice.useMutation({
    onSuccess: (r) => {
      setNote(
        r.invoice.sent
          ? `Invoice sent${r.invoice.payUrl ? " with card pay link" : ""} — moved to Awaiting payment`
          : r.invoice.alreadySent
            ? "Invoice already sent for this job"
            : r.invoice.alreadyPaid
              ? "Already paid — no invoice needed"
              : `Couldn't send — ${r.invoice.detail || "check Settings"}`,
      );
      invalidate();
    },
    onError: (e) => setNote(e.message),
  });
  const convert = trpc.admin.convertQuoteToBooking.useMutation({
    onSuccess: (r) => {
      setNote(
        `Booked in for ${new Date(r.date + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })} · ${TIME_SLOTS[r.slot]}${
          r.confirmation?.emailSent || r.confirmation?.smsSent ? " — confirmation sent" : ""
        }`,
      );
      invalidate();
    },
    onError: (e) => setNote(e.message),
  });
  const days = (avail.data ?? []).filter((d) => d.slots.some(Boolean));
  const slotsFor = date ? ((avail.data ?? []).find((d) => d.date === date)?.slots ?? []) : [];
  return (
    <div className="mt-4 border-[1.5px] border-charcoal/40 bg-mintlight p-4 text-sm">
      <p className="font-bold text-charcoal">Quote only — what's next?</p>
      <p className="mt-3 font-bold text-charcoal/80">They said yes? Book it in:</p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="text-sm font-bold text-charcoal">
          Day
          <select
            className="input-sharp mt-1 block !py-1.5"
            value={date}
            onChange={(e) => { setDate(e.target.value); setSlot(null); }}
          >
            <option value="">Pick a day…</option>
            {days.map((d) => (
              <option key={d.date} value={d.date}>
                {new Date(d.date + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}
              </option>
            ))}
          </select>
        </label>
        {date && (
          <div className="flex flex-wrap gap-1.5">
            {TIME_SLOTS.map((label, i) =>
              slotsFor[i] ? (
                <button
                  key={i}
                  type="button"
                  className={`border-[1.5px] px-2.5 py-1 text-xs font-bold ${slot === i ? "border-forest bg-forest text-background" : "border-charcoal/40 text-charcoal"}`}
                  onClick={() => setSlot(i)}
                >
                  {label}
                </button>
              ) : null,
            )}
          </div>
        )}
      </div>
      <label className="mt-2 flex items-center gap-2 text-sm font-bold text-charcoal">
        <input type="checkbox" checked={emailConf} onChange={(e) => setEmailConf(e.target.checked)} />
        Email them the booking confirmation
      </label>
      <button
        type="button"
        className="btn-pill-dark mt-3 !px-5 !py-2 text-sm"
        disabled={!date || slot === null || convert.isPending}
        onClick={() => convert.mutate({ id, date, slot: slot!, sendConfirmation: emailConf })}
      >
        {convert.isPending ? "Booking in…" : "Book it in"}
      </button>
      <div className="mt-4 border-t border-charcoal/20 pt-3">
        <p className="font-bold text-charcoal/80">Job's already done? Skip straight to the invoice:</p>
        <button
          type="button"
          className="btn-pill mt-2 !px-5 !py-2 text-sm"
          disabled={sendInv.isPending}
          onClick={() => sendInv.mutate({ id })}
        >
          {sendInv.isPending
            ? "Sending…"
            : invoiceSentAt
              ? "Send the invoice again"
              : "Send invoice — job's done"}
        </button>
        <p className="mt-1 text-xs text-charcoal/60">
          Emails the invoice (PDF + card link, 5-day terms from today) and moves it to
          Awaiting payment.
        </p>
      </div>
      {note && <p className="mt-3 text-sm font-semibold text-forest">{note}</p>}
    </div>
  );
}

// Quotes tab (1 Dec 2026, Benji): every quote saved from the admin builder
// waits here until it's booked in or invoiced. Open a card for the
// customer's details + how they're paying, then pick a day and slot to put
// it on the run sheet (or send the invoice if the job's already done).
// Module-level per the OwingBadge rule — its own listLeads subscription, so
// a refresh here never re-renders the Admin parent.
// ── AI Inbox (14 Dec 2026) — inbound customer email, AI-drafted replies,
//  owner taps Send. Module-level so its queries never sit inside Admin. ──
const INBOX_CATEGORIES: Record<string, { label: string; cls: string }> = {
  enquiry: { label: "Enquiry", cls: "bg-blue-100 text-blue-800" },
  payment: { label: "Payment", cls: "bg-green-100 text-green-800" },
  invoice: { label: "Invoice", cls: "bg-amber-100 text-amber-800" },
  complaint: { label: "Complaint", cls: "bg-red-100 text-red-800" },
  review: { label: "Review", cls: "bg-purple-100 text-purple-800" },
  spam: { label: "Spam", cls: "bg-gray-200 text-gray-600" },
  other: { label: "Other", cls: "bg-gray-100 text-gray-700" },
};

type InboxRow = {
  id: number;
  gmailId: string;
  fromName: string | null;
  fromEmail: string;
  subject: string | null;
  snippet: string | null;
  bodyText: string | null;
  receivedAt: string | Date;
  category: string | null;
  summary: string | null;
  draft: string | null;
  leadId: number | null;
  status: "drafted" | "sent" | "filed";
  sentAt: string | Date | null;
};

function InboxTab() {
  const q = trpc.admin.inboxList.useQuery(undefined, { refetchInterval: 60_000 });
  const [openId, setOpenId] = useState<number | null>(null);
  const [draftText, setDraftText] = useState("");
  const [msg, setMsg] = useState("");
  const [showTest, setShowTest] = useState(false);
  const [testFrom, setTestFrom] = useState("");
  const [testSubject, setTestSubject] = useState("");
  const [testBody, setTestBody] = useState("");
  const [testResult, setTestResult] = useState<{ category: string; summary: string; draft: string } | null>(null);

  const poll = trpc.admin.inboxPollNow.useMutation({
    onSuccess: (r) => { setMsg(r.detail ? `Poll: ${r.detail}` : `Poll: ${r.newMessages} new of ${r.polled}`); q.refetch(); },
    onError: (e) => setMsg(`Poll failed: ${e.message}`),
  });
  const saveDraft = trpc.admin.inboxUpdateDraft.useMutation();
  const approve = trpc.admin.inboxApprove.useMutation({
    onSuccess: (r) => { setMsg(r.detail); setOpenId(null); q.refetch(); },
    onError: (e) => setMsg(`Send failed: ${e.message}`),
  });
  const file = trpc.admin.inboxFile.useMutation({ onSuccess: () => { setOpenId(null); q.refetch(); } });
  const test = trpc.admin.inboxTest.useMutation({
    onSuccess: (r) => setTestResult(r),
    onError: (e) => setMsg(`Test failed: ${e.message}`),
  });

  const rows = (q.data?.rows ?? []) as InboxRow[];
  const open = rows.find((r) => r.id === openId) ?? null;
  const pending = rows.filter((r) => r.status === "drafted" && r.category !== "spam");
  const spamCount = rows.filter((r) => r.status === "drafted" && r.category === "spam").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-[#171E27]">Inbox</h2>
          <p className="text-sm text-gray-500">
            Customer email with replies drafted for you — nothing sends until you tap Send.
            {!q.data?.gmailReady && " · Gmail not connected yet"}
            {q.data?.gmailReady && !q.data?.aiReady && " · AI key not set"}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowTest((s) => !s)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
            {showTest ? "Hide test" : "Test with a pasted email"}
          </button>
          <button onClick={() => poll.mutate()} disabled={poll.isPending} className="rounded-lg bg-[#1E5FB8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1A6FD1] disabled:opacity-50">
            {poll.isPending ? "Checking…" : "Check for new email"}
          </button>
        </div>
      </div>
      {msg && <p className="rounded-lg bg-blue-50 px-4 py-2 text-sm text-[#1E5FB8]">{msg}</p>}

      {showTest && (
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
          <h3 className="font-semibold text-[#171E27]">Try it without connecting Gmail</h3>
          <input value={testFrom} onChange={(e) => setTestFrom(e.target.value)} placeholder="Their email address" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <input value={testSubject} onChange={(e) => setTestSubject(e.target.value)} placeholder="Subject" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <textarea value={testBody} onChange={(e) => setTestBody(e.target.value)} placeholder="Paste the email body here…" rows={5} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <button onClick={() => test.mutate({ fromEmail: testFrom, subject: testSubject, body: testBody })} disabled={test.isPending || !testFrom.trim()} className="rounded-lg bg-[#1E5FB8] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {test.isPending ? "Thinking…" : "Classify + draft"}
          </button>
          {testResult && (
            <div className="space-y-2 rounded-lg bg-gray-50 p-4 text-sm">
              <p><span className="font-semibold">Category:</span> {testResult.category}</p>
              <p><span className="font-semibold">Summary:</span> {testResult.summary}</p>
              <p className="font-semibold">Draft:</p>
              <pre className="whitespace-pre-wrap rounded-lg border border-gray-200 bg-white p-3">{testResult.draft || "(no draft — spam)"}</pre>
            </div>
          )}
        </div>
      )}

      {pending.length === 0 && (
        <p className="rounded-xl border border-dashed border-gray-300 p-8 text-center text-gray-500">
          {q.data?.gmailReady ? "No emails waiting on you. New ones land here every few minutes." : "Connect Gmail in Settings, then new customer emails will appear here with replies already drafted."}
        </p>
      )}

      <div className="space-y-3">
        {pending.map((r) => {
          const cat = INBOX_CATEGORIES[r.category ?? "other"] ?? INBOX_CATEGORIES.other;
          const isOpen = open?.id === r.id;
          return (
            <div key={r.id} className="rounded-xl border border-gray-200 bg-white">
              <button
                className="flex w-full items-start justify-between gap-3 p-4 text-left"
                onClick={() => { setOpenId(isOpen ? null : r.id); setDraftText(r.draft ?? ""); }}
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[#171E27]">{r.fromName || r.fromEmail} <span className="font-normal text-gray-400">· {r.subject}</span></p>
                  <p className="mt-1 truncate text-sm text-gray-500">{r.summary || r.snippet}</p>
                  {r.leadId && <p className="mt-1 text-xs font-semibold text-[#1E5FB8]">Matches job MCC-{String(r.leadId).padStart(4, "0")}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${cat.cls}`}>{cat.label}</span>
              </button>
              {isOpen && (
                <div className="space-y-3 border-t border-gray-100 p-4">
                  {r.snippet && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">{r.snippet}</p>}
                  <textarea
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    rows={10}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    placeholder="Write or edit the reply…"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={async () => {
                        await saveDraft.mutateAsync({ id: r.id, draft: draftText });
                        approve.mutate({ id: r.id });
                      }}
                      disabled={approve.isPending || saveDraft.isPending || !draftText.trim()}
                      className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                    >
                      {approve.isPending ? "Sending…" : "Send reply"}
                    </button>
                    <button
                      onClick={() => saveDraft.mutateAsync({ id: r.id, draft: draftText })}
                      disabled={saveDraft.isPending}
                      className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                      Save draft
                    </button>
                    <button onClick={() => file.mutate({ id: r.id })} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-50">
                      File away
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {spamCount > 0 && <p className="text-xs text-gray-400">{spamCount} spam {spamCount === 1 ? "email" : "emails"} hidden — file them from Gmail as usual.</p>}
    </div>
  );
}

function QuotesTab() {
  const leads = trpc.admin.listLeads.useQuery();
  const [openId, setOpenId] = useState<number | null>(null);

  if (leads.isPending) return <p>Loading…</p>;
  const rows = (leads.data ?? [])
    .filter(
      (r) =>
        !r.finishedAt &&
        !r.invoiceSentAt &&
        !r.paidOnline &&
        !r.paidOfflineAt &&
        safeParse(r.quoteJson)?.quoteOnly &&
        !parseBooking(r.bookingJson)?.preferredDate,
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id);

  return (
    <div>
      <h2 className="font-display text-xl font-black uppercase tracking-wide text-charcoal">
        Quotes ({rows.length})
      </h2>
      <p className="mt-1 text-sm text-charcoal/70">
        Saved quotes that haven't been booked in yet. Press one, pick a day
        and a time, and it's on the run sheet — or send the invoice if the
        job's already done.
      </p>
      {rows.length === 0 ? (
        <p className="mt-6 text-charcoal/70">
          No quotes waiting — quotes you save in New quote land here until they're booked in.
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {rows.map((r) => {
            const quote = safeParse(r.quoteJson);
            const booking = parseBooking(r.bookingJson);
            const open = openId === r.id;
            return (
              <li key={r.id} className="border-[1.5px] border-charcoal bg-background">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-mintlight/50"
                  onClick={() => setOpenId(open ? null : r.id)}
                  aria-expanded={open}
                >
                  <span>
                    <span className="font-bold text-charcoal">
                      <ServiceDots kinds={serviceKinds(quote?.input ?? null)} />{" "}
                      MCC-{String(r.id).padStart(4, "0")} · {r.name}
                    </span>
                    <span className="block text-sm text-charcoal/60">
                      {r.suburb || "Suburb n/a"} · quoted {new Date(r.createdAt).toLocaleDateString("en-AU")}
                    </span>
                    <span className="mt-0.5 block text-sm font-semibold text-charcoal/80">
                      {serviceSummary(quote?.input ?? null, booking?.rugPickup ?? false)}
                    </span>
                  </span>
                  <span className="flex items-center gap-4">
                    <span className="font-bold text-charcoal">{money(r.total)}</span>
                    <span className="border border-[#1A6FD1] bg-[#1A6FD1] px-2 py-0.5 text-xs font-bold uppercase text-background">
                      Quote
                    </span>
                  </span>
                </button>
                {open && (
                  <div className="border-t border-charcoal/20 p-4">
                    <p className="text-sm">
                      <strong>Phone:</strong>{" "}
                      {r.phone
                        ? <a href={`tel:${r.phone}`} className="text-forest">{r.phone}</a>
                        : <span className="text-charcoal/50">none</span>}
                      {" · "}
                      <strong>Email:</strong>{" "}
                      {r.email
                        ? <a href={`mailto:${r.email}`} className="text-forest">{r.email}</a>
                        : <span className="text-charcoal/50">none</span>}
                      <LeadEmailEditor id={r.id} email={r.email} />
                    </p>
                    {quote?.payment && (
                      <p className="mt-2 text-sm">
                        <strong>Paying by:</strong> {PAYMENT_LABELS[quote.payment]}
                      </p>
                    )}
                    <QuoteOnlyActions
                      id={r.id}
                      suburb={r.suburb}
                      quoteJson={r.quoteJson}
                      invoiceSentAt={r.invoiceSentAt}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Invoice tab (17 Nov 2026, Ben): real-estate work orders. Pick the agency
// from the saved list — their contact person/phone/email autofill the
// wizard; a new agency or edited details save automatically when the invoice
// is created, so the next job from them is one click. The wizard runs in
// invoice mode: rooms/stains/etc. priced as usual, job lands straight on
// Awaiting payment, invoice emailed to the agency, paperwork addressed to
// the tenant when an "addressed to" name is entered.
function InvoicePanel() {
  const agencies = trpc.admin.listAgencies.useQuery();
  const [selId, setSelIdState] = useState<string | null>(() => sessionStorage.getItem("mcc_invoice_agency"));
  // Persist the pick so a page reload mid-invoice keeps the agency selected.
  const setSelId = (v: string | null) => {
    if (v === null) sessionStorage.removeItem("mcc_invoice_agency");
    else sessionStorage.setItem("mcc_invoice_agency", v);
    setSelIdState(v);
  };
  const [nonce, setNonce] = useState(0);
  const list = agencies.data ?? [];
  const sel = selId === "new" ? null : (list.find((a) => a.id === selId) ?? null);
  const picked = selId !== null;

  if (!picked) {
    return (
      <div className="max-w-lg">
        <p className="mb-4 font-display text-2xl font-black text-charcoal">Which real estate?</p>
        <div className="space-y-2">
          {list.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setSelId(a.id)}
              className="block w-full border-[1.5px] border-charcoal bg-background px-4 py-3 text-left font-bold text-charcoal hover:bg-creamlight"
            >
              {a.name}
              {a.contact && <span className="ml-2 text-sm font-normal text-charcoal/60">{a.contact}</span>}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelId("new")}
            className="block w-full border-[1.5px] border-dashed border-charcoal/50 px-4 py-3 text-left font-bold text-charcoal/60 hover:text-charcoal"
          >
            + New real estate (not listed)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-4 text-sm text-charcoal/60">
        Real estate: <span className="font-bold text-charcoal">{sel ? sel.name : "New (type it in below)"}</span>
        {" · "}
        <button type="button" onClick={() => setSelId(null)} className="font-semibold text-forest underline-offset-2 hover:underline">
          change
        </button>
      </p>
      <Quote
        adminMode
        adminInvoice
        adminAgency
        invoicePreset={{
          agency: sel?.name ?? "",
          contactName: sel?.contact ?? "",
          email: sel?.email ?? "",
          phone: sel?.phone ?? "",
        }}
        key={`${selId}-${nonce}`}
        onStartOver={() => setNonce((n) => n + 1)}
      />
    </div>
  );
}

// Reschedule editor for booked jobs (19 Nov 2026, Benji: "should have a
// button I click to reschedule someone"). Day + slot picker fed by the same
// availability query as the public calendar; the server re-validates with
// the job's own span excluded so it can't block its own move. Everything
// else on the booking (payment, notes, work order, stored jobMinutes) is
// untouched; the customer gets a fresh confirmation unless unticked.
// Module-level with its own mutation + state (OwingBadge pattern) so a
// listLeads refresh never wipes it mid-pick.
function RescheduleEditor({ id, suburb, bookingJson }: { id: number; suburb: string | null; bookingJson: string | null }) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState<number | null>(null);
  const [emailConf, setEmailConf] = useState(true);
  const [note, setNote] = useState("");
  let jobMinutes = 60;
  let rugPickup = false;
  try {
    const b = JSON.parse(bookingJson ?? "") as { jobMinutes?: number; rugPickup?: boolean };
    if (b?.jobMinutes) jobMinutes = b.jobMinutes;
    if (b?.rugPickup) rugPickup = true;
  } catch { /* default hour */ }
  const avail = trpc.public.listAvailability.useQuery(
    { town: suburb ?? "", jobMinutes },
    { enabled: open },
  );
  const reschedule = trpc.admin.rescheduleLead.useMutation({
    onSuccess: (r) => {
      setNote(
        `Moved to ${new Date(r.date + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })} · ${TIME_SLOTS[r.slot]}${
          r.confirmation?.emailSent || r.confirmation?.smsSent ? " — customer got the new time" : ""
        }`,
      );
      setOpen(false);
      setDate("");
      setSlot(null);
      utils.admin.listLeads.invalidate();
    },
    onError: (e) => setNote(e.message),
  });
  if (rugPickup) return null; // rug pickups ride the Friday run
  if (!open) {
    return (
      <span>
        <button type="button" className="font-bold text-forest underline" onClick={() => { setOpen(true); setNote(""); }}>
          Reschedule
        </button>
        {note ? <span className="text-charcoal/70"> — {note}</span> : null}
      </span>
    );
  }
  const days = (avail.data ?? []).filter((d) => d.slots.some(Boolean));
  const slotsFor = date ? ((avail.data ?? []).find((d) => d.date === date)?.slots ?? []) : [];
  return (
    <span className="mt-2 block border-[1.5px] border-charcoal/40 bg-mintlight p-3">
      <span className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-bold text-charcoal">
          New day
          <select
            className="input-sharp mt-1 block !py-1.5"
            value={date}
            onChange={(e) => { setDate(e.target.value); setSlot(null); }}
          >
            <option value="">Pick a day…</option>
            {days.map((d) => (
              <option key={d.date} value={d.date}>
                {new Date(d.date + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}
              </option>
            ))}
          </select>
        </label>
        {date && (
          <span className="flex flex-wrap gap-1.5">
            {TIME_SLOTS.map((label, i) =>
              slotsFor[i] ? (
                <button
                  key={i}
                  type="button"
                  className={`border-[1.5px] px-2.5 py-1 text-xs font-bold ${slot === i ? "border-forest bg-forest text-background" : "border-charcoal/40 text-charcoal"}`}
                  onClick={() => setSlot(i)}
                >
                  {label}
                </button>
              ) : null,
            )}
          </span>
        )}
      </span>
      <label className="mt-2 flex items-center gap-2 text-sm font-bold text-charcoal">
        <input type="checkbox" checked={emailConf} onChange={(e) => setEmailConf(e.target.checked)} />
        Email them the new time
      </label>
      <span className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-pill-dark !px-5 !py-2 text-sm"
          disabled={!date || slot === null || reschedule.isPending}
          onClick={() => reschedule.mutate({ id, date, slot: slot!, sendConfirmation: emailConf })}
        >
          {reschedule.isPending ? "Moving…" : "Move the job"}
        </button>
        <button type="button" className="btn-pill !px-5 !py-2 text-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </span>
      {note ? <p className="mt-2 text-sm font-bold text-charcoal/70">{note}</p> : null}
    </span>
  );
}

// "Invoice to" editor for agency jobs (12 Nov 2026): the booking contact is
// the real estate, but the invoice/receipt is made out to the tenant or
// owner and just passes through the agency for payment. Module-level with
// its own mutation + state (OwingBadge pattern) so a listLeads refresh
// never wipes it mid-edit.
function InvoiceToEditor({ id, name, invoiceTo }: { id: number; name: string; invoiceTo?: string | null }) {
  const utils = trpc.useUtils();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const save = trpc.admin.setInvoiceTo.useMutation({
    onSuccess: () => {
      setEditing(false);
      setErr("");
      utils.admin.listLeads.invalidate();
    },
    onError: (e) => setErr(e.message),
  });
  const current = invoiceTo?.trim() || "";
  if (!editing) {
    return (
      <span>
        <strong>Invoice to:</strong> {current || name}
        {current ? <span className="text-charcoal/50">{" "}(emailed to {name})</span> : null}
        <button
          type="button"
          className="ml-2 text-charcoal/50 underline"
          onClick={() => {
            setText(current);
            setErr("");
            setEditing(true);
          }}
        >
          change
        </button>
      </span>
    );
  }
  return (
    <span>
      <strong>Invoice to:</strong>{" "}
      <input
        value={text}
        onChange={(e: ChangeEvent<HTMLInputElement>) => setText(e.target.value)}
        placeholder={name}
        className="w-64 max-w-full border-[1.5px] border-charcoal/40 bg-white px-2 py-1 text-sm"
      />
      <button
        type="button"
        className="btn-pill ml-2 !px-3 !py-1 text-xs"
        disabled={save.isPending}
        onClick={() => save.mutate({ id, invoiceTo: text })}
      >
        {save.isPending ? "Saving…" : "Save"}
      </button>
      <button type="button" className="ml-2 text-xs text-charcoal/50 underline" onClick={() => setEditing(false)}>
        cancel
      </button>
      {current ? (
        <button
          type="button"
          className="ml-2 text-xs text-charcoal/50 underline"
          disabled={save.isPending}
          onClick={() => save.mutate({ id, invoiceTo: "" })}
        >
          clear
        </button>
      ) : null}
      {err && <span className="ml-2 text-xs font-semibold text-[#B91C1C]">{err}</span>}
    </span>
  );
}

/** Agency work order (12 Nov 2026, Ben: "maybe we also have a work order
 *  upload document"): the number prints on the invoice/receipt so the
 *  agency can match payment; the document (photo or PDF) is stored against
 *  the job and opened on demand. Module-level with its own subscriptions —
 *  the OwingBadge rule, so listLeads refreshes can't wipe it mid-edit. */
function WorkOrderEditor({ id, number, doc }: { id: number; number?: string | null; doc?: string | null }) {
  const utils = trpc.useUtils();
  const fileRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = () => utils.admin.listLeads.invalidate();
  const saveNum = trpc.admin.setWorkOrderNumber.useMutation({
    onSuccess: () => {
      setEditing(false);
      setErr("");
      refresh();
    },
    onError: (e) => setErr(e.message),
  });
  const upload = trpc.admin.uploadWorkOrderDoc.useMutation({
    onSuccess: () => {
      setErr("");
      refresh();
    },
    onError: (e) => setErr(e.message),
  });
  const remove = trpc.admin.removeWorkOrderDoc.useMutation({
    onSuccess: () => {
      setErr("");
      refresh();
    },
    onError: (e) => setErr(e.message),
  });
  const current = number?.trim() || "";

  const openDoc = async () => {
    setErr("");
    setBusy(true);
    try {
      const d = await utils.admin.getWorkOrderDoc.fetch({ id });
      const m = d ? /^data:([^;]+);base64,(.+)$/s.exec(d.dataUrl) : null;
      if (!d || !m) {
        setErr("Couldn't open that document — try uploading it again.");
        return;
      }
      const bin = atob(m[2].replace(/\s/g, ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      window.open(URL.createObjectURL(new Blob([bytes], { type: m[1] })), "_blank");
    } catch {
      setErr("Couldn't open that document — try again.");
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErr("");
    try {
      let dataUrl: string;
      if (file.type === "application/pdf") {
        if (file.size > 5 * 1024 * 1024) {
          setErr("That PDF is over 5 MB — send yourself a smaller copy.");
          return;
        }
        dataUrl = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result));
          fr.onerror = () => reject(new Error("unreadable"));
          fr.readAsDataURL(file);
        });
      } else {
        dataUrl = await resizeImage(file);
      }
      upload.mutate({ id, fileName: file.name, dataUrl });
    } catch {
      setErr("Couldn't read that file — use a photo (JPEG/PNG) or a PDF.");
    }
  };

  return (
    <span>
      <strong>Work order:</strong>{" "}
      {editing ? (
        <span>
          <input
            value={text}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setText(e.target.value)}
            placeholder="e.g. 8017a-4358"
            className="w-40 max-w-full border-[1.5px] border-charcoal/40 bg-white px-2 py-1 text-sm"
          />
          <button
            type="button"
            className="btn-pill ml-2 !px-3 !py-1 text-xs"
            disabled={saveNum.isPending}
            onClick={() => saveNum.mutate({ id, number: text })}
          >
            {saveNum.isPending ? "Saving…" : "Save"}
          </button>
          <button type="button" className="ml-2 text-xs text-charcoal/50 underline" onClick={() => setEditing(false)}>
            cancel
          </button>
          {current ? (
            <button
              type="button"
              className="ml-2 text-xs text-charcoal/50 underline"
              disabled={saveNum.isPending}
              onClick={() => saveNum.mutate({ id, number: "" })}
            >
              clear
            </button>
          ) : null}
        </span>
      ) : (
        <span>
          {current || <span className="text-charcoal/50">none</span>}
          <button
            type="button"
            className="ml-2 text-charcoal/50 underline"
            onClick={() => {
              setText(current);
              setErr("");
              setEditing(true);
            }}
          >
            change
          </button>
        </span>
      )}
      {" · "}
      {doc ? (
        <span>
          <button type="button" className="text-charcoal/50 underline" disabled={busy} onClick={openDoc}>
            {busy ? "opening…" : `view ${doc}`}
          </button>
          <button type="button" className="ml-2 text-charcoal/50 underline" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
            replace
          </button>
          <button
            type="button"
            className="ml-2 text-charcoal/50 underline"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm("Remove the work order document from this job?")) remove.mutate({ id });
            }}
          >
            remove
          </button>
        </span>
      ) : (
        <button type="button" className="text-charcoal/50 underline" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
          {upload.isPending ? "uploading…" : "attach document"}
        </button>
      )}
      <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={pickFile} />
      {err && <span className="ml-2 text-xs font-semibold text-[#B91C1C]">{err}</span>}
    </span>
  );
}

function DotLegend() {


  return (
    <span className="inline-flex flex-wrap items-center gap-3 text-xs font-semibold text-charcoal/60">
      {(["rug", "carpet", "lounge"] as ServiceKind[]).map((k) => (
        <span key={k} className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: DOT_COLORS[k] }} />
          {DOT_LABELS[k]}
        </span>
      ))}
    </span>
  );
}

const TOKEN_KEY = "mcc_admin_token";

type Tab = "overview" | "runsheet" | "inbox" | "leads" | "quotes" | "owing" | "newquote" | "invoice" | "finished" | "clients" | "flood" | "availability" | "subscribers" | "newsletter" | "discounts" | "settings";

const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "runsheet", label: "Run sheet" },
  { key: "inbox", label: "Inbox" },
  { key: "leads", label: "Jobs" },
  { key: "quotes", label: "Quotes" },
  { key: "owing", label: "Awaiting payment" },
  { key: "newquote", label: "New quote" },
  { key: "invoice", label: "Invoice" },
  { key: "finished", label: "Finished jobs" },
  { key: "clients", label: "Clients" },
  { key: "flood", label: "Flood reports" },
  { key: "availability", label: "Availability" },
  { key: "subscribers", label: "Subscribers" },
  { key: "newsletter", label: "Newsletter" },
  { key: "discounts", label: "Discount codes" },
  { key: "settings", label: "Settings" },
];

/** One labelled price input — module-level so typing never remounts it. */
function PriceField({
  label,
  hint,
  value,
  onChange,
  step = "1",
  prefix = "$",
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (v: number) => void;
  step?: string;
  prefix?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-bold text-charcoal">{label}</span>
      <span className="flex items-center gap-2">
        {prefix && <span className="font-bold text-charcoal/50">{prefix}</span>}
        <input
          type="number"
          min={0}
          step={step}
          className="input-sharp"
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
        />
      </span>
      {hint && <span className="mt-1 block text-xs text-charcoal/50">{hint}</span>}
    </label>
  );
}

function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const body = rows.map((r) => headers.map((h) => csvEscape(r[h])).join(","));
  const csv = [headers.join(","), ...body].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Admin() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [password, setPassword] = useState("");
  // Remember the open tab across a page reload — iOS Safari can reload the
  // page during a long send (invoice PDF + email) and without this he lands
  // back on Overview, which felt like "the page collapses you out of it".
  const [tab, setTabState] = useState<Tab>(() => {
    const saved = sessionStorage.getItem("mcc_admin_tab");
    return TABS.some((t) => t.key === saved) ? (saved as Tab) : "overview";
  });
  const setTab = (t: Tab) => {
    sessionStorage.setItem("mcc_admin_tab", t);
    setTabState(t);
  };
  // Remount key for the quote-only calculator — bumps when Ben finishes one
  // quote and starts the next.
  const [quoteKey, setQuoteKey] = useState(0);
  const utils = trpc.useUtils();

  const login = trpc.admin.login.useMutation({
    onSuccess: (r) => {
      localStorage.setItem(TOKEN_KEY, r.token);
      setToken(r.token);
    },
  });

  const stats = trpc.admin.stats.useQuery(undefined, {
    enabled: Boolean(token),
    retry: false,
    // A refetch resolving re-renders Admin — and because the tab components
    // below are nested function declarations, a parent re-render REMOUNTS the
    // active tab and wipes its state (expanded rows, typed text). Never
    // refetch on focus.
    refetchOnWindowFocus: false,
  });

  if (token && stats.error?.data?.code === "UNAUTHORIZED") {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
  }

  if (!token) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-creamlight px-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            login.mutate({ password });
          }}
          className="offset-shadow w-full max-w-sm border-[1.5px] border-charcoal bg-background p-8"
        >
          <p className="font-display text-2xl font-black text-charcoal">Marshall's admin</p>
          <label htmlFor="pw" className="mb-2 mt-6 block font-bold text-charcoal">
            Password
          </label>
          <input
            id="pw"
            type="password"
            className="input-sharp"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
          {login.isError && (
            <p className="mt-2 text-sm font-semibold text-destructive" role="alert">
              Wrong password.
            </p>
          )}
          <button type="submit" className="btn-pill mt-6 w-full" disabled={login.isPending}>
            {login.isPending ? "Checking…" : "Sign in"}
          </button>
          <p className="mt-4 text-center">
            <Link to="/" className="text-sm text-forest">← Back to the site</Link>
          </p>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-creamlight">
      <header className="border-b-[1.5px] border-charcoal bg-charcoal text-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-6">
          <p className="font-display text-xl font-black">
            Marshall's <span className="not-italic text-mint">admin</span>
          </p>
          <div className="flex items-center gap-4">
            <Link to="/" className="text-sm text-mint no-underline hover:underline">
              View site
            </Link>
            <button
              type="button"
              className="text-sm text-background/70 hover:text-mint"
              onClick={() => {
                localStorage.removeItem(TOKEN_KEY);
                setToken(null);
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <nav className="border-b-[1.5px] border-charcoal bg-background" aria-label="Admin sections">
        <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 md:px-6">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`whitespace-nowrap border-b-4 px-4 py-3 font-bold ${
                tab === t.key
                  ? "border-forest text-forest"
                  : "border-transparent text-charcoal/60 hover:text-charcoal"
              }`}
            >
              {t.label}
              {t.key === "owing" && <OwingBadge />}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-6xl px-4 py-10 md:px-6">
        {tab === "overview" && <Overview onGo={setTab} />}
        {tab === "runsheet" && <RunSheet />}
        {tab === "inbox" && <InboxTab />}
        {tab === "leads" && <Leads />}
        {tab === "quotes" && <QuotesTab />}
        {tab === "owing" && <AwaitingPayment />}
        {tab === "newquote" && <NewQuotePanel key={quoteKey} onStartOver={() => setQuoteKey((k) => k + 1)} />}
        {tab === "invoice" && <InvoicePanel />}
        {tab === "finished" && <FinishedWithFloods />}
        {tab === "clients" && <Clients />}
        {tab === "flood" && <FloodReports />}
        {tab === "availability" && <Availability />}
        {tab === "subscribers" && <Subscribers />}
        {tab === "newsletter" && <NewsletterTab />}
        {tab === "discounts" && <Discounts />}
        {tab === "settings" && <Settings />}
      </main>
    </div>
  );

  function Overview({ onGo }: { onGo: (t: Tab) => void }) {
    const s = trpc.admin.stats.useQuery();
    if (s.isPending) return <p>Loading…</p>;
    if (s.isError) return <p className="text-destructive">Couldn't load stats.</p>;
    const d = s.data;
    return (
      <div>
        <FloodGearWatch onGo={onGo} />

        <div className="grid gap-px border-[1.5px] border-charcoal bg-charcoal sm:grid-cols-2 lg:grid-cols-4">
          {[
            { n: d.activeSubscribers, label: "Active subscribers", tab: "subscribers" as Tab },
            { n: d.newEnquiries, label: "New enquiries to action", tab: "leads" as Tab },
            { n: d.bookedUpcoming, label: "Booked & coming up", tab: "runsheet" as Tab },
            { n: d.leadsThisMonth, label: "Leads this month", tab: "leads" as Tab },
            { n: d.campaignsSent, label: "Campaigns sent", tab: "newsletter" as Tab },
          ].map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onGo(c.tab)}
              className="bg-background p-6 text-left hover:bg-mintlight"
            >
              <p className="font-display text-4xl font-black text-forest">{c.n}</p>
              <p className="mt-1 font-semibold text-charcoal/70">{c.label}</p>
            </button>
          ))}
        </div>

        <MonthlyTracker />

        {!d.smtpConfigured && (
          <div className="mt-6 border-[1.5px] border-charcoal bg-cream p-5">
            <p className="font-bold text-charcoal">Email sending isn't set up yet.</p>
            <p className="mt-1 text-charcoal/80">
              Subscriber emails are being collected and stored — but to send the monthly
              newsletter from here, add your Gmail app password in{" "}
              <button type="button" onClick={() => onGo("settings")} className="font-bold text-forest underline">
                Settings
              </button>
              . Until then you can export the list as a CSV and send from your own email.
            </p>
          </div>
        )}

        <PriceWatch />

        <div className="mt-8 border-[1.5px] border-charcoal bg-background p-6">
          <h2 className="font-display text-xl font-black text-charcoal">Monthly rhythm</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-charcoal/80">
            <li>Check <strong>Quote leads</strong> and call the new ones.</li>
            <li>Write this month's deal in <strong>Newsletter</strong> — send yourself a test first.</li>
            <li>Send it to the list. Done for the month.</li>
          </ol>
        </div>
      </div>
    );
  }

  function PriceWatch() {
    const report = trpc.admin.priceWatch.useQuery();
    const run = trpc.admin.priceWatchRun.useMutation({
      onSuccess: () => utils.admin.priceWatch.invalidate(),
    });
    const r = report.data;
    return (
      <div className="mt-6 border-[1.5px] border-charcoal bg-background p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-black text-charcoal">
            BFYB price watch
          </h2>
          <button
            type="button"
            className="btn-pill-dark !px-5 !py-2 text-sm"
            disabled={run.isPending}
            onClick={() => run.mutate()}
          >
            {run.isPending ? "Checking their site…" : "Run check now"}
          </button>
        </div>
        <p className="mt-1 text-sm text-charcoal/60">
          Reads Bang For Ya Buck's live calculator once a day and confirms every
          quote stays at least {BFYB_UNDERCUT_PERCENT}% under theirs — easing to
          {" "}{BFYB_UNDERCUT_MIN_PERCENT}% on jobs over ${BFYB_UNDERCUT_TAPER_FROM}. If they move
          a price and your email is set up, you'll get a message about it.
        </p>
        {report.isPending ? (
          <p className="mt-4 text-charcoal/70">Loading…</p>
        ) : !r ? (
          <p className="mt-4 text-charcoal/70">No check has run yet — hit the button.</p>
        ) : (
          <>
            <p className="mt-4 text-sm text-charcoal/60">
              Last checked {new Date(r.checkedAt).toLocaleString("en-AU")}
            </p>
            {!r.fetchOk ? (
              <p className="mt-3 border-[1.5px] border-destructive p-3 text-sm font-semibold text-destructive" role="alert">
                Couldn't reach their site this time ({r.error}). It retries daily — if this
                persists for days, their calculator page may have moved.
              </p>
            ) : r.drifts.length === 0 ? (
              <p className="mt-3 border-[1.5px] border-forest bg-mintlight p-3 text-sm font-semibold text-forest" role="status">
                Their live prices match our model — and every reference job is at
                least {BFYB_UNDERCUT_PERCENT}% under theirs (easing to {BFYB_UNDERCUT_MIN_PERCENT}% over ${BFYB_UNDERCUT_TAPER_FROM}).
              </p>
            ) : (
              <ul className="mt-3 space-y-1.5 border-[1.5px] border-charcoal bg-cream p-4 text-sm font-semibold text-charcoal" role="alert">
                {r.drifts.map((d, i) => (
                  <li key={i}>• {d}</li>
                ))}
              </ul>
            )}
            {r.margins.length > 0 && (
              <div className="mt-4 overflow-x-auto border-[1.5px] border-charcoal/30">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-charcoal/20 bg-creamlight text-left">
                      <th className="p-2.5">Reference job</th>
                      <th className="p-2.5">Us</th>
                      <th className="p-2.5">BFYB live</th>
                      <th className="p-2.5">Ours as % of theirs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.margins.map((m) => (
                      <tr key={m.label} className="border-b border-charcoal/10">
                        <td className="p-2.5">{m.label}</td>
                        <td className="p-2.5 font-semibold">
                          {money(m.ours)}
                          {m.oursList > m.ours && (
                            <span className="block text-xs font-normal text-charcoal/60">
                              list {money(m.oursList)} — auto-discounted
                            </span>
                          )}
                        </td>
                        <td className="p-2.5">{money(m.theirs)}</td>
                        <td className={`p-2.5 font-bold ${m.pctOfTheirs <= 95 ? "text-forest" : "text-destructive"}`}>
                          {m.pctOfTheirs}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  function RunSheet() {
    const todaySydney = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
    const [date, setDate] = useState(todaySydney);
    const q = trpc.admin.daySchedule.useQuery({ date });
    const d = q.data;

    const shift = (days: number) => {
      const base = new Date(`${date}T12:00:00`);
      base.setDate(base.getDate() + days);
      setDate(base.toLocaleDateString("en-CA"));
    };

    return (
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-black text-charcoal">Run sheet</h2>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-pill-dark !px-4 !py-1.5 text-sm" onClick={() => shift(-1)}>←</button>
            <input
              type="date"
              className="input-sharp max-w-44 !py-1.5"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
            <button type="button" className="btn-pill-dark !px-4 !py-1.5 text-sm" onClick={() => shift(1)}>→</button>
            <button type="button" className="btn-pill !px-4 !py-1.5 text-sm" onClick={() => setDate(todaySydney)}>Today</button>
          </div>
        </div>
        <p className="mt-1 text-sm text-charcoal/70">
          {longDateLabel(date)} — your whole day, mapped from home and back.
        </p>

        {q.isPending && <p className="mt-6">Loading…</p>}

        {d && d.jobs.length === 0 && d.pickups.length === 0 && (
          <div className="mt-6 border-[1.5px] border-charcoal bg-creamlight p-6 text-center">
            <p className="font-display text-xl font-black text-charcoal">Nothing booked — the day's yours.</p>
            <p className="mt-1 text-sm text-charcoal/70">New bookings land here the moment they're made.</p>
          </div>
        )}

        {d && d.jobs.length > 0 && (
          <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-[1.5px] border-charcoal bg-mintlight p-4">
              <p className="font-bold text-charcoal">
                Leave home {d.leaveHomeMin !== null ? clockLabel(d.leaveHomeMin) : "—"}
                {" · "}{d.jobs.length} job{d.jobs.length > 1 ? "s" : ""}
                {" · "}home by {d.arriveHomeMin !== null ? clockLabel(d.arriveHomeMin) : "—"}
              </p>
              {d.mapsUrl && (
                <a href={d.mapsUrl} target="_blank" rel="noreferrer" className="btn-pill !px-5 !py-2 text-sm">
                  Open today's route in Google Maps
                </a>
              )}
            </div>

            <ol className="mt-6 space-y-0">
              <li className="flex items-center gap-3 py-2">
                <span className="text-xl" aria-hidden="true">🏠</span>
                <p className="font-bold text-charcoal">
                  {d.leaveHomeMin !== null ? clockLabel(d.leaveHomeMin) : ""} — leave home
                  <span className="block text-sm font-semibold text-charcoal/60">35 Campion Parade · gear loaded, bottles filled</span>
                </p>
              </li>
              {d.jobs.map((j, i) => (
                <li key={j.id}>
                  <p className="py-2 pl-1 text-sm font-semibold text-charcoal/60">
                    🚗 {d.legs[i].minutes} min drive{d.legs[i].from !== "Home" ? ` from ${d.legs[i].from}` : ""} to {j.town}
                    {d.legs[i].slackMin !== null && d.legs[i].slackMin > 5 && ` · ${d.legs[i].slackMin} min to spare`}
                  </p>
                  <div className="border-[1.5px] border-charcoal bg-background p-5 offset-shadow-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-display text-2xl font-black text-forest">
                        {clockLabel(j.startMin)} – {clockLabel(j.endMin)}
                      </p>
                      <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-charcoal">
                        {/* 5 Dec 2026 (Benji): price as a highlighted chip so
                            what each job is worth jumps off the run sheet. */}
                        <span className="border-[1.5px] border-charcoal bg-[#C5E3F8] px-2.5 py-1 font-display text-lg font-black text-charcoal offset-shadow-sm">
                          {money(j.total)}
                        </span>
                        {j.paidOnline || j.paidOfflineAt
                          ? "paid ✓"
                          : j.payment === "invoice"
                            ? "invoice after"
                            : j.payment === "payid"
                              ? "PayID"
                              : j.payment === "bank-transfer"
                                ? "bank transfer"
                                : j.payment === "pay-now"
                                  ? "paying online"
                                  : "pay on the day"}
                      </p>
                    </div>
                    <p className="mt-1 text-lg font-bold text-charcoal">
                      <ServiceDots kinds={j.kinds ?? []} /> {j.name}{" "}
                      <span className="text-sm font-semibold text-charcoal/50">{j.ref}</span>
                    </p>
                    {(j.where || j.town) && (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.where || j.town)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-block border-[1.5px] border-forest/40 bg-mintlight px-3 py-1.5 text-base font-bold text-forest"
                      >
                        📍 {j.where || j.town}
                      </a>
                    )}
                    <ul className="mt-3 space-y-1 text-sm text-charcoal/85">
                      {j.lines.map((line, li) => (
                        <li key={li}>• {line}</li>
                      ))}
                    </ul>
                    {j.condition && (
                      <p className="mt-2.5 border-[1.5px] border-charcoal/30 bg-creamlight px-3 py-2 text-sm font-semibold text-charcoal/80">
                        🔎 {j.condition}
                      </p>
                    )}
                    {j.extras.length > 0 && (
                      <p className="mt-2.5 border-[1.5px] border-forest/40 bg-mintlight px-3 py-2 text-sm font-bold text-forest">
                        ✚ Extras booked: {j.extras.join(" · ")}
                      </p>
                    )}
                    {j.warning && (
                      <p className="mt-2.5 border-[1.5px] border-[#b45309] bg-[#fef3c7] px-3 py-2 text-sm font-bold text-[#92400e]">
                        🐾 {j.warning}
                      </p>
                    )}
                    {j.notes && (
                      <p className="mt-2.5 text-sm text-charcoal/70">📝 {j.notes}</p>
                    )}
                    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-charcoal/15 pt-3 text-sm text-charcoal/80">
                      <a href={`tel:${j.phone}`} className="font-bold text-forest">📞 {j.phone}</a>
                    </p>
                  </div>
                </li>
              ))}
              <li className="flex items-center gap-3 py-2">
                <span className="text-xl" aria-hidden="true">🏠</span>
                <p className="font-bold text-charcoal">
                  Home by {d.arriveHomeMin !== null ? clockLabel(d.arriveHomeMin) : "—"}
                  <span className="block text-sm font-semibold text-charcoal/60">{d.homeDrive} min drive back · job-done messages go out together at 5:00 PM</span>
                </p>
              </li>
            </ol>
          </>
        )}

        {d && d.pickups.length > 0 && (
          <div className="mt-6 border-[1.5px] border-charcoal bg-creamlight p-4">
            <p className="font-bold text-charcoal">🧺 Rug pick-up run — 3:00 – 5:00 PM</p>
            <ul className="mt-2 space-y-2 text-sm text-charcoal/80">
              {d.pickups.map((p) => (
                <li key={p.id}>
                  <ServiceDots kinds={["rug"]} /> <strong>{p.name}</strong> ({p.ref}) — {p.rugs} · {p.where} ·{" "}
                  <a href={`tel:${p.phone}`} className="font-semibold text-forest">{p.phone}</a>{" "}
                  <span className="inline-block border-[1.5px] border-charcoal bg-[#C5E3F8] px-2 py-0.5 font-display text-base font-black text-charcoal">
                    {money(p.total)}{p.paid ? " · paid ✓" : ""}
                  </span>
                  <span className="block pl-4 text-charcoal/60">
                    Collection: {p.collection}{p.note ? ` · Note: ${p.note}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  function Leads() {
    const leads = trpc.admin.listLeads.useQuery();
    const update = trpc.admin.updateLeadStatus.useMutation({
      onSuccess: () => utils.admin.listLeads.invalidate(),
    });
    const sendConf = trpc.admin.sendConfirmationFor.useMutation({
      onSuccess: (r, v) => {
        setMsgNote((m) => ({
          ...m,
          [v.id]: r.emailSent || r.smsSent
            ? `Confirmation sent by ${[r.emailSent && "email", r.smsSent && "SMS"].filter(Boolean).join(" + ")}${r.detail ? ` (${r.detail})` : ""}`
            : `Couldn't send — ${r.detail || "check Settings"}`,
        }));
        utils.admin.listLeads.invalidate();
      },
      onError: (e, v) => setMsgNote((m) => ({ ...m, [v.id]: e.message })),
    });
    const complete = trpc.admin.completeAndThank.useMutation({
      onSuccess: (r, v) => {
        const receiptNote = r.invoice
          ? r.invoice.sent
            ? `invoice sent${r.invoice.payUrl ? " with card link" : ""}`
            : r.invoice.alreadySent
              ? "invoice already sent"
              : `invoice not sent — ${r.invoice.detail || "check Settings"}`
          : r.receipt?.sent
            ? "receipt sent"
            : r.receipt?.alreadySent
              ? "receipt already sent"
              : `receipt not sent — ${r.receipt?.detail || "check Settings"}`;
        setMsgNote((m) => ({
          ...m,
          [v.id]: `Marked done — ${r.invoice ? "invoice on its way" : `thank-you sent${r.reviewUrlSet ? " with the review link" : " (add your Google review link in Settings to include it)"}`} · ${receiptNote}${r.detail ? ` · ${r.detail}` : ""}`,
        }));
        utils.admin.listLeads.invalidate();
      },
      onError: (e, v) => setMsgNote((m) => ({ ...m, [v.id]: e.message })),
    });
    const sendInv = trpc.admin.sendInvoice.useMutation({
      onSuccess: (r, v) => {
        setMsgNote((m) => ({
          ...m,
          [v.id]: r.invoice.sent
            ? `Invoice sent${r.invoice.payUrl ? " with card pay link" : " (PayID/bank details — no card link)"}`
            : r.invoice.alreadySent
              ? "Invoice already sent for this job"
              : r.invoice.alreadyPaid
                ? "Already paid — no invoice needed"
                : `Couldn't send — ${r.invoice.detail || "check Settings"}`,
        }));
        utils.admin.listLeads.invalidate();
      },
      onError: (e, v) => setMsgNote((m) => ({ ...m, [v.id]: e.message })),
    });
    const markPaid = trpc.admin.markLeadPaid.useMutation({
      onSuccess: (r, v) => {
        const receiptNote = v.paid
          ? r.receipt?.sent
            ? " — receipt sent"
            : r.receipt?.alreadySent
              ? " — receipt was already sent"
              : ` — receipt not sent (${r.receipt?.detail || "check Settings"})`
          : "";
        setMsgNote((m) => ({ ...m, [v.id]: `${v.paid ? "Marked paid ✓" : "Unmarked — back to unpaid"}${receiptNote}` }));
        utils.admin.listLeads.invalidate();
      },
      onError: (e, v) => setMsgNote((m) => ({ ...m, [v.id]: e.message })),
    });
    const deleteLead = trpc.admin.deleteLead.useMutation({
      onSuccess: () => {
        setConfirmDeleteId(null);
        setOpenId(null);
        utils.admin.listLeads.invalidate();
        utils.public.listAvailability.invalidate();
      },
    });
    const finish = trpc.admin.finishLead.useMutation({
      onSuccess: (r, v) => {
        setMsgNote((m) => ({ ...m, [v.id]: `Ticked off — it's in Finished jobs now ✓${r.thankYou ? ` · ${r.thankYou}` : ""}` }));
        utils.admin.listLeads.invalidate();
      },
      onError: (e, v) => setMsgNote((m) => ({ ...m, [v.id]: e.message })),
    });
    const markPickedUp = trpc.admin.markRugPickedUp.useMutation({
      onSuccess: (r, v) => {
        setMsgNote((m) => ({
          ...m,
          [v.id]: v.pickedUp
            ? `Picked up ✓ — "we've got your rugs" ${r.sent?.emailSent ? "emailed" : r.sent?.smsSent ? "texted" : `couldn't send (${r.sent?.detail || "no contact channel"})`} to the customer`
            : "Unmarked — back to waiting on the pickup",
        }));
        utils.admin.listLeads.invalidate();
      },
      onError: (e, v) => setMsgNote((m) => ({ ...m, [v.id]: e.message })),
    });
    const [msgNote, setMsgNote] = useState<Record<number, string>>({});
    const [openId, setOpenId] = useState<number | null>(null);
    const [mapId, setMapId] = useState<number | null>(null);
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

    if (leads.isPending) return <p>Loading…</p>;
    const rows = (leads.data ?? []).filter((r) => !r.finishedAt);
    type Row = (typeof rows)[number];

    // One list, newest bookings at the top (owner call 6 Nov 2026 — order by
    // when the job came in, not the day it's booked for).
    const sorted = rows
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id);
    const todayIso = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local
    const whenOf = (r: Row) => {
      const b = parseBooking(r.bookingJson);
      if (!b?.preferredDate) return null;
      const slotMin =
        b.preferredSlot !== null && b.preferredSlot !== undefined
          ? (SLOT_START_MINUTES[b.preferredSlot] ?? 420)
          : 480;
      return { date: b.preferredDate, sort: `${b.preferredDate}T${String(slotMin).padStart(4, "0")}` };
    };
    // Rug jobs tick off twice: Friday's pickup first, then the Monday
    // return is the real "job finished".
    const rugStage = (r: Row) => {
      const b = parseBooking(r.bookingJson);
      if (!b?.rugPickup || !b.preferredDate) return null;
      return r.pickedUpAt
        ? { stage: "return" as const, due: rugReturnDay(b.preferredDate) }
        : { stage: "pickup" as const, due: b.preferredDate };
    };
    // Needs the owner's attention: the job day's been (or 5pm marked it done)
    // and it hasn't been finished yet. Rug jobs pin on their pickup day for
    // the pickup tick, then again on the Monday for the return tick.
    // Money alert: the job day's been and there's no payment yet. Red badge —
    // OVERDUE once the 5-day terms run out.
    const unpaidAlert = (r: Row) => {
      if (r.paidOnline || r.paidOfflineAt) return null;
      const b = parseBooking(r.bookingJson);
      if (!b?.preferredDate) return null;
      const doneDay = b.rugPickup ? rugReturnDay(b.preferredDate) : b.preferredDate;
      if (doneDay > todayIso) return null;
      const dueIso = paymentDueDay(b);
      return { dueIso, overdue: !!dueIso && dueIso < todayIso };
    };
    const needsTickOff = (r: Row) => {
      if (r.status === "completed") return true;
      const rug = rugStage(r);
      if (rug) return rug.due <= todayIso;
      const w = whenOf(r);
      return !!w && w.date < todayIso;
    };
    const tickOff = sorted.filter(needsTickOff);
    const rest = sorted.filter((r) => !needsTickOff(r));
    const todoCount = tickOff.filter(
      (r) =>
        rugStage(r)?.stage !== "pickup" &&
        !r.paidOnline && !r.paidOfflineAt && !r.invoiceSentAt,
    ).length;

    return (
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-black text-charcoal">
            Jobs ({rows.length})
          </h2>
          <DotLegend />
          <button
            type="button"
            className="btn-pill-dark !px-5 !py-2 text-sm"
            onClick={() =>
              downloadCsv(
                "leads.csv",
                rows.map((r) => ({
                  ref: `MCC-${String(r.id).padStart(4, "0")}`,
                  name: r.name,
                  email: r.email,
                  phone: r.phone,
                  suburb: r.suburb,
                  distanceKm: r.distanceKm,
                  travelFee: r.travelFee,
                  total: r.total,
                  status: r.status,
                  date: new Date(r.createdAt).toLocaleDateString("en-AU"),
                })),
              )
            }
          >
            Export CSV
          </button>
        </div>
        <p className="mt-1 text-sm text-charcoal/70">
          Everything on the go, latest booked first. Tick a job off when it's
          done — if it's paid it goes to <strong>Finished jobs</strong>, if
          not it waits on <strong>Awaiting payment</strong> until the money lands.
        </p>

        {rows.length === 0 ? (
          <p className="mt-6 text-charcoal/70">No jobs on the go — new quotes and bookings land here.</p>
        ) : (
          <>
            {tickOff.length > 0 && (
              <section className="mt-6">
                <h3 className="font-display text-lg font-black uppercase tracking-wide text-[#B91C1C]">
                  Needs tick-off ({tickOff.length})
                  {todoCount > 0 && (
                    <span className="ml-2 text-sm font-bold normal-case tracking-normal text-charcoal/60">
                      {todoCount} still need{todoCount === 1 ? "s" : ""} an invoice or payment first
                    </span>
                  )}
                </h3>
                <ul className="mt-3 space-y-3">{tickOff.map((r) => renderRow(r))}</ul>
              </section>
            )}
            {rest.length > 0 && (
              <ul className="mt-6 space-y-3">{rest.map((r) => renderRow(r))}</ul>
            )}
          </>
        )}
      </div>
    );

    function renderRow(r: Row) {
              const quote = safeParse(r.quoteJson);
              const booking = parseBooking(r.bookingJson);
              const when = whenOf(r);
              // Suburb only gets appended when the address doesn't already
              // include it (Google-style addresses end with it anyway).
              const addr = (r.address ?? "").trim();
              const sub = (r.suburb ?? "").trim();
              const where = addr
                ? sub && !addr.toLowerCase().includes(sub.toLowerCase())
                  ? `${addr}, ${sub}`
                  : addr
                : sub;
              const driveMin = driveMinutesFor(booking?.town || r.suburb, r.distanceKm);
              return (
                <li key={r.id} className="border-[1.5px] border-charcoal bg-background">
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-mintlight/50"
                    onClick={() => setOpenId(openId === r.id ? null : r.id)}
                    aria-expanded={openId === r.id}
                  >
                    <span>
                      <span className="font-bold text-charcoal">
                        <ServiceDots kinds={serviceKinds(quote?.input ?? null)} />{" "}
                        MCC-{String(r.id).padStart(4, "0")} · {r.name}
                      </span>
                      <span className="block text-sm text-charcoal/60">
                        {when && booking
                          ? `${new Date(when.date + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })} · ${
                              booking.rugPickup
                                ? `3–5 PM rug run → back ${new Date(rugReturnDay(booking.preferredDate!) + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}${r.pickedUpAt ? " · picked up ✓" : ""}`
                                : booking.preferredSlot !== null && booking.preferredSlot !== undefined
                                  ? TIME_SLOTS[booking.preferredSlot]
                                  : "time to arrange"
                            } · ${booking.town || r.suburb || ""}`
                          : `${r.suburb || "Suburb n/a"} · quoted ${new Date(r.createdAt).toLocaleDateString("en-AU")}`}
                      </span>
                      {r.address && (
                        <span className="block text-sm text-charcoal/60">📍 {r.address}</span>
                      )}
                      <span className="mt-0.5 block text-sm font-semibold text-charcoal/80">
                        {serviceSummary(quote?.input ?? null, booking?.rugPickup ?? false)}
                      </span>
                      {conditionLine(booking?.condition) && (
                        <span className="block text-sm text-charcoal/60">
                          🔎 {conditionLine(booking?.condition)}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-4">
                      {!when && (
                        <span className="border border-[#1A6FD1] bg-[#1A6FD1] px-2 py-0.5 text-xs font-bold uppercase text-background">
                          Quote only
                        </span>
                      )}
                      {needsTickOff(r) && (
                        <span className="border border-[#B91C1C] bg-[#B91C1C] px-2 py-0.5 text-xs font-bold uppercase text-background">
                          {rugStage(r)?.stage === "pickup" ? "Picked up?" : "Tick off"}
                        </span>
                      )}
                      {r.paidOnline && (
                        <span className="border border-forest bg-forest px-2 py-0.5 text-xs font-bold uppercase text-background">
                          Paid online
                        </span>
                      )}
                      {!r.paidOnline && r.paidOfflineAt && (
                        <span className="border border-forest bg-mintlight px-2 py-0.5 text-xs font-bold uppercase text-forest">
                          Paid ✓
                        </span>
                      )}
                      {unpaidAlert(r) && (
                        <span className={`border px-2 py-0.5 text-xs font-bold uppercase ${unpaidAlert(r)!.overdue ? "border-[#7F1D1D] bg-[#7F1D1D] text-background" : "border-[#B91C1C] bg-[#B91C1C] text-background"}`}>
                          {unpaidAlert(r)!.overdue ? `Overdue — ${money(r.total)}` : `Unpaid — ${money(r.total)}`}
                        </span>
                      )}
                      <span className="font-display text-xl font-black text-forest">{money(r.total)}</span>
                      <span
                        className={`border px-2 py-0.5 text-xs font-bold uppercase ${
                          r.status === "new"
                            ? "border-forest bg-mintlight text-forest"
                            : "border-charcoal/40 text-charcoal/60"
                        }`}
                      >
                        {r.status}
                      </span>
                    </span>
                  </button>
                  {openId === r.id && (
                    <div className="border-t-[1.5px] border-charcoal/20 p-4">
                      {needsTickOff(r) && rugStage(r)?.stage === "pickup" && (
                        <div className="mb-4 border-[1.5px] border-[#B91C1C] bg-background p-4 text-sm">
                          <p className="font-display text-lg font-black text-[#B91C1C]">
                            Rugs in the van?
                          </p>
                          <p className="mt-1 text-charcoal/80">
                            Tick the pickup once they're loaded — the customer gets a quick
                            "we've got your rugs" message. They're due back{" "}
                            <strong>
                              {new Date(rugReturnDay(parseBooking(r.bookingJson)!.preferredDate!) + "T12:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })}
                            </strong>{" "}
                            arvo — the final tick-off (payment + returned) happens then.
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="btn-pill-dark !px-5 !py-2 text-sm"
                              disabled={markPickedUp.isPending}
                              onClick={() => markPickedUp.mutate({ id: r.id, pickedUp: true })}
                            >
                              {markPickedUp.isPending ? "Saving…" : "Rugs picked up ✓"}
                            </button>
                          </div>
                        </div>
                      )}
                      {needsTickOff(r) && rugStage(r)?.stage !== "pickup" && (
                        <div className="mb-4 border-[1.5px] border-[#B91C1C] bg-background p-4 text-sm">
                          <p className="font-display text-lg font-black text-[#B91C1C]">
                            {rugStage(r)?.stage === "return" ? "Rugs returned? Finalise it here." : "Job done? Finalise it here."}
                          </p>
                          <ul className="mt-2 space-y-1.5 text-charcoal/80">
                            <li>
                              {r.paidOnline || r.paidOfflineAt ? "✅" : "⬜"}{" "}
                              <strong>Payment</strong> —{" "}
                              {r.paidOnline
                                ? "paid online ✓"
                                : r.paidOfflineAt
                                  ? `marked paid ${new Date(r.paidOfflineAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })} ✓`
                                  : "not yet — mark it paid below when the money's in"}
                            </li>
                            <li>
                              {r.paidOnline || r.paidOfflineAt ? "✅" : r.invoiceSentAt ? "✅" : "⬜"}{" "}
                              <strong>Invoice</strong> —{" "}
                              {r.paidOnline || r.paidOfflineAt
                                ? "not needed, it's paid"
                                : r.invoiceSentAt
                                  ? `sent ${new Date(r.invoiceSentAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })} ✓`
                                  : "not sent yet — send it below if they're paying later"}
                            </li>
                          </ul>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {!r.paidOnline && !r.paidOfflineAt && !r.invoiceSentAt && (
                              <button
                                type="button"
                                className="btn-pill !px-5 !py-2 text-sm"
                                disabled={sendInv.isPending}
                                onClick={() => sendInv.mutate({ id: r.id })}
                              >
                                Send invoice
                              </button>
                            )}
                            {!r.paidOnline && !r.paidOfflineAt && (
                              <button
                                type="button"
                                className="btn-pill !px-5 !py-2 text-sm"
                                disabled={markPaid.isPending}
                                onClick={() => markPaid.mutate({ id: r.id, paid: true })}
                              >
                                Payment received
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-pill-dark !px-5 !py-2 text-sm"
                              disabled={finish.isPending}
                              onClick={() => finish.mutate({ id: r.id })}
                            >
                              {finish.isPending
                                ? "Ticking off…"
                                : rugStage(r)?.stage === "return"
                                  ? "Tick off — rugs returned ✓"
                                  : "Tick off — job finished ✓"}
                            </button>
                          </div>
                          <p className="mt-2 text-xs text-charcoal/60">
                            Tick-off moves it on — paid jobs go to Finished jobs, unpaid
                            ones to Awaiting payment. It only works once the job's paid
                            or an invoice has gone out — so nothing slips through unpaid.
                            {rugStage(r)?.stage === "return" &&
                              " The customer's thank-you + review ask goes out when you tick it off."}
                          </p>
                        </div>
                      )}
                      <p className="text-sm">
                        <strong>Phone:</strong>{" "}
                        <a href={`tel:${r.phone}`} className="text-forest">{r.phone}</a>
                        {" · "}
                        <strong>Email:</strong>{" "}
                        {r.email
                          ? <a href={`mailto:${r.email}`} className="text-forest">{r.email}</a>
                          : <span className="text-charcoal/50">none</span>}
                        <LeadEmailEditor id={r.id} email={r.email} />
                      </p>
                      {/* Quote-only rows (no booking date): book it in, or
                          invoice it if the job's already done — the server
                          stamps finishedAt and moves it to Awaiting payment
                          (17 Nov 2026, Ben). */}
                      {!when && !r.paidOnline && !r.paidOfflineAt && (
                        <QuoteOnlyActions
                          id={r.id}
                          suburb={r.suburb}
                          quoteJson={r.quoteJson}
                          invoiceSentAt={r.invoiceSentAt}
                        />
                      )}
                      {where && (
                        <div className="mt-3 border-[1.5px] border-charcoal/40 bg-creamlight p-3">
                          <p className="text-sm">
                            <strong>📍 Where:</strong> {where}
                            <span className="text-charcoal/60">
                              {" "}· {driveMin > 0 ? `about ${driveMin} min from home` : "in town — about 10 min from home"}
                            </span>
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <a
                              href={`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(HOME_BASE.address)}&destination=${encodeURIComponent(where)}&travelmode=driving`}
                              target="_blank"
                              rel="noreferrer"
                              className="btn-pill !px-5 !py-2 text-sm no-underline"
                            >
                              🧭 Directions from home
                            </a>
                            <button
                              type="button"
                              className="btn-pill-dark !px-5 !py-2 text-sm"
                              onClick={() => setMapId(mapId === r.id ? null : r.id)}
                            >
                              {mapId === r.id ? "Hide map" : "Show map"}
                            </button>
                          </div>
                          {mapId === r.id && (
                            <iframe
                              title={`Map to ${where}`}
                              src={`https://maps.google.com/maps?q=${encodeURIComponent(where)}&output=embed`}
                              className="mt-3 h-56 w-full border-[1.5px] border-charcoal"
                              loading="lazy"
                            />
                          )}
                        </div>
                      )}
                      {quote?.breakdown?.lines && (
                        <ul className="mt-3 space-y-1 text-sm">
                          {quote.breakdown.lines.map((l: { label: string; amount: number }, i: number) => (
                            <li key={i} className="flex justify-between">
                              <span>{l.label}</span>
                              <span>{money(l.amount)}</span>
                            </li>
                          ))}
                          {(
                            [
                              ["Bulk rug discount", quote.breakdown.rugDiscount],
                              ["2-cleans-a-year plan", quote.breakdown.maintenanceDiscount],
                              ["Discount code", quote.breakdown.codeDiscount],
                              ["Volume discount", quote.breakdown.volumeDiscount],
                              ["Price-beat discount", quote.breakdown.undercutDiscount],
                            ] as [string, number | undefined][]
                          )
                            .filter(([, v]) => (v ?? 0) > 0)
                            .map(([label, v]) => (
                              <li key={label} className="flex justify-between text-[#15803D]">
                                <span>{label}</span>
                                <span>−{money(v!)}</span>
                              </li>
                            ))}
                          <li className="flex justify-between border-t pt-1">
                            <span>Travel</span>
                            <span>{money(quote.breakdown.travelFee)}</span>
                          </li>
                        </ul>
                      )}
                      {booking && (
                        <div className="mt-4 border-[1.5px] border-charcoal/40 bg-creamlight p-4 text-sm">
                          <p className="font-bold text-charcoal">Booking details</p>
                          <ul className="mt-2 space-y-1 text-charcoal/80">
                            {booking.preferredDate && booking.rugPickup ? (
                              <li>
                                <strong>Rug pickup:</strong>{" "}
                                {new Date(booking.preferredDate + "T12:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })}
                                {" · 3:00 – 5:00 PM → back "}
                                {new Date(rugReturnDay(booking.preferredDate) + "T12:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })}
                              </li>
                            ) : booking.preferredDate && booking.preferredSlot !== null && booking.preferredSlot !== undefined ? (
                              <li>
                                <strong>Requested:</strong>{" "}
                                {new Date(booking.preferredDate + "T12:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })}
                                {" · "}{TIME_SLOTS[booking.preferredSlot]}
                              </li>
                            ) : (
                              <li><strong>Requested:</strong> call to arrange a time</li>
                            )}
                            {booking.rugPickup && booking.preferredDate && (
                              <li>
                                <strong>Picked up:</strong>{" "}
                                {r.pickedUpAt
                                  ? `${new Date(r.pickedUpAt).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })} ✓`
                                  : "not yet — tick it off on the day"}
                                {!!r.pickedUpAt && (
                                  <button
                                    type="button"
                                    className="ml-2 text-charcoal/50 underline"
                                    onClick={() => markPickedUp.mutate({ id: r.id, pickedUp: false })}
                                  >
                                    undo
                                  </button>
                                )}
                              </li>
                            )}
                            {!!booking.jobMinutes && !booking.rugPickup && (
                              <li>
                                <strong>Time on site:</strong> ~{(Math.round((booking.jobMinutes / 60) * 2) / 2).toString().replace(/\.5$/, "½")} hours
                                {" — "}blocks {slotsNeededFor(booking.jobMinutes)} slot{slotsNeededFor(booking.jobMinutes) > 1 ? "s" : ""}
                                {booking.town ? ` · ${booking.town}` : ""}
                              </li>
                            )}
                            {booking.secondVisit && (
                              <li>
                                <strong>Plan — clean 2 booked:</strong>{" "}
                                {new Date(booking.secondVisit.date + "T12:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short" })}
                                {" · "}{TIME_SLOTS[booking.secondVisit.slot]}
                                {" (in the schedule as its own booking)"}
                              </li>
                            )}
                            {booking.purpose && <li><strong>Occasion:</strong> {PURPOSE_LABELS[booking.purpose]}</li>}
                            {booking.recommended && <li><strong>Recommended level:</strong> {booking.recommended}{booking.condition?.stainTypes?.length ? ` · stains: ${booking.condition.stainTypes.join(", ")}` : ""}</li>}
                            {booking.access?.method && (
                              <li>
                                <strong>{booking.rugPickup ? "Collection:" : "Access:"}</strong>{" "}
                                {booking.rugPickup
                                  ? (RUG_PICKUP_LABELS[booking.access.method] ?? ACCESS_LABELS[booking.access.method])
                                  : ACCESS_LABELS[booking.access.method]}
                                {booking.access.method === "agent" && booking.access.agency ? ` — ${booking.access.agency}` : ""}
                                {booking.access.method === "lockbox" && booking.access.spot ? ` — ${booking.access.spot}${booking.access.code ? ` (code ${booking.access.code})` : ""}` : ""}
                                {booking.access.method === "someone-else" && booking.access.name ? ` — ${booking.access.name} (${booking.access.mobile})` : ""}
                                {booking.access.method === "leave-out" && booking.access.spot ? ` — ${booking.access.spot}` : ""}
                                {booking.access.parking ? ` · parking: ${booking.access.parking === "close" ? "close" : "stairs/long carry"}` : ""}
                              </li>
                            )}
                            {booking.payment && <li><strong>Payment:</strong> {PAYMENT_LABELS[booking.payment]}</li>}
                            {booking.confirmBy && <li><strong>Confirm by:</strong> {CONFIRM_LABELS[booking.confirmBy]}</li>}
                            {booking.notes && <li><strong>Notes:</strong> {booking.notes}</li>}
                            <li><InvoiceToEditor id={r.id} name={r.name} invoiceTo={booking.invoiceTo} /></li>
                            <li><WorkOrderEditor id={r.id} number={booking.workOrderNumber} doc={booking.workOrderDoc} /></li>
                            <li><RescheduleEditor id={r.id} suburb={r.suburb} bookingJson={r.bookingJson} /></li>
                          </ul>
                        </div>
                      )}
                      {booking && (
                        <div className="mt-4 border-[1.5px] border-charcoal/40 bg-creamlight p-4 text-sm">
                          <p className="font-bold text-charcoal">Payment</p>
                          <p className="mt-1 text-charcoal/80">
                            {r.paidOnline
                              ? "Paid online by card ✓ — Stripe matched it to this job automatically."
                              : r.paidOfflineAt
                                ? `Marked paid ${new Date(r.paidOfflineAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })} ✓`
                                : booking.payment === "pay-now"
                                  ? "Paying online — Stripe marks this itself the moment the card goes through."
                                  : booking.payment === "payid"
                                    ? `PayID — watch Hnry for ${money(r.total)} with reference MCC-${String(r.id).padStart(4, "0")} (their confirmation asks them to quote it).`
                                    : booking.payment === "bank-transfer"
                                      ? `Bank transfer — watch Hnry for ${money(r.total)} with reference MCC-${String(r.id).padStart(4, "0")}.`
                                      : booking.payment === "invoice"
                                        ? `Invoice terms — watch Hnry/the bank for ${money(r.total)} with reference MCC-${String(r.id).padStart(4, "0")} (the invoice asks them to quote it).`
                                        : `Pay on the day — cash or PayID to ${BUSINESS.payId}, reference MCC-${String(r.id).padStart(4, "0")}.`}
                          </p>
                          {(() => {
                            if (!booking?.preferredDate || r.paidOnline || r.paidOfflineAt) return null;
                            const doneDay = booking.rugPickup ? rugReturnDay(booking.preferredDate) : booking.preferredDate;
                            if (doneDay > todayIso && !r.invoiceSentAt) return null; // job hasn't happened yet
                            const dueIso = paymentDueDay(booking);
                            if (!dueIso) return null;
                            const days = Math.round(
                              (new Date(dueIso + "T12:00:00").getTime() - new Date(todayIso + "T12:00:00").getTime()) / 86400000,
                            );
                            return (
                              <p className={`mt-1 text-sm font-bold ${days < 0 ? "text-[#B91C1C]" : "text-charcoal/70"}`}>
                                Due by {new Date(dueIso + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}
                                {days < 0
                                  ? ` — ${-days} day${days === -1 ? "" : "s"} OVERDUE`
                                  : days === 0
                                    ? " — today"
                                    : ` — ${days} day${days === 1 ? "" : "s"} left`}
                                {!r.invoiceSentAt && " (no invoice sent yet)"}
                              </p>
                            );
                          })()}
                          {!r.paidOnline && (
                            <button
                              type="button"
                              className={`mt-3 !px-5 !py-2 text-sm ${r.paidOfflineAt ? "btn-pill-dark" : "btn-pill"}`}
                              disabled={markPaid.isPending}
                              onClick={() => markPaid.mutate({ id: r.id, paid: !r.paidOfflineAt })}
                            >
                              {r.paidOfflineAt ? "Unmark paid (tapped by mistake)" : "Payment received — mark paid"}
                            </button>
                          )}
                        </div>
                      )}
                      {booking && (
                        <div className="mt-4 border-[1.5px] border-charcoal/40 bg-mintlight p-4 text-sm">
                          <p className="font-bold text-charcoal">Customer messages</p>
                          <ul className="mt-2 space-y-1 text-charcoal/80">
                            <li>
                              <strong>Confirmation:</strong>{" "}
                              {r.confirmationSentAt
                                ? `sent ${new Date(r.confirmationSentAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}${r.confirmationDetail ? ` — ${r.confirmationDetail}` : ""}`
                                : r.confirmationDetail || "not sent yet"}
                            </li>
                            <li>
                              <strong>Job-done thanks + review ask:</strong>{" "}
                              {r.followUpSentAt
                                ? `sent ${new Date(r.followUpSentAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}`
                                : booking.rugPickup
                                  ? "goes when you tick off the Monday return"
                                  : "goes automatically at 5:00 PM on the day"}
                            </li>
                            {!r.paidOnline && !r.paidOfflineAt && (
                              <li>
                                <strong>Invoice:</strong>{" "}
                                {r.invoiceSentAt
                                  ? `sent ${new Date(r.invoiceSentAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}`
                                  : "goes automatically at 5:00 PM on the day (unpaid jobs)"}
                              </li>
                            )}
                          </ul>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="btn-pill !px-5 !py-2 text-sm"
                              disabled={sendConf.isPending}
                              onClick={() => sendConf.mutate({ id: r.id })}
                            >
                              {r.confirmationSentAt ? "Resend confirmation" : "Send confirmation"}
                            </button>
                            {!r.paidOnline && !r.paidOfflineAt && !r.invoiceSentAt && (
                              <button
                                type="button"
                                className="btn-pill !px-5 !py-2 text-sm"
                                disabled={sendInv.isPending}
                                onClick={() => sendInv.mutate({ id: r.id })}
                              >
                                Send invoice now
                              </button>
                            )}
                            {!r.followUpSentAt && r.status !== "completed" && (
                              <button
                                type="button"
                                className="btn-pill-dark !px-5 !py-2 text-sm"
                                disabled={complete.isPending}
                                onClick={() => complete.mutate({ id: r.id })}
                              >
                                Job done — send thanks & review ask
                              </button>
                            )}
                          </div>
                          {msgNote[r.id] && (
                            <p className="mt-2 text-sm font-semibold text-forest">{msgNote[r.id]}</p>
                          )}
                        </div>
                      )}
                      <label className="mt-4 flex items-center gap-2 text-sm font-bold">
                        Status:
                        <select
                          className="input-sharp max-w-40 !py-1.5"
                          value={r.status}
                          onChange={(e) =>
                            update.mutate({ id: r.id, status: e.target.value as typeof r.status })
                          }
                        >
                          <option value="new">New</option>
                          <option value="contacted">Contacted</option>
                          <option value="booked">Booked</option>
                          <option value="completed">Completed</option>
                        </select>
                      </label>
                      <div className="mt-4 border-t-[1.5px] border-charcoal/15 pt-4">
                        {confirmDeleteId === r.id ? (
                          <div className="flex flex-wrap items-center gap-3">
                            <p className="text-sm font-bold text-destructive">
                              Delete MCC-{String(r.id).padStart(4, "0")} for good? This can't be undone
                              {r.paidOnline || r.paidOfflineAt ? " — it's marked PAID, so refund them in Stripe/bank first if money moved" : ""}.
                            </p>
                            <button
                              type="button"
                              className="btn-pill-dark !px-5 !py-2 text-sm"
                              disabled={deleteLead.isPending}
                              onClick={() => deleteLead.mutate({ id: r.id })}
                            >
                              {deleteLead.isPending ? "Deleting…" : "Yes, delete it"}
                            </button>
                            <button
                              type="button"
                              className="btn-pill !px-5 !py-2 text-sm"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Keep it
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="text-sm font-bold text-destructive underline-offset-4 hover:underline"
                            onClick={() => setConfirmDeleteId(r.id)}
                          >
                            Delete this booking (double-up, test, cancelled…)
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
    }
  }

  function Availability() {
    const avail = trpc.public.listAvailability.useQuery();
    const blocks = trpc.admin.listBlocks.useQuery();
    const invalidate = () => {
      utils.public.listAvailability.invalidate();
      utils.admin.listBlocks.invalidate();
    };
    const block = trpc.admin.blockSlot.useMutation({ onSuccess: invalidate });
    const unblock = trpc.admin.unblockSlot.useMutation({ onSuccess: invalidate });
    const blockRange = trpc.admin.blockRange.useMutation({ onSuccess: invalidate });
    const unblockDay = trpc.admin.unblockDay.useMutation({ onSuccess: invalidate });
    const [holFrom, setHolFrom] = useState("");
    const [holTo, setHolTo] = useState("");

    if (avail.isPending || blocks.isPending) return <p>Loading…</p>;
    if (avail.isError) return <p className="text-destructive">Couldn't load the calendar.</p>;

    const blockMap = new Map((blocks.data ?? []).map((b) => [`${b.date}:${b.slot}`, b.id]));
    const busy = block.isPending || unblock.isPending || blockRange.isPending || unblockDay.isPending;

    // Days with at least one manual block, for the holiday list.
    const blockedDays = [...new Set((blocks.data ?? []).map((b) => b.date))].sort();

    return (
      <div>
        <h2 className="font-display text-2xl font-black text-charcoal">Your availability</h2>
        <p className="mt-2 max-w-xl text-charcoal/75">
          Tap a time to block it off — customers stop seeing it straight away.{" "}
          <strong>Booked</strong> means a customer has asked for it (check Jobs).{" "}
          Tap a <strong>Blocked</strong> time to open it back up. Customers also can't
          start a job that wouldn't leave enough room for the drive around the day's
          other bookings — that spacing happens automatically.
        </p>

        {/* Holiday / time off — close whole days at once */}
        <div className="mt-6 border-[1.5px] border-charcoal bg-mintlight p-5">
          <h3 className="font-display text-lg font-black text-charcoal">Holiday or time off?</h3>
          <p className="mt-1 text-sm text-charcoal/75">
            Pick the days you're away and bookings close for the whole stretch — nothing
            can be booked until you open the days again.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm font-bold text-charcoal">
              First day away
                              <input
                  type="date"
                  className="input-sharp mt-1 block !py-1.5"
                  value={holFrom}
                  onChange={(e) => setHolFrom(e.target.value)}
                />
            </label>
            <label className="text-sm font-bold text-charcoal">
              Last day away
              <input
                type="date"
                className="input-sharp mt-1 block !py-1.5"
                value={holTo}
                min={holFrom || undefined}
                onChange={(e) => setHolTo(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn-pill !px-5 !py-2 text-sm"
              disabled={busy || !holFrom || !holTo}
              onClick={() => blockRange.mutate({ from: holFrom, to: holTo || holFrom })}
            >
              {blockRange.isPending ? "Closing…" : "Close those days"}
            </button>
          </div>
          {blockRange.isSuccess && blockRange.data.days > 0 && (
            <p className="mt-2 text-sm font-semibold text-forest">
              Closed {blockRange.data.days} day{blockRange.data.days > 1 ? "s" : ""} — customers can't book them.
            </p>
          )}
          {blockedDays.length > 0 && (
            <div className="mt-4 border-t-[1.5px] border-charcoal/20 pt-3">
              <p className="text-sm font-bold text-charcoal">Days with time blocked off:</p>
                              <ul className="mt-2 flex flex-wrap gap-2">
                  {blockedDays.map((date) => (
                    <li key={date} className="flex items-center gap-2 border-[1.5px] border-charcoal bg-background px-3 py-1.5 text-sm font-semibold text-charcoal">
                      {new Date(date + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}
                      <button
                        type="button"
                        className="font-bold text-destructive underline-offset-2 hover:underline"
                        disabled={busy}
                        onClick={() => unblockDay.mutate({ date })}
                        title="Open this day back up"
                      >
                        Open
                      </button>
                    </li>
                  ))}
                </ul>
            </div>
          )}
        </div>

        <div className="mt-6 space-y-3">
          {(avail.data ?? []).map((d, di, all) => {
            const label = new Date(d.date + "T12:00:00");
            const monthLabel = label.toLocaleDateString("en-AU", { month: "long", year: "numeric" });
            const prevLabel = di > 0
              ? new Date(all[di - 1].date + "T12:00:00").toLocaleDateString("en-AU", { month: "long", year: "numeric" })
              : null;
            return (
              <div key={d.date}>
                {monthLabel !== prevLabel && (
                  <p className="mb-1 mt-6 text-sm font-bold uppercase tracking-widest text-charcoal/50 first:mt-0">
                    {monthLabel}
                  </p>
                )}
                <div className="border-[1.5px] border-charcoal bg-background p-4">
                <p className="font-bold text-charcoal">
                  {label.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
                  {TIME_SLOTS.map((slotLabel, i) => {
                    const key = `${d.date}:${i}`;
                    const blockId = blockMap.get(key);
                    // occupied = inside a booking's span (or admin-blocked);
                    // slots merely kept clear for drive-time stay "Free" here.
                    const bookedByLead = d.occupied[i] && blockId === undefined;
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={busy || bookedByLead}
                        onClick={() =>
                          blockId !== undefined
                            ? unblock.mutate({ id: blockId })
                            : block.mutate({ date: d.date, slot: i })
                        }
                        className={`border-[1.5px] px-2 py-2 text-xs font-bold transition-colors ${
                          bookedByLead
                            ? "border-forest bg-forest text-background"
                            : blockId !== undefined
                              ? "border-destructive bg-background text-destructive"
                              : "border-charcoal/30 bg-background text-charcoal hover:border-charcoal"
                        }`}
                      >
                        {slotLabel}
                        <span className="block text-[10px] font-semibold uppercase tracking-wide">
                          {bookedByLead ? "Booked" : blockId !== undefined ? "Blocked ✕" : "Free"}
                        </span>
                      </button>
                    );
                  })}
                </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function Subscribers() {
    const subs = trpc.admin.listSubscribers.useQuery();
    const setStatus = trpc.admin.setSubscriberStatus.useMutation({
      onSuccess: () => utils.admin.listSubscribers.invalidate(),
    });
    if (subs.isPending) return <p>Loading…</p>;
    const rows = subs.data ?? [];

    return (
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-black text-charcoal">
            Subscribers ({rows.filter((r) => r.status === "active").length} active)
          </h2>
          <button
            type="button"
            className="btn-pill-dark !px-5 !py-2 text-sm"
            onClick={() =>
              downloadCsv(
                "subscribers.csv",
                rows.map((r) => ({
                  email: r.email,
                  name: r.name,
                  source: r.source,
                  status: r.status,
                  joined: new Date(r.createdAt).toLocaleDateString("en-AU"),
                })),
              )
            }
          >
            Export CSV
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="mt-6 text-charcoal/70">No subscribers yet.</p>
        ) : (
          <div className="mt-6 overflow-x-auto border-[1.5px] border-charcoal">
            <table className="w-full bg-background text-sm">
              <thead>
                <tr className="border-b-[1.5px] border-charcoal bg-creamlight text-left">
                  <th className="p-3">Email</th>
                  <th className="p-3">Name</th>
                  <th className="p-3">Source</th>
                  <th className="p-3">Joined</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-charcoal/10">
                    <td className="p-3">{r.email}</td>
                    <td className="p-3">{r.name ?? "—"}</td>
                    <td className="p-3">{r.source}</td>
                    <td className="p-3">{new Date(r.createdAt).toLocaleDateString("en-AU")}</td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() =>
                          setStatus.mutate({
                            id: r.id,
                            status: r.status === "active" ? "unsubscribed" : "active",
                          })
                        }
                        className={`border px-2 py-0.5 text-xs font-bold uppercase ${
                          r.status === "active"
                            ? "border-forest bg-mintlight text-forest"
                            : "border-charcoal/40 text-charcoal/50"
                        }`}
                      >
                        {r.status}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  function NewsletterTab() {
    const campaigns = trpc.admin.listCampaigns.useQuery();
    const statsQ = trpc.admin.stats.useQuery();
    const [subject, setSubject] = useState("");
    const [body, setBody] = useState("");
    const [testTo, setTestTo] = useState<string>(BUSINESS.email);
    const [result, setResult] = useState("");
    const send = trpc.admin.sendCampaign.useMutation({
      onSuccess: (r) => {
        setResult(
          r.test
            ? `Test sent to ${testTo}.`
            : `Sent to ${r.sent} subscriber${r.sent === 1 ? "" : "s"}${r.failed ? ` (${r.failed} failed)` : ""}.`,
        );
        if (!r.test) {
          setSubject("");
          setBody("");
        }
        utils.admin.listCampaigns.invalidate();
        utils.admin.stats.invalidate();
      },
      onError: (e) => setResult(e.message),
    });

    return (
      <div className="grid gap-10 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-2xl font-black text-charcoal">Write the newsletter</h2>
          {statsQ.data && !statsQ.data.smtpConfigured && (
            <p className="mt-3 border-[1.5px] border-charcoal bg-cream p-3 text-sm text-charcoal/80">
              Sending isn't configured yet — add SMTP details in Settings, or export the
              subscriber CSV and send from your own email.
            </p>
          )}
          <label className="mb-2 mt-5 block font-bold text-charcoal">Subject</label>
          <input
            className="input-sharp"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="October deals — 15% off upholstery this month"
          />
          <label className="mb-2 mt-5 block font-bold text-charcoal">Message</label>
          <textarea
            className="input-sharp min-h-56"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={"G'day —\n\nThis month we're doing…\n\nBook: 0423 581 223"}
          />
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <input
              className="input-sharp max-w-64"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              aria-label="Send test to"
            />
            <button
              type="button"
              className="btn-pill-dark !px-5 !py-2.5 text-sm"
              disabled={send.isPending || !subject || !body}
              onClick={() => send.mutate({ subject, body, testTo })}
            >
              Send me a test
            </button>
            <button
              type="button"
              className="btn-pill !px-5 !py-2.5 text-sm"
              disabled={send.isPending || !subject || !body}
              onClick={() => {
                if (window.confirm(`Send to all ${statsQ.data?.activeSubscribers ?? ""} active subscribers?`)) {
                  send.mutate({ subject, body });
                }
              }}
            >
              {send.isPending ? "Sending…" : "Send to the list"}
            </button>
          </div>
          {result && <p className="mt-3 font-semibold text-forest" role="status">{result}</p>}
        </div>

        <div>
          <h2 className="font-display text-2xl font-black text-charcoal">Past campaigns</h2>
          {campaigns.isPending ? (
            <p className="mt-4">Loading…</p>
          ) : (campaigns.data ?? []).length === 0 ? (
            <p className="mt-4 text-charcoal/70">Nothing sent yet.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {(campaigns.data ?? []).map((c) => (
                <li key={c.id} className="border-[1.5px] border-charcoal bg-background p-4">
                  <p className="font-bold text-charcoal">{c.subject}</p>
                  <p className="text-sm text-charcoal/60">
                    {new Date(c.sentAt).toLocaleDateString("en-AU")} · sent {c.sentCount}/{c.audienceCount}
                    {c.failCount > 0 && ` · ${c.failCount} failed`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  function Discounts() {
    const codes = trpc.admin.listDiscountCodes.useQuery();
    const [code, setCode] = useState("");
    const [percent, setPercent] = useState("10");
    const create = trpc.admin.createDiscountCode.useMutation({
      onSuccess: () => {
        setCode("");
        utils.admin.listDiscountCodes.invalidate();
      },
    });
    const toggle = trpc.admin.setDiscountActive.useMutation({
      onSuccess: () => utils.admin.listDiscountCodes.invalidate(),
    });
    const del = trpc.admin.deleteDiscountCode.useMutation({
      onSuccess: () => utils.admin.listDiscountCodes.invalidate(),
    });

    return (
      <div>
        <h2 className="font-display text-2xl font-black text-charcoal">Discount codes</h2>
        <form
          className="mt-5 flex max-w-lg flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate({ code, percentOff: Number(percent) });
          }}
        >
          <label className="block">
            <span className="mb-1 block text-sm font-bold">Code</span>
            <input
              className="input-sharp w-44 uppercase"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="SPRING15"
              required
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-bold">% off</span>
            <input
              className="input-sharp w-24"
              inputMode="numeric"
              value={percent}
              onChange={(e) => setPercent(e.target.value.replace(/[^0-9]/g, ""))}
              required
            />
          </label>
          <button type="submit" className="btn-pill !px-5 !py-2.5 text-sm" disabled={create.isPending}>
            Create
          </button>
        </form>
        {create.isError && (
          <p className="mt-2 text-sm font-semibold text-destructive">{create.error.message}</p>
        )}

        <ul className="mt-6 max-w-2xl space-y-2">
          {(codes.data ?? []).map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between border-[1.5px] border-charcoal bg-background p-4"
            >
              <span>
                <span className="font-display text-lg font-black text-forest">{c.code}</span>
                <span className="ml-3 text-charcoal/70">{c.percentOff}% off · used {c.uses}×</span>
              </span>
              <span className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggle.mutate({ id: c.id, active: !c.active })}
                  className={`border px-3 py-1 text-xs font-bold uppercase ${
                    c.active ? "border-forest bg-mintlight text-forest" : "border-charcoal/40 text-charcoal/50"
                  }`}
                >
                  {c.active ? "Active" : "Off"}
                </button>
                <button
                  type="button"
                  disabled={del.isPending}
                  onClick={() => {
                    if (window.confirm(`Delete the code ${c.code} for good? It stops working straight away.`)) {
                      del.mutate({ id: c.id });
                    }
                  }}
                  className="border border-destructive/50 px-3 py-1 text-xs font-bold uppercase text-destructive hover:bg-destructive/10 disabled:opacity-40"
                >
                  Delete
                </button>
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  function Prices() {
    const saved = trpc.admin.getRateOverrides.useQuery();
    const [form, setForm] = useState<Rates | null>(null);
    const [editing, setEditing] = useState(false);
    const [pMsg, setPMsg] = useState("");
    const [err, setErr] = useState("");
    const savePrices = trpc.admin.saveRateOverrides.useMutation({
      onSuccess: async (_r, v) => {
        // Prove the save landed: read the card straight back from the
        // server and only call it saved when it matches what we sent.
        const fresh = await utils.admin.getRateOverrides.fetch();
        utils.admin.getRateOverrides.invalidate();
        if (JSON.stringify(fresh ?? null) === JSON.stringify(v.overrides ?? null)) {
          setPMsg(v.overrides
            ? "Saved ✓ — checked against the server and locked in. Every new quote uses these prices from now on."
            : "Saved ✓ — checked and locked in. Every new quote is back on the original prices.");
          setErr("");
          setForm(null);
          setEditing(false);
        } else {
          setErr("Couldn't confirm the save — press Save prices once more.");
        }
      },
      onError: (e) => { setPMsg(""); setErr(e.message); },
    });

    if (saved.isPending) return <p>Loading…</p>;
    const r = form ?? structuredClone(resolveRates((saved.data as RateOverrides | null) ?? null));
    const customised = Boolean(saved.data);

    const set = (fn: (draft: Rates) => void) => {
      const draft = structuredClone(r);
      fn(draft);
      setForm(draft);
      setPMsg("");
      setErr("");
    };
    const startEdit = () => {
      setForm(structuredClone(r));
      setEditing(true);
      setPMsg("");
      setErr("");
    };
    const cancelEdit = () => {
      setForm(null);
      setEditing(false);
      setErr("");
    };
    const was = (orig: number, cur: number, fmt: (n: number) => string = money) =>
      orig !== cur ? `Original: ${fmt(orig)}` : undefined;

    const save = () => {
      const ups = r.carpet.tiers.slice(0, -1).map((t) => t.upTo);
      if (ups.some((u, i) => u <= 0 || (i > 0 && u <= ups[i - 1]))) {
        setErr("The m² steps must go up in order — each one bigger than the last.");
        return;
      }
      const overrides: RateOverrides = {
        minimumCharge: r.minimumCharge,
        carpetTiers: r.carpet.tiers.map((t, i, arr) => ({
          upTo: i === arr.length - 1 ? null : t.upTo,
          perM2: t.perM2,
        })),
        carpetMultiplier: { ...r.carpet.multiplier },
        loungePerSeat: { ...r.lounge.perSeat },
        reclinerPerSeat: r.lounge.reclinerPerSeat,
        mattressBase: { ...r.mattress.base },
        stainCauseFee: { ...r.stainCauseFee },
        petTreatmentFirstRoom: r.petTreatment.firstRoom,
        petTreatmentExtraRoom: r.petTreatment.extraRoom,
        petTreatmentHeavyFirstRoom: r.petTreatmentHeavy.firstRoom,
        petTreatmentHeavyExtraRoom: r.petTreatmentHeavy.extraRoom,
        protectionPerRoom: r.protection.perRoom,
        rugPrices: { ...r.rugPrices },
        rugBulkPercentOff: r.rug.bulkPercentOff,
        travelFreeRadiusKm: r.travel.freeRadiusKm,
        travelPerKmEachWay: r.travel.perKmEachWay,
        travelFlatByTown: { ...r.travel.flatByTown },
        rugPerKm: r.travel.rugPerKm,
        volumeEvery: r.volumeDiscount.every,
        volumeOff: r.volumeDiscount.off,
        maintenanceTwoOff: r.maintenance.two,
      };
      savePrices.mutate({ overrides });
    };

    const card = "border-[1.5px] border-charcoal bg-background p-5";
    const grid = "mt-4 grid gap-4 sm:grid-cols-2";
    const h3 = "font-display text-lg font-black text-charcoal";
    const sub = "mt-1 text-sm text-charcoal/70";

    // ── Locked view: read-only rate card, nothing can change until
    // "Edit prices" is deliberately pressed. ─────────────────────────
    if (!editing) {
      const f2 = (n: number) => `$${n.toFixed(2)}`;
      const townRows = Object.entries(r.travel.flatByTown).map(
        ([t, fee]) => [`Flat fee — ${t[0].toUpperCase()}${t.slice(1)}`, money(fee)] as [string, string],
      );
      const lockedCards: { title: string; rows: [string, string][] }[] = [
        { title: "Minimum charge", rows: [["The least a job can come to", money(r.minimumCharge)]] },
        { title: "Carpet — per square metre", rows: [
          [`First ${r.carpet.tiers[0].upTo} m²`, `${f2(r.carpet.tiers[0].perM2)}/m²`],
          [`Up to ${r.carpet.tiers[1].upTo} m²`, `${f2(r.carpet.tiers[1].perM2)}/m²`],
          [`Up to ${r.carpet.tiers[2].upTo} m²`, `${f2(r.carpet.tiers[2].perM2)}/m²`],
          ["Every m² past that", `${f2(r.carpet.tiers[3].perM2)}/m²`],
        ]},
        { title: "Clean levels", rows: [
          ["Deep clean", `×${r.carpet.multiplier.medium} the standard figure`],
          ["Restoration clean", `×${r.carpet.multiplier.heavy} the standard figure`],
        ]},
        { title: "Lounges", rows: [
          ["Per seat — light", money(r.lounge.perSeat.light)],
          ["Per seat — medium", money(r.lounge.perSeat.medium)],
          ["Per seat — heavy", money(r.lounge.perSeat.heavy)],
          ["Extra per recliner seat", money(r.lounge.reclinerPerSeat)],
        ]},
        { title: "Mattresses", rows: [
          ["Single", money(r.mattress.base.single)],
          ["Double", money(r.mattress.base.double)],
          ["Queen", money(r.mattress.base.queen)],
          ["King", money(r.mattress.base.king)],
        ]},
        { title: "Stain treatment", rows: [
          ["Pet accidents", money(r.stainCauseFee["pet-urine"])],
          ["Food & drink", money(r.stainCauseFee["food-drink"])],
          ["Mud & heavy traffic", money(r.stainCauseFee["mud-traffic"])],
          ["Not sure what it is", money(r.stainCauseFee["not-sure"])],
        ]},
        { title: "Pet treatment & carpet protection", rows: [
          ["Pet odour & urine — first room", money(r.petTreatment.firstRoom)],
          ["Pet odour & urine — each extra room", money(r.petTreatment.extraRoom)],
          ["Pet HEAVY — first room", money(r.petTreatmentHeavy.firstRoom)],
          ["Pet HEAVY — each extra room", money(r.petTreatmentHeavy.extraRoom)],
          ["Pet — through to underlay", "On-site quote"],
          ["Carpet protection — per room", money(r.protection.perRoom)],
        ]},
        { title: "Travel", rows: [
          ["Armidale", "Free"],
          ["Per km each way outside Armidale", f2(r.travel.perKmEachWay)],
          ...townRows.filter(([label]) => !label.toLowerCase().endsWith("armidale")),
        ]},
        { title: "Rugs — pick-up & clean", rows: [
          ...RUG_SIZES.map((s) => [`${s.label} (${s.area})`, money(r.rugPrices[s.id])] as [string, string]),
          ["When 3 or more rugs", `${r.rug.bulkPercentOff}% off`],
        ]},
        { title: "Automatic discounts", rows: [
          ["$ off…", money(r.volumeDiscount.off)],
          ["…for every full $ of the clean (not rugs)", money(r.volumeDiscount.every)],
          ["2-cleans-a-year plan", `${Math.round(r.maintenance.two * 100)}% off every clean`],
        ]},
      ];

      return (
        <section>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-2xl font-black text-charcoal">Prices</h2>
            <span className="border border-forest bg-mintlight px-2 py-0.5 text-xs font-bold uppercase text-forest">
              ✓ Locked in
            </span>
            {customised && (
              <span className="border border-charcoal/40 px-2 py-0.5 text-xs font-bold uppercase text-charcoal/60">
                Custom prices active
              </span>
            )}
          </div>
          <p className={sub}>
            These are the live prices — every new quote on the site uses them. They're locked so
            nothing changes by accident. To change anything, tap <strong>Edit prices</strong>,
            make your changes, then <strong>Save prices</strong> — the save is checked against the
            server and locked in again.
          </p>
          {pMsg && (
            <p className="mt-4 border-[1.5px] border-forest bg-mintlight p-3 text-sm font-bold text-forest" role="status">
              {pMsg}
            </p>
          )}
          <div className="mt-6 space-y-6">
            {lockedCards.map((c) => (
              <div key={c.title} className={card}>
                <h3 className={h3}>{c.title}</h3>
                <dl className="mt-3 grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
                  {c.rows.map(([label, value]) => (
                    <div key={label} className="flex items-baseline justify-between gap-3 border-b border-charcoal/10 pb-1 text-sm">
                      <dt className="text-charcoal/70">{label}</dt>
                      <dd className="font-bold text-charcoal">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <button type="button" className="btn-pill" onClick={startEdit}>
              Edit prices
            </button>
          </div>
        </section>
      );
    }

    // ── Edit view ───────────────────────────────────────────────────
    return (
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-black text-charcoal">Prices — editing</h2>
          <span className="border border-destructive px-2 py-0.5 text-xs font-bold uppercase text-destructive">
            Unlocked
          </span>
        </div>
        <p className={sub}>
          Nothing here is live until you press <strong>Save prices</strong>. The save is checked
          against the server — you'll see "Saved ✓" and the prices lock again. Quotes already sent
          to customers keep the price they were sent at.
        </p>

        <div className="mt-6 space-y-6">
          <div className={card}>
            <h3 className={h3}>Minimum charge</h3>
            <p className={sub}>The least a job can come to — covers the truck and the trip.</p>
            <div className={grid}>
              <PriceField label="Minimum charge" value={r.minimumCharge}
                hint={was(DEFAULT_RATES.minimumCharge, r.minimumCharge)}
                onChange={(v) => set((d) => { d.minimumCharge = v; })} />
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Carpet — per square metre</h3>
            <p className={sub}>
              Stepped rates: the bigger the house, the cheaper each metre gets. Each step prices
              only its own metres — like tax brackets.
            </p>
            <div className={grid}>
              <PriceField label="First step — up to this many m²" step="1" prefix=""
                value={r.carpet.tiers[0].upTo}
                onChange={(v) => set((d) => { d.carpet.tiers[0].upTo = v; })} />
              <PriceField label="…at $ per m²" step="0.05" value={r.carpet.tiers[0].perM2}
                hint={was(DEFAULT_RATES.carpet.tiers[0].perM2, r.carpet.tiers[0].perM2, (n) => `$${n.toFixed(2)}`)}
                onChange={(v) => set((d) => { d.carpet.tiers[0].perM2 = v; })} />
              <PriceField label="Second step — up to this many m²" step="1" prefix=""
                value={r.carpet.tiers[1].upTo}
                onChange={(v) => set((d) => { d.carpet.tiers[1].upTo = v; })} />
              <PriceField label="…at $ per m²" step="0.05" value={r.carpet.tiers[1].perM2}
                hint={was(DEFAULT_RATES.carpet.tiers[1].perM2, r.carpet.tiers[1].perM2, (n) => `$${n.toFixed(2)}`)}
                onChange={(v) => set((d) => { d.carpet.tiers[1].perM2 = v; })} />
              <PriceField label="Third step — up to this many m²" step="1" prefix=""
                value={r.carpet.tiers[2].upTo}
                onChange={(v) => set((d) => { d.carpet.tiers[2].upTo = v; })} />
              <PriceField label="…at $ per m²" step="0.05" value={r.carpet.tiers[2].perM2}
                hint={was(DEFAULT_RATES.carpet.tiers[2].perM2, r.carpet.tiers[2].perM2, (n) => `$${n.toFixed(2)}`)}
                onChange={(v) => set((d) => { d.carpet.tiers[2].perM2 = v; })} />
              <PriceField label="Every m² past that" step="0.05" value={r.carpet.tiers[3].perM2}
                hint={was(DEFAULT_RATES.carpet.tiers[3].perM2, r.carpet.tiers[3].perM2, (n) => `$${n.toFixed(2)}`)}
                onChange={(v) => set((d) => { d.carpet.tiers[3].perM2 = v; })} />
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Clean levels</h3>
            <p className={sub}>
              Deeper cleans multiply the standard carpet figure. Standard is always ×1.
            </p>
            <div className={grid}>
              <PriceField label="Deep clean — × the standard figure" step="0.05" prefix="×"
                value={r.carpet.multiplier.medium}
                hint={was(DEFAULT_RATES.carpet.multiplier.medium, r.carpet.multiplier.medium, (n) => `×${n}`)}
                onChange={(v) => set((d) => { d.carpet.multiplier.medium = v; })} />
              <PriceField label="Restoration clean — × the standard figure" step="0.05" prefix="×"
                value={r.carpet.multiplier.heavy}
                hint={was(DEFAULT_RATES.carpet.multiplier.heavy, r.carpet.multiplier.heavy, (n) => `×${n}`)}
                onChange={(v) => set((d) => { d.carpet.multiplier.heavy = v; })} />
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Lounges</h3>
            <p className={sub}>Per seat, by how the lounge's been looked after.</p>
            <div className={grid}>
              <PriceField label="Per seat — light" value={r.lounge.perSeat.light}
                hint={was(DEFAULT_RATES.lounge.perSeat.light, r.lounge.perSeat.light)}
                onChange={(v) => set((d) => { d.lounge.perSeat.light = v; })} />
              <PriceField label="Per seat — medium" value={r.lounge.perSeat.medium}
                hint={was(DEFAULT_RATES.lounge.perSeat.medium, r.lounge.perSeat.medium)}
                onChange={(v) => set((d) => { d.lounge.perSeat.medium = v; })} />
              <PriceField label="Per seat — heavy" value={r.lounge.perSeat.heavy}
                hint={was(DEFAULT_RATES.lounge.perSeat.heavy, r.lounge.perSeat.heavy)}
                onChange={(v) => set((d) => { d.lounge.perSeat.heavy = v; })} />
              <PriceField label="Extra per recliner seat" value={r.lounge.reclinerPerSeat}
                hint={was(DEFAULT_RATES.lounge.reclinerPerSeat, r.lounge.reclinerPerSeat)}
                onChange={(v) => set((d) => { d.lounge.reclinerPerSeat = v; })} />
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Mattresses</h3>
            <div className={grid}>
              <PriceField label="Single" value={r.mattress.base.single}
                hint={was(DEFAULT_RATES.mattress.base.single, r.mattress.base.single)}
                onChange={(v) => set((d) => { d.mattress.base.single = v; })} />
              <PriceField label="Double" value={r.mattress.base.double}
                hint={was(DEFAULT_RATES.mattress.base.double, r.mattress.base.double)}
                onChange={(v) => set((d) => { d.mattress.base.double = v; })} />
              <PriceField label="Queen" value={r.mattress.base.queen}
                hint={was(DEFAULT_RATES.mattress.base.queen, r.mattress.base.queen)}
                onChange={(v) => set((d) => { d.mattress.base.queen = v; })} />
              <PriceField label="King" value={r.mattress.base.king}
                hint={was(DEFAULT_RATES.mattress.base.king, r.mattress.base.king)}
                onChange={(v) => set((d) => { d.mattress.base.king = v; })} />
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Stain treatment</h3>
            <p className={sub}>
              Priced for the toughest stain ticked; each extra type at half. Free on a Restoration clean.
            </p>
            <div className={grid}>
              <PriceField label="Pet accidents" value={r.stainCauseFee["pet-urine"]}
                hint={was(DEFAULT_RATES.stainCauseFee["pet-urine"], r.stainCauseFee["pet-urine"])}
                onChange={(v) => set((d) => { d.stainCauseFee["pet-urine"] = v; })} />
              <PriceField label="Food & drink" value={r.stainCauseFee["food-drink"]}
                hint={was(DEFAULT_RATES.stainCauseFee["food-drink"], r.stainCauseFee["food-drink"])}
                onChange={(v) => set((d) => { d.stainCauseFee["food-drink"] = v; })} />
              <PriceField label="Mud & heavy traffic" value={r.stainCauseFee["mud-traffic"]}
                hint={was(DEFAULT_RATES.stainCauseFee["mud-traffic"], r.stainCauseFee["mud-traffic"])}
                onChange={(v) => set((d) => { d.stainCauseFee["mud-traffic"] = v; })} />
              <PriceField label="Not sure what it is" value={r.stainCauseFee["not-sure"]}
                hint={was(DEFAULT_RATES.stainCauseFee["not-sure"], r.stainCauseFee["not-sure"])}
                onChange={(v) => set((d) => { d.stainCauseFee["not-sure"] = v; })} />
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Pet treatment & carpet protection</h3>
            <p className={sub}>
              The full pet odour &amp; urine treatment is per room — first room dearer, each extra room cheaper (it includes the enzyme pre-spray). HEAVY is the restoration-grade tier for repeat marking / several stains (1 Dec 2026); rooms soaked through to the underlay stay an on-site quote. Protection is per room, sprayed on after the clean.
            </p>
            <div className={grid}>
              <PriceField label="Pet treatment — first room" value={r.petTreatment.firstRoom}
                hint={was(DEFAULT_RATES.petTreatment.firstRoom, r.petTreatment.firstRoom)}
                onChange={(v) => set((d) => { d.petTreatment.firstRoom = v; })} />
              <PriceField label="Pet treatment — each extra room" value={r.petTreatment.extraRoom}
                hint={was(DEFAULT_RATES.petTreatment.extraRoom, r.petTreatment.extraRoom)}
                onChange={(v) => set((d) => { d.petTreatment.extraRoom = v; })} />
              <PriceField label="Pet HEAVY — first room" value={r.petTreatmentHeavy.firstRoom}
                hint={was(DEFAULT_RATES.petTreatmentHeavy.firstRoom, r.petTreatmentHeavy.firstRoom)}
                onChange={(v) => set((d) => { d.petTreatmentHeavy.firstRoom = v; })} />
              <PriceField label="Pet HEAVY — each extra room" value={r.petTreatmentHeavy.extraRoom}
                hint={was(DEFAULT_RATES.petTreatmentHeavy.extraRoom, r.petTreatmentHeavy.extraRoom)}
                onChange={(v) => set((d) => { d.petTreatmentHeavy.extraRoom = v; })} />
              <PriceField label="Carpet protection — per room" value={r.protection.perRoom}
                hint={was(DEFAULT_RATES.protection.perRoom, r.protection.perRoom)}
                onChange={(v) => set((d) => { d.protection.perRoom = v; })} />
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Travel</h3>
            <p className={sub}>
              Free in Armidale, per-kilometre outside town — with flat fees for the towns
              you service most.
            </p>
            <div className={grid}>
              <PriceField label="Per km each way outside Armidale" step="0.10"
                value={r.travel.perKmEachWay}
                hint={was(DEFAULT_RATES.travel.perKmEachWay, r.travel.perKmEachWay, (n) => `$${n.toFixed(2)}`)}
                onChange={(v) => set((d) => { d.travel.perKmEachWay = v; })} />
              {Object.entries(r.travel.flatByTown).map(([town, fee]) => (
                <PriceField key={town}
                  label={`Flat travel fee — ${town[0].toUpperCase()}${town.slice(1)}`}
                  value={fee}
                  hint={was(DEFAULT_RATES.travel.flatByTown[town] ?? -1, fee)}
                  onChange={(v) => set((d) => { d.travel.flatByTown[town] = v; })} />
              ))}
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Rugs — pick-up & clean</h3>
            <div className={grid}>
              {RUG_SIZES.map((size) => (
                <PriceField key={size.id}
                  label={`${size.label} (${size.area})`}
                  value={r.rugPrices[size.id]}
                  hint={was(DEFAULT_RATES.rugPrices[size.id], r.rugPrices[size.id])}
                  onChange={(v) => set((d) => { d.rugPrices[size.id] = v; })} />
              ))}
              <PriceField label="% off when 5 or more rugs" step="1" prefix="%"
                value={r.rug.bulkPercentOff}
                hint={was(DEFAULT_RATES.rug.bulkPercentOff, r.rug.bulkPercentOff, (n) => `${n}%`)}
                onChange={(v) => set((d) => { d.rug.bulkPercentOff = v; })} />
            </div>
          </div>

          <div className={card}>
            <h3 className={h3}>Automatic discounts</h3>
            <div className={grid}>
              <PriceField label="$ off…" value={r.volumeDiscount.off}
                hint={was(DEFAULT_RATES.volumeDiscount.off, r.volumeDiscount.off)}
                onChange={(v) => set((d) => { d.volumeDiscount.off = v; })} />
              <PriceField label="…for every full $ of the clean" value={r.volumeDiscount.every}
                hint={was(DEFAULT_RATES.volumeDiscount.every, r.volumeDiscount.every)}
                onChange={(v) => set((d) => { d.volumeDiscount.every = v; })} />
              <PriceField label="2-cleans-a-year plan — % off every clean" step="1" prefix="%"
                value={Math.round(r.maintenance.two * 100)}
                hint={was(Math.round(DEFAULT_RATES.maintenance.two * 100), Math.round(r.maintenance.two * 100), (n) => `${n}%`)}
                onChange={(v) => set((d) => { d.maintenance.two = v / 100; })} />
            </div>
          </div>
        </div>

        {err && <p className="mt-4 text-sm font-semibold text-destructive" role="alert">{err}</p>}
        {pMsg && <p className="mt-4 text-sm font-semibold text-forest">{pMsg}</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" className="btn-pill" onClick={save} disabled={savePrices.isPending}>
            {savePrices.isPending ? "Saving & checking…" : "Save prices & lock in"}
          </button>
          <button type="button" className="btn-pill-dark" onClick={cancelEdit} disabled={savePrices.isPending}>
            Cancel — don't change anything
          </button>
          {customised && (
            <button
              type="button"
              className="btn-pill-dark"
              disabled={savePrices.isPending}
              onClick={() => {
                if (window.confirm("Put every price back to the original figures?")) {
                  savePrices.mutate({ overrides: null });
                }
              }}
            >
              Back to original prices
            </button>
          )}
        </div>
      </section>
    );
  }

  // Jobs that are DONE but not yet PAID — the money-chasing board. Marking
  // one paid here moves it to Finished jobs automatically. Everything here
  // already has an invoice out (that's required before a job can be ticked
  // off), with a "resend" button for a fresh card link when chasing.
  function AwaitingPayment() {
    const leads = trpc.admin.listLeads.useQuery();
    const [msgNote, setMsgNote] = useState<Record<number, string>>({});
    // Big "SENT ✓" flash per row after a resend, with the exact time it went
    // (2 Dec 2026, owner: "when u resend the invoice it comes up with a big
    // sent … time stamped on when it was last invoiced").
    const [sentFlash, setSentFlash] = useState<Record<number, Date>>({});
    const [doneNote, setDoneNote] = useState("");
    const todayIso = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local

    const markPaid = trpc.admin.markLeadPaid.useMutation({
      onSuccess: (r, v) => {
        const receiptNote = v.paid
          ? r.receipt?.sent
            ? " — receipt sent"
            : r.receipt?.alreadySent
              ? " — receipt was already sent"
              : ` — receipt not sent (${r.receipt?.detail || "check Settings"})`
          : "";
        setDoneNote(v.paid ? `Marked paid ✓${receiptNote} — moved to Finished jobs.` : "Unmarked — back to unpaid.");
        utils.admin.listLeads.invalidate();
      },
      onError: (e) => setDoneNote(e.message),
    });
    const sendInv = trpc.admin.sendInvoice.useMutation({
      onSuccess: (r, v) => {
        if (r.invoice.sent) setSentFlash((m) => ({ ...m, [v.id]: new Date() }));
        setMsgNote((m) => ({
          ...m,
          [v.id]: r.invoice.sent
            ? ""
            : r.invoice.alreadyPaid
              ? "Already paid — no invoice needed"
              : `Couldn't send — ${r.invoice.detail || "check Settings"}`,
        }));
        utils.admin.listLeads.invalidate();
      },
      onError: (e, v) => setMsgNote((m) => ({ ...m, [v.id]: e.message })),
    });

    if (leads.isPending) return <p>Loading…</p>;
    const rows = (leads.data ?? []).filter(
      (r) => (r.finishedAt || floodStampOf(r.quoteJson)) && !r.paidOnline && !r.paidOfflineAt,
    );
    type Row = (typeof rows)[number];

    const dateLabel = (iso: string) =>
      new Date(iso + "T12:00:00").toLocaleDateString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    const jobDateOf = (r: Row) =>
      parseBooking(r.bookingJson)?.preferredDate ??
      floodAttendedOf(r.quoteJson) ??
      new Date(r.createdAt).toLocaleDateString("en-CA");
    // Due date (5-day terms). Work-order invoices and converted quotes have
    // no booking date — 5 days from when the job was finished/invoiced, not
    // from when the quote was typed (a quote can sit for weeks, 17 Nov 2026).
    // A job counts as done on finishedAt, or the flood-completion stamp for
    // flood jobs (they never get the regular tick-off).
    const doneAtOf = (r: Row) => r.finishedAt ?? floodStampOf(r.quoteJson) ?? r.createdAt;
    const dueIsoOf = (r: Row): string | null => {
      const b = parseBooking(r.bookingJson);
      if (b?.preferredDate) return paymentDueDay(b);
      const d = new Date(doneAtOf(r));
      d.setDate(d.getDate() + 5);
      return d.toLocaleDateString("en-CA");
    };
    const daysLeft = (r: Row): number | null => {
      const dueIso = dueIsoOf(r);
      if (!dueIso) return null;
      return Math.round(
        (new Date(dueIso + "T12:00:00").getTime() - new Date(todayIso + "T12:00:00").getTime()) / 86400000,
      );
    };
    // Most overdue first; jobs with no due date sink to the bottom, oldest
    // ticked-off first within each group.
    const sorted = rows.slice().sort((a, b) => {
      const da = daysLeft(a);
      const db = daysLeft(b);
      if (da === null && db === null) return +new Date(doneAtOf(a)) - +new Date(doneAtOf(b));
      if (da === null) return 1;
      if (db === null) return -1;
      return da - db || +new Date(doneAtOf(a)) - +new Date(doneAtOf(b));
    });
    const stillToComeIn = rows.reduce((sum, r) => sum + r.total, 0);

    return (
      <div>
        <h2 className="font-display text-2xl font-black text-charcoal">
          Awaiting payment ({rows.length})
        </h2>
        <p className="mt-1 text-sm text-charcoal/70">
          Jobs you've finished where the money hasn't landed yet — most overdue first.
          {rows.length > 0 && (
            <>
              {" "}
              <strong className="text-charcoal">{money(stillToComeIn)} still to come in.</strong>
            </>
          )}{" "}
          Mark one paid and it moves to Finished jobs; resend the invoice for a
          fresh card link.
        </p>
        {doneNote && <p className="mt-3 text-sm font-semibold text-forest">{doneNote}</p>}

        {rows.length === 0 ? (
          <p className="mt-6 border-[1.5px] border-forest bg-mintlight p-4 text-sm font-bold text-forest">
            Nothing waiting on payment — every finished job is paid up. Nice one.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {sorted.map((r) => {
              const quote = safeParse(r.quoteJson);
              const booking = parseBooking(r.bookingJson);
              const days = daysLeft(r);
              const overdue = days !== null && days < 0;
              const ref = `MCC-${String(r.id).padStart(4, "0")}`;
              const floodStamp = floodStampOf(r.quoteJson);
              const what = floodStamp
                ? floodWhatOf(r.quoteJson)
                : (quote?.breakdown?.lines ?? []).map((l) => l.label).join(", ");
              // Suburb only gets appended when the address doesn't already
              // include it (Google-style addresses end with it anyway).
              const addr = (r.address ?? "").trim();
              const sub = (r.suburb ?? "").trim();
              const where = addr
                ? sub && !addr.toLowerCase().includes(sub.toLowerCase())
                  ? `${addr}, ${sub}`
                  : addr
                : sub;
              const watchFor = quote?.invoiced
                ? `On invoice terms — watch Hnry/the bank for ${money(r.total)}, reference ${ref}.`
                : !booking?.payment || booking.payment === "pay-on-day"
                ? `Watch for cash, or ${money(r.total)} by PayID to ${BUSINESS.payId} — reference ${ref}.`
                : booking.payment === "payid"
                  ? `Watch Hnry for ${money(r.total)} by PayID — reference ${ref}.`
                  : booking.payment === "bank-transfer"
                    ? `Watch the bank for ${money(r.total)} — reference ${ref}.`
                    : booking.payment === "invoice"
                      ? `On invoice terms — watch Hnry/the bank for ${money(r.total)}, reference ${ref}.`
                      : booking.payment === "pay-now"
                        ? `Chose pay-now but the card hasn't gone through — chase ${money(r.total)} or mark paid if they've settled another way.`
                        : `Watch for ${money(r.total)} — reference ${ref}.`;
              return (
                <li key={r.id} className={`p-4 ${overdue ? "border-[3px] border-[#B91C1C] bg-background" : floodStamp ? "border-[3px] border-[#DC2626] bg-[#FEF2F2]" : "border-[3px] border-forest bg-background"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <span>
                      <span className="font-bold text-charcoal">
                        <ServiceDots kinds={serviceKinds(quote?.input ?? null)} /> {r.name}
                        {floodStamp && <FloodBadge />}
                        <span className="font-normal text-charcoal/60"> — job done {dateLabel(jobDateOf(r))}</span>
                      </span>
                      <span className="block text-sm text-charcoal/60">
                        {booking?.town || r.suburb || "Location n/a"}
                        {what ? ` · ${what}` : ""}
                      </span>
                      {where && (
                        <span className="block text-sm text-charcoal/60">📍 {where}</span>
                      )}
                      <span className="mt-1 block text-sm">
                        <a href={`tel:${r.phone}`} className="font-semibold text-forest">{r.phone}</a>
                        {" · "}
                        <a href={`mailto:${r.email}`} className="text-forest">{r.email}</a>
                      </span>
                    </span>
                    <span className="text-right">
                      <span className={`font-display text-2xl font-black ${overdue ? "text-[#B91C1C]" : "text-charcoal"}`}>
                        {money(r.total)}
                      </span>
                      {overdue && (
                        <span className="block border border-[#B91C1C] px-2 py-0.5 text-xs font-bold uppercase text-[#B91C1C]">
                          {-days} day{days === -1 ? "" : "s"} overdue
                        </span>
                      )}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-charcoal/80">
                    <strong>Invoice:</strong>{" "}
                    {r.invoiceSentAt
                      ? `sent ${new Date(r.invoiceSentAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}`
                      : "not sent yet — send it now"}
                    {days !== null && (
                      <>
                        {" · "}
                        <span className={overdue ? "font-bold text-[#B91C1C]" : ""}>
                          {overdue
                            ? `was due ${dateLabel(dueIsoOf(r)!)}`
                            : days === 0
                              ? "due today"
                              : `due ${dateLabel(dueIsoOf(r)!)} (${days} day${days === 1 ? "" : "s"} left)`}
                        </span>
                      </>
                    )}
                  </p>
                  <p className="mt-1 text-sm text-charcoal/80">{watchFor}</p>
                  <p className="mt-1 text-sm text-charcoal/80">
                    <InvoiceToEditor id={r.id} name={r.name} invoiceTo={booking?.invoiceTo} />
                  </p>
                  <p className="mt-1 text-sm text-charcoal/80">
                    <WorkOrderEditor id={r.id} number={booking?.workOrderNumber} doc={booking?.workOrderDoc} />
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn-pill-dark !px-5 !py-2 text-sm"
                      disabled={markPaid.isPending}
                      onClick={() => markPaid.mutate({ id: r.id, paid: true })}
                    >
                      Payment received — mark paid
                    </button>
                    <span className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="btn-pill !px-5 !py-2 text-sm"
                        disabled={sendInv.isPending}
                        onClick={() => sendInv.mutate({ id: r.id, force: true })}
                      >
                        {sendInv.isPending ? "Sending…" : r.invoiceSentAt ? "Resend invoice (fresh card link)" : "Send invoice"}
                      </button>
                      {r.invoiceSentAt && (
                        <span className="text-xs font-semibold text-charcoal/60">
                          Last sent{" "}
                          {new Date(r.invoiceSentAt).toLocaleString("en-AU", {
                            day: "numeric",
                            month: "short",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                    </span>
                  </div>
                  {sentFlash[r.id] && (
                    <p
                      className="mt-3 border-[2.5px] border-forest bg-mintlight px-4 py-3 text-center font-display text-xl font-black uppercase tracking-wide text-forest"
                      role="status"
                    >
                      ✓ Invoice sent —{" "}
                      {sentFlash[r.id].toLocaleString("en-AU", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                  )}
                  {msgNote[r.id] && (
                    <p className="mt-2 text-sm font-semibold text-destructive">{msgNote[r.id]}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  /** Finished jobs tab — cleans by default (paid flood jobs show here too,
   *  red-bordered with a FLOOD tag), with the full flood archive behind the
   *  pill toggle. */
  function FinishedWithFloods() {
    const [showFloods, setShowFloods] = useState(false);
    return (
      <div>
        <div className="mb-4 inline-flex rounded-lg border border-charcoal/30 bg-white p-1">
          <button
            type="button"
            onClick={() => setShowFloods(false)}
            className={`rounded-md px-4 py-2 text-sm font-bold transition ${!showFloods ? "bg-forest text-white" : "text-charcoal/60 hover:text-forest"}`}
          >
            Cleans
          </button>
          <button
            type="button"
            onClick={() => setShowFloods(true)}
            className={`rounded-md px-4 py-2 text-sm font-bold transition ${showFloods ? "bg-forest text-white" : "text-charcoal/60 hover:text-forest"}`}
          >
            Flood jobs
          </button>
        </div>
        {showFloods ? <FloodReports completed /> : <FinishedJobs />}
      </div>
    );
  }

  function FinishedJobs() {
    const leads = trpc.admin.listLeads.useQuery();
    const [q, setQ] = useState("");
    const [openId, setOpenId] = useState<number | null>(null);
    const [doneNote, setDoneNote] = useState("");
    const markPaid = trpc.admin.markLeadPaid.useMutation({
      onSuccess: (_r, v) => {
        if (!v.paid) setDoneNote("Unmarked — the job's back on the Awaiting payment tab.");
        utils.admin.listLeads.invalidate();
      },
      onError: (e) => setDoneNote(e.message),
    });
    if (leads.isPending) return <p>Loading…</p>;
    // Finished = done AND paid. Finished-but-unpaid jobs live on the
    // "Awaiting payment" tab until the money lands.
    const rows = (leads.data ?? []).filter(
      (r) => (r.finishedAt || floodStampOf(r.quoteJson)) && (r.paidOnline || r.paidOfflineAt),
    );
    type Row = (typeof rows)[number];

    const jobDateOf = (r: Row) =>
      parseBooking(r.bookingJson)?.preferredDate ??
      floodAttendedOf(r.quoteJson) ??
      new Date(r.createdAt).toLocaleDateString("en-CA");
    // Newest ticked-off first — this is the permanent record of done work.
    const sorted = rows
      .slice()
      .sort(
        (a, b) =>
          +new Date(b.finishedAt ?? floodStampOf(b.quoteJson)!) -
            +new Date(a.finishedAt ?? floodStampOf(a.quoteJson)!) || b.id - a.id,
      );
    const needle = q.trim().toLowerCase();
    const filtered = needle
      ? sorted.filter((r) =>
          [r.name, r.email, r.phone, r.suburb, r.address]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(needle),
        )
      : sorted;

    const dateLabel = (iso: string) =>
      new Date(iso + "T12:00:00").toLocaleDateString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });

    return (
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-black text-charcoal">
            Finished jobs ({filtered.length})
          </h2>
          <button
            type="button"
            className="btn-pill-dark !px-5 !py-2 text-sm"
            onClick={() =>
              downloadCsv(
                "finished-jobs.csv",
                filtered.map((r) => {
                  const b = parseBooking(r.bookingJson);
                  const quote = safeParse(r.quoteJson);
                  return {
                    ref: `MCC-${String(r.id).padStart(4, "0")}`,
                    jobDate: jobDateOf(r),
                    finished: r.finishedAt ? new Date(r.finishedAt).toLocaleDateString("en-AU") : "",
                    name: r.name,
                    phone: r.phone,
                    email: r.email,
                    address: [r.address, r.suburb].filter(Boolean).join(", "),
                    job: floodStampOf(r.quoteJson)
                      ? floodWhatOf(r.quoteJson)
                      : (quote?.breakdown?.lines ?? []).map((l) => l.label).join("; "),
                    travelFee: r.travelFee,
                    total: r.total,
                    status: r.status,
                    paidOnline: r.paidOnline ? "yes" : "no",
                    sentIn: new Date(r.createdAt).toLocaleDateString("en-AU"),
                    bookedSlot: b?.preferredSlot !== null && b?.preferredSlot !== undefined ? TIME_SLOTS[b.preferredSlot] : "",
                  };
                }),
              )
            }
          >
            Export CSV
          </button>
        </div>
        <p className="mt-1 text-sm text-charcoal/70">
          Jobs done and paid for, newest first — the permanent record. Finished
          jobs still waiting on money sit on the Awaiting payment tab instead.
          The CSV is your address book: names, numbers and where every job was.
        </p>
        {doneNote && <p className="mt-3 text-sm font-semibold text-forest">{doneNote}</p>}
        <input
          type="search"
          className="input-sharp mt-4"
          placeholder="Search name, phone, email or address…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search finished jobs"
        />

        {filtered.length === 0 ? (
          <p className="mt-6 text-charcoal/70">
            {rows.length === 0 ? "Nothing finished and paid yet — tick a job off on the Jobs page, and once it's paid it lands here." : "No matches."}
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {filtered.map((r) => {
              const quote = safeParse(r.quoteJson);
              const booking = parseBooking(r.bookingJson);
              const floodStamp = floodStampOf(r.quoteJson);
              // Suburb only gets appended when the address doesn't already
              // include it (Google-style addresses end with it anyway).
              const addr = (r.address ?? "").trim();
              const sub = (r.suburb ?? "").trim();
              const where = addr
                ? sub && !addr.toLowerCase().includes(sub.toLowerCase())
                  ? `${addr}, ${sub}`
                  : addr
                : sub;
              const what = floodStamp
                ? floodWhatOf(r.quoteJson)
                : (quote?.breakdown?.lines ?? []).map((l) => l.label).join(", ");
              return (
                <li key={r.id} className={floodStamp ? "border-[3px] border-[#DC2626] bg-[#FEF2F2]" : "border-[3px] border-forest bg-background"}>
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-mintlight/50"
                    onClick={() => setOpenId(openId === r.id ? null : r.id)}
                    aria-expanded={openId === r.id}
                  >
                    <span>
                      <span className="font-bold text-charcoal">
                        <ServiceDots kinds={serviceKinds(quote?.input ?? null)} /> {dateLabel(jobDateOf(r))} — {r.name}
                        {floodStamp && <FloodBadge />}
                      </span>
                      <span className="block text-sm text-charcoal/60">
                        {booking?.town || r.suburb || "Location n/a"}
                        {what ? ` · ${what}` : ""}
                        {r.finishedAt
                          ? ` · ticked off ${new Date(r.finishedAt).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}`
                          : floodStamp
                            ? ` · flood completed ${new Date(floodStamp).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}`
                            : ""}
                      </span>
                      {where && (
                        <span className="block text-sm text-charcoal/60">📍 {where}</span>
                      )}
                    </span>
                    <span className="flex items-center gap-4">
                      <span className="font-display text-xl font-black text-forest">{money(r.total)}</span>
                      <span className="border border-forest bg-mintlight px-2 py-0.5 text-xs font-bold uppercase text-forest">
                        Paid ✓
                      </span>
                    </span>
                  </button>
                  {openId === r.id && (
                    <div className="border-t-[1.5px] border-charcoal/20 p-4 text-sm">
                      <p>
                        <strong>Phone:</strong>{" "}
                        <a href={`tel:${r.phone}`} className="text-forest">{r.phone}</a>
                        {" · "}
                        <strong>Email:</strong>{" "}
                        {r.email
                          ? <a href={`mailto:${r.email}`} className="text-forest">{r.email}</a>
                          : <span className="text-charcoal/50">none</span>}
                        <LeadEmailEditor id={r.id} email={r.email} />
                      </p>
                      {where && <p className="mt-1"><strong>Address:</strong> {where}</p>}
                      <p className="mt-1">
                        <strong>Job date:</strong> {dateLabel(jobDateOf(r))}
                        {booking?.rugPickup
                          ? " · 3–5 PM rug run"
                          : booking?.preferredSlot !== null && booking?.preferredSlot !== undefined
                            ? ` · ${TIME_SLOTS[booking.preferredSlot]}`
                            : " · time to arrange"}
                      </p>
                      <p className="mt-1">
                        <strong>Sent in:</strong>{" "}
                        {new Date(r.createdAt).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}
                        {" · "}
                        <strong>Paid:</strong> {r.paidOnline ? "online" : r.paidOfflineAt ? "yes (marked)" : "invoiced"}
                        {r.finishedAt && (
                          <>
                            {" · "}
                            <strong>Ticked off:</strong>{" "}
                            {new Date(r.finishedAt).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}
                          </>
                        )}
                        {!r.finishedAt && floodStamp && (
                          <>
                            {" · "}
                            <strong>Flood completed:</strong>{" "}
                            {new Date(floodStamp).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}
                          </>
                        )}
                      </p>
                      {quote?.breakdown?.lines && (
                        <ul className="mt-3 space-y-1">
                          {quote.breakdown.lines.map((l, i) => (
                            <li key={i} className="flex justify-between">
                              <span>{l.label}</span>
                              <span>{money(l.amount)}</span>
                            </li>
                          ))}
                          {(
                            [
                              ["Bulk rug discount", quote.breakdown.rugDiscount],
                              ["2-cleans-a-year plan", quote.breakdown.maintenanceDiscount],
                              ["Discount code", quote.breakdown.codeDiscount],
                              ["Volume discount", quote.breakdown.volumeDiscount],
                              ["Price-beat discount", quote.breakdown.undercutDiscount],
                            ] as [string, number | undefined][]
                          )
                            .filter(([, v]) => (v ?? 0) > 0)
                            .map(([label, v]) => (
                              <li key={label} className="flex justify-between text-[#15803D]">
                                <span>{label}</span>
                                <span>−{money(v!)}</span>
                              </li>
                            ))}
                          <li className="flex justify-between border-t pt-1">
                            <span>Travel</span>
                            <span>{money(quote.breakdown.travelFee)}</span>
                          </li>
                          <li className="flex justify-between font-bold">
                            <span>Total</span>
                            <span>{money(r.total)}</span>
                          </li>
                        </ul>
                      )}
                      {booking?.notes && <p className="mt-2"><strong>Notes:</strong> {booking.notes}</p>}
                      {!r.paidOnline && (
                        <button
                          type="button"
                          className="btn-pill mt-3 !px-5 !py-2 text-sm"
                          disabled={markPaid.isPending}
                          onClick={() => markPaid.mutate({ id: r.id, paid: false })}
                        >
                          Unmark paid (tapped by mistake)
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  function Clients() {
    const leads = trpc.admin.listLeads.useQuery();
    const [q, setQ] = useState("");
    const [openKey, setOpenKey] = useState<string | null>(null);
    const [winbackMsg, setWinbackMsg] = useState("");
    const winback = trpc.admin.sendWinback.useMutation({
      onSuccess: (r) => {
        setWinbackMsg(r.sent?.emailSent || r.sent?.smsSent ? "Freshen-up email sent ✓" : `Not sent — ${r.sent?.detail || "check email settings"}`);
        utils.admin.listLeads.invalidate();
      },
      onError: (e) => setWinbackMsg(e.message),
    });
    if (leads.isPending) return <p>Loading…</p>;
    const rows = leads.data ?? [];
    type Row = (typeof rows)[number];

    const byClient = new Map<string, Row[]>();
    for (const r of rows) {
      const key = (r.email || r.phone || `lead-${r.id}`).trim().toLowerCase();
      byClient.set(key, [...(byClient.get(key) ?? []), r]);
    }
    const clients = [...byClient.entries()]
      .map(([key, list]) => {
        const newestFirst = list.slice().sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
        const latest = newestFirst[0];
        const jobsBooked = list.filter((r) => parseBooking(r.bookingJson)?.preferredDate).length;
        const paidJobs = list.filter((r) => r.paidOnline || r.paidOfflineAt).length;
        return {
          key,
          name: latest.name,
          email: latest.email,
          phone: latest.phone,
          address: [latest.address, latest.suburb].filter(Boolean).join(", "),
          quotes: list.length,
          jobsBooked,
          paidJobs,
          totalValue: list.reduce((sum, r) => sum + (r.total ?? 0), 0),
          lastDate: latest.createdAt,
          list: newestFirst,
        };
      })
      .sort((a, b) => +new Date(b.lastDate) - +new Date(a.lastDate));

    const needle = q.trim().toLowerCase();
    const filtered = needle
      ? clients.filter((c) => [c.name, c.email, c.phone, c.address].join(" ").toLowerCase().includes(needle))
      : clients;

    return (
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-black text-charcoal">
            Clients ({filtered.length})
          </h2>
          <button
            type="button"
            className="btn-pill-dark !px-5 !py-2 text-sm"
            onClick={() =>
              downloadCsv(
                "clients.csv",
                filtered.map((c) => ({
                  name: c.name,
                  phone: c.phone,
                  email: c.email,
                  address: c.address,
                  quotes: c.quotes,
                  jobsBooked: c.jobsBooked,
                  paidJobs: c.paidJobs,
                  totalValue: c.totalValue,
                  lastContact: new Date(c.lastDate).toLocaleDateString("en-AU"),
                })),
              )
            }
          >
            Export CSV
          </button>
        </div>
        <p className="mt-1 text-sm text-charcoal/70">
          Everyone who's ever sent a quote, saved with their details — one card per customer,
          all their jobs underneath.
        </p>
        <input
          type="search"
          className="input-sharp mt-4"
          placeholder="Search clients…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search clients"
        />

        {filtered.length === 0 ? (
          <p className="mt-6 text-charcoal/70">
            {clients.length === 0 ? "No clients yet — they appear here from their first quote." : "No matches."}
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {filtered.map((c) => (
              <li key={c.key} className="border-[1.5px] border-charcoal bg-background">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-mintlight/50"
                  onClick={() => setOpenKey(openKey === c.key ? null : c.key)}
                  aria-expanded={openKey === c.key}
                >
                  <span>
                    <span className="font-bold text-charcoal">{c.name}</span>
                    <span className="block text-sm text-charcoal/60">
                      {c.address || c.email}
                    </span>
                  </span>
                  <span className="text-right text-sm">
                    <span className="block font-bold text-charcoal">
                      {c.jobsBooked} job{c.jobsBooked === 1 ? "" : "s"} booked · {c.quotes} quote{c.quotes === 1 ? "" : "s"} · {c.paidJobs} paid
                    </span>
                    <span className="block text-charcoal/60">
                      {money(c.totalValue)} all up · last{" "}
                      {new Date(c.lastDate).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                  </span>
                </button>
                {openKey === c.key && (
                  <div className="border-t-[1.5px] border-charcoal/20 p-4 text-sm">
                    <p>
                      <strong>Phone:</strong>{" "}
                      <a href={`tel:${c.phone}`} className="text-forest">{c.phone}</a>
                      {" · "}
                      <strong>Email:</strong>{" "}
                      <a href={`mailto:${c.email}`} className="text-forest">{c.email}</a>
                    </p>
                    {c.address && <p className="mt-1"><strong>Address:</strong> {c.address}</p>}
                    {(() => {
                      const latest = c.list[0];
                      const sentAt = latest?.nudgeSentAt ? new Date(latest.nudgeSentAt) : null;
                      const sentRecently = !!sentAt && Date.now() - +sentAt < 90 * 86400000;
                      const optedIn = c.list.some((r) => (r as unknown as { marketingOptIn?: boolean }).marketingOptIn);
                      return (
                        <div className="mt-3 flex flex-wrap items-center gap-3 rounded border-[1.5px] border-charcoal/20 bg-mintlight/40 p-3">
                          <button
                            type="button"
                            className="btn-pill-dark !px-4 !py-1.5 text-xs disabled:opacity-50"
                            disabled={winback.isPending || sentRecently || !latest?.email}
                            onClick={() => {
                              if (!latest) return;
                              if (
                                window.confirm(
                                  `Email ${c.name} a freshen-up nudge with the booking link?\n\nPre-Christmas version while December's open. Goes to ${latest.email}.`,
                                )
                              )
                                winback.mutate({ id: latest.id });
                            }}
                          >
                            {winback.isPending
                              ? "Sending…"
                              : sentRecently
                                ? `Freshen-up sent ${sentAt!.toLocaleDateString("en-AU", { day: "numeric", month: "short" })} ✓`
                                : "✉ Send freshen-up email"}
                          </button>
                          <span className="text-xs text-charcoal/60">
                            Win-back email with the quote link — one per 90 days per client; the 6-month auto-nudge knows not to double up.
                          </span>
                          {optedIn && (
                            <span className="rounded border border-forest/30 bg-forest/10 px-2 py-0.5 text-xs font-bold text-forest">
                              ✓ Tick-box deals opt-in
                            </span>
                          )}
                        </div>
                      );
                    })()}
                    {winbackMsg && <p className="mt-2 text-xs font-bold text-forest">{winbackMsg}</p>}
                    <p className="mt-3 font-bold text-charcoal">Their jobs & quotes</p>
                    <ul className="mt-2 space-y-2">
                      {c.list.map((r) => {
                        const b = parseBooking(r.bookingJson);
                        const quote = safeParse(r.quoteJson);
                        const what = (quote?.breakdown?.lines ?? []).map((l) => l.label).join(", ");
                        return (
                          <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-charcoal/10 pb-2">
                            <span>
                              <strong>
                                {new Date((b?.preferredDate ?? new Date(r.createdAt).toLocaleDateString("en-CA")) + "T12:00:00")
                                  .toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}
                              </strong>
                              <span className="text-charcoal/60">
                                {" "}· MCC-{String(r.id).padStart(4, "0")} · {what || "quote"} · {r.status}
                              </span>
                              {r.paidOnline || r.paidOfflineAt ? (
                                <span className="ml-2 rounded-full bg-forest/10 px-2 py-0.5 text-xs font-bold text-forest">paid</span>
                              ) : parseBooking(r.bookingJson)?.preferredDate ? (
                                <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">unpaid</span>
                              ) : null}
                            </span>
                            <span className="font-bold text-forest">{money(r.total)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  function Settings() {
    const smtp = trpc.admin.getSmtpSettings.useQuery();
    const stripe = trpc.admin.getStripeSettings.useQuery();
    const [form, setForm] = useState<Record<string, string> | null>(null);
    const [stripeKey, setStripeKey] = useState("");
    const [pw, setPw] = useState({ current: "", next: "" });
    const [msg, setMsg] = useState("");
    const [smtpMsg, setSmtpMsg] = useState("");
    const [smtpErr, setSmtpErr] = useState("");
    const [stripeMsg, setStripeMsg] = useState("");
    const saveStripe = trpc.admin.saveStripeSettings.useMutation({
      onSuccess: async () => {
        // Prove it: read the Stripe state straight back from the server.
        const fresh = await utils.admin.getStripeSettings.fetch();
        utils.admin.getStripeSettings.invalidate();
        setStripeKey("");
        setStripeMsg(fresh?.configured
          ? "Saved ✓ — checked and locked in. Card payments are ON: customers can now pay online when they book."
          : "Couldn't confirm the save — press Save once more.");
      },
      onError: (e) => setStripeMsg(e.message),
    });
    const save = trpc.admin.saveSmtpSettings.useMutation({
      onSuccess: async (_r, v) => {
        // Prove it: read the settings straight back and compare.
        const fresh = await utils.admin.getSmtpSettings.fetch();
        utils.admin.getSmtpSettings.invalidate();
        utils.admin.stats.invalidate();
        const ok = !!fresh &&
          fresh.smtp_host === v.smtp_host &&
          fresh.smtp_port === v.smtp_port &&
          fresh.smtp_user === v.smtp_user &&
          fresh.smtp_from === v.smtp_from;
        if (ok) {
          setSmtpMsg("Saved ✓ — checked against the server and locked in.");
          setSmtpErr("");
        } else {
          setSmtpMsg("");
          setSmtpErr("Couldn't confirm the save — press Save email settings once more.");
        }
      },
      onError: (e) => { setSmtpMsg(""); setSmtpErr(e.message); },
    });
    const test = trpc.admin.testSmtp.useMutation({
      onSuccess: () => { setSmtpMsg(`Test email sent to ${BUSINESS.email} — check your inbox.`); setSmtpErr(""); },
      onError: (e) => { setSmtpMsg(""); setSmtpErr(e.message); },
    });
    const changePw = trpc.admin.changePassword.useMutation({
      onSuccess: () => {
        setMsg("Saved ✓ — password changed. Use the new one next time you sign in.");
        setPw({ current: "", next: "" });
      },
      onError: (e) => setMsg(e.message),
    });
    const messaging = trpc.admin.getMessagingSettings.useQuery();
    const google = trpc.admin.getGoogleSettings.useQuery();
    const [googleKey, setGoogleKey] = useState("");
    const [googleMsg, setGoogleMsg] = useState("");
    const saveGoogle = trpc.admin.saveGoogleSettings.useMutation({
      onSuccess: async (r) => {
        await utils.admin.getGoogleSettings.invalidate();
        setGoogleKey("");
        setGoogleMsg(
          r.rating !== null && r.rating !== undefined
            ? `Saved ✓ — found the business on Google: ${r.rating.toFixed(1)} stars from ${r.count} review${r.count === 1 ? "" : "s"}. The homepage section is live and refreshes itself weekly.`
            : "Saved ✓ — key's in. No reviews found yet, but the section appears automatically the moment there are some.",
        );
      },
      onError: (e) => setGoogleMsg(e.message),
    });
    const refreshGoogle = trpc.admin.refreshGoogleReviews.useMutation({
      onSuccess: async (r) => {
        await utils.admin.getGoogleSettings.invalidate();
        setGoogleMsg(`Refreshed ✓ — ${r.rating.toFixed(1)} stars from ${r.count} review${r.count === 1 ? "" : "s"}, straight from Google.`);
      },
      onError: (e) => setGoogleMsg(e.message),
    });
    const [manualRating, setManualRating] = useState("");
    const [manualCount, setManualCount] = useState("");
    const saveManual = trpc.admin.saveGoogleManual.useMutation({
      onSuccess: async () => {
        await utils.admin.getGoogleSettings.invalidate();
        setGoogleMsg("Saved ✓ — your stars are on the homepage now. Update these numbers here whenever they change.");
      },
      onError: (e) => setGoogleMsg(e.message),
    });
    const gallery = trpc.public.gallery.useQuery();
    const [gCaption, setGCaption] = useState("");
    const [gSuburb, setGSuburb] = useState("");
    const [gBefore, setGBefore] = useState<string | null>(null);
    const [gAfter, setGAfter] = useState<string | null>(null);
    const [gMsg, setGMsg] = useState("");
    const addPhoto = trpc.admin.addGalleryItem.useMutation({
      onSuccess: () => {
        utils.public.gallery.invalidate();
        setGCaption(""); setGSuburb(""); setGBefore(null); setGAfter(null);
        setGMsg("Saved ✓ — the pair is live on the Our work page.");
      },
      onError: (e) => setGMsg(e.message),
    });
    const removePhoto = trpc.admin.removeGalleryItem.useMutation({
      onSuccess: () => utils.public.gallery.invalidate(),
      onError: (e) => setGMsg(e.message),
    });
    const pickPhoto = (setter: (v: string) => void) => (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      resizeImage(file).then(setter).catch(() => setGMsg("Couldn't read that image — try a JPEG or PNG."));
    };
    const [mform, setMform] = useState<Record<string, string> | null>(null);
    const [mMsg, setMMsg] = useState("");
    const saveMessaging = trpc.admin.saveMessagingSettings.useMutation({
      onSuccess: async (_r, v) => {
        // Prove it: read the message settings straight back and compare.
        const fresh = await utils.admin.getMessagingSettings.fetch();
        utils.admin.getMessagingSettings.invalidate();
        const ok = !!fresh &&
          fresh.google_review_url === v.google_review_url &&
          fresh.twilio_sid === v.twilio_sid &&
          fresh.twilio_from === v.twilio_from;
        setMMsg(ok
          ? "Saved ✓ — checked against the server and locked in. Confirmations and thank-you messages use these from the next send."
          : "Couldn't confirm the save — press Save message settings once more.");
      },
      onError: (e) => setMMsg(e.message),
    });
    const mf = mform ?? (messaging.data
      ? {
          google_review_url: messaging.data.google_review_url,
          twilio_sid: messaging.data.twilio_sid,
          twilio_from: messaging.data.twilio_from,
          twilio_token: "",
        }
      : null);

    const f = form ?? (smtp.data
      ? {
          // Pre-filled for Gmail — the most likely setup — so there's
          // usually nothing to type but the app password.
          smtp_host: smtp.data.smtp_host || "smtp.gmail.com",
          // Server sends "587" when nothing's saved — treat an empty host
          // as "never configured" and show Gmail's SSL port instead.
          smtp_port: smtp.data.smtp_host ? smtp.data.smtp_port : "465",
          smtp_user: smtp.data.smtp_user || BUSINESS.email,
          smtp_from: smtp.data.smtp_from,
          smtp_pass: "",
        }
      : null);

    return (
      <div className="max-w-2xl space-y-12">
        <Prices />
        <section>
          <h2 className="font-display text-2xl font-black text-charcoal">
            Card payments (Stripe)
          </h2>
          {stripe.data?.configured ? (
            <div className="mt-4 border-[1.5px] border-forest bg-mintlight p-5">
              <p className="font-bold text-forest">
                Card payments are on {stripe.data.keyHint && <span className="text-forest/70">(key {stripe.data.keyHint})</span>}
              </p>
              <p className="mt-1 text-sm text-charcoal/80">
                Customers who pick "pay now" go straight to a secure Stripe checkout for the full
                amount, and paid bookings show a <strong>Paid online</strong> badge in Quote leads.
                Money lands in your Stripe account, then your bank.
              </p>
              <form
                className="mt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  setStripeMsg("");
                  if (stripeKey.trim()) saveStripe.mutate({ stripe_secret_key: stripeKey.trim() });
                }}
              >
                <label className="block">
                  <span className="mb-1 block text-sm font-bold">Replace the key (optional)</span>
                  <input className="input-sharp" type="password" value={stripeKey}
                    placeholder="sk_live_…" onChange={(e) => setStripeKey(e.target.value)}
                    autoComplete="off" />
                </label>
                <button type="submit" className="btn-pill mt-3 !px-5 !py-2.5 text-sm" disabled={saveStripe.isPending || !stripeKey.trim()}>
                  Save new key
                </button>
              </form>
            </div>
          ) : (
            <div className="mt-4 border-[1.5px] border-charcoal bg-cream p-5">
              <p className="font-bold text-charcoal">Not switched on yet — 10 minutes, once.</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-charcoal/80">
                <li>Go to <strong>stripe.com</strong> and create a free account (you'll need your ABN and bank details — that's how you get paid).</li>
                <li>In the Stripe dashboard, click <strong>Developers → API keys</strong>.</li>
                <li>Copy the <strong>Secret key</strong> (starts with <code>sk_live_</code>) and paste it below.</li>
              </ol>
              <form
                className="mt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  setStripeMsg("");
                  if (stripeKey.trim()) saveStripe.mutate({ stripe_secret_key: stripeKey.trim() });
                }}
              >
                <label className="block">
                  <span className="mb-1 block text-sm font-bold">Stripe secret key</span>
                  <input className="input-sharp" type="password" value={stripeKey}
                    placeholder="sk_live_…" onChange={(e) => setStripeKey(e.target.value)}
                    autoComplete="off" />
                </label>
                <button type="submit" className="btn-pill mt-3 !px-5 !py-2.5 text-sm" disabled={saveStripe.isPending || !stripeKey.trim()}>
                  {saveStripe.isPending ? "Checking with Stripe…" : "Save & switch on card payments"}
                </button>
              </form>
              <p className="mt-3 text-sm text-charcoal/70">
                Stripe takes about 1.75% + 30¢ per payment (e.g. about $4.50 on a $250 job).
                Until this is on, "pay now" customers just get a payment link from you instead.
              </p>
            </div>
          )}
          {stripeMsg && (
            <p className={`mt-3 border-[1.5px] p-3 text-sm font-semibold ${stripe.data?.configured || stripeMsg.startsWith("Saved ✓") ? "border-forest bg-mintlight text-forest" : "border-destructive text-destructive"}`} role="status">
              {stripeMsg}
            </p>
          )}
        </section>

        <section>
          <h2 className="font-display text-2xl font-black text-charcoal">
            Google reviews
          </h2>
          {google.data?.configured ? (
            <div className="mt-4 border-[1.5px] border-forest bg-mintlight p-5">
              <p className="font-bold text-forest">
                Connected {google.data.keyHint && <span className="text-forest/70">(key {google.data.keyHint})</span>}
              </p>
              <p className="mt-1 text-sm text-charcoal/80">
                {google.data.cached
                  ? <>Live on the homepage: <strong>{google.data.cached.rating.toFixed(1)} stars from {google.data.cached.userRatingCount} review{google.data.cached.userRatingCount === 1 ? "" : "s"}</strong>. It re-checks Google by itself every week.</>
                  : "Key saved — the first fetch hasn't landed yet. Hit refresh below."}
              </p>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <button
                  type="button"
                  className="btn-pill !px-5 !py-2.5 text-sm"
                  disabled={refreshGoogle.isPending}
                  onClick={() => { setGoogleMsg(""); refreshGoogle.mutate(); }}
                >
                  {refreshGoogle.isPending ? "Asking Google…" : "Refresh from Google now"}
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setGoogleMsg("");
                    if (googleKey.trim()) saveGoogle.mutate({ google_api_key: googleKey.trim() });
                  }}
                >
                  <label className="flex flex-wrap items-center gap-2">
                    <input className="input-sharp !w-56" type="password" value={googleKey}
                      placeholder="New API key…" onChange={(e) => setGoogleKey(e.target.value)}
                      autoComplete="off" />
                    <button type="submit" className="btn-pill-dark !px-4 !py-2 text-sm" disabled={saveGoogle.isPending || !googleKey.trim()}>
                      Replace key
                    </button>
                  </label>
                </form>
              </div>
            </div>
          ) : (
            <div className="mt-4 border-[1.5px] border-charcoal bg-cream p-5">
              <p className="font-bold text-charcoal">Not connected yet — about 10 minutes, once.</p>
              <p className="mt-1 text-sm text-charcoal/75">
                This is what puts your live Google star rating and reviews on the homepage, and
                keeps them updated every week.
              </p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-charcoal/80">
                <li>Go to <strong>console.cloud.google.com</strong> and sign in with the same Google account as your Business Profile.</li>
                <li>Create a project (any name), then enable the <strong>"Places API (New)"</strong>.</li>
                <li>Under <strong>APIs &amp; Services → Credentials</strong>, click <strong>Create credentials → API key</strong> and copy it.</li>
                <li>Paste it below — we'll find your business on Google automatically and pull the reviews in.</li>
              </ol>
              <form
                className="mt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  setGoogleMsg("");
                  if (googleKey.trim()) saveGoogle.mutate({ google_api_key: googleKey.trim() });
                }}
              >
                <label className="block">
                  <span className="mb-1 block text-sm font-bold">Google API key</span>
                  <input className="input-sharp" type="password" value={googleKey}
                    placeholder="AIza…" onChange={(e) => setGoogleKey(e.target.value)}
                    autoComplete="off" />
                </label>
                <button type="submit" className="btn-pill mt-3 !px-5 !py-2.5 text-sm" disabled={saveGoogle.isPending || !googleKey.trim()}>
                  {saveGoogle.isPending ? "Checking with Google…" : "Save & connect Google reviews"}
                </button>
              </form>
              <p className="mt-3 text-sm text-charcoal/70">
                Google asks for a card on file when enabling APIs, but checking reviews once a week
                costs a few cents a <em>year</em> — effectively free at this size.
              </p>
            </div>
          )}
          <div className="mt-4 border-[1.5px] border-charcoal bg-creamlight p-5">
            <p className="font-bold text-charcoal">Or just type the numbers in yourself</p>
            <p className="mt-1 text-sm text-charcoal/75">
              No Google key needed — your star rating goes on the homepage straight from these two numbers.
              Update them here whenever they change (once a month is plenty).
              {google.data?.manual && (
                <> Right now it's set to <strong>{google.data.manual.rating} stars from {google.data.manual.count} reviews</strong>.</>
              )}
            </p>
            <form
              className="mt-3 flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                setGoogleMsg("");
                const rating = Number(manualRating);
                const count = Number(manualCount);
                if (rating >= 1 && rating <= 5 && count >= 1) saveManual.mutate({ rating, count });
                else setGoogleMsg("Rating needs to be 1–5 and the count at least 1.");
              }}
            >
              <label className="block">
                <span className="mb-1 block text-sm font-bold">Star rating</span>
                <input className="input-sharp !w-28" type="number" step="0.1" min="1" max="5" value={manualRating}
                  placeholder={google.data?.manual ? String(google.data.manual.rating) : "5.0"}
                  onChange={(e) => setManualRating(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-bold">How many reviews</span>
                <input className="input-sharp !w-28" type="number" step="1" min="1" value={manualCount}
                  placeholder={google.data?.manual ? String(google.data.manual.count) : "28"}
                  onChange={(e) => setManualCount(e.target.value)} />
              </label>
              <button type="submit" className="btn-pill !px-5 !py-2.5 text-sm" disabled={saveManual.isPending || !manualRating.trim() || !manualCount.trim()}>
                {saveManual.isPending ? "Saving…" : "Put my stars on the site"}
              </button>
            </form>
          </div>
          {googleMsg && (
            <p className={`mt-3 border-[1.5px] p-3 text-sm font-semibold ${googleMsg.startsWith("Saved ✓") || googleMsg.startsWith("Refreshed ✓") ? "border-forest bg-mintlight text-forest" : "border-destructive text-destructive"}`} role="status">
              {googleMsg}
            </p>
          )}
        </section>

        <section>
          <h2 className="font-display text-2xl font-black text-charcoal">
            Newsletter email (SMTP)
          </h2>
          <p className="mt-2 text-charcoal/75">
            For Gmail: turn on 2-Step Verification, then create an{" "}
            <strong>App Password</strong> in your Google account (Security → App passwords)
            and paste it below. It goes in the password field — your real Gmail password
            won't work here.
          </p>
          {smtp.isPending || !f ? (
            <p className="mt-4">Loading…</p>
          ) : (
            <form
              className="mt-5 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setSmtpMsg("");
                setSmtpErr("");
                save.mutate(f as Parameters<typeof save.mutate>[0]);
              }}
            >
              <p className="mb-4 text-sm text-charcoal/70">
                For Gmail these are already filled in — the only thing you add is an{" "}
                <strong>app password</strong> from your Google account (not your normal Gmail
                password — Google's at{" "}
                <span className="font-semibold text-charcoal">myaccount.google.com → Security → App passwords</span>).
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-sm font-bold">SMTP host</span>
                  <input className="input-sharp" value={f.smtp_host}
                    onChange={(e) => setForm({ ...f, smtp_host: e.target.value })} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-bold">Port</span>
                  <input className="input-sharp" value={f.smtp_port}
                    onChange={(e) => setForm({ ...f, smtp_port: e.target.value })} />
                </label>
              </div>
              <label className="block">
                <span className="mb-1 block text-sm font-bold">Email (username)</span>
                <input className="input-sharp" value={f.smtp_user}
                  onChange={(e) => setForm({ ...f, smtp_user: e.target.value })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-bold">From name (optional)</span>
                <input className="input-sharp" value={f.smtp_from}
                  placeholder="Marshall's Carpet Cleaning"
                  onChange={(e) => setForm({ ...f, smtp_from: e.target.value })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-bold">
                  App password {smtp.data?.hasPassword && "(saved — leave blank to keep it)"}
                </span>
                <input className="input-sharp" type="password" value={f.smtp_pass}
                  onChange={(e) => setForm({ ...f, smtp_pass: e.target.value })}
                  autoComplete="new-password" />
              </label>
              <div className="flex flex-wrap gap-3">
                <button type="submit" className="btn-pill !px-5 !py-2.5 text-sm" disabled={save.isPending}>
                  {save.isPending ? "Saving & checking…" : "Save email settings"}
                </button>
                <button
                  type="button"
                  className="btn-pill-dark !px-5 !py-2.5 text-sm"
                  disabled={test.isPending}
                  onClick={() => { setSmtpMsg(""); setSmtpErr(""); test.mutate({ to: BUSINESS.email }); }}
                >
                  {test.isPending ? "Sending…" : "Send test to myself"}
                </button>
              </div>
              {smtpMsg && (
                <p className="border-[1.5px] border-forest bg-mintlight p-3 text-sm font-bold text-forest" role="status">
                  {smtpMsg}
                </p>
              )}
              {smtpErr && (
                <p className="border-[1.5px] border-destructive p-3 text-sm font-semibold text-destructive" role="alert">
                  {smtpErr}
                </p>
              )}
            </form>
          )}
        </section>

        <section>
          <h2 className="font-display text-2xl font-black text-charcoal">Customer messages</h2>
          <p className="mt-2 text-sm text-charcoal/70">
            Every booking gets a confirmation the moment it lands, and a thank-you with your review
            link at 5:00 PM once the day's work is done — sent by email, text, or both, however the
            customer
            asked. Email uses the Gmail settings above. Text messages need a Twilio account (about
            $6/month plus a few cents a text) — until then the booking form simply confirms by
            email. The moment you save Twilio settings here, the "text me" option appears on the
            booking form by itself.
          </p>
          {mf && (
            <form
              className="mt-5 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setMMsg("");
                saveMessaging.mutate({
                  google_review_url: mf.google_review_url,
                  twilio_sid: mf.twilio_sid,
                  twilio_from: mf.twilio_from,
                  twilio_token: mf.twilio_token || undefined,
                });
              }}
            >
              <label className="block">
                <span className="mb-1 block text-sm font-bold">Google review link</span>
                <input
                  className="input-sharp"
                  value={mf.google_review_url}
                  placeholder="https://g.page/r/…"
                  onChange={(e) => setMform({ ...mf, google_review_url: e.target.value })}
                />
                <span className="mt-1 block text-xs text-charcoal/60">
                  Google Business Profile → "Ask for reviews" → copy the link. It's what goes in the
                  thank-you message after each job.
                </span>
              </label>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-sm font-bold">Twilio Account SID (for SMS)</span>
                  <input
                    className="input-sharp"
                    value={mf.twilio_sid}
                    placeholder="AC…"
                    onChange={(e) => setMform({ ...mf, twilio_sid: e.target.value })}
                    autoComplete="off"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-bold">Twilio phone number</span>
                  <input
                    className="input-sharp"
                    value={mf.twilio_from}
                    placeholder="+61…"
                    onChange={(e) => setMform({ ...mf, twilio_from: e.target.value })}
                    autoComplete="off"
                  />
                </label>
              </div>
              <label className="block">
                <span className="mb-1 block text-sm font-bold">
                  Twilio auth token {messaging.data?.hasTwilioToken && "(saved — leave blank to keep it)"}
                </span>
                <input
                  className="input-sharp"
                  type="password"
                  value={mf.twilio_token}
                  onChange={(e) => setMform({ ...mf, twilio_token: e.target.value })}
                  autoComplete="new-password"
                />
              </label>
              <button type="submit" className="btn-pill !px-5 !py-2.5 text-sm" disabled={saveMessaging.isPending}>
                {saveMessaging.isPending ? "Saving & checking…" : "Save message settings"}
              </button>
              {mMsg && (
                <p className={`border-[1.5px] p-3 text-sm font-bold ${mMsg.startsWith("Saved ✓") ? "border-forest bg-mintlight text-forest" : "border-destructive text-destructive"}`} role="status">
                  {mMsg}
                </p>
              )}
            </form>
          )}
        </section>

        <section>
          <h2 className="font-display text-2xl font-black text-charcoal">Job photos — before &amp; after</h2>
          <p className="mt-2 text-sm text-charcoal/70">
            These power the <a href="/work" className="font-bold text-forest">Our work</a> page.
            Snap a "before" when you arrive and an "after" when you're done, then add the pair here —
            or add the after shot on its own for a single-photo card.
            Photos are resized automatically on upload, newest shows first.
          </p>
          <div className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-bold">Photo (before — or the finished job on its own)</span>
                <input type="file" accept="image/*" className="input-sharp" onChange={pickPhoto(setGBefore)} />
                {gBefore && <img src={gBefore} alt="Before preview" className="mt-2 aspect-[4/3] w-full border-[1.5px] border-charcoal object-cover" />}
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-bold">After photo (optional — leave empty for a single photo)</span>
                <input type="file" accept="image/*" className="input-sharp" onChange={pickPhoto(setGAfter)} />
                {gAfter && <img src={gAfter} alt="After preview" className="mt-2 aspect-[4/3] w-full border-[1.5px] border-charcoal object-cover" />}
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-bold">Caption (optional)</span>
                <input className="input-sharp" value={gCaption} placeholder="Lounge room — end of lease"
                  onChange={(e) => setGCaption(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-bold">Suburb (optional)</span>
                <input className="input-sharp" value={gSuburb} placeholder="Armidale"
                  onChange={(e) => setGSuburb(e.target.value)} />
              </label>
            </div>
            <button
              type="button"
              className="btn-pill !px-5 !py-2.5 text-sm"
              disabled={addPhoto.isPending || !gBefore}
              onClick={() => {
                setGMsg("");
                if (gBefore)
                  addPhoto.mutate({
                    caption: gCaption,
                    suburb: gSuburb,
                    beforeDataUrl: gBefore,
                    ...(gAfter ? { afterDataUrl: gAfter } : {}),
                  });
              }}
            >
              {addPhoto.isPending ? "Uploading…" : gAfter ? "Add this pair to the gallery" : "Add this photo to the gallery"}
            </button>
            {gMsg && (
              <p className={`border-[1.5px] p-3 text-sm font-bold ${gMsg.startsWith("Saved ✓") ? "border-forest bg-mintlight text-forest" : "border-destructive text-destructive"}`} role="status">
                {gMsg}
              </p>
            )}
            {(gallery.data ?? []).length > 0 && (
              <ul className="grid gap-4 md:grid-cols-3">
                {(gallery.data ?? []).map((p) => (
                  <li key={p.id} className="border-[1.5px] border-charcoal bg-background p-2">
                    <div className={p.after ? "grid grid-cols-2 gap-1" : ""}>
                      <img src={`/gallery/${p.before}`} alt={p.after ? "Before" : "Job photo"} className="aspect-square w-full object-cover" />
                      {p.after && <img src={`/gallery/${p.after}`} alt="After" className="aspect-square w-full object-cover" />}
                    </div>
                    <p className="mt-2 text-sm font-semibold text-charcoal">{p.caption || (p.after ? "Before & after" : "Finished job")}{p.suburb ? ` — ${p.suburb}` : ""}</p>
                    <button
                      type="button"
                      className="mt-1 text-sm font-bold text-destructive underline"
                      disabled={removePhoto.isPending}
                      onClick={() => removePhoto.mutate({ id: p.id })}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section>
          <h2 className="font-display text-2xl font-black text-charcoal">Admin password</h2>
          <form
            className="mt-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setMsg("");
              changePw.mutate(pw);
            }}
          >
            <label className="block">
              <span className="mb-1 block text-sm font-bold">Current password</span>
              <input className="input-sharp max-w-sm" type="password" value={pw.current}
                onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-bold">New password (8+ characters)</span>
              <input className="input-sharp max-w-sm" type="password" value={pw.next}
                onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
            </label>
            <button type="submit" className="btn-pill !px-5 !py-2.5 text-sm" disabled={changePw.isPending}>
              Change password
            </button>
          </form>
        </section>

        {msg && (
          <p className={`border-[1.5px] p-4 font-semibold ${msg.startsWith("Saved ✓") ? "border-forest bg-mintlight text-forest" : "border-destructive text-destructive"}`} role="status">
            {msg}
          </p>
        )}
      </div>
    );
  }
}

/** Resize a picked photo to max 1200px JPEG before upload — keeps payloads small. */
function resizeImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable"));
    };
    img.src = url;
  });
}

function safeParse(json: string): {
  input?: QuoteInput;
  breakdown?: { lines: { label: string; amount: number }[]; travelFee: number };
  quoteOnly?: boolean;
  payment?: "pay-now" | "payid" | "bank-transfer" | "cash" | null;
} | null {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function parseBooking(json: string | null): Partial<BookingDetails> | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as Partial<BookingDetails>;
  } catch {
    return null;
  }
}
