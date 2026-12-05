/**
 * Flood job reports — pick a flood emergency job, log technicians, hours
 * (standard / after-hours) and drying fans, write the report, and it's
 * priced off the published flood rates. Save stores it on the job; the
 * email button sends the insurer-ready PDF to the customer.
 *
 * 28 Nov 2026 (Benji): site visits — every return to the job is logged via
 * the "+ New visit" popup (conditions, checklist, moisture readings per
 * spot, meter/thermal photos) and prints as the drying-log section of the
 * report PDF. Finished flood jobs move to the "Completed floods" tab via
 * the completion stamp — nothing is deleted, so a reopened job moves back.
 *
 * 30 Nov 2026 (Benji): the job page runs in REAL job order, numbered 1–8:
 * property (address autocomplete + auto round-trip km/road time), on-site
 * protocol tick-off, what's-wet register, first-attendance hours & gear,
 * return-visit drying log, after-flood clean, photos/paperwork, report.
 * Travel fields stay editable after the auto-fill.
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from "react";
import { trpc } from "@/providers/trpc";
import { LeadEmailEditor } from "@/components/LeadEmailEditor";
import { BUSINESS, FLOOD_RATES, floodReportCharges, money, type FloodPrices, type FloodVisitTravel } from "@contracts/rates";
import {
  EMPTY_PROTOCOL,
  FLOOD_PROTOCOL_STAGES,
  WATER_CATEGORIES,
  protocolItemsFor,
  protocolRemaining,
  stageComplete,
  type FloodProtocolState,
} from "@contracts/floodProtocol";

interface LeadRowLike {
  id: number;
  name: string;
  email: string;
  phone: string;
  address: string | null;
  suburb: string | null;
  total: number;
  status: string;
  createdAt: string | Date;
  quoteJson: string;
  workOrderNumber?: string | null;
  workOrderDoc?: string | null;
}

interface FloodRequestLike {
  cause: string;
  rooms: string;
  activeLeak: string;
  insurance: string;
  notes?: string;
}

function isFloodLead(l: LeadRowLike): boolean {
  try {
    return Boolean((JSON.parse(l.quoteJson) as { flood?: unknown }).flood);
  } catch {
    return false;
  }
}

function completedAtOf(l: LeadRowLike): string | null {
  try {
    return (JSON.parse(l.quoteJson) as { floodCompletedAt?: string }).floodCompletedAt ?? null;
  } catch {
    return null;
  }
}

function reportOf(l: LeadRowLike): { savedAt: string; emailedAt?: string } | null {
  try {
    return (JSON.parse(l.quoteJson) as { floodReport?: { savedAt: string; emailedAt?: string } }).floodReport ?? null;
  } catch {
    return null;
  }
}

const ref = (id: number) => `MCC-${String(id).padStart(4, "0")}`;
const todayIso = () => new Date().toLocaleDateString("en-CA"); // yyyy-mm-dd

/** The editable fields, lifted off a stored report for dirty-checking.
 *  The address rides the lead row, so it's passed in separately. */
function snapshotOf(r: Omit<ReportFields, "propertyAddress">, propertyAddress: string, discountFallback = false): ReportFields {
  return {
    propertyAddress,
    affectedAreas: (r.affectedAreas ?? []).map((a) => ({ name: a.name, detail: a.detail })),
    contentsDamage: (r.contentsDamage ?? []).map((c) => ({ item: c.item, detail: c.detail })),
    attendedAt: r.attendedAt,
    technicians: r.technicians,
    standardHours: r.standardHours,
    afterHoursHours: r.afterHoursHours,
    saturdayHours: r.saturdayHours,
    sundayHours: r.sundayHours,
    travelKm: r.travelKm,
    travelHours: r.travelHours,
    adminCharged: r.adminCharged,
    reportCharged: r.reportCharged,
    privateCustomerDiscount: r.privateCustomerDiscount ?? discountFallback,
    fans: r.fans,
    fanDays: r.fanDays,
    dehumidifiers: r.dehumidifiers ?? 0,
    dehumidifierDays: r.dehumidifierDays ?? 1,
    inspectionCharged: r.inspectionCharged,
    extractionCallout: r.extractionCallout ?? false,
    returnCleanM2: r.returnCleanM2,
    returnCleanDate: r.returnCleanDate ?? "",
    antimicroAreas: r.antimicroAreas,
    probableCause: r.probableCause ?? "",
    summary: r.summary,
    workDone: r.workDone,
    readings: r.readings,
    insurerNotes: r.insurerNotes,
    ccEmails: r.ccEmails ?? "",
  };
}

const inputCls = "input-sharp";
const labelCls = "mb-1 block text-sm font-bold text-charcoal";

/** Numbered section head — the flood job page runs in real job order
 *  (30 Nov 2026, Benji: property → tick-off → the day's work → …). */
function SectionHead({ n, title, sub }: { n: number; title: string; sub?: string }) {
  return (
    <div>
      <p className="font-display text-lg font-black text-charcoal">
        <span className="text-forest">{n} ·</span> {title}
      </p>
      {sub && <p className="mt-0.5 text-xs text-charcoal/60">{sub}</p>}
    </div>
  );
}

