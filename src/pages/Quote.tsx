// Quote page — one-page scrolling carpet booking form in Marshall's voice.
// Rug pick-up and lounge/mattress quotes live on their own pages (/rugs, /lounge).
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import Header from "@/sections/Header";
import FlowArt from "@/components/FlowArt";
import Footer from "@/sections/Footer";
import { GalleryTeaser } from "@/sections/Gallery";
import type { TravelResult } from "@/components/AddressField";
import { competitorEstimates } from "@/lib/competitors";
import { track } from "@/lib/track";
import { stashThanks, markThanksPaid } from "@/lib/bookingThanks";
import { trpc } from "@/providers/trpc";
import { useRates } from "@/lib/useRates";
import {
  BUSINESS,
  BFYB_MODEL,
  computeQuote,
  money,
  promoText,
  conditionComplete,
  recommendDirtiness,
  estimateJobMinutes,
  emptyCondition,
  emptyAccess,
  firstNameOf,
  phoneOk,
  type BookingDetails,
  type CleanPurpose,
  type ConditionAnswers,
  type ConfirmBy,
  type Dirtiness,
  type PaymentChoice,
  type QuoteInput,
  type LoungeItem,
  type MaintenancePlan,
  type MattressItem,
} from "@contracts/rates";
import StepWhereWho, { contactValid, fullName, type Contact } from "@/components/wizard/StepWhereWho";
import StepJob, { ROOMS } from "@/components/wizard/StepJob";
import { StepCarpet } from "@/components/wizard/StepCarpet";
import { StepExtras } from "@/components/wizard/StepExtras";
import StepItems from "@/components/wizard/StepItems";
import { StepWhen } from "@/components/wizard/StepWhen";
import { StepHeading } from "@/components/wizard/ui";
import { StepPayment } from "@/components/wizard/StepPayment";
import { StepReview } from "@/components/wizard/StepReview";

const SECTION_IDS = [
  "q-where",
  "q-job",
  "q-carpet",
  "q-extras",
  "q-lounge",
  "q-when",
  "q-payment",
];

const MISSING_LABELS = [
  "your address, name, phone and email",
  "the reason for the clean and at least one room",
  "the carpet questions",
  "",
  "",
  "a day and time (or 'call me to arrange')",
  "how you'd like to pay",
];