export default function FloodReports({ completed = false }: { completed?: boolean }) {
  const leads = trpc.admin.listLeads.useQuery();
  // Persist the open report — a page reload mid-send (iOS does this) then
  // lands him back on the job he was invoicing, not the list.
  const [selected, setSelectedState] = useState<number | null>(() => {
    const n = Number(sessionStorage.getItem("mcc_flood_sel"));
    return Number.isFinite(n) && n > 0 ? n : null;
  });
  const setSelected = (id: number | null) => {
    if (id === null) sessionStorage.removeItem("mcc_flood_sel");
    else sessionStorage.setItem("mcc_flood_sel", String(id));
    setSelectedState(id);
  };
  const [showNew, setShowNew] = useState(false);

  const floodLeads = useMemo(
    () =>
      ((leads.data ?? []) as LeadRowLike[])
        .filter(isFloodLead)
        .filter((l) => Boolean(completedAtOf(l)) === completed),
    [leads.data, completed],
  );

  if (selected !== null) {
    return <ReportEditor id={selected} completed={completed} onBack={() => setSelected(null)} />;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-black text-charcoal">
          {completed ? "Completed floods" : "Flood job reports"}
        </h2>
        {!completed && (
          <button type="button" className="btn-pill" onClick={() => setShowNew((s) => !s)}>
            {showNew ? "Cancel" : "+ New flood job (they called you)"}
          </button>
        )}
      </div>
      <p className="mt-1 text-sm text-charcoal/70">
        {completed
          ? "Finished flood jobs live here — boards dry, gear collected, invoice out. Open one any time to view or re-email the report."
          : "Log hours and fans after a flood callout — the report prices itself at the published rates and emails to the customer as an insurer-ready PDF."}
      </p>
      {showNew && !completed && (
        <NewFloodJob
          onCreated={(id) => {
            setShowNew(false);
            setSelected(id);
          }}
        />
      )}
      <div className="mt-6 space-y-3">
        {floodLeads.length === 0 && (
          <p className="border-[1.5px] border-charcoal bg-background p-6 text-charcoal/70">
            {completed
              ? "No completed flood jobs yet. When a flood job's finished, use \"Job's done — move to Completed floods\" on its report."
              : "No flood emergencies yet. When one comes in from the flood page it lands here — or tap \"+ New flood job\" when someone rings you."}
          </p>
        )}
        {floodLeads.map((l) => {
          const rep = reportOf(l);
          const doneAt = completedAtOf(l);
          return (
            <div
              key={l.id}
              className="flex flex-wrap items-center justify-between gap-3 border-[1.5px] border-charcoal bg-background p-4"
            >
              <div>
                <p className="font-bold text-charcoal">
                  {ref(l.id)} — {l.name}
                  <span className="ml-2 text-sm font-normal text-charcoal/60">
                    {[l.suburb, l.address].filter(Boolean).join(", ")}
                  </span>
                </p>
                <p className="mt-0.5 text-sm text-charcoal/60">
                  {new Date(l.createdAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}
                  {" · "}{money(l.total)}{" · "}
                  {completed
                    ? doneAt
                      ? `Completed ${new Date(doneAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}`
                      : "Completed"
                    : rep
                      ? rep.emailedAt
                        ? `Report emailed ${new Date(rep.emailedAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}`
                        : "Report saved — not emailed yet"
                      : "No report yet"}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <DeleteFloodJob id={l.id} name={l.name} />
                <button type="button" className="btn-pill" onClick={() => setSelected(l.id)}>
                  {completed ? "View report" : rep ? "Open report" : "Write report"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Address with the same Google Places autocomplete the quote wizard uses
 *  (30 Nov 2026, Benji — the plain text box didn't search as you type).
 *  Picking a suggestion fills the suburb in too; free typing still works. */
function AddressAutocomplete({
  address,
  onAddress,
  onSuburb,
  onPicked,
}: {
  address: string;
  onAddress: (v: string) => void;
  onSuburb: (v: string) => void;
  /** Fires when a suggestion is chosen (e.g. to auto-work the travel). */
  onPicked?: (label: string) => void;
}) {
  const utils = trpc.useUtils();
  const [suggestions, setSuggestions] = useState<{ placeId: string; label: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const skipNext = useRef(false);

  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const q = address.trim();
    if (q.length < 4) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const r = await utils.public.addressSearch.fetch({ q });
        const list = r.suggestions.map((s) => ({ placeId: s.placeId, label: s.label }));
        setSuggestions(list);
        setOpen(list.length > 0);
      } catch {
        setSuggestions([]);
        setOpen(false);
      } finally {
        setSearching(false);
      }
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const pick = async (s: { placeId: string; label: string }) => {
    setOpen(false);
    skipNext.current = true;
    onAddress(s.label);
    onPicked?.(s.label);
    try {
      const r = await utils.public.addressResolve.fetch({ placeId: s.placeId });
      if (r?.label) onAddress(r.label);
      if (r?.suburb) onSuburb(r.suburb);
    } catch {
      // Keep the picked label — typing it in manually still works.
    }
  };

  return (
    <div ref={boxRef} className="relative">
      <input id="nf-address" className={inputCls} value={address} onChange={(e) => onAddress(e.target.value)} autoComplete="off" />
      {searching && <p className="mt-1 text-xs text-charcoal/50">Searching addresses…</p>}
      {open && suggestions.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto border-[1.5px] border-charcoal bg-background shadow-lg">
          {suggestions.map((s) => (
            <li key={s.placeId}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm text-charcoal hover:bg-creamlight"
                onClick={() => void pick(s)}
              >
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Customer rang instead of using the website — Ben types it in and it
 *  becomes a normal flood job, ready for the report after the callout. */
function NewFloodJob({ onCreated }: { onCreated: (id: number) => void }) {
  const utils = trpc.useUtils();
  // Same who-question as the quote wizard (17 Nov 2026, Ben): agency jobs
  // record the real estate as the job's name, plus work order # and who the
  // paperwork is addressed to.
  const [who, setWho] = useState<"customer" | "agency">("customer");
  const [agency, setAgency] = useState("");
  const [workOrder, setWorkOrder] = useState("");
  const [addressedTo, setAddressedTo] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [suburb, setSuburb] = useState("");
  const [notes, setNotes] = useState("");

  const create = trpc.admin.createFloodLead.useMutation({
    onSuccess: async (r) => {
      await utils.admin.listLeads.invalidate();
      onCreated(r.id);
    },
  });

  const valid =
    (who === "agency" ? agency.trim().length > 0 : name.trim().length > 0) &&
    phone.trim().length >= 6 &&
    address.trim().length >= 3;

  return (
    <form
      className="mt-4 space-y-4 border-[1.5px] border-charcoal bg-creamlight p-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || create.isPending) return;
        create.mutate({
          name: who === "agency" ? agency.trim() : name.trim(),
          phone: phone.trim(),
          email: email.trim() || "",
          address: address.trim(),
          suburb: suburb.trim() || undefined,
          notes: notes.trim() || undefined,
          workOrderNumber: workOrder.trim(),
          invoiceTo: addressedTo.trim(),
          contactName: who === "agency" ? name.trim() : "",
        });
      }}
    >
      <p className="font-bold text-charcoal">New flood job — phoned in</p>
      <div>
        <p className={labelCls}>Who's this job for?</p>
        <div className="inline-flex border-[1.5px] border-charcoal" role="group" aria-label="Who's this job for?">
          {(["customer", "agency"] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWho(w)}
              className={`px-5 py-2 font-bold first:border-r-[1.5px] first:border-charcoal ${who === w ? "bg-charcoal text-white" : "bg-background text-charcoal/70 hover:text-charcoal"}`}
            >
              {w === "customer" ? "A customer" : "A real estate"}
            </button>
          ))}
        </div>
      </div>
      {who === "agency" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="nf-agency" className={labelCls}>Real estate name</label>
            <input id="nf-agency" className={inputCls} value={agency} onChange={(e) => setAgency(e.target.value)} placeholder="e.g. Town & Country Armidale" />
          </div>
          <div>
            <label htmlFor="nf-wo" className={labelCls}>Work order # (optional)</label>
            <input id="nf-wo" className={inputCls} value={workOrder} onChange={(e) => setWorkOrder(e.target.value)} placeholder="e.g. PT-10492" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="nf-to" className={labelCls}>Addressed to (optional — e.g. the tenants)</label>
            <input id="nf-to" className={inputCls} value={addressedTo} onChange={(e) => setAddressedTo(e.target.value)} placeholder="Their name goes on the paperwork; emails go to the agency" />
          </div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="nf-name" className={labelCls}>{who === "agency" ? "Contact person at the agency" : "Name"}</label>
          <input id="nf-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="nf-phone" className={labelCls}>Phone</label>
          <input id="nf-phone" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="nf-address" className={labelCls}>Address</label>
          <AddressAutocomplete address={address} onAddress={setAddress} onSuburb={setSuburb} />
        </div>
        <div>
          <label htmlFor="nf-suburb" className={labelCls}>Suburb / town</label>
          <input id="nf-suburb" className={inputCls} value={suburb} onChange={(e) => setSuburb(e.target.value)} placeholder="Armidale" />
        </div>
      </div>
      <div>
        <label htmlFor="nf-email" className={labelCls}>Email (optional — needed if you'll email them the report)</label>
        <input id="nf-email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" />
      </div>
      <div>
        <label htmlFor="nf-notes" className={labelCls}>What they said (optional)</label>
        <textarea id="nf-notes" className={`${inputCls} min-h-16`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Burst hose in the laundry, water into the hallway…" />
      </div>
      {create.isError && <p className="text-sm font-semibold text-destructive">{create.error.message}</p>}
      <button type="submit" disabled={!valid || create.isPending} className="btn-pill disabled:cursor-not-allowed disabled:opacity-40">
        {create.isPending ? "Creating…" : "Create job & open the report"}
      </button>
    </form>
  );
}

/** Delete a flood job (mistakes, double-ups, cancelled callouts). Confirms
 *  first — this removes the booking entirely, not just the report. */
function DeleteFloodJob({ id, name, onDeleted }: { id: number; name: string; onDeleted?: () => void }) {
  const utils = trpc.useUtils();
  const del = trpc.admin.deleteLead.useMutation({
    onSuccess: async () => {
      await utils.admin.listLeads.invalidate();
      onDeleted?.();
    },
  });
  return (
    <button
      type="button"
      className="text-sm font-bold text-destructive underline disabled:opacity-40"
      disabled={del.isPending}
      onClick={() => {
        if (window.confirm(`Delete ${ref(id)} — ${name}? The job and its report are gone for good.`)) {
          del.mutate({ id });
        }
      }}
    >
      {del.isPending ? "Deleting…" : "Delete job"}
    </button>
  );
}

/** Resize helper for uploads (same as the gallery/work-order one in
 *  Admin.tsx — max side 1200px, JPEG 0.82). */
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

/** Open a stored data-URL document in a new tab (blob URL, so the browser
 *  doesn't choke on a giant address bar). */
function openDataUrl(dataUrl: string): boolean {
  const m = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
  if (!m) return false;
  const bin = atob(m[2].replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  window.open(URL.createObjectURL(new Blob([bytes], { type: m[1] })), "_blank");
  return true;
}

/** Real-estate work order on a flood job (16 Nov 2026, Ben: "input work
 *  orders from Realastate… a screenshot of work order and information"):
 *  the agency's work-order NUMBER (prints on the invoice automatically) and
 *  the work-order screenshot/PDF itself, stored against the job so it can be
 *  pulled up on site. Same storage as regular jobs. Module-level with its
 *  own subscriptions — the OwingBadge rule. */
function FloodWorkOrder({ id, number, doc }: { id: number; number?: string | null; doc?: string | null }) {
  const utils = trpc.useUtils();
  const fileRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = () => utils.admin.floodReportData.invalidate({ id });
  const saveNum = trpc.admin.setWorkOrderNumber.useMutation({
    onSuccess: async () => { setEditing(false); setErr(""); await refresh(); },
    onError: (e) => setErr(e.message),
  });
  const upload = trpc.admin.uploadWorkOrderDoc.useMutation({
    onSuccess: async () => { setErr(""); await refresh(); },
    onError: (e) => setErr(e.message),
  });
  const remove = trpc.admin.removeWorkOrderDoc.useMutation({
    onSuccess: async () => { setErr(""); await refresh(); },
    onError: (e) => setErr(e.message),
  });
  const current = number?.trim() || "";

  const openDoc = async () => {
    setErr("");
    setBusy(true);
    try {
      const d = await utils.admin.getWorkOrderDoc.fetch({ id });
      if (!d || !openDataUrl(d.dataUrl)) setErr("Couldn't open that document — try uploading it again.");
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
    <div className="border-[1.5px] border-charcoal bg-creamlight p-4">
      <p className="font-bold text-charcoal">Work order from the real estate</p>
      <p className="mt-0.5 text-xs text-charcoal/60">
        The agency's work-order number prints on the invoice so their accounts
        team can match the payment; the screenshot or PDF stays on the job.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {editing ? (
          <>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. 8017a-4358"
              className="w-44 max-w-full border-[1.5px] border-charcoal/40 bg-white px-2 py-1.5 text-sm"
            />
            <button type="button" className="btn-pill !px-3 !py-1 text-xs" disabled={saveNum.isPending}
              onClick={() => saveNum.mutate({ id, number: text })}>
              {saveNum.isPending ? "Saving…" : "Save"}
            </button>
            <button type="button" className="text-xs text-charcoal/50 underline" onClick={() => setEditing(false)}>cancel</button>
          </>
        ) : (
          <>
            <span className="text-sm font-semibold text-charcoal">
              No. {current || <span className="font-normal text-charcoal/50">not set</span>}
            </span>
            <button type="button" className="text-xs font-bold text-forest underline"
              onClick={() => { setText(current); setEditing(true); }}>
              {current ? "change" : "add number"}
            </button>
          </>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {doc ? (
          <>
            <button type="button" className="text-sm font-bold text-forest underline disabled:opacity-40" disabled={busy} onClick={openDoc}>
              {busy ? "Opening…" : `View ${doc}`}
            </button>
            <button type="button" className="text-xs text-charcoal/50 underline" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
              replace
            </button>
            <button type="button" className="text-xs font-semibold text-destructive underline" disabled={remove.isPending}
              onClick={() => { if (window.confirm("Remove the work-order document?")) remove.mutate({ id }); }}>
              remove
            </button>
          </>
        ) : (
          <button type="button" className="btn-pill !px-3 !py-1 text-xs" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
            {upload.isPending ? "Uploading…" : "Upload work order (screenshot or PDF)"}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,application/pdf" className="hidden" onChange={pickFile} />
      </div>
      {err && <p className="mt-2 text-xs font-semibold text-destructive">{err}</p>}
    </div>
  );
}

/** Photos of the work on a flood job (16 Nov 2026, Ben) — before/after and
 *  drying-setup shots, stored on the job and embedded at the end of the
 *  insurer PDF when the report is emailed. Up to 12, JPEG/PNG. Module-level
 *  with its own query — the OwingBadge rule. */
function FloodPhotos({ id }: { id: number }) {
  const utils = trpc.useUtils();
  const photos = trpc.admin.floodPhotos.useQuery({ id });
  const fileRef = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    await photos.refetch();
    await utils.admin.floodReportData.invalidate({ id });
  };
  const add = trpc.admin.addFloodPhoto.useMutation();
  const remove = trpc.admin.removeFloodPhoto.useMutation({
    onSuccess: refresh,
    onError: (e) => setErr(e.message),
  });
  const list = photos.data ?? [];

  const pickFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setErr("");
    setBusy(true);
    try {
      for (const file of files) {
        const dataUrl = await resizeImage(file);
        await add.mutateAsync({ id, fileName: file.name, dataUrl });
      }
      await refresh();
    } catch (err2) {
      setErr(err2 instanceof Error ? err2.message : "Couldn't save that photo — use a JPEG or PNG.");
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-[1.5px] border-charcoal bg-creamlight p-4">
      <p className="font-bold text-charcoal">Photos of the work</p>
      <p className="mt-0.5 text-xs text-charcoal/60">
        Before/after and the drying setup — they're embedded at the end of the
        insurer PDF, so shoot wide and clear. {list.length}/12 stored.
      </p>
      {list.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {list.map((p, i) => (
            <div key={`${p.fileName}-${i}`} className="relative border border-charcoal/30 bg-white">
              <button
                type="button"
                className="block w-full"
                title={`Open photo ${i + 1}`}
                onClick={() => { if (!openDataUrl(p.dataUrl)) setErr("Couldn't open that photo — upload it again."); }}
              >
                <img src={p.dataUrl} alt={`Job photo ${i + 1}`} className="h-20 w-full object-cover" />
              </button>
              <button
                type="button"
                className="absolute right-0.5 top-0.5 bg-charcoal/80 px-1.5 text-xs font-bold text-white"
                title="Delete this photo"
                disabled={remove.isPending}
                onClick={() => { if (window.confirm(`Delete photo ${i + 1}?`)) remove.mutate({ id, index: i }); }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="mt-3">
        <button type="button" className="btn-pill !px-3 !py-1 text-xs disabled:opacity-40" disabled={busy || list.length >= 12} onClick={() => fileRef.current?.click()}>
          {busy ? "Uploading…" : "+ Add photos"}
        </button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png" multiple className="hidden" onChange={pickFiles} />
      </div>
      {err && <p className="mt-2 text-xs font-semibold text-destructive">{err}</p>}
    </div>
  );
}

/** On-site protocol — the tick-off page worked through in person at the
 *  job (29 Nov 2026, Benji: "things before we start to tick off, things
 *  after we're done… a page to tick off in person that unlocks the flood
 *  page further, safety things"). Pick the water category first — dirtier
 *  water unlocks extra safety items — then each stage unlocks the next.
 *  Module-level with its own query — the OwingBadge rule. */
function FloodProtocol({ id }: { id: number }) {
  const utils = trpc.useUtils();
  const q = trpc.admin.floodProtocol.useQuery({ id });
  const [state, setState] = useState<FloodProtocolState | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (q.data && state === null) setState(q.data as FloodProtocolState);
  }, [q.data, state]);
  const save = trpc.admin.saveFloodProtocol.useMutation({
    onError: (e) => {
      setErr(e.message);
      setState(null);
      void utils.admin.floodProtocol.invalidate({ id });
    },
  });
  const cur = state ?? EMPTY_PROTOCOL;
  const cat = cur.waterCategory;

  const push = (next: FloodProtocolState) => {
    setErr("");
    setState(next);
    save.mutate({ id, waterCategory: next.waterCategory, ticks: next.ticks });
  };
  const toggle = (key: string) => {
    const ticks = { ...cur.ticks };
    if (ticks[key]) delete ticks[key];
    else ticks[key] = new Date().toISOString();
    push({ ...cur, ticks });
  };

  return (
    <div className="border-[1.5px] border-charcoal bg-creamlight p-4">
      <p className="font-bold text-charcoal">On-site protocol — tick as you go</p>
      <p className="mt-0.5 text-xs text-charcoal/60">
        Worked through in person at the job. Pick the water category — dirtier
        water unlocks extra safety steps — then each stage unlocks the next.
        Job can't move to Completed floods till it's all ticked.
      </p>
      <div className="mt-3 space-y-1.5">
        {WATER_CATEGORIES.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => push({ ...cur, waterCategory: c.value })}
            className={`flex w-full flex-wrap items-baseline gap-x-2 border-[1.5px] px-3 py-2 text-left text-sm ${
              cat === c.value ? "border-forest bg-mintlight text-forest" : "border-charcoal bg-background text-charcoal"
            }`}
          >
            <span className="font-bold">{cat === c.value ? "✓ " : ""}{c.label}</span>
            <span className={`text-xs ${cat === c.value ? "text-forest/70" : "text-charcoal/60"}`}>— {c.hint}</span>
          </button>
        ))}
      </div>
      {cat === null && (
        <p className="mt-2 text-xs font-semibold text-charcoal/60">Pick the water category to open the checklist.</p>
      )}
      {cat !== null && (
        <div className="mt-4 space-y-3">
          {FLOOD_PROTOCOL_STAGES.map((stage, si) => {
            const items = protocolItemsFor(stage, cat);
            const doneCount = items.filter((i) => cur.ticks[i.key]).length;
            const unlocked = si === 0 || stageComplete(FLOOD_PROTOCOL_STAGES[si - 1], cat, cur.ticks);
            if (!unlocked) {
              return (
                <div key={stage.key} className="border-[1.5px] border-charcoal/30 bg-background/60 p-3 opacity-70">
                  <p className="text-sm font-bold text-charcoal/60">🔒 {stage.title}</p>
                  <p className="mt-0.5 text-xs text-charcoal/50">Unlocks once “{FLOOD_PROTOCOL_STAGES[si - 1].title}” is fully ticked.</p>
                </div>
              );
            }
            return (
              <div key={stage.key} className="border-[1.5px] border-charcoal bg-background p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-charcoal">{stage.title}</p>
                  <span className={`text-xs font-bold ${doneCount === items.length ? "text-[#15803D]" : "text-charcoal/50"}`}>
                    {doneCount}/{items.length}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-charcoal/60">{stage.blurb}</p>
                <div className="mt-2 space-y-1.5">
                  {items.map((item) => {
                    const ticked = cur.ticks[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => toggle(item.key)}
                        className={`flex w-full items-center gap-2.5 border-[1.5px] px-3 py-2.5 text-left text-sm font-semibold ${
                          ticked ? "border-[#15803D] bg-[#F0FDF4] text-charcoal" : "border-charcoal bg-background text-charcoal"
                        }`}
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center border-2 text-xs font-black ${
                            ticked ? "border-[#15803D] bg-[#15803D] text-white" : "border-charcoal/40 text-transparent"
                          }`}
                        >
                          ✓
                        </span>
                        <span className={ticked ? "line-through opacity-70" : ""}>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {err && <p className="mt-2 text-xs font-semibold text-destructive">{err}</p>}
    </div>
  );
}

/** Move a flood job between the active list and Completed floods (28 Nov
 *  2026, Benji). Nothing is deleted — it's a stamp on the job, so a
 *  reopened job moves straight back. Completing is gated on the on-site
 *  protocol being fully ticked (29 Nov 2026, Benji). Module-level, own
 *  mutations/queries — the OwingBadge rule. */
function FloodCompleteButton({ id, completed, onChanged }: { id: number; completed: boolean; onChanged: () => void }) {
  const utils = trpc.useUtils();
  const protocolQ = trpc.admin.floodProtocol.useQuery({ id });
  const remaining = protocolRemaining((protocolQ.data as FloodProtocolState | undefined) ?? EMPTY_PROTOCOL);
  const blocked = !completed && remaining > 0;
  const set = trpc.admin.setFloodComplete.useMutation({
    onSuccess: async () => {
      await utils.admin.listLeads.invalidate();
      onChanged();
    },
  });
  return (
    <div>
      <button
        type="button"
        className={`w-full border-[1.5px] border-charcoal px-4 py-2.5 font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
          completed ? "bg-background text-charcoal" : "bg-[#15803D] text-white"
        }`}
        disabled={set.isPending || blocked}
        onClick={() => {
          if (
            window.confirm(
              completed
                ? "Move this job back to the active flood list?"
                : "Mark this flood job finished? It moves to Completed floods — the report and visits stay on it.",
            )
          ) {
            set.mutate({ id, complete: !completed });
          }
        }}
      >
        {set.isPending ? "Moving…" : completed ? "Move back to active floods" : "Job's done — move to Completed floods ✓"}
      </button>
      {blocked && (
        <p className="mt-1 text-center text-xs font-semibold text-destructive">
          On-site protocol has {remaining} tick{remaining === 1 ? "" : "s"} left — finish the checklist first.
        </p>
      )}
    </div>
  );
}

// ── Site visits (28 Nov 2026, Benji) ──────────────────────────────────
// Every return to a flood job is its own visit: the popup collects the
// day's conditions, the checklist, moisture readings per spot and
// meter/thermal photos. The list prints as the drying-log section of the
// insurer report PDF.

interface VisitReading {
  location: string;
  percent: number;
}

/** A reading row in the new-visit popup — percent stays blank until the
 *  meter's actually been poked in, so untouched prefilled rooms don't save. */
interface ReadingRow {
  location: string;
  percent: number | null;
}

interface VisitPhoto {
  fileName: string;
  dataUrl: string;
  kind: "meter" | "thermal" | "general";
}

interface FloodVisitLike {
  id: string;
  visitedAt: string;
  workDone?: string;
  minutesOnSite: number;
  travelKm?: number; // round-trip km billed for this trip (29 Nov 2026)
  travelMinutes?: number; // round-trip road minutes
  technicians?: number; // operators who travelled — road time bills per operator
  tempC: number | null;
  rhPercent: number | null;
  fansRunning: number;
  dehumidifiersRunning: number;
  checks: {
    underlayRemoved: boolean;
    antimicrobialApplied: boolean;
    windowsClosed: boolean;
    fansRepositioned: boolean;
    dehumidifierEmptied: boolean;
    extractedWater: boolean;
    equipmentCollected: boolean;
    roomsOffLimits: boolean; // 1 Dec 2026 (Benji): wet rooms off-limits — kids & pets out
    noSleeping: boolean; // 1 Dec 2026 (Benji): nobody sleeps in the affected rooms
  };
  readings: VisitReading[];
  notes: string;
  photos: VisitPhoto[];
  signedBy?: string; // occupant sign-off on the day (29 Nov 2026 late)
  signatureDataUrl?: string | null;
  createdAt: string;
}

const CHECK_ITEMS: { key: keyof FloodVisitLike["checks"]; label: string }[] = [
  { key: "underlayRemoved", label: "Wet underlay pulled out" },
  { key: "antimicrobialApplied", label: "Anti-microbial applied" },
  { key: "windowsClosed", label: "Windows & doors shut (dehumidifier can work)" },
  { key: "fansRepositioned", label: "Fans moved to the wettest spots" },
  { key: "dehumidifierEmptied", label: "Dehumidifier emptied / drain checked" },
  { key: "extractedWater", label: `Suction machine — sucked up water again (+$${FLOOD_RATES.reextractPerVisit} re-extraction)` },
  { key: "equipmentCollected", label: "Equipment collected — final visit" },
  // 1 Dec 2026 (Benji: "rooms off limits tick box … if room can't be slept
  // in or not") — ticked = the occupant was told on the day; the day-1
  // update email only says it when ticked.
  { key: "roomsOffLimits", label: "Wet rooms off-limits — kids & pets out (told the occupant)" },
  { key: "noSleeping", label: "Nobody sleeps in the affected rooms (told the occupant)" },
];

const visitDay = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });

/** 1 Dec 2026 (Benji): every visit gets its own border colour so the drying
 *  log reads at a glance — brand blue first, then hot orange / hot green /
 *  hot pink (the report's payment-title colours), cycling for 5+ visits. */
const VISIT_COLORS = ["#1A6FD1", "#F97316", "#16A34A", "#E91E63"];

/** The visits log on a flood job — one line per visit, tap to expand, and
 *  the "+ New visit" popup. Module-level with its own query — the
 *  OwingBadge rule. */
function FloodVisits({ id, areas, address, canFinish }: { id: number; areas: { name: string }[]; address: string; canFinish: boolean }) {
  const visits = trpc.admin.floodVisits.useQuery({ id });
  const [showNew, setShowNew] = useState(false);
  // 1 Dec 2026 (Benji: "edit button for the visits") — which visit is open
  // in the same popup for fixing, or none.
  const [editing, setEditing] = useState<{ visit: FloodVisitLike; index: number } | null>(null);
  const list = (visits.data ?? []) as FloodVisitLike[];
  const collected = list.some((v) => v.checks.equipmentCollected);

  return (
    <div className="border-[1.5px] border-charcoal bg-creamlight p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold text-charcoal">Site visits</p>
        <button type="button" className="btn-pill !px-3 !py-1 text-xs" onClick={() => setShowNew(true)}>
          + New visit
        </button>
      </div>
      <p className="mt-0.5 text-xs text-charcoal/60">
        Log every return — readings, checklist, meter &amp; thermal photos. They print
        as the drying log in the insurer report. Every visit bills time on site
        (hourly, per operator) + travel, floored at the ${FLOOD_RATES.visitMinimum} minimum —{" "}
        <span className="font-semibold text-charcoal">the job total updates itself the moment a visit is saved or deleted.</span>{" "}
        Mid-job visits email the customer a drying update automatically (untick in the popup to keep one quiet); save the gear-collected visit as an END visit and the whole job-done package fires from the same save.{" "}
        {list.length} visit{list.length === 1 ? "" : "s"} logged.
      </p>
      {collected && (
        <p className="mt-2 border-[1.5px] border-[#15803D] bg-[#F0FDF4] px-3 py-2 text-xs font-bold text-[#15803D]">
          Equipment collected — that was logged as the final visit.
        </p>
      )}
      {list.length > 0 && (
        <div className="mt-3 space-y-2">
          {list.map((v, i) => (
            <VisitCard key={v.id} leadId={id} visit={v} index={i} onEdit={() => setEditing({ visit: v, index: i })} />
          ))}
        </div>
      )}
      {showNew && <NewVisitModal id={id} visitNumber={list.length + 1} areas={areas} address={address} canFinish={canFinish} onClose={() => setShowNew(false)} />}
      {editing && (
        <NewVisitModal
          id={id}
          visitNumber={editing.index + 1}
          areas={areas}
          address={address}
          existing={editing.visit}
          canFinish={canFinish}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** One visit — collapsed to a summary line, tap for the full detail. */
function VisitCard({ leadId, visit: v, index, onEdit }: { leadId: number; visit: FloodVisitLike; index: number; onEdit: () => void }) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const remove = trpc.admin.removeFloodVisit.useMutation({
    onSuccess: async () => {
      await utils.admin.floodVisits.invalidate({ id: leadId });
      // Deleting a visit re-prices the job server-side — refresh the total.
      await utils.admin.floodReportData.invalidate({ id: leadId });
    },
    onError: (e) => setErr(e.message),
  });
  const cond: string[] = [];
  if (v.tempC !== null) cond.push(`${v.tempC}°C`);
  if (v.rhPercent !== null) cond.push(`${v.rhPercent}% RH`);
  if (v.fansRunning > 0) cond.push(`${v.fansRunning} fan${v.fansRunning > 1 ? "s" : ""}`);
  if (v.dehumidifiersRunning > 0) cond.push(`${v.dehumidifiersRunning} dehum`);
  const doneCount = CHECK_ITEMS.filter((c) => v.checks[c.key]).length;

  const color = VISIT_COLORS[index % VISIT_COLORS.length];

  return (
    <div className="border-2 bg-background" style={{ borderColor: color }}>
      <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 p-3 text-left" onClick={() => setOpen((o) => !o)}>
        <span className="flex flex-wrap items-center gap-2">
          <span className="px-2 py-0.5 text-[11px] font-black uppercase tracking-widest text-white" style={{ backgroundColor: color }}>
            Visit {index + 1}
          </span>
          <span className="text-sm font-bold text-charcoal">{visitDay(v.visitedAt)}</span>
        </span>
        <span className="text-xs text-charcoal/60">
          {v.readings.length} reading{v.readings.length === 1 ? "" : "s"}
          {cond.length > 0 ? ` · ${cond.join(" · ")}` : ""}
          {v.photos.length > 0 ? ` · ${v.photos.length} photo${v.photos.length === 1 ? "" : "s"}` : ""}
          {" "}{open ? "▲" : "▼"}
        </span>
      </button>
      {open && (
        <div className="space-y-2 border-t-2 p-3 text-sm text-charcoal/80" style={{ borderColor: color }}>
          {v.workDone && (
            <p className="whitespace-pre-wrap">
              <span className="font-semibold text-charcoal">Work done:</span> {v.workDone}
            </p>
          )}
          {v.minutesOnSite > 0 && <p>{v.minutesOnSite} min on site</p>}
          {(v.travelKm ?? 0) > 0 && (
            <p>
              <span className="font-semibold text-charcoal">Travel:</span> {v.travelKm} km round trip
              {(v.travelMinutes ?? 0) > 0 ? ` · ${Math.round(v.travelMinutes as number)} min on the road` : ""}
              {(v.technicians ?? 1) > 1 ? ` · ${v.technicians} operators (road time ×${v.technicians})` : ""} — billed as its own line
            </p>
          )}
          {doneCount > 0 && (
            <p>
              <span className="font-semibold text-charcoal">Checks:</span>{" "}
              {CHECK_ITEMS.filter((c) => v.checks[c.key]).map((c) => c.label).join(" · ")}
            </p>
          )}
          {v.readings.length > 0 && (
            <div>
              <p className="font-semibold text-charcoal">Moisture readings</p>
              <ul className="mt-1 space-y-0.5">
                {v.readings.map((r, i) => (
                  <li key={i} className="flex justify-between gap-3 border-b border-charcoal/10 pb-0.5">
                    <span>{r.location}</span>
                    <span className={`font-bold ${r.percent <= 16 ? "text-[#15803D]" : "text-charcoal"}`}>{r.percent}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {v.notes && <p className="whitespace-pre-wrap">{v.notes}</p>}
          {(v.signedBy?.trim() || v.signatureDataUrl) && (
            <div className="flex items-center gap-3 border-[1.5px] border-[#15803D] bg-[#F0FDF4] px-3 py-2">
              {v.signatureDataUrl && <img src={v.signatureDataUrl} alt="Occupant signature" className="h-9 max-w-28 border-b border-charcoal/30 bg-white object-contain" />}
              <p className="text-xs font-bold text-[#15803D]">
                Signed on site{v.signedBy?.trim() ? ` by ${v.signedBy.trim()}` : ""} — prints in the report and on the drying certificate.
              </p>
            </div>
          )}
          {v.photos.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {v.photos.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  className="relative border border-charcoal/30 bg-white"
                  title={`${p.kind === "meter" ? "Moisture meter" : p.kind === "thermal" ? "Thermal" : "Visit"} photo ${i + 1}`}
                  onClick={() => { if (!openDataUrl(p.dataUrl)) setErr("Couldn't open that photo — upload it again."); }}
                >
                  <img src={p.dataUrl} alt={`Visit photo ${i + 1}`} className="h-20 w-full object-cover" />
                  <span className="absolute bottom-0 left-0 bg-charcoal/80 px-1 text-[10px] font-bold uppercase text-white">
                    {p.kind === "meter" ? "meter" : p.kind === "thermal" ? "thermal" : "photo"}
                  </span>
                </button>
              ))}
            </div>
          )}
          {err && <p className="text-xs font-semibold text-destructive">{err}</p>}
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              className="text-xs font-semibold text-forest underline"
              onClick={onEdit}
            >
              Edit this visit
            </button>
            <button
              type="button"
              className="text-xs font-semibold text-destructive underline disabled:opacity-40"
              disabled={remove.isPending}
              onClick={() => { if (window.confirm(`Delete visit ${index + 1} (${visitDay(v.visitedAt)})?`)) remove.mutate({ id: leadId, visitId: v.id }); }}
            >
              {remove.isPending ? "Deleting…" : "Delete this visit"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Free road distance for one flood visit: Photon (OSM) geocodes the
 *  property address, the public OSRM demo server routes it from home base.
 *  Returns ONE-WAY km + road minutes, or null when either lookup fails. */
async function oneWayTravel(address: string): Promise<{ km: number; minutes: number } | null> {
  try {
    const geo = await fetch(
      "https://photon.komoot.io/api/?limit=3&lang=en" +
        `&lat=${BUSINESS.origin.lat}&lon=${BUSINESS.origin.lon}` +
        "&bbox=150.2,-31.6,153.0,-29.5&q=" +
        encodeURIComponent(address),
      { headers: { Accept: "application/json" } },
    );
    if (!geo.ok) return null;
    const data = await geo.json();
    const feat = (data.features ?? []).find(
      (f: { properties?: { state?: string } }) =>
        f.properties?.state === "New South Wales" || f.properties?.state === "NSW",
    ) ?? data.features?.[0];
    const coords = feat?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;
    const route = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${BUSINESS.origin.lon},${BUSINESS.origin.lat};${coords[0]},${coords[1]}?overview=false`,
    );
    if (!route.ok) return null;
    const r = await route.json();
    const metres = r?.routes?.[0]?.distance;
    const seconds = r?.routes?.[0]?.duration;
    if (typeof metres !== "number" || typeof seconds !== "number") return null;
    return { km: metres / 1000, minutes: seconds / 60 };
  } catch {
    return null;
  }
}

/** Finger/stylus signature pad (29 Nov 2026 late, Benji: "tenant sign-off").
 *  Draws on a DPR-scaled canvas; reports the PNG data URL up on each stroke
 *  end, null when cleared. Transparent background so it overlays the PDF
 *  signature line cleanly. */
function SignaturePad({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#171E27";
  }, []);

  const pos = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    drawing.current = true;
    ref.current!.setPointerCapture(e.pointerId);
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    dirty.current = true;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (dirty.current && ref.current) {
      setHasInk(true);
      onChange(ref.current.toDataURL("image/png"));
    }
  };
  const clear = () => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (c && ctx) ctx.clearRect(0, 0, c.clientWidth, c.clientHeight);
    dirty.current = false;
    setHasInk(false);
    onChange(null);
  };

  return (
    <div>
      <canvas
        ref={ref}
        className="h-28 w-full touch-none border-[1.5px] border-charcoal bg-white"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-label="Signature pad — sign with finger or stylus"
      />
      <div className="mt-1 flex items-center justify-between">
        <p className="text-[11px] text-charcoal/50">Sign with a finger — it saves with the visit.</p>
        {hasInk && (
          <button type="button" className="text-xs font-bold text-destructive underline" onClick={clear}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

/** The "+ New visit" popup (28 Nov 2026, Benji: "hidden till u need it") —
 *  the full day's checks in one form. Saves as a dated visit on the job.
 *  1 Dec 2026 (Benji: "we need an edit button for the visits for floods"):
 *  pass `existing` and the same form edits that visit in place — everything
 *  pre-fills, the signature and photos carry over unless replaced, and the
 *  save calls updateFloodVisit (which re-prices the job like add/delete). */
function NewVisitModal({ id, visitNumber, areas, address, existing, canFinish, onClose }: { id: number; visitNumber: number; areas: { name: string }[]; address: string; existing?: FloodVisitLike; canFinish: boolean; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [visitedAt, setVisitedAt] = useState(existing?.visitedAt ?? todayIso());
  // The big visit-type tick up the top (1 Dec 2026, Benji: "tick big box up
  // the top as it's an important box … coloured box or border that u tick as
  // mid job visit or end"). MID-JOB = gear keeps running, the drying update
  // emails itself on save; END = confirmed dry, gear collected, and the
  // job-done package (invoice + report + certificate, one PDF) fires from
  // the same save.
  const [visitKind, setVisitKind] = useState<"mid" | "end">(existing?.checks.equipmentCollected ? "end" : "mid");
  // Mid-job visits 2+ email the customer a drying update on save — on by
  // default, untick to keep this visit quiet.
  const [sendUpdate, setSendUpdate] = useState(true);
  const [workDone, setWorkDone] = useState(existing?.workDone ?? "");
  const [minutesOnSite, setMinutesOnSite] = useState(existing?.minutesOnSite ?? 0);
  // Travel for THIS trip out (29 Nov 2026, Benji: "each visit is more travel
  // fees") — auto-worked from the flood address, editable, bills itself.
  const [travelKm, setTravelKm] = useState(existing?.travelKm ?? 0);
  const [travelMinutes, setTravelMinutes] = useState(existing?.travelMinutes ?? 0);
  const [techs, setTechs] = useState(existing?.technicians ?? 1);
  const [travelAuto, setTravelAuto] = useState<"idle" | "loading" | "ok" | "failed">("idle");
  const [tempC, setTempC] = useState(existing?.tempC != null ? String(existing.tempC) : "");
  const [rhPercent, setRhPercent] = useState(existing?.rhPercent != null ? String(existing.rhPercent) : "");
  const [fansRunning, setFansRunning] = useState(existing?.fansRunning ?? 0);
  const [dehumidifiersRunning, setDehumidifiersRunning] = useState(existing?.dehumidifiersRunning ?? 0);
  const [checks, setChecks] = useState<FloodVisitLike["checks"]>(
    existing
      ? { ...existing.checks }
      : {
          underlayRemoved: false,
          antimicrobialApplied: false,
          windowsClosed: false,
          fansRepositioned: false,
          dehumidifierEmptied: false,
          extractedWater: false,
          equipmentCollected: false,
          roomsOffLimits: false,
          noSleeping: false,
        },
  );

  // Work out the round trip as soon as the popup opens — there and back.
  // (Editing skips this: the trip's travel was recorded on the day.)
  useEffect(() => {
    if (existing || address.trim().length < 4) return;
    let alive = true;
    setTravelAuto("loading");
    void oneWayTravel(address.trim()).then((oneWay) => {
      if (!alive) return;
      if (!oneWay) {
        setTravelAuto("failed");
        return;
      }
      setTravelKm(Math.round(oneWay.km * 2 * 10) / 10);
      setTravelMinutes(Math.round(oneWay.minutes * 2));
      setTravelAuto("ok");
    });
    return () => { alive = false; };
    // Once per popup open — the address is fixed for the job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Readings prefill from the job's affected-areas register — one row per
  // wet room/cabinet, percent blank until the meter's been in it. Editing
  // prefills from the visit's own logged readings instead.
  const [readings, setReadings] = useState<ReadingRow[]>(
    existing && existing.readings.length > 0
      ? existing.readings.map((r) => ({ location: r.location, percent: r.percent }))
      : areas.length > 0
        ? areas.map((a) => ({ location: a.name, percent: null }))
        : [{ location: "", percent: null }],
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [photos, setPhotos] = useState<VisitPhoto[]>(existing ? existing.photos.map((p) => ({ ...p })) : []);
  // Occupant sign-off — the tenant signs that today's work/readings are
  // right (29 Nov 2026 late gap audit). Optional, but it's the proof if a
  // tenant later disputes the readings. On an edit the signature on file
  // carries over unless a new one is drawn (the pad always starts blank).
  const [signedBy, setSignedBy] = useState(existing?.signedBy ?? "");
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(existing?.signatureDataUrl ?? null);
  const [err, setErr] = useState("");
  const [busyPhotos, setBusyPhotos] = useState(false);
  const meterRef = useRef<HTMLInputElement>(null);
  const thermalRef = useRef<HTMLInputElement>(null);
  const generalRef = useRef<HTMLInputElement>(null);

  const add = trpc.admin.addFloodVisit.useMutation({
    onSuccess: async () => {
      await utils.admin.floodVisits.invalidate({ id });
      await utils.admin.floodReportData.invalidate({ id });
      // END visit — the visit's in; now fire the job-done package straight
      // from the popup (one PDF: invoice + report + certificate). A send
      // failure leaves the visit saved and points at the sidebar button.
      if (!existing && visitKind === "end" && canFinish) {
        jobDone.mutate({ id });
        return;
      }
      onClose();
    },
    onError: async (e) => {
      // 6 Dec 2026 (Robert's visit-1 save): a hiccup AFTER the server save
      // (the refresh, not the write) can surface here as a raw TypeError —
      // his visit HAD saved, but the red text read like it was lost, which
      // invites a double-log. Re-read the visits first: if this one actually
      // landed, treat it as the success it is and close quietly.
      try {
        const list = await utils.admin.floodVisits.fetch({ id });
        if (!existing && Array.isArray(list) && list.length >= visitNumber) {
          await utils.admin.floodVisits.invalidate({ id });
          await utils.admin.floodReportData.invalidate({ id });
          onClose();
          return;
        }
      } catch { /* fall through to the real error */ }
      setErr(e.message);
    },
  });
  const jobDone = trpc.admin.floodJobDone.useMutation({
    onSuccess: async () => {
      await utils.admin.listLeads.invalidate();
      await utils.admin.floodVisits.invalidate({ id });
      await utils.admin.floodReportData.invalidate({ id });
      onClose();
    },
    onError: (e) => setErr(`Visit saved ✓ — but the job-done email didn't go: ${e.message} Use the "Job done" button in the sidebar.`),
  });
  const update = trpc.admin.updateFloodVisit.useMutation({
    onSuccess: async () => {
      await utils.admin.floodVisits.invalidate({ id });
      await utils.admin.floodReportData.invalidate({ id });
      onClose();
    },
    onError: (e) => setErr(e.message),
  });
  const pending = add.isPending || update.isPending || jobDone.isPending;

  // END visit = gear collected: tick the box, zero the running-gear counts.
  // MID-JOB unticks it again (gear counts stay as typed).
  const pickKind = (k: "mid" | "end") => {
    setVisitKind(k);
    if (k === "end") {
      setChecks((c) => ({ ...c, equipmentCollected: true }));
      setFansRunning(0);
      setDehumidifiersRunning(0);
    } else {
      setChecks((c) => ({ ...c, equipmentCollected: false }));
    }
  };

  const numOrNull = (s: string): number | null => {
    const n = Number(s);
    return s.trim() !== "" && Number.isFinite(n) ? n : null;
  };
  const cleanReadings = readings
    .filter((r) => r.location.trim().length > 0 && r.percent !== null)
    .map((r) => ({ location: r.location.trim(), percent: Math.max(0, Math.min(100, r.percent as number)) }));
  const valid = visitedAt.length === 10 && workDone.trim().length > 0 && !pending && !busyPhotos;

  const pickPhotos = (kind: VisitPhoto["kind"]) => async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setErr("");
    setBusyPhotos(true);
    try {
      const next = [...photos];
      for (const file of files) {
        if (next.length >= 6) break;
        next.push({ fileName: file.name, dataUrl: await resizeImage(file), kind });
      }
      setPhotos(next);
    } catch {
      setErr("Couldn't read that photo — use a JPEG or PNG.");
    } finally {
      setBusyPhotos(false);
    }
  };

  const save = () => {
    if (!valid) return;
    const payload = {
      visitedAt,
      workDone: workDone.trim(),
      minutesOnSite: Math.max(0, Math.round(minutesOnSite)),
      travelKm: Math.max(0, Math.round(travelKm * 10) / 10),
      travelMinutes: Math.max(0, Math.round(travelMinutes)),
      technicians: Math.min(6, Math.max(1, Math.round(techs))),
      tempC: numOrNull(tempC),
      rhPercent: numOrNull(rhPercent),
      fansRunning: Math.max(0, Math.round(fansRunning)),
      dehumidifiersRunning: Math.max(0, Math.round(dehumidifiersRunning)),
      checks,
      readings: cleanReadings,
      notes: notes.trim(),
      signedBy: signedBy.trim(),
      signatureDataUrl,
      photos,
    };
    if (existing) update.mutate({ id, visitId: existing.id, ...payload });
    else {
      if (
        visitKind === "end" &&
        canFinish &&
        !window.confirm(
          "Final visit — gear collected. Saving logs the visit, then the job-done email (invoice + full report + drying certificate in one PDF) goes to the customer and any CCs, and the job moves to Awaiting payment. Go ahead?",
        )
      )
        return;
      add.mutate({ id, ...payload, sendUpdate: visitKind === "mid" && visitNumber > 1 ? sendUpdate : false });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal/60 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={existing ? `Edit visit ${visitNumber}` : "New site visit"}>
      <div className="max-h-[92svh] w-full max-w-2xl overflow-y-auto border-[1.5px] border-charcoal bg-background p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="font-display text-xl font-black text-charcoal">{existing ? `Edit visit ${visitNumber}` : `Visit ${visitNumber} — log the checks`}</p>
          <button type="button" className="text-2xl font-black leading-none text-charcoal/50 hover:text-charcoal" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {/* The big visit-type tick (1 Dec 2026, Benji: "tick big box up the
            top as it's an important box … coloured box or border that u tick
            as mid job visit or end"). MID-JOB = gear keeps running and the
            drying update emails itself on save; END = confirmed dry, gear
            collected, job-done package fires from the same save. */}
        <div className="mt-4">
          <p className={labelCls}>What kind of visit is this?</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={visitKind === "mid"}
              onClick={() => pickKind("mid")}
              className={`border-2 p-3 text-left ${visitKind === "mid" ? "border-[#1A6FD1] bg-[#C5E3F8]/40" : "border-charcoal/25 bg-background"}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-black uppercase tracking-widest text-[#1A6FD1]">Mid-job visit</span>
                {visitKind === "mid" && <span className="bg-[#1A6FD1] px-2 py-0.5 text-[11px] font-black text-white">✓ TICKED</span>}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-charcoal/70">
                Readings &amp; checks — the gear keeps running. The drying update emails itself when this saves.
              </span>
            </button>
            <button
              type="button"
              aria-pressed={visitKind === "end"}
              onClick={() => pickKind("end")}
              className={`border-2 p-3 text-left ${visitKind === "end" ? "border-[#16A34A] bg-[#F0FDF4]" : "border-charcoal/25 bg-background"}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-black uppercase tracking-widest text-[#16A34A]">End visit</span>
                {visitKind === "end" && <span className="bg-[#16A34A] px-2 py-0.5 text-[11px] font-black text-white">✓ TICKED</span>}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-charcoal/70">
                Confirmed dry — equipment collected. Saving fires the job-done package: invoice + report + certificate in one PDF.
              </span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="nv-date" className={labelCls}>Visit date</label>
            <input id="nv-date" type="date" className={inputCls} value={visitedAt} onChange={(e) => setVisitedAt(e.target.value)} />
          </div>
          <div>
            <label htmlFor="nv-mins" className={labelCls}>Minutes on site — bills hourly</label>
            <input id="nv-mins" type="number" min={0} max={600} className={inputCls} value={minutesOnSite || ""} onChange={(e) => setMinutesOnSite(Math.max(0, Math.round(Number(e.target.value) || 0)))} placeholder="e.g. 20" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="nv-temp" className={labelCls}>Room °C</label>
              <input id="nv-temp" type="number" step="0.5" className={inputCls} value={tempC} onChange={(e) => setTempC(e.target.value)} placeholder="21" />
            </div>
            <div>
              <label htmlFor="nv-rh" className={labelCls}>Humidity %</label>
              <input id="nv-rh" type="number" min={0} max={100} className={inputCls} value={rhPercent} onChange={(e) => setRhPercent(e.target.value)} placeholder="55" />
            </div>
          </div>
        </div>

        <div className="mt-4 border-[1.5px] border-charcoal bg-creamlight p-3">
          <p className={labelCls}>Travel this visit — bills itself on the report</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="nv-tkm" className="text-xs font-semibold text-charcoal/70">Round trip (km)</label>
              <input
                id="nv-tkm"
                type="number"
                min={0}
                step={0.1}
                className={inputCls}
                value={travelKm || ""}
                onChange={(e) => setTravelKm(Math.max(0, Number(e.target.value) || 0))}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="nv-tmin" className="text-xs font-semibold text-charcoal/70">On the road (minutes)</label>
              <input
                id="nv-tmin"
                type="number"
                min={0}
                step={1}
                className={inputCls}
                value={travelMinutes || ""}
                onChange={(e) => setTravelMinutes(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="nv-techs" className="text-xs font-semibold text-charcoal/70">Operators on the trip</label>
              <input
                id="nv-techs"
                type="number"
                min={1}
                max={6}
                step={1}
                className={inputCls}
                value={techs || ""}
                onChange={(e) => setTechs(Math.min(6, Math.max(1, Math.round(Number(e.target.value) || 1))))}
                placeholder="1"
              />
            </div>
          </div>
          <p className="mt-1 text-[11px] text-charcoal/50">km bills once for the van — road time bills per operator. Visit total (time on site + travel) floors at the ${FLOOD_RATES.visitMinimum} minimum, even with nothing logged.</p>
          {/* Live earnings for this visit (30 Nov 2026, Benji: "how much
              money do we get paid to travel there per hour on each visit")
              — same maths as floodReportCharges, so the number here matches
              the report line exactly. */}
          {(() => {
            const dow = new Date(`${visitedAt}T12:00:00`).getDay();
            const band = dow === 0 ? FLOOD_RATES.labourSunday : dow === 6 ? FLOOD_RATES.labourSaturday : FLOOD_RATES.labourPerHour;
            const bandNote = dow === 0 ? " (Sunday rate)" : dow === 6 ? " (Saturday rate)" : "";
            const siteH = Math.round((Math.max(0, minutesOnSite) / 60) * 10) / 10;
            const roadH = Math.round((Math.max(0, travelMinutes) / 60) * 10) / 10;
            const kmEarn = travelKm * FLOOD_RATES.travelPerKm;
            const roadEarn = roadH * techs * FLOOD_RATES.travelTechPerHour;
            const siteEarn = siteH * techs * band;
            const visitTotal = Math.max(FLOOD_RATES.visitMinimum, kmEarn + roadEarn + siteEarn);
            const floored = kmEarn + roadEarn + siteEarn < FLOOD_RATES.visitMinimum;
            return (
              <div className="mt-2 border-[1.5px] border-forest/40 bg-mintlight px-3 py-2 text-xs leading-relaxed text-charcoal/80">
                <p className="font-bold text-charcoal">This visit earns</p>
                <ul className="mt-1 space-y-0.5">
                  {travelKm > 0 && (
                    <li>Van — {travelKm} km × ${FLOOD_RATES.travelPerKm.toFixed(2)}/km = <strong className="text-charcoal">{money(kmEarn)}</strong></li>
                  )}
                  {roadH > 0 && (
                    <li>Road time — {techs > 1 ? `${techs} operators × ` : ""}{roadH}h × {money(FLOOD_RATES.travelTechPerHour)}/operator·hr = <strong className="text-charcoal">{money(roadEarn)}</strong></li>
                  )}
                  {siteH > 0 && (
                    <li>On site — {techs > 1 ? `${techs} operators × ` : ""}{siteH}h × {money(band)}/operator·hr{bandNote} = <strong className="text-charcoal">{money(siteEarn)}</strong></li>
                  )}
                  <li className="border-t border-forest/30 pt-1 font-bold text-forest">
                    Visit total {money(visitTotal)}{floored ? ` — floored at the ${money(FLOOD_RATES.visitMinimum)} minimum` : ""}
                  </li>
                </ul>
              </div>
            );
          })()}
          <p className="mt-1.5 text-xs text-charcoal/60">
            {travelAuto === "loading" && "Working out the drive from the flood address…"}
            {travelAuto === "ok" && "Worked out automatically (there and back) — tweak it if you drove a different way."}
            {travelAuto === "failed" && "Couldn't work out the drive automatically — type the km and minutes in."}
            {travelAuto === "idle" && (address.trim().length < 4 ? "Add the flood property address above and this fills itself in." : "Set to 0 for no travel charge this visit.")}
          </p>
        </div>

        <div className="mt-4">
          <label htmlFor="nv-work" className={labelCls}>What happened this visit</label>
          <textarea
            id="nv-work"
            className={`${inputCls} min-h-20`}
            value={workDone}
            onChange={(e) => setWorkDone(e.target.value)}
            placeholder="e.g. Extracted standing water in lounge & hallway, pulled wet underlay, anti-microbial down, 3 fans + dehumidifier set…"
          />
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="nv-fans" className={labelCls}>Fans running</label>
            <input id="nv-fans" type="number" min={0} max={40} className={inputCls} value={fansRunning || ""} onChange={(e) => setFansRunning(Math.max(0, Math.round(Number(e.target.value) || 0)))} placeholder="0" />
          </div>
          <div>
            <label htmlFor="nv-dehum" className={labelCls}>Dehumidifiers running</label>
            <input id="nv-dehum" type="number" min={0} max={20} className={inputCls} value={dehumidifiersRunning || ""} onChange={(e) => setDehumidifiersRunning(Math.max(0, Math.round(Number(e.target.value) || 0)))} placeholder="0" />
          </div>
        </div>

        <div className="mt-4">
          <p className={labelCls}>Moisture readings</p>
          <div className="space-y-2">
            {readings.map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  className={`${inputCls} flex-1`}
                  value={r.location}
                  onChange={(e) => setReadings(readings.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)))}
                  placeholder="Spot — e.g. Lounge NE corner boards"
                  aria-label={`Reading ${i + 1} location`}
                />
                <input
                  className={`${inputCls} w-20`}
                  type="number"
                  min={0}
                  max={100}
                  value={r.percent ?? ""}
                  onChange={(e) => setReadings(readings.map((x, j) => (j === i ? { ...x, percent: e.target.value === "" ? null : Number(e.target.value) } : x)))}
                  placeholder="%"
                  aria-label={`Reading ${i + 1} percent`}
                />
                <button
                  type="button"
                  className="text-lg font-black text-charcoal/40 hover:text-destructive"
                  aria-label={`Remove reading ${i + 1}`}
                  onClick={() => setReadings(readings.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="mt-2 text-xs font-bold text-forest underline"
            onClick={() => setReadings([...readings, { location: "", percent: null }])}
          >
            + Add another spot (cabinet, skirting…)
          </button>
        </div>

        <div className="mt-4">
          <p className={labelCls}>Today's checks</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {CHECK_ITEMS.map((c) => (
              <label key={c.key} className="flex items-center gap-2 border-[1.5px] border-charcoal bg-background px-3 py-2 text-sm font-semibold text-charcoal">
                <input
                  type="checkbox"
                  checked={checks[c.key]}
                  onChange={(e) => setChecks({ ...checks, [c.key]: e.target.checked })}
                />
                {c.label}
              </label>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <p className={labelCls}>Photos from this visit ({photos.length}/6)</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-pill !px-3 !py-1 text-xs disabled:opacity-40" disabled={busyPhotos || photos.length >= 6} onClick={() => meterRef.current?.click()}>
              + Moisture meter photos
            </button>
            <button type="button" className="btn-pill !px-3 !py-1 text-xs disabled:opacity-40" disabled={busyPhotos || photos.length >= 6} onClick={() => thermalRef.current?.click()}>
              + Thermal camera photos
            </button>
            <button type="button" className="btn-pill !px-3 !py-1 text-xs disabled:opacity-40" disabled={busyPhotos || photos.length >= 6} onClick={() => generalRef.current?.click()}>
              + Other photos
            </button>
            <input ref={meterRef} type="file" accept="image/jpeg,image/png" multiple className="hidden" onChange={pickPhotos("meter")} />
            <input ref={thermalRef} type="file" accept="image/jpeg,image/png" multiple className="hidden" onChange={pickPhotos("thermal")} />
            <input ref={generalRef} type="file" accept="image/jpeg,image/png" multiple className="hidden" onChange={pickPhotos("general")} />
          </div>
          {busyPhotos && <p className="mt-1 text-xs text-charcoal/60">Reading photos…</p>}
          {photos.length > 0 && (
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
              {photos.map((p, i) => (
                <div key={i} className="relative border border-charcoal/30 bg-white">
                  <img src={p.dataUrl} alt={`New photo ${i + 1}`} className="h-16 w-full object-cover" />
                  <span className="absolute bottom-0 left-0 bg-charcoal/80 px-1 text-[10px] font-bold uppercase text-white">
                    {p.kind === "meter" ? "meter" : p.kind === "thermal" ? "thermal" : "photo"}
                  </span>
                  <button
                    type="button"
                    className="absolute right-0.5 top-0.5 bg-charcoal/80 px-1.5 text-xs font-bold text-white"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4">
          <label htmlFor="nv-notes" className={labelCls}>Notes (optional)</label>
          <textarea id="nv-notes" className={`${inputCls} min-h-16`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Boards still wet in the hallway — fans rotated onto it, re-check Thursday…" />
        </div>

        <div className="mt-4 border-[1.5px] border-charcoal bg-creamlight p-3">
          <label htmlFor="nv-signedby" className={labelCls}>Occupant sign-off (optional)</label>
          <p className="mb-2 text-[11px] text-charcoal/50">
            Ask the tenant to sign that today's work and readings are right — it's your proof if the readings are ever disputed. Prints in the report and on the drying certificate.
          </p>
          {existing?.signatureDataUrl && !signatureDataUrl && (
            <p className="mb-2 text-[11px] font-semibold text-charcoal/60">The signature from this visit is kept — draw a new one only if it needs replacing.</p>
          )}
          {existing?.signatureDataUrl && signatureDataUrl && (
            <p className="mb-2 text-[11px] font-semibold text-charcoal/60">Signature on file — drawing on the pad replaces it.</p>
          )}
          <input
            id="nv-signedby"
            type="text"
            className={inputCls}
            value={signedBy}
            onChange={(e) => setSignedBy(e.target.value)}
            placeholder="Occupant's name — e.g. Sarah Tennant"
            maxLength={120}
          />
          <div className="mt-2">
            <SignaturePad onChange={setSignatureDataUrl} />
          </div>
        </div>

        {/* What emails when this saves (1 Dec 2026, Benji: "as automated as
            possible … emailed when certain inputs are entered"). Visit 1 =
            the day-1 update; mid-job 2+ = the drying update (untick to keep
            quiet); END = the job-done package. Edits never auto-send. */}
        {!existing && (
          <div className="mt-4 border-[1.5px] border-charcoal/25 bg-creamlight p-3">
            {visitNumber === 1 && visitKind === "mid" && (
              <p className="text-xs leading-relaxed text-charcoal/70">
                <span className="font-bold text-charcoal">Email on save:</span> this is visit 1 — the day 1 update (what we found, the gear on site, what to expect, running total) emails itself the moment this saves, as long as the report's saved.
              </p>
            )}
            {visitNumber > 1 && visitKind === "mid" && (
              <label className="flex items-start gap-2 text-sm font-semibold text-charcoal">
                <input type="checkbox" className="mt-0.5" checked={sendUpdate} onChange={(e) => setSendUpdate(e.target.checked)} />
                <span>
                  Email the drying update when this saves — the readings trend, today's work, the gear still running and the running total. Untick to keep this visit quiet.
                </span>
              </label>
            )}
            {visitKind === "end" && (
              <p className="text-xs leading-relaxed text-charcoal/70">
                <span className="font-bold text-charcoal">Email on save:</span>{" "}
                {canFinish
                  ? "saving this final visit fires the job-done package — invoice, full report and drying certificate in one PDF to the customer and any CCs — and the job moves to Awaiting payment."
                  : "the job-done package can't send yet (save the report and add a customer email first — unsaved report changes also block it). The visit still logs as gear-collected; use the Job done button in the sidebar once it's ready."}
              </p>
            )}
          </div>
        )}

        {err && <p className="mt-3 text-sm font-semibold text-destructive">{err}</p>}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-pill disabled:cursor-not-allowed disabled:opacity-40" disabled={!valid} onClick={save}>
            {pending ? (jobDone.isPending ? "Sending package…" : "Saving…") : existing ? "Save changes" : visitKind === "end" ? "Save final visit & send" : `Save visit ${visitNumber}`}
          </button>
          <button type="button" className="text-sm font-bold text-charcoal/60 underline" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function ReportEditor({ id, completed, onBack }: { id: number; completed: boolean; onBack: () => void }) {  const data = trpc.admin.floodReportData.useQuery({ id });
  if (data.isLoading) return <p className="text-charcoal/70">Loading…</p>;
  if (!data.data) return <p className="text-destructive">Couldn't load this job.</p>;
  const key = `${id}-${data.data.report?.savedAt ?? "new"}`;
  return <ReportForm key={key} data={data.data} completed={completed} onBack={onBack} />;
}

function ReportForm({
  data,
  completed,
  onBack,
}: {
  data: {
    lead: LeadRowLike;
    flood: FloodRequestLike | null;
    report: (Omit<ReportFields, "propertyAddress"> & { savedAt: string; emailedAt?: string }) | null;
    dayOneSentAt: string | null; // 1 Dec 2026 — day-1 "what to expect" email stamp
    prices: FloodPrices;
  };
  completed: boolean;
  onBack: () => void;
}) {
  const utils = trpc.useUtils();
  const r = data.report;
  const [propertyAddress, setPropertyAddress] = useState(data.lead.address ?? "");
  const [affectedAreas, setAffectedAreas] = useState<AreaRow[]>(r?.affectedAreas ?? []);
  const [contentsDamage, setContentsDamage] = useState<ContentRow[]>(r?.contentsDamage ?? []);
  const [attendedAt, setAttendedAt] = useState(r?.attendedAt ?? todayIso());
  const [technicians, setTechnicians] = useState(r?.technicians ?? 1);
  const [standardHours, setStandardHours] = useState(r?.standardHours ?? 0);
  const [afterHoursHours, setAfterHoursHours] = useState(r?.afterHoursHours ?? 0);
  const [saturdayHours, setSaturdayHours] = useState(r?.saturdayHours ?? 0);
  const [sundayHours, setSundayHours] = useState(r?.sundayHours ?? 0);
  const [travelKm, setTravelKm] = useState(r?.travelKm ?? 0);
  const [travelHours, setTravelHours] = useState(r?.travelHours ?? 0);
  // 30 Nov 2026 (Benji): both fees are ON by default — full price on
  // insurance/agency jobs, auto-halved when it's a private customer. The
  // checkboxes still remove either fee outright.
  const [adminCharged, setAdminCharged] = useState(r?.adminCharged ?? true);
  const [reportCharged, setReportCharged] = useState(r?.reportCharged ?? true);
  const [privateDiscount, setPrivateDiscount] = useState(r?.privateCustomerDiscount ?? !data.lead.isAgency);
  const [fans, setFans] = useState(r?.fans ?? 0);
  const [fanDays, setFanDays] = useState(r?.fanDays ?? 1);
  const [dehumidifiers, setDehumidifiers] = useState(r?.dehumidifiers ?? 0);
  const [dehumidifierDays, setDehumidifierDays] = useState(r?.dehumidifierDays ?? 1);
  const [inspectionCharged, setInspectionCharged] = useState(r?.inspectionCharged ?? true);
  const [extractionCallout, setExtractionCallout] = useState(r?.extractionCallout ?? true);
  const [returnCleanM2, setReturnCleanM2] = useState(r?.returnCleanM2 ?? 0);
  const [returnCleanDate, setReturnCleanDate] = useState(r?.returnCleanDate ?? "");
  const [antimicroAreas, setAntimicroAreas] = useState(r?.antimicroAreas ?? 0);
  const [probableCause, setProbableCause] = useState(r?.probableCause ?? "");
  const [summary, setSummary] = useState(r?.summary ?? "");
  const [workDone, setWorkDone] = useState(r?.workDone ?? "");
  const [readings, setReadings] = useState(r?.readings ?? "");
  const [insurerNotes, setInsurerNotes] = useState(r?.insurerNotes ?? "");
  const [ccEmails, setCcEmails] = useState(r?.ccEmails ?? "");
  // The version the PDF email sends is always the last SAVED one.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(r ? JSON.stringify(snapshotOf(r, data.lead.address ?? "", !data.lead.isAgency)) : null);

  const fields: ReportFields = {
    propertyAddress, affectedAreas, contentsDamage,
    attendedAt, technicians, standardHours, afterHoursHours,
    saturdayHours, sundayHours, travelKm, travelHours, adminCharged, reportCharged, privateCustomerDiscount: privateDiscount,
    fans, fanDays, dehumidifiers, dehumidifierDays, inspectionCharged, extractionCallout, returnCleanM2, returnCleanDate, antimicroAreas, probableCause, summary, workDone, readings, insurerNotes, ccEmails,
  };
  // Logged visits bill per hour on site + travel — the live total counts
  // every trip as it's logged (29 Nov 2026, Benji: per-hour like BFYB
  // after the initial, $150 floor per visit).
  const visitsQ = trpc.admin.floodVisits.useQuery({ id: data.lead.id });
  const visitTravel: FloodVisitTravel[] = ((visitsQ.data ?? []) as FloodVisitLike[]).map((v) => ({
    visitedAt: v.visitedAt,
    travelKm: v.travelKm ?? 0,
    travelMinutes: v.travelMinutes ?? 0,
    technicians: v.technicians ?? 1,
    minutesOnSite: v.minutesOnSite ?? 0,
    extractedWater: v.checks?.extractedWater ?? false,
  }));
  const { lines, total } = floodReportCharges(fields, data.prices, visitTravel);
  const dirty = JSON.stringify(fields) !== savedSnapshot;
  const hasSaved = savedSnapshot !== null;

  const [saveNote, setSaveNote] = useState("");
  const save = trpc.admin.saveFloodReport.useMutation({
    onSuccess: async (res) => {
      setSavedSnapshot(JSON.stringify(fields));
      setSaveNote(
        res.lockedTotal != null
          ? `Report saved ✓ — the invoice stays at ${money(res.lockedTotal)} (already sent). Nothing re-priced.`
          : "",
      );
      await utils.admin.listLeads.invalidate();
      await utils.admin.floodReportData.invalidate({ id: data.lead.id });
    },
  });
  // 30 Nov 2026 (Benji): the customer-facing flood sends (report PDF,
  // drying plan, certificate) are folded into ONE send — the "Job done"
  // button below emails invoice + report + certificate as a single PDF.
  const invoice = trpc.admin.sendInvoice.useMutation();
  // 1 Dec 2026 (Benji): the day-1 "what to expect" update — customer + CCs
  // get what we found / did / gear on site / what happens next / running
  // total, built server-side from the SAVED report + visit 1.
  const dayOne = trpc.admin.sendFloodDayOne.useMutation({
    onSuccess: async () => {
      await utils.admin.floodReportData.invalidate({ id: data.lead.id });
    },
  });
  const done = trpc.admin.floodJobDone.useMutation({
    onSuccess: async () => {
      await utils.admin.listLeads.invalidate();
      await utils.admin.floodReportData.invalidate({ id: data.lead.id });
    },
  });

  const num = (v: number) => (Number.isFinite(v) ? v : 0);

  // Travel works itself out from the flood address (30 Nov 2026, Benji:
  // "property address with auto calculating distance and driving time") —
  // geocode + route like the visit popup, round trip, editable after.
  const [travelAuto, setTravelAuto] = useState<"idle" | "loading" | "ok" | "failed">("idle");
  const [travelNote, setTravelNote] = useState("");
  const autoTravel = async (addr: string) => {
    if (addr.trim().length < 4) return;
    setTravelAuto("loading");
    const oneWay = await oneWayTravel(addr.trim());
    if (!oneWay) {
      setTravelAuto("failed");
      return;
    }
    const km = Math.round(oneWay.km * 2 * 10) / 10;
    const hrs = Math.round(((oneWay.minutes * 2) / 60) * 2) / 2;
    setTravelKm(km);
    setTravelHours(hrs);
    setTravelNote(`About ${Math.round(oneWay.km)} km and ${Math.round(oneWay.minutes)} min each way — round trip filled in below.`);
    setTravelAuto("ok");
  };

  const canEmail = hasSaved && !dirty && Boolean(data.lead.email);
  // Invoiced? The money's frozen at whatever the invoice says — saving the
  // report must never re-price a job the customer's already been billed for
  // (29 Nov 2026: MCC-30002 silently inflated $360 → $766 exactly this way).
  const invoicedAt = data.lead.invoiceSentAt ? new Date(data.lead.invoiceSentAt) : null;
  const lockedTotal = invoicedAt ? data.lead.total : null;
  const invoicedTotalDiffers =
    lockedTotal !== null && Math.round(lockedTotal * 100) !== Math.round(total * 100);

  return (
    <div>
      <button type="button" onClick={onBack} className="text-sm font-bold text-forest">
        ← {completed ? "Completed floods" : "All flood jobs"}
      </button>
      <h2 className="mt-2 font-display text-2xl font-black text-charcoal">
        {ref(data.lead.id)} — {data.lead.name}
      </h2>
      <p className="mt-1 text-sm text-charcoal/70">
        {[data.lead.address, data.lead.suburb].filter(Boolean).join(", ")}
        {" · "}{data.lead.phone}
      </p>
      <p className="mt-1 text-sm text-charcoal/70">
        {data.lead.email ? data.lead.email : "no email on file"}
        <LeadEmailEditor
          id={data.lead.id}
          email={data.lead.email}
          refresh={() => void utils.admin.floodReportData.invalidate({ id: data.lead.id })}
        />
      </p>

      {data.flood && (
        <div className="mt-4 border-[1.5px] border-charcoal bg-background p-4 text-sm">
          <p className="font-bold text-charcoal">Their emergency request</p>
          <p className="mt-1 text-charcoal/75">
            {data.flood.cause} · {data.flood.rooms} · leak on arrival: {data.flood.activeLeak.toLowerCase()} ·
            insurance: {data.flood.insurance.toLowerCase()}
          </p>
          {data.flood.notes && <p className="mt-1 text-charcoal/60">“{data.flood.notes}”</p>}
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        {/* ── the form — in real job order (30 Nov 2026, Benji) ── */}
        <div className="space-y-5">
          <div className="border-[1.5px] border-charcoal bg-creamlight p-4">
            <SectionHead n={1} title="The property" sub="Pick the address — the round trip from Armidale fills itself in. Change the numbers if the actual trip was different." />
            <div className="mt-3">
              <label htmlFor="fr-paddr" className={labelCls}>Flood property address</label>
              <AddressAutocomplete
                address={propertyAddress}
                onAddress={setPropertyAddress}
                onSuburb={() => {}}
                onPicked={(label) => void autoTravel(label)}
              />
            </div>
            {travelAuto === "loading" && (
              <p className="mt-2 text-xs text-charcoal/60">Working out the drive from Armidale…</p>
            )}
            {travelAuto === "ok" && (
              <p className="mt-2 text-xs font-semibold text-forest">{travelNote}</p>
            )}
            {travelAuto === "failed" && (
              <p className="mt-2 text-xs text-charcoal/60">Couldn't work the drive out automatically — type the km and hours in yourself.</p>
            )}
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="fr-tkm" className={labelCls}>Travel — km from Armidale (${data.prices.travelPerKm.toFixed(2)}/km)</label>
                <input id="fr-tkm" type="number" min={0} step={1} className={inputCls} value={travelKm} onChange={(e) => setTravelKm(Math.max(0, num(e.target.valueAsNumber)))} />
              </div>
              <div>
                <label htmlFor="fr-thr" className={labelCls}>Travel — time on the road ({money(data.prices.travelTechPerHour)}/hr)</label>
                <input id="fr-thr" type="number" min={0} step={0.5} className={inputCls} value={travelHours} onChange={(e) => setTravelHours(Math.max(0, num(e.target.valueAsNumber)))} />
              </div>
            </div>
            <p className="mt-2 text-xs text-charcoal/60">
              First attendance only — road time multiplies by the Technicians count below. Return visits bill their own travel from the visit log, ${FLOOD_RATES.visitMinimum} minimum per visit.{" "}
              <button type="button" className="font-bold text-forest underline" onClick={() => void autoTravel(propertyAddress)}>
                Recalculate from the address
              </button>
            </p>
          </div>

          <div>
            <SectionHead n={2} title="On-site protocol — the tick-off" sub="Worked through in order at the job: safety before anything's touched, extraction & drying as the work's done, pack-up last." />
            <div className="mt-2">
              <FloodProtocol id={data.lead.id} />
            </div>
          </div>

          <SectionHead n={3} title="What's wet — the day-one register" sub="Every wet room and every damaged belonging, logged on day one — the visits, readings and insurer report all build on this." />
          <div className="border-[1.5px] border-charcoal bg-creamlight p-4">
            <p className="font-bold text-charcoal">Areas affected</p>
            <p className="mt-0.5 text-xs text-charcoal/60">
              Every room, cabinet and skirting the water touched. Each visit's moisture readings start from this list — add them all on day one.
            </p>
            {affectedAreas.length > 0 && (
              <div className="mt-3 space-y-2">
                {affectedAreas.map((a, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                    <input
                      className={`${inputCls} flex-1`}
                      value={a.name}
                      onChange={(e) => setAffectedAreas(affectedAreas.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                      placeholder="Area — e.g. Lounge"
                      aria-label={`Area ${i + 1} name`}
                    />
                    <input
                      className={`${inputCls} flex-1`}
                      value={a.detail}
                      onChange={(e) => setAffectedAreas(affectedAreas.map((x, j) => (j === i ? { ...x, detail: e.target.value } : x)))}
                      placeholder="What's wet — e.g. carpet, underlay, skirtings"
                      aria-label={`Area ${i + 1} detail`}
                    />
                    <button
                      type="button"
                      className="text-lg font-black text-charcoal/40 hover:text-destructive"
                      aria-label={`Remove area ${i + 1}`}
                      onClick={() => setAffectedAreas(affectedAreas.filter((_, j) => j !== i))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              className="mt-2 text-xs font-bold text-forest underline"
              onClick={() => setAffectedAreas([...affectedAreas, { name: "", detail: "" }])}
            >
              + Add an area (room, cabinet, hallway…)
            </button>
          </div>

          <div className="border-[1.5px] border-charcoal bg-creamlight p-4">
            <p className="font-bold text-charcoal">Contents damage</p>
            <p className="mt-0.5 text-xs text-charcoal/60">
              Belongings the water damaged — bed legs, furniture, rugs, boxes on the floor. Itemised for the insurer's contents claim; take the photos into Job photos below.
            </p>
            {contentsDamage.length > 0 && (
              <div className="mt-3 space-y-2">
                {contentsDamage.map((c, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                    <input
                      className={`${inputCls} flex-1`}
                      value={c.item}
                      onChange={(e) => setContentsDamage(contentsDamage.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)))}
                      placeholder="Item — e.g. Bed frame, main bedroom"
                      aria-label={`Contents item ${i + 1}`}
                    />
                    <input
                      className={`${inputCls} flex-1`}
                      value={c.detail}
                      onChange={(e) => setContentsDamage(contentsDamage.map((x, j) => (j === i ? { ...x, detail: e.target.value } : x)))}
                      placeholder="Damage — e.g. legs swollen, veneer lifting"
                      aria-label={`Contents item ${i + 1} damage`}
                    />
                    <button
                      type="button"
                      className="text-lg font-black text-charcoal/40 hover:text-destructive"
                      aria-label={`Remove contents item ${i + 1}`}
                      onClick={() => setContentsDamage(contentsDamage.filter((_, j) => j !== i))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              className="mt-2 text-xs font-bold text-forest underline"
              onClick={() => setContentsDamage([...contentsDamage, { item: "", detail: "" }])}
            >
              + Add a damaged item (bed, drawers, lounge…)
            </button>
          </div>

          <SectionHead n={4} title="First attendance — the day-one work" sub="Who went, how long, and the gear that stayed behind drying." />
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="fr-date" className={labelCls}>Date attended</label>
              <input id="fr-date" type="date" className={inputCls} value={attendedAt} onChange={(e) => setAttendedAt(e.target.value)} />
            </div>
            <div>
              <label htmlFor="fr-techs" className={labelCls}>Technicians</label>
              <input id="fr-techs" type="number" min={1} max={6} className={inputCls} value={technicians} onChange={(e) => setTechnicians(Math.max(1, Math.round(num(e.target.valueAsNumber))))} />
            </div>
            <div>
              <span className={labelCls}>Inspection</span>
              <label className="flex items-center gap-2 border-[1.5px] border-charcoal bg-background px-3 py-2.5 text-sm font-semibold text-charcoal">
                <input type="checkbox" checked={inspectionCharged} onChange={(e) => setInspectionCharged(e.target.checked)} />
                Charged ({money(data.prices.inspection)})
              </label>
            </div>
            <div>
              <span className={labelCls}>Initial extraction</span>
              <label className="flex items-center gap-2 border-[1.5px] border-charcoal bg-background px-3 py-2.5 text-sm font-semibold text-charcoal">
                <input type="checkbox" checked={extractionCallout} onChange={(e) => setExtractionCallout(e.target.checked)} />
                Callout ({money(data.prices.extractionCallout ?? FLOOD_RATES.extractionCallout)})
              </label>
              <p className="mt-1 text-xs text-charcoal/60">Flat — covers the first 2 techs × 2 hours. Only log labour hours BEYOND that below.</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fr-std" className={labelCls}>Hours — Mon–Fri standard ({money(data.prices.labourPerHour)}/hr)</label>
              <input id="fr-std" type="number" min={0} step={0.5} className={inputCls} value={standardHours} onChange={(e) => setStandardHours(Math.max(0, num(e.target.valueAsNumber)))} />
            </div>
            <div>
              <label htmlFor="fr-ah" className={labelCls}>Hours — Mon–Fri after-hours ({money(data.prices.labourAfterHours)}/hr)</label>
              <input id="fr-ah" type="number" min={0} step={0.5} className={inputCls} value={afterHoursHours} onChange={(e) => setAfterHoursHours(Math.max(0, num(e.target.valueAsNumber)))} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fr-sat" className={labelCls}>Hours — Saturday ({money(data.prices.labourSaturday)}/hr)</label>
              <input id="fr-sat" type="number" min={0} step={0.5} className={inputCls} value={saturdayHours} onChange={(e) => setSaturdayHours(Math.max(0, num(e.target.valueAsNumber)))} />
            </div>
            <div>
              <label htmlFor="fr-sun" className={labelCls}>Hours — Sunday ({money(data.prices.labourSunday)}/hr)</label>
              <input id="fr-sun" type="number" min={0} step={0.5} className={inputCls} value={sundayHours} onChange={(e) => setSundayHours(Math.max(0, num(e.target.valueAsNumber)))} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className={labelCls}>Admin fee</span>
              <label className="flex items-center gap-2 border-[1.5px] border-charcoal bg-background px-3 py-2.5 text-sm font-semibold text-charcoal">
                <input type="checkbox" checked={adminCharged} onChange={(e) => setAdminCharged(e.target.checked)} />
                Charged ({money(privateDiscount ? data.prices.adminFee / 2 : data.prices.adminFee)})
              </label>
            </div>
            <div>
              <span className={labelCls}>{privateDiscount ? "Job report fee" : "Insurer report fee"}</span>
              <label className="flex items-center gap-2 border-[1.5px] border-charcoal bg-background px-3 py-2.5 text-sm font-semibold text-charcoal">
                <input type="checkbox" checked={reportCharged} onChange={(e) => setReportCharged(e.target.checked)} />
                Charged ({money(privateDiscount ? data.prices.reportFee / 2 : data.prices.reportFee)})
              </label>
            </div>
          </div>
          <p className="-mt-2 text-xs text-charcoal/60">
            {privateDiscount ? (
              <>
                Private customer — these two fees bill at half price automatically. Untick a box to remove it, or{" "}
                <button type="button" className="font-semibold underline" onClick={() => setPrivateDiscount(false)}>charge full fees</button>.
              </>
            ) : (
              <>
                {data.lead.isAgency ? "Insurance/agency job — full fees, added automatically." : "Full fees on this one."}{" "}
                <button type="button" className="font-semibold underline" onClick={() => setPrivateDiscount(true)}>Halve them for a private customer</button>
              </>
            )}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fr-fans" className={labelCls}>Drying fans used ({money(data.prices.fanPerDay)}/day)</label>
              <input id="fr-fans" type="number" min={0} max={40} className={inputCls} value={fans} onChange={(e) => setFans(Math.max(0, Math.round(num(e.target.valueAsNumber))))} />
            </div>
            <div>
              <label htmlFor="fr-fandays" className={labelCls}>Days fans stayed</label>
              <input id="fr-fandays" type="number" min={0} max={60} className={inputCls} value={fanDays} onChange={(e) => setFanDays(Math.max(0, Math.round(num(e.target.valueAsNumber))))} />
            </div>
            <div>
              <label htmlFor="fr-dehum" className={labelCls}>Dehumidifiers used ({money(data.prices.dehumidifierPerDay ?? FLOOD_RATES.dehumidifierPerDay)}/day)</label>
              <input id="fr-dehum" type="number" min={0} max={20} className={inputCls} value={dehumidifiers} onChange={(e) => setDehumidifiers(Math.max(0, Math.round(num(e.target.valueAsNumber))))} />
            </div>
            <div>
              <label htmlFor="fr-dehumdays" className={labelCls}>Days dehumidifiers stayed</label>
              <input id="fr-dehumdays" type="number" min={0} max={60} className={inputCls} value={dehumidifierDays} onChange={(e) => setDehumidifierDays(Math.max(0, Math.round(num(e.target.valueAsNumber))))} />
            </div>
          </div>
          <SectionHead n={5} title="Return visits — the drying log" sub="Every trip back: readings, gear checks, travel — each visit bills itself from the log." />
          <FloodVisits id={data.lead.id} areas={affectedAreas.filter((a) => a.name.trim().length > 0)} address={propertyAddress} canFinish={canEmail} />

          <SectionHead n={6} title="The after-flood clean" sub="Once the gear's dried it out and you're back to clean the carpet that was soaked." />
          <div className="border-[1.5px] border-charcoal bg-creamlight p-4">
            <p className="font-bold text-charcoal">Back for the after-flood clean?</p>
            <p className="mt-0.5 text-xs text-charcoal/60">
              The fans have dried it out and you're back to clean the carpet that
              was soaked. Charged per m² with no second callout fee — BFYB treat
              this as a new booking, so their customer cops another $289 minimum
              before the clean even starts.
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="fr-cleandate" className={labelCls}>Went back on</label>
                <input id="fr-cleandate" type="date" className={inputCls} value={returnCleanDate} onChange={(e) => setReturnCleanDate(e.target.value)} />
              </div>
              <div>
                <label htmlFor="fr-cleanm2" className={labelCls}>Carpet cleaned ({money(data.prices.returnCleanPerM2)}/m²)</label>
                <input id="fr-cleanm2" type="number" min={0} step={1} className={inputCls} value={returnCleanM2} onChange={(e) => setReturnCleanM2(Math.max(0, num(e.target.valueAsNumber)))} placeholder="m²" />
              </div>
              <div>
                <label htmlFor="fr-antimicro" className={labelCls}>Anti-microbial — areas treated ({money(data.prices.antimicroPerArea)}/area)</label>
                <input id="fr-antimicro" type="number" min={0} max={50} className={inputCls} value={antimicroAreas} onChange={(e) => setAntimicroAreas(Math.max(0, Math.round(num(e.target.valueAsNumber))))} />
              </div>
            </div>
          </div>
          <SectionHead n={7} title="Photos & paperwork" sub="The work order and the before/after photos — the proof for the insurer." />
          <FloodWorkOrder id={data.lead.id} number={data.lead.workOrderNumber} doc={data.lead.workOrderDoc} />
          <FloodPhotos id={data.lead.id} />
          <SectionHead n={8} title="The report — for the customer & insurer" sub="What you found, what you did, how it's drying. Save it, then email." />
          <div>
            <label htmlFor="fr-cause" className={labelCls}>Probable cause of the water</label>
            <input id="fr-cause" type="text" list="fr-causes" className={inputCls} value={probableCause} onChange={(e) => setProbableCause(e.target.value)} placeholder="Pick one or type your own…" />
            <datalist id="fr-causes">
              <option value="Burst or leaking pipe / flexi hose" />
              <option value="Hot water system failure" />
              <option value="Appliance leak — dishwasher / washing machine" />
              <option value="Storm or rainwater ingress" />
              <option value="Roof or gutter leak" />
              <option value="Toilet or sewage overflow" />
              <option value="Shower or bath overflow" />
              <option value="Air-conditioning condensation" />
            </datalist>
            <p className="mt-1 text-xs text-charcoal/50">Prints near the top of the insurer report — assessors always ask it.</p>
          </div>
          <div>
            <label htmlFor="fr-summary" className={labelCls}>What we found</label>
            <textarea id="fr-summary" className={`${inputCls} min-h-20`} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Water through the kitchen and hallway from a burst flexi hose under the sink. Source stopped before arrival. Carpet and underlay saturated, no wall damage visible…" />
          </div>
          <div>
            <label htmlFor="fr-work" className={labelCls}>Work performed</label>
            <textarea id="fr-work" className={`${inputCls} min-h-20`} value={workDone} onChange={(e) => setWorkDone(e.target.value)} placeholder="Extracted standing water from all affected areas, lifted carpet edges to check underlay, applied anti-microbial, set 3 drying fans…" />
          </div>
          <div>
            <label htmlFor="fr-readings" className={labelCls}>Moisture readings & drying status</label>
            <textarea id="fr-readings" className={`${inputCls} min-h-20`} value={readings} onChange={(e) => setReadings(e.target.value)} placeholder="Kitchen 85% RH on arrival, 45% at pack-up. Fans left running — re-check booked for Thursday…" />
          </div>
          <div>
            <label htmlFor="fr-insurer" className={labelCls}>Notes for the insurer (optional)</label>
            <textarea id="fr-insurer" className={`${inputCls} min-h-16`} value={insurerNotes} onChange={(e) => setInsurerNotes(e.target.value)} placeholder="Underlay likely needs replacement in the hallway; carpet expected to be salvageable…" />
          </div>
          <div>
            <label htmlFor="fr-cc" className={labelCls}>Also email the report to (optional)</label>
            <input id="fr-cc" type="text" className={inputCls} value={ccEmails} onChange={(e) => setCcEmails(e.target.value)} placeholder="agent@realestate.com.au, assessor@insurer.com.au — comma separated" />
            <p className="mt-1 text-xs text-charcoal/50">The report email goes to the customer's address plus everyone here — agent and assessor get it in one send.</p>
          </div>
        </div>

        {/* ── live price + actions ── */}
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="border-[1.5px] border-charcoal bg-background p-5">
            <p className="font-display text-lg font-black text-charcoal">Charges</p>
            <ul className="mt-3 space-y-2 text-sm text-charcoal/80">
              {lines.length === 0 && <li className="text-charcoal/50">Add hours, fans or the inspection.</li>}
              {lines.map((l) => (
                <li key={l.label} className="flex items-start justify-between gap-3">
                  <span>{l.label}</span>
                  <span className="font-bold text-charcoal">{money(l.amount)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center justify-between border-t-[1.5px] border-charcoal pt-3">
              <span className="font-display text-lg font-black text-charcoal">Total</span>
              <span className="font-display text-2xl font-black text-forest">{money(lockedTotal ?? total)}</span>
            </div>
            {lockedTotal !== null && (
              <p className="mt-2 border-[1.5px] border-[#B45309] bg-[#FFFBEB] p-2 text-xs font-semibold text-[#B45309]">
                Invoice already sent{invoicedAt ? ` (${invoicedAt.toLocaleDateString("en-AU", { day: "numeric", month: "short" })})` : ""} — the total's frozen at {money(lockedTotal)}. Saving the report won't change it.
                {invoicedTotalDiffers && <> Your changes work out to {money(total)} at today's rates.</>}
              </p>
            )}
            <p className="mt-2 text-xs text-charcoal/50">
              Published rates: {money(data.prices.labourPerHour)}/hr M–F · {money(data.prices.labourAfterHours)}/hr after-hours · {money(data.prices.labourSaturday)}/hr Sat · {money(data.prices.labourSunday)}/hr Sun · {money(data.prices.fanPerDay)}/fan/day · {money(data.prices.inspection)} inspection · ${data.prices.travelPerKm.toFixed(2)}/km + {money(data.prices.travelTechPerHour)}/hr travel · {money(data.prices.adminFee)} admin · {money(data.prices.reportFee)} report · {money(data.prices.returnCleanPerM2)}/m² recovery clean · {money(data.prices.antimicroPerArea)}/area anti-microbial
            </p>
            <button
              type="button"
              className="btn-pill mt-5 w-full disabled:cursor-not-allowed disabled:opacity-40"
              disabled={total <= 0 || save.isPending}
              onClick={() => save.mutate({ id: data.lead.id, ...fields, affectedAreas: fields.affectedAreas.filter((a) => a.name.trim().length > 0), contentsDamage: fields.contentsDamage.filter((c) => c.item.trim().length > 0) })}
            >
              {save.isPending ? "Saving…" : r ? "Save changes" : "Save report"}
            </button>
            {saveNote && <p className="mt-2 text-xs font-semibold text-[#15803D]">{saveNote}</p>}
            {save.isError && <p className="mt-2 text-xs font-semibold text-destructive">{save.error.message}</p>}
            {lockedTotal !== null && invoicedTotalDiffers && (
              <button
                type="button"
                className="mt-2 w-full border-[1.5px] border-[#B45309] bg-background px-4 py-2 text-xs font-bold text-[#B45309] disabled:cursor-not-allowed disabled:opacity-40"
                disabled={save.isPending}
                onClick={() => {
                  if (
                    !window.confirm(
                      `Change the invoice from ${money(lockedTotal)} to ${money(total)}? Only do this if you've agreed the new amount with the customer — then resend the invoice so they're holding the right figure.`,
                    )
                  )
                    return;
                  save.mutate({
                    id: data.lead.id,
                    ...fields,
                    affectedAreas: fields.affectedAreas.filter((a) => a.name.trim().length > 0),
                    contentsDamage: fields.contentsDamage.filter((c) => c.item.trim().length > 0),
                    repriceInvoiced: true,
                  });
                }}
              >
                Re-invoice at {money(total)} — they've agreed a new amount
              </button>
            )}
            {/* 30 Nov 2026 (Benji): ONE send per flood job — "Job done"
                emails everything (invoice + full report + drying certificate
                merged into a single PDF, aftercare instructions in the body)
                to the customer and any CCs, and stamps the job invoiced.
                Saving stays silent; nothing else goes out. */}
            <p className="mt-3 border-[1.5px] border-charcoal/25 bg-creamlight p-2.5 text-xs leading-relaxed text-charcoal/60">
              Saving is silent — the emails fire from the visit log: day 1 update on the first visit, a drying update on every mid-job visit (untick in the popup to skip), and an END visit fires the job-done package itself. If a send can't go, the amber note above pushes you.
            </p>
            {/* 1 Dec 2026 (Benji: "pushes you to get day one update sent
                out") — amber nag whenever the update's due but unsent. */}
            {hasSaved && (visitsQ.data ?? []).length > 0 && !data.dayOneSentAt && data.lead.email && (
              <p className="mt-3 border-[1.5px] border-[#B45309] bg-[#FFFBEB] p-2.5 text-xs font-semibold leading-relaxed text-[#B45309]">
                Day 1 update hasn't gone out yet — the customer (and agent) are waiting on what to expect. Send it below.
              </p>
            )}
            {/* 1 Dec 2026 (Benji: "after the first day of a flood job the
                real estate or customer or owner of the home should get a
                quote or something on what to expect of the water
                restoration") — one click once visit 1 is logged. */}
            <button
              type="button"
              className="mt-3 w-full border-[1.5px] border-forest bg-background px-4 py-2.5 font-bold text-forest disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!hasSaved || (visitsQ.data ?? []).length === 0 || !data.lead.email || dayOne.isPending}
              title={!hasSaved ? "Save the report first" : (visitsQ.data ?? []).length === 0 ? "Log the first visit first — the update builds from it" : !data.lead.email ? "No customer email on this job" : "Emails the customer (and any CCs): what we found, what we did today, the gear on site, what happens next, and the running total"}
              onClick={() => {
                if (
                  !window.confirm(
                    `Send the day 1 update for ${data.lead.name}? The customer (and any CCs) get what we found, what we did today, the gear on site, what happens next and the running total (${money(lockedTotal ?? total)}).`,
                  )
                )
                  return;
                dayOne.mutate({ id: data.lead.id });
              }}
            >
              {dayOne.isPending ? "Sending…" : data.dayOneSentAt ? "Day 1 update — send again" : "Day 1 update — email what to expect"}
            </button>
            {data.dayOneSentAt && !dayOne.isSuccess && (
              <p className="mt-1 text-xs font-semibold text-charcoal/60">
                Sent {new Date(data.dayOneSentAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })} — send again only if something big changed.
              </p>
            )}
            {dayOne.isSuccess && (
              <p className="mt-2 text-xs font-semibold text-[#15803D]">Day 1 update sent to {dayOne.data.emailedTo}.</p>
            )}
            {dayOne.isError && <p className="mt-2 text-xs font-semibold text-destructive">{dayOne.error.message}</p>}
            <button
              type="button"
              className="btn-pill mt-3 w-full disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!canEmail || done.isPending}
              title={!data.lead.email ? "No customer email on this job" : !hasSaved ? "Save the report first" : dirty ? "Save your changes first" : "One email: invoice + full report + drying certificate in a single PDF, plus the drying instructions"}
              onClick={() => {
                if (
                  !window.confirm(
                    `Job done at ${data.lead.name}? One email goes to the customer (and any CCs) with everything in a single PDF — invoice (${money(lockedTotal ?? total)}), full flood report and drying certificate — and the job moves to Awaiting payment.`,
                  )
                )
                  return;
                done.mutate({ id: data.lead.id });
              }}
            >
              {done.isPending ? "Sending…" : `Job done — email everything (${money(lockedTotal ?? total)})`}
            </button>
            {done.isSuccess && (
              <p className="mt-2 text-xs font-semibold text-[#15803D]">
                Sent to {done.data.emailedTo} — invoice, report and drying certificate in one PDF.
              </p>
            )}
            {done.isError && <p className="mt-2 text-xs font-semibold text-destructive">{done.error.message}</p>}
            <button
              type="button"
              className="mt-3 w-full border-[1.5px] border-charcoal bg-charcoal px-4 py-2.5 font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!canEmail || invoice.isPending}
              title={!data.lead.email ? "No customer email on this job" : !hasSaved ? "Save the report first" : dirty ? "Save your changes first" : undefined}
              onClick={() => invoice.mutate({ id: data.lead.id })}
            >
              {invoice.isPending ? "Sending…" : `Invoice customer — ${money(lockedTotal ?? total)}`}
            </button>
            {invoice.isError && <p className="mt-2 text-xs font-semibold text-destructive">{invoice.error.message}</p>}
            {invoice.isSuccess && invoice.data.invoice.sent && (
              <p className="mt-2 text-xs font-semibold text-[#15803D]">{invoice.data.invoice.detail}</p>
            )}
            {invoice.isSuccess && !invoice.data.invoice.sent && (
              <p className="mt-2 text-xs font-semibold text-charcoal/60">
                {invoice.data.invoice.detail}
                {invoice.data.invoice.alreadySent && (
                  <button
                    type="button"
                    className="ml-1 font-bold text-forest underline"
                    onClick={() => invoice.mutate({ id: data.lead.id, force: true })}
                  >
                    Send again
                  </button>
                )}
              </p>
            )}
            {dirty && hasSaved && (
              <p className="mt-2 text-xs font-semibold text-charcoal/60">
                Unsaved changes — save before invoicing.
              </p>
            )}
            {save.isError && <p className="mt-2 text-xs font-semibold text-destructive">{save.error.message}</p>}
            {save.isSuccess && !dirty && <p className="mt-2 text-xs font-semibold text-[#15803D]">Saved.</p>}
            <div className="mt-4 space-y-2 border-t-[1.5px] border-charcoal/20 pt-3 text-center">
              <FloodCompleteButton id={data.lead.id} completed={completed} onChanged={onBack} />
              <DeleteFloodJob id={data.lead.id} name={data.lead.name} onDeleted={onBack} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** One wet area on the job's register — a room, cabinet, skirting run… */
interface AreaRow {
  name: string;
  detail: string;
}

/** One damaged belonging — bed frame, drawers, lounge… (29 Nov 2026,
 *  Benji: photos/notes of damage on bed stands, bed legs etc). */
interface ContentRow {
  item: string;
  detail: string;
}

interface ReportFields {
  propertyAddress: string;
  affectedAreas: AreaRow[];
  contentsDamage: ContentRow[];
  attendedAt: string;
  technicians: number;
  standardHours: number;
  afterHoursHours: number;
  saturdayHours: number;
  sundayHours: number;
  travelKm: number;
  travelHours: number;
  adminCharged: boolean;
  reportCharged: boolean;
  privateCustomerDiscount: boolean;
  fans: number;
  fanDays: number;
  dehumidifiers: number;
  dehumidifierDays: number;
  inspectionCharged: boolean;
  extractionCallout: boolean;
  returnCleanM2: number;
  returnCleanDate: string;
  antimicroAreas: number;
  probableCause: string;
  summary: string;
  workDone: string;
  readings: string;
  insurerNotes: string;
  ccEmails: string;
}