export default function Quote({
  adminMode = false,
  adminInvoice = false,
  adminAgency = false,
  invoicePreset,
  onStartOver,
}: {
  /** Admin → New quote: the exact customer calculator, minus the date and
   *  payment steps — saves a quote-only lead, optionally emailed to them. */
  adminMode?: boolean;
  /** Admin → New quote in "Invoice" mode: the job's already done — saves it
   *  finished (straight to Awaiting payment) and emails the invoice. */
  adminInvoice?: boolean;
  /** Admin → agency mode (17 Nov 2026, Ben: "who's this for — customer or
   *  real estate"): the lead is the agency (name/email/phone), the paperwork
   *  is addressed to the tenant, work-order number prints on the invoice. */
  adminAgency?: boolean;
  /** Invoice tab: the picked real estate's saved details — prefills the
   *  agency name + contact fields (remount via key swaps the agency). */
  invoicePreset?: { agency: string; contactName: string; email: string; phone: string };
  /** Called from the saved panel to start a fresh quote (Admin remounts). */
  onStartOver?: () => void;
} = {}) {
  const rates = useRates();
  // The competitor model our 17%-under check prices from — kept current by the
  // daily price watch; falls back to the shipped model until the query lands.
  const bfybQ = trpc.public.bfybChecked.useQuery(undefined, { staleTime: 60 * 60 * 1000, retry: 1 });
  const bfybModel = bfybQ.data?.model ?? BFYB_MODEL;
  // --- one-page form: form view vs review view ---
  const [review, setReview] = useState(false);

  // --- step 1: where & who ---
  // Split first/last name boxes (18 Nov 2026, owner call) — an agency preset
  // arrives as one string, so first word = first name, the rest = last.
  const presetName = (invoicePreset?.contactName ?? "").trim().split(/\s+/);
  const [contact, setContact] = useState<Contact>({
    firstName: invoicePreset?.contactName ? presetName[0] : "",
    lastName: invoicePreset?.contactName ? presetName.slice(1).join(" ") : "",
    email: invoicePreset?.email ?? "",
    phone: invoicePreset?.phone ?? "",
    marketingOptIn: false,
  });
  const [travel, setTravel] = useState<TravelResult | null>(null);
  const [confirmBy, setConfirmBy] = useState<ConfirmBy>("either");

  // --- step 2: your home ---
  const [purpose, setPurpose] = useState<CleanPurpose | null>(null);
  const [mode, setMode] = useState<"rooms" | "area">("rooms");
  const [roomCounts, setRoomCounts] = useState<Record<string, number>>({});
  // Same-visit soft furnishings — lounges & mattresses the customer adds to
  // this booking (full price — no added-service discount). Rugs stay on their
  // own page: they're a Friday pick-up run, never same-day.
  const [csLounges, setCsLounges] = useState<LoungeItem[]>([]);
  const [csMattresses, setCsMattresses] = useState<MattressItem[]>([]);
  const [areaInput, setAreaInput] = useState("");

  // --- step 3: carpet condition ---
  const [condition, setCondition] = useState<ConditionAnswers>(emptyCondition);
  const [carpetDirtiness, setCarpetDirtiness] = useState<Dirtiness>("light");

  // --- step 4: add-ons ---
  const [enzymePreSpray, setEnzymePreSpray] = useState(false);
  const [petRooms, setPetRooms] = useState(0); // full pet odour & urine treatment, per room
  // 1 Dec 2026 (Benji: "more pet stains add to more restorations clean") —
  // heavy tier (repeat marking/several stains) + saturated tier (through to
  // the underlay — priced on site, $0 online).
  const [petHeavyRooms, setPetHeavyRooms] = useState(0);
  const [petSatRooms, setPetSatRooms] = useState(0);
  const [protectionRooms, setProtectionRooms] = useState(0); // carpet protection, per room

  // --- step 5: your schedule ---
  const [whenDate, setWhenDate] = useState<string | null>(null);
  const [whenSlot, setWhenSlot] = useState<number | null>(null);
  const [whenFlexible, setWhenFlexible] = useState(false);

  // --- step 5b: the 2-cleans-a-year plan (10% off every clean, both dates
  // locked in up front — visit 2 auto-books as its own job on the schedule) ---
  const [plan, setPlan] = useState<MaintenancePlan>("none");
  const [secondDate, setSecondDate] = useState<string | null>(null);
  const [secondSlot, setSecondSlot] = useState<number | null>(null);

  // --- step 6: payment ---
  // "Pay now" pre-selected (Ben, 11 Nov) — card up front locks the booking in;
  // the review screen shows the choice with a Change link for PayID/bank.
  const [payment, setPayment] = useState<PaymentChoice | null>("pay-now");

  // --- step 8: review ---
  const [notes, setNotes] = useState("");
  // Admin only (17 Nov 2026, Ben): the agency's work-order number, typed at
  // the top of the quoting/invoicing wizard — prints on the invoice/receipt
  // so the real estate's accounts team can match the payment.
  const [workOrder, setWorkOrder] = useState("");
  // Agency mode only: the real estate's name (becomes the job's name so it
  // groups under the agency in Clients) and who the paperwork is addressed
  // to (the tenant/owner — booking_json.invoiceTo).
  const [agency, setAgency] = useState(invoicePreset?.agency ?? "");
  const [addressedTo, setAddressedTo] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [appliedCode, setAppliedCode] = useState<{ code: string; percentOff: number } | null>(null);
  const [codeError, setCodeError] = useState("");
  const [slotConflict, setSlotConflict] = useState(false);

  // Admin wizards: keep the "quote saved / invoice created" panel across a
  // page reload (iOS can reload mid-send, which looked like the page
  // "collapsing" off the confirmation). Expires after 10 minutes.
  const [submitted, setSubmitted] = useState<{ reference: string; total: number; emailed?: boolean; email?: string } | null>(() => {
    if (!adminMode) return null;
    try {
      const s = JSON.parse(sessionStorage.getItem("mcc_admin_submitted") ?? "null");
      if (s && s.invoice === adminInvoice && Date.now() - s.at < 10 * 60 * 1000) {
        return { reference: s.reference, total: s.total, emailed: s.emailed, email: s.email };
      }
    } catch { /* fresh form */ }
    return null;
  });
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const paidSession = searchParams.get("paid");
  const paymentCancelled = searchParams.get("payment") === "cancelled";

  const utils = trpc.useUtils();
  const [sendQuoteEmail, setSendQuoteEmail] = useState(true);
  const saveQuote = trpc.admin.saveQuote.useMutation({
    onSuccess: async (r) => {
      setSubmitted({ reference: r.reference, total: r.total, emailed: r.emailed, email: contact.email });
      sessionStorage.setItem("mcc_admin_submitted", JSON.stringify({ reference: r.reference, total: r.total, emailed: r.emailed, email: contact.email, invoice: false, at: Date.now() }));
      window.scrollTo({ top: 0, behavior: "smooth" });
      await utils.admin.listLeads.invalidate();
    },
  });
  const saveInvoice = trpc.admin.saveInvoice.useMutation({
    onSuccess: async (r) => {
      setSubmitted({ reference: r.reference, total: r.total, emailed: r.emailed, email: contact.email });
      sessionStorage.setItem("mcc_admin_submitted", JSON.stringify({ reference: r.reference, total: r.total, emailed: r.emailed, email: contact.email, invoice: true, at: Date.now() }));
      window.scrollTo({ top: 0, behavior: "smooth" });
      await utils.admin.listLeads.invalidate();
    },
  });
  const submitLead = trpc.public.submitLead.useMutation({
    onSuccess: (r) => {
      track("lead_submitted", { reference: r.reference, total: r.total, currency: "AUD" });
      // Stash for /thanks BEFORE any redirect — card payers come back from
      // Stripe to a fresh page load and the page still knows their booking.
      stashThanks({
        reference: r.reference,
        total: r.total,
        firstName: firstNameOf(fullName(contact)),
        date: whenFlexible ? null : whenDate,
        slot: whenFlexible ? null : whenSlot,
        flexible: whenFlexible,
        rugPickup: false,
        paid: false,
        secondDate: plan === "two" ? secondDate : null,
        secondSlot: plan === "two" ? secondSlot : null,
      });
      if (r.checkoutUrl) {
        // "Pay now" → straight to Stripe's hosted checkout for the full amount
        window.location.href = r.checkoutUrl;
        return;
      }
      navigate("/thanks");
    },
    onError: (e) => {
      if (e.data?.code === "CONFLICT") {
        setSlotConflict(true);
        utils.public.listAvailability.invalidate();
      }
    },
  });

  // Returning from Stripe's checkout — confirm the payment landed, then the
  // thank-you page greets them with the paid banner.
  const verifyPayment = trpc.public.verifyPayment.useMutation({
    onSuccess: (r) => {
      if (r.paid && r.reference && r.total !== undefined) {
        track("purchase", { reference: r.reference, total: r.total, currency: "AUD" });
        markThanksPaid();
        navigate("/thanks");
      }
    },
  });
  const verifyRef = verifyPayment.mutate;
  useEffect(() => {
    if (paidSession && !verifyPayment.isPending && !verifyPayment.isSuccess && !verifyPayment.isError) {
      verifyRef({ sessionId: paidSession });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paidSession]);

  // Cancelled at the Stripe checkout → land them back on the form.
  useEffect(() => {
    if (paymentCancelled) setReview(false);
  }, [paymentCancelled]);

  // Service entry points from the homepage tiles. Rug and lounge/mattress
  // services live on their own pages — send people straight there.
  useEffect(() => {
    const svc = searchParams.get("service");
    if (svc === "rugs") {
      navigate("/rugs", { replace: true });
      return;
    }
    if (svc === "upholstery" || svc === "mattress") {
      navigate(`/lounge?service=${svc}`, { replace: true });
      return;
    }
    if (svc === "carpet") setRoomCounts((p) => (Object.keys(p).length > 0 ? p : { bed: 3, living: 1 }));
    const pur = searchParams.get("purpose");
    if (pur === "moving-out" || pur === "living" || pur === "selling") setPurpose(pur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- pricing ---
  const carpetAreaM2 = useMemo(() => {
    if (mode === "area") return Math.max(0, Number(areaInput) || 0);
    return ROOMS.reduce((s, r) => s + (roomCounts[r.key] ?? 0) * r.m2, 0);
  }, [mode, roomCounts, areaInput]);
  // Stairs carry no m² (priced per flight by the engine since 2 Dec 2026) —
  // but a stairs-only job still counts as carpet work for the condition
  // step, level pricing and the review page.
  const stairSteps = mode === "rooms" ? (roomCounts.stairs ?? 0) : 0;
  const hasCarpetWork = carpetAreaM2 > 0 || stairSteps > 0;

  // Plain-English list of what was counted — shown on the review page.
  const roomsSummary = useMemo(() => {
    const carpetBit =
      !hasCarpetWork
        ? ""
        : mode === "area"
          ? `${carpetAreaM2} m² of carpet (area entered directly)`
          : `${ROOMS.filter((r) => (roomCounts[r.key] ?? 0) > 0)
              .map((r) => `${roomCounts[r.key]}× ${r.label.toLowerCase()}`)
              .join(", ")}${carpetAreaM2 > 0 ? ` — ${carpetAreaM2} m² all up` : ""}`;
    const softBits = [
      ...csLounges
        .filter((l) => l.seats > 0)
        .map((l) =>
          `${l.seats}-seater lounge` +
          (l.reclinerSeats > 0 ? ` (${l.reclinerSeats} recliner seat${l.reclinerSeats === 1 ? "" : "s"})` : "") +
          " — same visit",
        ),
      ...csMattresses
        .filter((m) => m.qty > 0)
        .map((m) => `${m.qty}× ${m.size} mattress — same visit`),
    ];
    return [carpetBit, ...softBits].filter(Boolean).join("; ");
  }, [mode, roomCounts, carpetAreaM2, hasCarpetWork, csLounges, csMattresses]);

  // Rooms the pre-vacuum would cover — actual rooms, or a fair guess from m².
  const totalRooms = useMemo(() => {
    if (mode === "area") return carpetAreaM2 > 0 ? Math.max(1, Math.ceil(carpetAreaM2 / 16)) : 0;
    return ROOMS.reduce((s, r) => s + (roomCounts[r.key] ?? 0), 0);
  }, [mode, roomCounts, carpetAreaM2]);

  const quoteInput: QuoteInput = useMemo(
    () => ({
      carpetAreaM2,
      carpetDirtiness,
      maintenance: plan,
      lounges: csLounges,
      mattresses: csMattresses,
      rugs: [], // rugs are their own Friday pick-up run — never same-day
      stainPackage: false, // stain treatment is priced from the stain answers now
      dirtGum: false,
      enzymePreSpray,
      petTreatmentRooms: petRooms,
      petTreatmentHeavyRooms: petHeavyRooms,
      petTreatmentSaturatedRooms: petSatRooms,
      protectionRooms,
      stainTypes: condition.stains === "none" ? [] : condition.stainTypes,
      stainsBand: condition.stains ?? undefined,
      preVacuumRooms: totalRooms, // pre-vacuum is FREE on every clean — kept for the time estimate
      dryingFans: 0,
      travelFee: travel?.outOfRange ? 0 : (travel?.fee ?? 0),
      discountPercent: appliedCode?.percentOff ?? 0,
      // room counts let the BFYB comparison model their price exactly
      roomCounts: mode === "rooms" ? roomCounts : undefined,
      crossSellApplied: false, // added-service discount removed 8 Nov 2026 — field kept for the input shape
    }),
    [carpetAreaM2, carpetDirtiness, plan, condition, enzymePreSpray, petRooms, petHeavyRooms, petSatRooms, protectionRooms, totalRooms, travel, appliedCode, mode, roomCounts, csLounges, csMattresses],
  );

  const breakdown = useMemo(() => computeQuote(quoteInput, rates, bfybModel), [quoteInput, rates, bfybModel]);

  // What the 2-cleans-a-year plan would take off this clean — shown on the
  // plan card as a real dollar figure, not just a percent.
  const planSaving = useMemo(
    () => computeQuote({ ...quoteInput, maintenance: "two" as MaintenancePlan }, rates, bfybModel).maintenanceDiscount,
    [quoteInput, rates, bfybModel],
  );
  // Price for each clean-level card: the full discounted total if that level
  // were picked — every price on the page is the pay-this number, never a
  // pre-discount figure.
  const levelTotals = useMemo(() => {
    if (!hasCarpetWork) return null;
    const t = {} as Record<Dirtiness, number>;
    for (const d of ["light", "medium", "heavy"] as Dirtiness[]) {
      t[d] = computeQuote({ ...quoteInput, carpetDirtiness: d }, rates, bfybModel).total;
    }
    return t;
  }, [hasCarpetWork, quoteInput, rates, bfybModel]);
  const jobMinutes = useMemo(() => estimateJobMinutes(quoteInput), [quoteInput]);
  // Electrodry only joins the panel when the daily watch has verified their
  // specials within the freshness window — otherwise we're not certain and
  // they stay hidden.
  const electroModel = bfybQ.data?.electro?.model ?? null;
  const competitors = useMemo(
    () =>
      competitorEstimates(quoteInput, {
        roomCounts: mode === "rooms" ? roomCounts : undefined,
        suburb: travel?.suburb,
      }, bfybModel, electroModel),
    [quoteInput, mode, roomCounts, travel, bfybModel, electroModel],
  );
  // The savings figure must match the two numbers on the page: their
  // displayed total (ex-travel) vs our displayed final total. Anything
  // BFYB can't price (mattresses etc.) simply isn't in their number — so
  // when they're partial our saving is understated, never overstated.
  const savingsBaseFor = (_c: (typeof competitors)[number]): number | null =>
    breakdown.cleaningTotal;

  // 4 Dec 2026 (Benji: "when competitors are cheaper than us we don't show
  // their price comparison"): only competitors we UNDERCUT appear in the
  // panel — a cheaper competitor's row never renders, and when no one is
  // dearer the whole "Their price for the same job" panel stays hidden.
  const dearerComps = useMemo(
    () =>
      competitors.filter(
        (c) => c.total !== null && (c.total as number) - c.travelAmount > breakdown.cleaningTotal,
      ),
    [competitors, breakdown],
  );

  // One-line version of the competitor panel for the sticky mobile bar —
  // rides the bottom of the screen while you build your rooms (20 Nov 2026,
  // Benji: "the comparison slides down the page as you work"). Same maths
  // as the side panel: their displayed total ex-travel vs our cleaning total.
  const mobileCompare = useMemo(
    () =>
      breakdown.isEmpty
        ? []
        : competitors
            .filter((c) => c.total !== null)
            .map((c) => ({
              name: c.name,
              saves: (c.total as number) - c.travelAmount - breakdown.cleaningTotal,
              partial: c.partial,
            }))
            .filter((x) => x.saves > 0),
    [competitors, breakdown],
  );

  // --- per-section validation ---
  const whenValid = whenFlexible || (whenDate !== null && whenSlot !== null);
  // The plan locks in BOTH cleans — picking it means visit 2 needs a slot too.
  const planValid = plan === "none" || (secondDate !== null && secondSlot !== null);
  // Admin quotes/invoices don't need the reason or the carpet questions —
  // Benji often quotes over the phone without knowing pets/odour/stains
  // (18 Nov 2026, owner: "it won't let me send the quote"). Condition still
  // drives the recommended clean on the PUBLIC form.
  // The admin contact gate is looser too (18 Nov 2026, owner: "all details
  // filled in but it still won't let me submit" — the strict public
  // phone/email regexes were rejecting real customer details typed in a
  // hurry). Admin just needs a name + a resolved address; the server
  // already treats phone/email as optional and only emails the quote when
  // an email address is actually there.
  const contactOk = adminMode ? fullName(contact).length > 0 : contactValid(contact);
  const coreValid = [
    contactOk && travel !== null && (!adminAgency || agency.trim().length > 0),
    (purpose !== null || adminMode) && !breakdown.isEmpty,
    !hasCarpetWork || conditionComplete(condition) || adminMode,
    true,
    true, // soft furnishings are optional — nothing to validate
    (whenValid && planValid) || adminMode,
    payment !== null || adminMode,
  ];
  const allValid = coreValid.every(Boolean);
  const firstMissing = coreValid.findIndex((v) => !v);
  // Never a dead button: tapping Continue with gaps scrolls you straight to
  // the first unfinished section (public + admin, 18 Nov 2026).
  const tapContinue = () => {
    if (allValid) {
      openReview();
      return;
    }
    document
      .getElementById(SECTION_IDS[firstMissing] ?? "")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const missingLabels = [...MISSING_LABELS];
  if (whenValid && !planValid) missingLabels[5] = "visit 2's day and time";
  // Spell out exactly which contact detail is the problem — the old lump
  // ("your address, name, phone and email") read like a wall and left
  // customers (and Benji on phone quotes) stuck with no idea what to fix
  // (18 Nov 2026, owner: "the red writing is blocking the send button").
  // Usual culprit: address typed but never picked from the dropdown list.
  if (!coreValid[0]) {
    const gaps: string[] = [];
    const nameMissing = adminMode
      ? fullName(contact).length === 0
      : !(contact.firstName.trim() && contact.lastName.trim());
    if (nameMissing) gaps.push("the name");
    if (!adminMode) {
      if (!/\S+@\S+\.\S+/.test(contact.email)) gaps.push("a valid email");
      if (!phoneOk(contact.phone)) gaps.push("a valid mobile number");
    }
    if (travel === null) gaps.push("the address — tap it in the list that pops up as you type");
    if (adminAgency && agency.trim().length === 0) gaps.push("the real estate's name");
    if (gaps.length > 0) missingLabels[0] = gaps.join(" · ");
  }
  const missing = missingLabels.filter((l, i) => l && !coreValid[i]);

  const openReview = () => {
    if (!allValid) return;
    setSlotConflict(false);
    setReview(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const backToForm = (section?: number) => {
    setSlotConflict(false);
    setReview(false);
    if (section !== undefined && SECTION_IDS[section]) {
      requestAnimationFrame(() => {
        document
          .getElementById(SECTION_IDS[section])
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } else {
      window.scrollTo({ top: 0 });
    }
  };

  const applyCode = async () => {
    setCodeError("");
    if (!codeInput.trim()) return;
    try {
      const r = await utils.public.validateCode.fetch({ code: codeInput.trim() });
      if (r.valid) setAppliedCode({ code: r.code, percentOff: r.percentOff });
      else {
        setAppliedCode(null);
        setCodeError("That code isn't active — check the spelling or leave it blank.");
      }
    } catch {
      setCodeError("Couldn't check the code just now — you can still submit and we'll honour it.");
    }
  };

  const handleSubmit = () => {
    if (adminMode) {
      const saving = adminInvoice ? saveInvoice : saveQuote;
      if (saving.isPending || !coreValid.every(Boolean)) return;
      saving.mutate({
        // Agency mode: the job's name is the agency (so it groups under them
        // in Clients); the contact person rides along in booking_json.
        name: adminAgency && agency.trim() ? agency.trim() : fullName(contact),
        phone: contact.phone.trim(),
        email: contact.email.trim(),
        address: travel?.addressLabel ?? "",
        suburb: travel?.suburb ?? "",
        town: travel?.suburb ?? "",
        notes: notes.trim(),
        workOrderNumber: workOrder.trim(),
        invoiceTo: addressedTo.trim(),
        contactName: adminAgency ? fullName(contact) : "",
        saveAgency: adminAgency,
        quote: quoteInput,
        sendEmail: sendQuoteEmail,
        // 1 Dec 2026 (Benji): payment method picked on the review page —
        // saved on the quote, carried into the booking on conversion.
        payment: payment === "invoice" ? null : (payment ?? null),
      });
      return;
    }
    if (submitLead.isPending || !coreValid.every(Boolean)) return;
    setSlotConflict(false);
    const booking: BookingDetails = {
      purpose,
      propertyType: null,
      condition,
      recommended: recommendDirtiness(condition),
      access: emptyAccess,
      payment,
      preferredDate: whenFlexible ? null : whenDate,
      preferredSlot: whenFlexible ? null : whenSlot,
      confirmBy,
      notes: notes.trim(),
      town: travel?.suburb ?? "",
      jobMinutes,
      rugPickup: false,
      secondVisit:
        plan === "two" && secondDate !== null && secondSlot !== null
          ? { date: secondDate, slot: secondSlot }
          : null,
    };
    submitLead.mutate({
      name: fullName(contact),
      email: contact.email.trim(),
      phone: contact.phone.trim(),
      address: travel?.addressLabel,
      suburb: travel?.suburb,
      distanceKm: travel?.km ?? null,
      quote: quoteInput,
      booking,
      discountCode: appliedCode?.code,
      marketingOptIn: contact.marketingOptIn,
      origin: window.location.origin,
    });
  };

  // ===================== back from Stripe: confirming =====================
  // (success navigates to /thanks — this screen only shows while checking,
  //  or if the check fails)
  if (paidSession) {
    return (
      <div className="min-h-dvh">
        <Header />
        <FlowArt />
        <main className="bg-creamlight py-20">
          <div className="mx-auto max-w-2xl px-4 md:px-6">
            <div className="offset-shadow border-[1.5px] border-charcoal bg-background p-8 md:p-12">
              {verifyPayment.isError ? (
                <>
                  <p className="text-sm font-bold uppercase tracking-widest text-destructive">Couldn't confirm the payment</p>
                  <h1 className="mt-3 font-display text-4xl font-black text-charcoal md:text-5xl">
                    Give us a quick call.
                  </h1>
                  <p className="mt-5 text-lg leading-relaxed text-charcoal/80">
                    If the money's left your account, your booking is safe — we can see it.
                    Call <a className="font-bold text-forest" href={BUSINESS.phoneHref}>{BUSINESS.phone}</a> and
                    he'll confirm it on the spot.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-bold uppercase tracking-widest text-forest">Payment received</p>
                  <h1 className="mt-3 font-display text-4xl font-black text-charcoal md:text-5xl">
                    Confirming your booking…
                  </h1>
                  <p className="mt-5 text-lg text-charcoal/70">One tick while we check it with Stripe.</p>
                </>
              )}
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  // ===================== quote-saved screen (admin only —
  //  customers land on /thanks now) =====================
  if (submitted && adminMode) {
    return (
      <div className="border-[1.5px] border-charcoal bg-creamlight p-8 text-center">
        <p className="text-sm font-bold uppercase tracking-widest text-forest">
          {adminInvoice ? "Invoice created" : "Quote saved"}
        </p>
        <p className="mt-3 font-display text-4xl font-black text-charcoal">
          {submitted.reference} — {money(submitted.total)}
        </p>
        <p className="mt-3 text-charcoal/75">
          {adminInvoice
            ? "Marked as done — it's on the Awaiting payment tab until the money lands."
            : "No date set, no calendar blocked — it's in Jobs with a \"Quote only\" badge."}
        </p>
        <p className="mt-1 text-sm font-semibold text-charcoal/60">
          {submitted.emailed
            ? `${adminInvoice ? "Invoice" : "Quote"} emailed to ${submitted.email || contact.email} ✓`
            : "Not emailed — their inbox is untouched."}
        </p>
        <button type="button" className="btn-pill mt-6" onClick={() => { sessionStorage.removeItem("mcc_admin_submitted"); onStartOver?.(); }}>
          {adminInvoice ? "Invoice another one" : "Price another one"}
        </button>
      </div>
    );
  }


  // ===================== wizard =====================
  return (
    <div className={adminMode ? "" : "min-h-dvh"}>
      {!adminMode && <Header />}
      {!adminMode && <FlowArt />}
      <main className={adminMode ? "" : "bg-creamlight py-12 pb-32 md:py-16 md:pb-36 lg:pb-16"}>
        <div className={adminMode ? "" : "mx-auto max-w-6xl px-4 md:px-6"}>
          {/* 1 Dec 2026 (Benji): on the admin review/save page the "Price a
              job." title + description just push the actual check-it content
              down — hide them once the wizard flips to review. */}
          {!(adminMode && review) && (
            <>
              <h1 className="font-display text-4xl font-black leading-tight text-charcoal md:text-6xl">
                {adminMode ? (adminInvoice ? "Invoice a job." : "Price a job.") : "Book your clean."}
              </h1>
              <p className="mt-3 max-w-xl text-lg text-charcoal/75">
                {adminMode
                  ? adminInvoice
                    ? "For a job that's already done — answer your way down, the price moves as you go. Hit send and the invoice emails straight out: no date blocked, nothing booked in."
                    : "The same calculator the customers get — answer your way down, the price moves as you go. No date needed: save it as a quote and book the day in later when they say yes."
                  : "Work your way down the page — the price updates as you answer. Lounges and mattresses can join the same visit further down. Nothing is booked or charged until we confirm it with you."}
                {!adminMode && (
                  <>
                    {" "}Rugs are their own{" "}
                    <Link to="/rugs" className="font-bold text-forest underline-offset-4 hover:underline">
                      Friday pick-up &amp; clean
                    </Link>
                    .
                  </>
                )}
              </p>
            </>
          )}

          {(adminInvoice || adminAgency) && (
            <div className="mt-6 max-w-md space-y-4 border-[1.5px] border-charcoal bg-background p-4">
              {adminAgency && (
                <div>
                  <label htmlFor="agency-name" className="block text-sm font-bold uppercase tracking-widest text-forest">
                    Real estate name
                  </label>
                  <input
                    id="agency-name"
                    type="text"
                    value={agency}
                    onChange={(e) => setAgency(e.target.value)}
                    placeholder="e.g. Town & Country Armidale"
                    className="mt-2 w-full border-[1.5px] border-charcoal bg-creamlight px-3 py-2 text-charcoal placeholder:text-charcoal/40 focus:outline-none focus:ring-2 focus:ring-forest"
                  />
                </div>
              )}
              <div>
                <label htmlFor="work-order" className="block text-sm font-bold uppercase tracking-widest text-forest">
                  Work order # <span className="font-normal normal-case tracking-normal text-charcoal/60">(optional — real-estate jobs)</span>
                </label>
                <input
                  id="work-order"
                  type="text"
                  value={workOrder}
                  onChange={(e) => setWorkOrder(e.target.value)}
                  placeholder="e.g. PT-10492"
                  className="mt-2 w-full border-[1.5px] border-charcoal bg-creamlight px-3 py-2 text-charcoal placeholder:text-charcoal/40 focus:outline-none focus:ring-2 focus:ring-forest"
                />
                <p className="mt-1.5 text-xs text-charcoal/60">Prints on the invoice so their accounts team can match the payment.</p>
              </div>
              {adminAgency && (
                <div>
                  <label htmlFor="addressed-to" className="block text-sm font-bold uppercase tracking-widest text-forest">
                    Addressed to <span className="font-normal normal-case tracking-normal text-charcoal/60">(optional — e.g. the tenants)</span>
                  </label>
                  <input
                    id="addressed-to"
                    type="text"
                    value={addressedTo}
                    onChange={(e) => setAddressedTo(e.target.value)}
                    placeholder="e.g. J. Smith — tenant"
                    className="mt-2 w-full border-[1.5px] border-charcoal bg-creamlight px-3 py-2 text-charcoal placeholder:text-charcoal/40 focus:outline-none focus:ring-2 focus:ring-forest"
                  />
                  <p className="mt-1.5 text-xs text-charcoal/60">Their name goes on the paperwork; the emails still go to the agency.</p>
                </div>
              )}
            </div>
          )}

          {/* The 4-step "on the day" explainer used to sit here — removed
              20 Nov 2026 (Benji): it belongs AFTER booking, so it now lives
              on /thanks and in the confirmation email instead. */}

          <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_22rem]">
            {/* ============ LEFT: the one-page form ============ */}
            <div>
              {paymentCancelled && (
                <p className="mb-6 border-[1.5px] border-destructive bg-background px-4 py-3 text-sm font-semibold text-destructive" role="alert">
                  The card payment was cancelled — nothing was charged, and the booking wasn't sent.
                  Pick a payment option on this step and send again, or choose PayID / bank transfer instead.
                </p>
              )}

              {!review ? (
                <>
                  <div className="space-y-12">
                    <section id="q-where">
                      <StepWhereWho
                        contact={contact} setContact={setContact}
                        travel={travel} setTravel={setTravel}
                        confirmBy={confirmBy} setConfirmBy={setConfirmBy}
                        forAgency={adminAgency}
                      />
                    </section>
                    <section id="q-job">
                      <StepJob
                        purpose={purpose} setPurpose={setPurpose}
                        mode={mode} setMode={setMode}
                        roomCounts={roomCounts} setRoomCounts={setRoomCounts}
                        areaInput={areaInput} setAreaInput={setAreaInput}
                        carpetAreaM2={carpetAreaM2}
                      />
                    </section>
                    <section id="q-carpet">
                      <StepCarpet
                        condition={condition} setCondition={setCondition}
                        dirtiness={carpetDirtiness} setDirtiness={setCarpetDirtiness}
                        areaM2={hasCarpetWork ? Math.max(carpetAreaM2, 1) : 0}
                        levelTotals={levelTotals}
                      />
                    </section>
                    <section id="q-extras">
                      <StepExtras
                        stainPackage={false} setStainPackage={() => {}}
                        enzymePreSpray={enzymePreSpray} setEnzymePreSpray={setEnzymePreSpray}
                        petRooms={petRooms} setPetRooms={setPetRooms}
                        petHeavyRooms={petHeavyRooms} setPetHeavyRooms={setPetHeavyRooms}
                        petSatRooms={petSatRooms} setPetSatRooms={setPetSatRooms}
                        protectionRooms={protectionRooms} setProtectionRooms={setProtectionRooms}
                        rugsOnly={false}
                      />
                    </section>
                    <section id="q-lounge">
                      <StepItems
                        mode="lounge"
                        lounges={csLounges} setLounges={setCsLounges}
                        mattresses={csMattresses} setMattresses={setCsMattresses}
                        rugs={[]} setRugs={() => {}}
                        kicker="Optional · same visit"
                        title="Lounge or mattress too? Add it here."
                        sub="Same crew, same day, one booking — anything you add here is cleaned while we're already at your place. Rugs are different — they're a Friday pick-up & clean, with their own quote."
                        mattressesCollapsed
                        rugUpsell
                      />
                    </section>
                    {!adminMode && (
                      <section id="q-when">
                        <StepWhen
                          date={whenDate} slot={whenSlot} flexible={whenFlexible}
                          town={travel?.suburb ?? ""}
                          jobMinutes={jobMinutes}
                          rugsOnly={false}
                          onPick={(d, s) => {
                            if (d === null) {
                              setWhenFlexible(true); setWhenDate(null); setWhenSlot(null);
                              // "Call me" means no first date — the plan needs
                              // both dates, so it goes back to a plain one-off.
                              setPlan("none"); setSecondDate(null); setSecondSlot(null);
                            }
                            else { setWhenFlexible(false); setWhenDate(d); setWhenSlot(s); }
                            // Visit 2 must sit after visit 1 — if the first
                            // clean moved to/after it, visit 2 needs re-picking.
                            if (d && secondDate && secondDate <= d) { setSecondDate(null); setSecondSlot(null); }
                          }}
                        />
                      </section>
                    )}
                    {!adminMode && !whenFlexible && whenDate !== null && whenSlot !== null && (
                      <section id="q-plan">
                        <div className="space-y-8">
                          <StepHeading
                            kicker="Optional · save 10%"
                            title="Make it a plan and take 10% off every clean"
                            sub="Carpets stay their best with a proper clean about every 6 months. Pick both dates now — this clean and the next one — and 10% comes off every clean. Both go straight into the schedule: no codes, no fine print."
                          />
                          <div className="grid gap-3 sm:grid-cols-2">
                            <button
                              type="button"
                              onClick={() => { setPlan("none"); setSecondDate(null); setSecondSlot(null); }}
                              className={`border-[1.5px] p-5 text-left transition-colors ${plan === "none" ? "border-forest bg-mintlight" : "border-charcoal/30 bg-background hover:border-charcoal"}`}
                            >
                              <p className="font-display text-xl font-black text-charcoal">Just this clean</p>
                              <p className="mt-1 text-sm text-charcoal/60">One-off visit at full price — nothing else to think about.</p>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPlan("two")}
                              className={`border-[1.5px] p-5 text-left transition-colors ${plan === "two" ? "border-forest bg-mintlight" : "border-charcoal/30 bg-background hover:border-charcoal"}`}
                            >
                              <p className="font-display text-xl font-black text-charcoal">2 cleans a year — 10% off</p>
                              <p className="mt-1 text-sm text-charcoal/60">
                                This clean plus one more in about 6 months, both locked in now.
                                {planSaving > 0 && (
                                  <> You'd save <strong className="text-forest">{money(planSaving)}</strong> on every clean.</>
                                )}
                              </p>
                            </button>
                          </div>
                          {plan === "two" && (
                            <StepWhen
                              date={secondDate}
                              slot={secondSlot}
                              flexible={false}
                              town={travel?.suburb ?? ""}
                              jobMinutes={jobMinutes}
                              rugsOnly={false}
                              kicker="Visit 2 · about 6 months later"
                              title="Pick visit 2 — it goes in the schedule too"
                              sub="Same clean, 10% off, about 6 months from now. We remind you the day before each visit, same as always."
                              hideFlexible
                              compact
                              minDate={whenDate}
                              startMonthOffset={6}
                              onPick={(d, s) => { setSecondDate(d); setSecondSlot(s); }}
                            />
                          )}
                        </div>
                      </section>
                    )}
                    {!adminMode && (
                      <section id="q-payment">
                        <StepPayment payment={payment} setPayment={setPayment} />
                      </section>
                    )}
                  </div>

                  {/* Continue lives at the very bottom of the page now —
                      under the price + competitor comparison (20 Nov 2026,
                      Benji: "should be down the bottom, under the bfyb
                      comparison"). See the aside below. */}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => backToForm()}
                    className="btn-pill-dark mb-8"
                  >
                    ← Back to the form
                  </button>
                  <StepReview
                  contact={contact} confirmBy={confirmBy} travel={travel}
                  purpose={purpose}
                  condition={condition} dirtiness={carpetDirtiness} breakdown={breakdown}
                  stainPackage={false}
                  enzymePreSpray={enzymePreSpray} preVacuum={false}
                  roomCount={totalRooms} jobSummary={roomsSummary}
                  payment={payment}
                  date={whenFlexible ? null : whenDate} slot={whenFlexible ? null : whenSlot}
                  plan={plan}
                  secondVisit={plan === "two" ? { date: secondDate, slot: secondSlot } : null}
                  rugsOnly={false} hasCarpet={hasCarpetWork} jobMinutes={jobMinutes}
                  kicker={adminMode ? (adminInvoice ? "Review & send the invoice" : "Review & save the quote") : "Nearly done · review & send"}
                  stepOf={{ where: 0, job: 1, carpet: 2, extras: 3, when: 5, payment: 6 }}
                  notes={notes} setNotes={setNotes}
                  codeInput={codeInput} setCodeInput={setCodeInput}
                  appliedCode={appliedCode} codeError={codeError} applyCode={applyCode}
                  submitting={adminMode ? (adminInvoice ? saveInvoice.isPending : saveQuote.isPending) : submitLead.isPending}
                  submitError={
                    adminMode
                      ? (adminInvoice ? saveInvoice : saveQuote).isError
                        ? `Couldn't save just now — ${(adminInvoice ? saveInvoice : saveQuote).error?.message}`
                        : null
                      : submitLead.isError && !slotConflict
                        ? `Couldn't send just now — try again, or call ${BUSINESS.phone}.`
                        : null
                  }
                  slotConflict={slotConflict}
                  canSubmit={allValid}
                  onSubmit={handleSubmit}
                  onGoToStep={backToForm}
                  invoiceMode={adminInvoice}
                  submitLabel={
                    adminMode
                      ? adminInvoice
                        ? `Send invoice — ${money(breakdown.total)}`
                        : `Save quote — ${money(breakdown.total)}`
                      : undefined
                  }
                  submitNote={
                    adminMode ? (
                      <p className="mt-3 text-sm text-charcoal/60">
                        {adminInvoice
                          ? "For jobs already done (real-estate work orders etc.): no date blocked, the invoice goes out now and it sits on Awaiting payment until the money lands."
                          : "Saves as quote-only: no date blocked, nothing booked in. It's in Jobs with a \"Quote only\" badge — book the day in when they say yes."}
                      </p>
                    ) : undefined
                  }
                  aboveSubmit={
                    adminMode ? (
                      <>
                        {/* 1 Dec 2026 (Benji): choose how the customer pays —
                            the admin wizard skips the public payment step, so
                            the choice lives here on the review page. */}
                        <div className="mb-4 border-[1.5px] border-charcoal/30 bg-creamlight px-4 py-3">
                          <p className="text-sm font-bold text-charcoal">How are they paying?</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {([
                              ["pay-now", "Card (link in the email)"],
                              ["payid", "PayID"],
                              ["bank-transfer", "Bank transfer"],
                              ["cash", "Cash on the day"],
                            ] as const).map(([value, label]) => (
                              <button
                                key={value}
                                type="button"
                                aria-pressed={payment === value}
                                onClick={() => setPayment(value)}
                                className={`border-[1.5px] px-3 py-1.5 text-sm font-bold ${payment === value ? "border-forest bg-forest text-background" : "border-charcoal/40 bg-background text-charcoal"}`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <label className="mb-4 flex items-center gap-3 border-[1.5px] border-charcoal/30 bg-creamlight px-4 py-3 text-sm font-bold text-charcoal">
                          <input
                            type="checkbox"
                            checked={sendQuoteEmail}
                            onChange={(e) => setSendQuoteEmail(e.target.checked)}
                            className="h-5 w-5"
                          />
                          {adminInvoice
                            ? `Email the invoice to ${contact.email || "them"} now`
                            : `Email this quote to ${contact.email || "them"} when I save it`}
                        </label>
                      </>
                    ) : undefined
                  }
                />
                </>
              )}
            </div>

            {/* ============ RIGHT: live summary ============ */}
            {/* 2 Dec 2026 (Benji): sticky again — "your price should stay on
                the screen at all times with the BFYB comparison". The earlier
                sticky failed because the WHOLE panel had an inner scrollbar
                that hid the comparison + Continue. Now the panel sticks whole:
                only the line-items list scrolls (capped at 32vh); the total,
                comparison and Continue sit outside it and never leave the
                screen. Mobile is covered by the fixed bottom price bar. */}
            <aside className="lg:sticky lg:top-6 lg:self-start" aria-label="Quote summary">
              <div className="offset-shadow-sm border-[1.5px] border-charcoal bg-background">
                <div className="border-b-[1.5px] border-charcoal bg-charcoal px-6 py-4">
                  <p className="text-center font-display text-2xl font-black uppercase tracking-widest text-mint">{adminInvoice ? "Invoice total" : "Your price"}</p>
                </div>
                {breakdown.isEmpty ? (
                  <div className="px-6 py-5">
                    <p className="text-charcoal/60">
                      Count your rooms and your price builds here.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Lines/discounts/travel scroll inside the card on big
                        screens — the total below stays pinned outside it. */}
                    <div className="px-6 pt-5 lg:max-h-[32vh] lg:overflow-y-auto">
                      <ul className="space-y-3">
                        {breakdown.lines.map((l, i) => (
                          <li key={i} className="flex items-baseline justify-between gap-3">
                            <span className="font-semibold text-charcoal">{l.label}</span>
                            <span className="whitespace-nowrap font-bold">{money(l.amount)}</span>
                          </li>
                        ))}
                      </ul>

                      {/* Discounts shown as their own rows, so the lines above
                          plus these always add up to the total below. */}
                      {(breakdown.rugDiscount > 0 ||
                        breakdown.maintenanceDiscount > 0 ||
                        breakdown.codeDiscount > 0 ||
                        breakdown.seasonalDiscount > 0 ||
                        breakdown.volumeDiscount > 0 ||
                        breakdown.undercutDiscount > 0) && (
                        <ul className="mt-3 space-y-2 border-t-[1.5px] border-charcoal/20 pt-3 text-sm">
                          {breakdown.rugDiscount > 0 && (
                            <li className="flex items-baseline justify-between gap-3 font-semibold text-[#15803D]">
                              <span>{rates.rug.bulkPercentOff}% off — {rates.rug.bulkCount}+ rugs</span>
                              <span className="whitespace-nowrap">−{money(breakdown.rugDiscount)}</span>
                            </li>
                          )}
                          {breakdown.maintenanceDiscount > 0 && (
                            <li className="flex items-baseline justify-between gap-3 font-semibold text-[#15803D]">
                              <span>2-cleans-a-year plan</span>
                              <span className="whitespace-nowrap">−{money(breakdown.maintenanceDiscount)}</span>
                            </li>
                          )}
                          {breakdown.codeDiscount > 0 && (
                            <li className="flex items-baseline justify-between gap-3 font-semibold text-[#15803D]">
                              <span>
                                {appliedCode
                                  ? `Code ${appliedCode.code} — ${appliedCode.percentOff}% off`
                                  : "Discount code"}
                              </span>
                              <span className="whitespace-nowrap">−{money(breakdown.codeDiscount)}</span>
                            </li>
                          )}
                          {breakdown.seasonalDiscount > 0 && breakdown.seasonalPromo && (
                            <li className="flex items-baseline justify-between gap-3 font-semibold text-[#15803D]">
                              <span>🏷️ {promoText(breakdown.seasonalPromo)}</span>
                              <span className="whitespace-nowrap">−{money(breakdown.seasonalDiscount)}</span>
                            </li>
                          )}
                          {breakdown.volumeDiscount > 0 && (
                            <li className="flex items-baseline justify-between gap-3 font-semibold text-[#15803D]">
                              <span>{money(rates.volumeDiscount.off)} off every {money(rates.volumeDiscount.every)}</span>
                              <span className="whitespace-nowrap">−{money(breakdown.volumeDiscount)}</span>
                            </li>
                          )}
                          {breakdown.undercutDiscount > 0 && (
                            <li className="flex items-baseline justify-between gap-3 font-semibold text-[#15803D]">
                              <span>Price-beat discount</span>
                              <span className="whitespace-nowrap">−{money(breakdown.undercutDiscount)}</span>
                            </li>
                          )}
                        </ul>
                      )}

                      <div className="mt-4 space-y-2 border-t-[1.5px] border-charcoal/20 pt-4 text-sm">
                        {breakdown.minimumApplied && (
                          <p className="text-charcoal/70">
                            Minimum charge {money(rates.minimumCharge)} applies
                          </p>
                        )}
                        <p className="flex justify-between font-semibold text-charcoal">
                          <span>
                            Travel
                            {travel?.km ? ` (~${Math.round(travel.km)}km)` : ""}
                          </span>
                          <span>
                            {travel
                              ? travel.outOfRange
                                ? "Call us"
                                : breakdown.travelFee === 0
                                  ? "Free"
                                  : money(breakdown.travelFee)
                              : "Add your address"}
                          </span>
                        </p>
                        {!breakdown.isEmpty && breakdown.onsiteWork && (
                          <p className="text-charcoal/60">
                            About {(Math.round((jobMinutes / 60) * 2) / 2).toString().replace(/\.5$/, "½")} hours on site — the calendar keeps enough room around it.
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-6 pb-5">
                      <div className="mt-5 border-t-[1.5px] border-charcoal pt-4">
                        {breakdown.seasonalDiscount > 0 && breakdown.seasonalPromo && (
                          <p className="text-sm font-semibold text-charcoal/60">
                            Was <span className="line-through">{money(breakdown.total + breakdown.seasonalDiscount)}</span>
                            {" "}— {breakdown.seasonalPromo.label} is on
                          </p>
                        )}
                        <p
                          key={breakdown.total}
                          className="total-pop font-display text-5xl font-black text-forest"
                          aria-live="polite"
                        >
                          {money(breakdown.total)}
                        </p>
                        <p className="mt-1 text-sm text-charcoal/60">
                          {travel?.outOfRange
                            ? "Cleaning total — travel quoted by phone for your area"
                            : "Total, all in. This is the number."}
                        </p>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {!breakdown.isEmpty && dearerComps.length > 0 && (
                <div className="mt-4 border-[1.5px] border-charcoal bg-background">
                  <div className="border-b-[1.5px] border-charcoal bg-creamlight px-5 py-3">
                    <p className="text-sm font-bold uppercase tracking-widest text-charcoal">
                      Their price for the same job
                    </p>
                  </div>
                  <div className="space-y-4 px-5 py-4">
                    {dearerComps.map((c) => {
                      const base = savingsBaseFor(c);
                      const saves =
                        c.total !== null && base !== null && c.total - c.travelAmount > base
                          ? c.total - c.travelAmount - base
                          : null;
                      return (
                        <div key={c.key}>
                          <div className="flex items-baseline justify-between gap-3">
                            <p className="font-bold text-charcoal">{c.name}</p>
                            {c.total !== null && (
                              <p className="whitespace-nowrap font-display text-2xl font-black text-[#E8710A]">
                                {money(c.total)}
                                {c.partial ? "+" : ""}
                              </p>
                            )}
                          </div>
                          {c.missing
                            .filter((m) => !m.startsWith("Their travel surcharge"))
                            .map((m) => (
                              <p key={m} className="mt-0.5 text-xs text-charcoal/50">
                                {m.split(" — ")[0]} not in their price
                              </p>
                            ))}
                          {saves !== null && (
                            <p className="mt-1 font-display text-lg font-black text-[#15803D] md:text-xl">
                              🎉 Marshall's saves you{" "}
                              <span className="whitespace-nowrap">
                                {money(saves)}
                                {c.partial ? " or more" : ""}
                              </span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {/* The one and only Continue — inside the sticky summary,
                  straight under the comparison, so it never scrolls out of
                  reach (2 Dec 2026, Benji). Hidden on the review screen,
                  which has its own send button. */}
              {!review && (
                <div className="mt-6 text-center">
                  <button
                    type="button"
                    onClick={tapContinue}
                    className={`btn-pill px-10 py-4 text-xl ${allValid ? "" : "opacity-60"}`}
                  >
                    {adminMode
                      ? adminInvoice
                        ? "Continue → check it & send the invoice"
                        : "Continue → check it & save the quote"
                      : "Continue → check it & send"}
                  </button>
                  {!allValid && (
                    <p className="mx-auto mt-3 max-w-md text-base font-bold text-destructive">
                      Still needed: {missing.join(" · ")} — tap Continue and we'll take you straight to it.
                    </p>
                  )}
                </div>
              )}
              <div className="mt-4 border-[1.5px] border-charcoal bg-creamlight p-4 text-center">
                <p className="text-sm font-bold text-charcoal">
                  Holding a cheaper written quote for the same job?
                </p>
                <p className="mt-1 text-sm text-charcoal/70">
                  <a href={BUSINESS.phoneHref} className="font-bold text-forest">
                    Call {BUSINESS.phone}
                  </a>{" "}
                  — we'll beat it. Residential or commercial.
                </p>
              </div>
            </aside>
          </div>
          {!adminMode && <GalleryTeaser />}
        </div>
      </main>

      {/* ============ mobile bottom price bar ============ */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t-[1.5px] border-charcoal bg-background lg:hidden">
        {/* The comparison slides with you while you build — one line, live. */}
        {!review && mobileCompare.length > 0 && (
          <p className="border-b border-charcoal/10 px-4 py-1.5 text-center text-xs font-bold text-[#15803D]" aria-live="polite">
            {mobileCompare.map((x) => `Save ${money(x.saves)}${x.partial ? "+" : ""} vs ${x.name}`).join(" · ")} 🎉
          </p>
        )}
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div>
            <p className="text-sm font-bold uppercase tracking-widest text-charcoal/50">
              {adminInvoice ? "Invoice total" : "Your price"}
            </p>
            <p className="font-display text-3xl font-black text-forest" aria-live="polite">
              {breakdown.isEmpty ? "—" : money(breakdown.total)}
            </p>
          </div>
          {!review ? (
            <button
              type="button"
              onClick={tapContinue}
              className={`btn-pill ${allValid ? "" : "opacity-60"}`}
            >
              Continue →
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={(adminMode ? (adminInvoice ? saveInvoice.isPending : saveQuote.isPending) : submitLead.isPending) || !allValid}
              className="btn-pill disabled:cursor-not-allowed disabled:opacity-40"
            >
              {(adminMode ? (adminInvoice ? saveInvoice.isPending : saveQuote.isPending) : submitLead.isPending)
                ? "Sending…"
                : adminMode
                  ? adminInvoice
                    ? "Send invoice"
                    : "Save quote"
                  : "Send booking"}
            </button>
          )}
        </div>
      </div>

      {!adminMode && <Footer />}
    </div>
  );
}
