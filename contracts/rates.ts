// Marshall's Carpet Cleaning — shared pricing engine.
// Used by the frontend (live quote total) and the backend (server-side
// re-computation when a lead is submitted). Change rates here only.

export type Dirtiness = "light" | "medium" | "heavy";
export type MattressSize = "single" | "double" | "queen" | "king";
export type MaintenancePlan = "none" | "two";

export const RATES = {
  // 4 Dec 2026 (owner call — "bump up our prices 10% plus minimum
  // charge to $180 until we hit the GST mark"): 10% rise across the
  // whole rate card ahead of GST registration (rolling 12-month
  // turnover ~$56k, crossing $75k ~Feb 2027). Customers see ONE rise
  // now; at registration the same prices simply become GST-inclusive.
  // Flood rates (FLOOD_RATES) unchanged — insurer work stays as-is.
  carpet: {
    // Stepped standard rate — the bigger the house, the cheaper the metre:
    //   $4.00/m² for the first 40m², $3.80 to 60m², $3.60 to 80m²,
    //   $3.40 for every metre past 80. Each band prices only the metres in
    //   it (like tax brackets), so a quote never jumps backwards.
    // Deep and restoration stay multipliers on the stepped standard figure
    // (same structure as BFYB's ×1.30 / ×2.11, just gentler), and the
    // restoration rate undercuts them hardest on the expensive specialised
    // work (launch pricing, first 6 months).
    // Stepped standard rate (like tax brackets — each band prices only the
    // metres in it, so a quote never jumps backwards). Deep and restoration
    // stay multipliers on the stepped figure.
    // 6 Nov 2026: 5% price rise across the board (owner call) — the old
    // $4.00/$3.80/$3.60/$3.40 ladder becomes $4.20/$4.00/$3.80/$3.60.
    // 18 Nov 2026 (owner call — "tier nudge"): top band $3.60 → $3.90/m².
    // The ladder was leaving ~27% gaps under BFYB on 100m²+ jobs; $3.90
    // keeps every big job 20%+ under them but banks ~$25–60 more per job.
    // Small jobs and the $150 minimum untouched.
    // 21 Nov 2026 (owner call — "discount carpet cleaning another 5%"):
    // ladder ×0.95 → $3.99/$3.80/$3.61/$3.70. Carpet-only cut — lounges,
    // mattresses, rugs, travel and the $150 minimum all unchanged.
    // Seasonal promos (below) then take 10% off at the quiet times of year.
    tiers: [
      { upTo: 40, perM2: 4.39 },
      { upTo: 60, perM2: 4.18 },
      { upTo: 80, perM2: 3.97 },
      { upTo: Infinity, perM2: 4.07 },
    ] as { upTo: number; perM2: number }[],
    perM2: { light: 4.39, medium: 4.83, heavy: 8.12 } as Record<Dirtiness, number>, // display only
    multiplier: { light: 1, medium: 1.1, heavy: 1.85 } as Record<Dirtiness, number>,
    // 2 Dec 2026 (owner call — "we aren't making enough on stairs; we should
    // be 15% under their total"): stairs now price PER FLIGHT of up to 16
    // steps, mirroring BFYB's own $78/flight shape at 15% under (78 × 0.85 =
    // 66.30 → $66). Per-step billing at the carpet rate left 17–31-step jobs
    // up to 57% under them (17 steps = 2 of their flights = $156, ours was
    // $68). Their per-flight shape means a flat per-step rate can't sit 15%
    // under at every count — mirroring the flight can. Scales with the
    // clean-level multiplier (deep 66×1.1 = $72.60 vs their 78×1.3 = $101.40
    // — still 28% under).
    stairsPerFlight: 73,
  },
  minimumCharge: 180, // 4 Dec 2026: $150 → $180 with the 10% GST-prep rise (owner call). BFYB's minimum callout is $289
  lounge: {
    perSeat: { light: 66, medium: 76, heavy: 87 } as Record<Dirtiness, number>, // BFYB: $97/seat flat. Light $63→$60 on 18 Nov 2026 (owner call) — round marketable number, keeps every lounge 15%+ under BOTH BFYB and Electrodry.
    reclinerPerSeat: 18,
  },
  mattress: {
    // 29 Nov 2026 (owner call — "build all of it"): queen $95 → $105.
    base: { single: 69, double: 92, queen: 116, king: 128 } as Record<
      MattressSize,
      number
    >,
    dirtinessMultiplier: { light: 1, medium: 1.2, heavy: 1.4 } as Record<
      Dirtiness,
      number
    >,
  },
  // Stain treatment, priced from the customer's own stain answers — a
  // structured scale: pet accidents cost the most (urine soaks to the
  // backing), food & drink sits in the middle, mud & heavy traffic the
  // least. Priced for the toughest stain ticked; each extra type half price.
  // On a Restoration Clean all of this is already included — no charge.
  // 21 Nov 2026 (owner call): 5% off carpet stain fees with the carpet
  // price cut — $72/$47/$30/$47 → $68/$45/$29/$45 (whole dollars).
  stainCauseFee: {
    "pet-urine": 75,
    "food-drink": 50,
    "mud-traffic": 32,
    "not-sure": 50,
  } as Record<StainType, number>,
  extras: {
    // Kept for the BFYB comparison maths (their calculator still sells these
    // as add-ons; ours are either included free or priced into the quote).
    stainPackage: 35, // BFYB extra stain removal product $39/job
    enzymePreSpray: 43, // BFYB anti-microbial treatment $39/job
    preVacuumPerRoom: 11, // BFYB pre-vacuum $17/room — ours is FREE on every clean
  },
  // 29 Nov 2026 (owner call — "build all of it"): the full pet odour & urine
  // treatment, per room. His ad-hoc price since 1 Oct 2026 ("carpet pet
  // spray $150 minimum, each additional room $50"). BFYB sell nothing like
  // it — their only pet answer is the $39 anti-microbial — so it stays OUT
  // of the undercut comparison. Selecting it includes the enzyme pre-spray.
  petTreatment: { firstRoom: 165, extraRoom: 55 },
  // 1 Dec 2026 (Benji: "more pet stains add to more restorations clean") —
  // HEAVY tier for repeat marking / several stains / a smell that lingers
  // in a room: more enzyme, extra flush passes, longer dwell — priced like
  // the heavier restoration-grade work it is. $250/$75 are STARTING figures
  // — owner to confirm/adjust in Settings. (Rooms soaked through to the
  // underlay stay unpriced online — quoted on site as restoration work.)
  petTreatmentHeavy: { firstRoom: 275, extraRoom: 83 },
  // Carpet protection (stain shield), per room, applied after the clean.
  // $35/room is a STARTING figure — owner to confirm/adjust in Settings.
  // BFYB publish no protection product, so it stays out of the comparison.
  protection: { perRoom: 39 },
  rug: {
    // Rug pick-up & clean service — collected Thu/Fri 3–5pm, back Monday.
    bulkCount: 3, // this many rugs or more…
    bulkPercentOff: 10, // …gets this % off the rug subtotal
  },
  travel: {
    freeRadiusKm: 0, // no free radius — travel is charged from Armidale itself outward
    perKmEachWay: 1.1, // $ per km each way outside Armidale
    maxServiceKm: 120, // beyond this: call for a quote
    // Rug-only pickup runs: a straight $1/km from Armidale for the full
    // trip, rounded up to the nearest $5 (the town flats don't apply to it).
    rugPerKm: 1.1,
    // Flat travel for the towns priced by hand — all under BFYB's flat
    // surcharges (Uralla $57, Guyra $91, Walcha $143). Armidale itself is
    // free; everywhere else stays per-km.
    flatByTown: { armidale: 0, uralla: 35, guyra: 53, walcha: 139 } as Record<string, number>,
  },
  // $10 off every full $150 of the clean — stacks with other discounts.
  volumeDiscount: { every: 150, off: 10 },
  maintenance: {
    none: 0,
    two: 0.10, // 2 cleans a year — 10% off every clean
  } as Record<MaintenancePlan, number>,
} as const;

export const BUSINESS = {
  name: "Marshall's Carpet Cleaning",
  // Registered business name — used on formal documents (receipts, T&C,
  // anything showing the ABN). The friendly trading name above stays on the
  // website and in customer chat.
  legalName: "Marshall's Carpet Cleaning Co",
  abn: "ABN 92 101 709 902",
  owner: "The Marshall's team",
  phone: "0423 581 223",
  phoneHref: "tel:+61423581223",
  email: "Marshallcarpets2350@gmail.com",
  // Instant bank-transfer option (Hnry account) — shown wherever customers
  // can pay by transfer instead of card.
  payId: "bmarshall7@hnry.co",
  // Hnry account numbers for the "bank transfer" payment option (from Ben's
  // Hnry app → Settings → Financial, 11 Nov 2026). Per the app itself the bank
  // behind the account is CUSCAL LIMITED (SWIFT CUSCAU2SXXX) — Hnry runs on
  // Cuscal's banking rails via the Monoova payments platform — so "Cuscal" is
  // the name a customer's banking app wants if it makes them pick one (most
  // auto-detect it from the BSB). bankName shows account name + bank: the
  // account name exactly as Hnry registered it, so the banks' Confirmation of
  // Payee check matches what customers type.
  bankBsb: "257-019",
  bankAccount: "122108948",
  bankName: "Marshalls Carpet Cleaning Co — Cuscal",
  area: "Armidale & the New England",
  // Home base — 35 Campion Parade, Armidale (North Hill). Every day starts
  // and ends here; all travel is measured from this point.
  origin: { lat: -30.5010787, lon: 151.6669493 },
} as const;

// ---------------------------------------------------------------------------
// BFYB's live rate card — read off their booking page (booking-config.js,
// terms effective 11 Oct 2026). Powers the competitor comparison panel and
// the undercut backstop below; the daily price watch (api/priceWatch.ts)
// re-reads their config and flags any drift.

/** Every quote stays at least this far under BFYB's comparable total.
 *  Launch strategy (first 6 months): a full 17% under, so the specialised
 *  and expensive cleans undercut them hardest while we build the name.
 *  18 Nov 2026 (owner calls): tried 15% for a few hours, went to a full 20%
 *  under to win bookings, then settled back on 15% under the same evening —
 *  his final call ("15% cheaper for carpet jobs, everything else stays").
 *  17 Dec 2026 (owner call): "move carpets to 10% under not 15%" — margin
 *  tightened now the name is built; 10% still beats every BFYB quote. */
// Launch strategy (first 6 months): every quote stays at least this far
// under BFYB's live price for the same job. Re-checked daily by priceWatch.
export const BFYB_UNDERCUT_PERCENT = 10;
// Size taper (19 Nov 2026, owner call): big jobs don't need the full
// giveaway to win, and that's where the real dollars leak. The beat stays at
// 10% up to their $500, then eases 1.5 points per $100 over — 8.5% at $600,
// floored at 7.5% from their ~$667 up (so we never drift to parity and break
// the promise). priceWatch checks the SAME curve, so big reference jobs
// don't false-alarm the margin emails.
export const BFYB_UNDERCUT_TAPER_FROM = 500; // their comparable total where the taper starts
export const BFYB_UNDERCUT_TAPER_STEP = 1.5; // points off per $100 over
export const BFYB_UNDERCUT_MIN_PERCENT = 7.5; // floor — never beat by less than this
export function bfybUndercutPercent(theirTotal: number): number {
  if (theirTotal <= BFYB_UNDERCUT_TAPER_FROM) return BFYB_UNDERCUT_PERCENT;
  const over = (theirTotal - BFYB_UNDERCUT_TAPER_FROM) / 100;
  return Math.max(
    BFYB_UNDERCUT_MIN_PERCENT,
    BFYB_UNDERCUT_PERCENT - over * BFYB_UNDERCUT_TAPER_STEP,
  );
}
// ---------------------------------------------------------------------------

export interface BfybModel {
  base: number; // per-job service fee
  minimum: number; // minimum callout
  loungePerSeat: number;
  extras: { prevacPerRoom: number; antimicro: number; stain: number; fanPerDay: number; fleaEol: number };
  roomRates: Record<string, number>;
  soilingMultiplier: Record<Dirtiness, number>;
  // Blended $/m² across their room types — only used for raw-m² quotes.
  approxPerM2: number;
  // Flat per-town travel surcharge from their config (Armidale free).
  travelByTown: Record<string, number>;
  // Their published flood & water damage rates (from the same booking config).
  flood?: { inspection: number; extractionOne: number; extractionTwo: number };
}

// This is the FALLBACK model. The daily price watch (api/priceWatch.ts) keeps
// a live copy in the settings table (key "bfyb_model_live") that every quote
// and the comparison table actually price from — when BFYB move a number, our
// site follows automatically and the owner gets an email. These constants are
// what the site uses until the first successful daily check lands.
export const BFYB_MODEL: BfybModel = {
  base: 33, // per-job service fee
  minimum: 289, // minimum callout
  loungePerSeat: 97,
  extras: { prevacPerRoom: 17, antimicro: 39, stain: 39, fanPerDay: 41, fleaEol: 182 },
  roomRates: {
    bed: 54, // Bedroom — up to 4×4 m
    bedLarge: 78, // Large bedroom — up to 5×5 m
    wir: 20, // Walk-in robe — up to 2×2 m
    wirLarge: 39, // Large walk-in robe — up to 3×3 m
    living: 78, // Living room — up to 5×5 m
    livingLg: 104, // Large living room — up to 6×6 m
    dining: 54, // Dining room — up to 4×4 m
    hall: 33, // Hallway — up to 3×1 m
    hall2: 66, // Double hallway — up to 6×1 m
    hall3: 99, // Triple hallway — up to 9×1 m
    hall4: 132, // Long hallway — up to 12×1 m
    stairs: 78, // 16 steps or fewer
  } as Record<string, number>,
  soilingMultiplier: { light: 1.0, medium: 1.3, heavy: 2.11 } as Record<Dirtiness, number>,
  // Blended $/m² across their room types — only used for raw-m² quotes.
  approxPerM2: 3.6,
  // Flat per-town travel surcharge from their config (Armidale free).
  travelByTown: {
    armidale: 0,
    uralla: 57,
    "black mountain": 65,
    hillgrove: 78,
    guyra: 91,
    walcha: 143,
  },
  // Their published flood & water damage rates (same config, verified 3 Nov 2026).
  flood: { inspection: 182, extractionOne: 289, extractionTwo: 409 },
};

/** Their calculator's total for the carpet + lounges + matched extras in a
 *  quote (cleaning only, their minimum included). Null when nothing on the
 *  job maps to their rate card. Used by the comparison panel. */
export function bfybComparableTotal(q: QuoteInput, model: BfybModel = BFYB_MODEL): number | null {
  let carpet = 0;
  // Stairs count as carpet work even with no m² (per-flight pricing on both
  // sides since 2 Dec 2026).
  if (q.carpetAreaM2 > 0 || stairStepsOf(q) > 0) {
    // Since 1 Dec 2026 our stairs count is STEPS (per-step pricing); their
    // $78 stairs rate is per flight of ≤16 steps. Stairs are ADDITIVE (3 Dec
    // 2026 fix): a stairs-only roomCounts must not replace the m² area and
    // silently drop the whole house from their side — rooms replace the
    // blended $/m² only when actual rooms were counted, stairs always add.
    let nonStairRoomSum = 0;
    let stairFlightsTotal = 0;
    for (const [k, n] of Object.entries(q.roomCounts ?? {})) {
      if (k === "stairs") stairFlightsTotal = Math.ceil(n / 16) * (model.roomRates.stairs ?? 0);
      else nonStairRoomSum += n * (model.roomRates[k] ?? 0);
    }
    // Exact from their room list when rooms were counted; a blended $/m² only
    // when the customer typed a raw area (their calculator has no m² mode).
    const roomsTotal =
      (nonStairRoomSum > 0 ? nonStairRoomSum : q.carpetAreaM2 * model.approxPerM2) +
      stairFlightsTotal;

    // Their CRM rule (read from booking-config/carpet-calc/booking.js on
    // 19/10/2026): service fee joins the rooms and the SUM is floored at the
    // minimum; the condition multiplier scales the whole standard-priced job;
    // travel stays out. Their add-ons — pre-vacuum $17/room, stain product
    // $39, anti-microbial $39, fans $41 — are never AUTO-TICKED in their
    // booking flow (syncRecommended() only recommends them on a later
    // screen), but the prices are published in the same config. 19 Nov 2026
    // (owner call: the 15% price beat covers ALL carpet cleaning and its
    // variations — the whole job total): when the job includes a treatment
    // we charge for, their published price for the SAME treatment joins
    // their side below — same job, same inclusions, both sides.
    const tickedTotal = roomsTotal + model.base;
    const standardTotal =
      tickedTotal < model.minimum ? model.minimum : tickedTotal;
    carpet = Math.round(standardTotal * model.soilingMultiplier[q.carpetDirtiness]);
  }
  const seats = q.lounges.reduce((s, l) => s + l.seats + l.reclinerSeats, 0);
  let total = carpet + seats * model.loungePerSeat;
  // 3 Dec 2026 (owner call: "$150 minimum"): a lounge-only booking floors at
  // THEIR minimum callout too — their booking flow floors EVERY job at $289
  // (the price-watch sweep has always modelled it that way). A 1-seat lounge
  // is $289 with them, not $97, so our $150 minimum stands AND still beats
  // them by miles.
  if (carpet === 0 && total > 0 && total < model.minimum) total = model.minimum;
  if (q.carpetAreaM2 > 0) {
    // Extras add after the condition multiplier and never count toward their
    // minimum (their booking.js rule). Restoration (our heavy) already
    // includes stain treatment, so no stain extra lands on either side.
    if (stainTreatmentFee(q) > 0 || q.stainPackage) total += model.extras.stain;
    if (q.enzymePreSpray) total += model.extras.antimicro;
  }
  if (total <= 0) return null;
  return total;
}

/** Our side of the same comparable scope (used by the price-beat check and
 *  the comparison panel). Extras stay IN when they map to a published BFYB
 *  extra (stain product $39, anti-microbial $39): since 19 Nov 2026 the
 *  price beat covers the whole carpet job, so both sides carry the same
 *  treatments. Upholstery-only jobs carry no extras here — BFYB publish no
 *  fabric-treatment rate, so there'd be nothing like-for-like on their side. */
export function comparableSubtotal(
  q: QuoteInput,
  carpetSubtotal: number,
  rates: Rates = DEFAULT_RATES,
  includeExtras = true,
): number {
  // Stairs price like-for-like with their per-flight rate (2 Dec 2026).
  let ours = carpetSubtotal + stairsChargeFor(stairStepsOf(q), rates, q.carpetDirtiness);
  for (const l of q.lounges) {
    if (l.seats <= 0) continue;
    ours += Math.round(
      l.seats * rates.lounge.perSeat[l.dirtiness] +
        l.reclinerSeats * rates.lounge.reclinerPerSeat,
    );
  }
  if (includeExtras && q.carpetAreaM2 > 0) {
    ours += stainTreatmentFee(q, rates);
    if (q.stainPackage) ours += rates.extras.stainPackage; // legacy fabric add-on
    if (q.enzymePreSpray) ours += rates.extras.enzymePreSpray;
  }
  // Pre-vacuum is FREE with every clean — nothing to add on our side.
  return ours;
}

/** Their flat travel surcharge for a town, matched loosely. */
export function bfybTravelForTown(town: string | null | undefined, model: BfybModel = BFYB_MODEL): number | null {
  if (!town) return null;
  const key = town.trim().toLowerCase();
  for (const [name, fee] of Object.entries(model.travelByTown)) {
    if (key.includes(name)) return fee;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Electrodry — published specials only. Franchise pricing varies by area, so
// the comparison panel shows Electrodry ONLY when the daily watch verified
// these numbers within the last 48 hours (api/priceWatch.ts). Fallback below
// is the last verified read (specials page, 3 Nov 2026).
export interface ElectroModel {
  carpetThreeRoom: number; // "3 rooms cleaned + 4th room free"
  carpetTwoRoom: number; // "2 rooms cleaned + hallway free"
  loungeSpecial: number; // "3 seats cleaned + 4th seat free"
  queenMattress: number;
  roomCapM2: number; // max room size on the specials
}

export const ELECTRO_MODEL: ElectroModel = {
  carpetThreeRoom: 289,
  carpetTwoRoom: 259,
  loungeSpecial: 289,
  queenMattress: 159,
  roomCapM2: 13,
};

/** How fresh the daily Electrodry verification must be before we quote their
 *  numbers to customers — older than this and the panel hides them. */
export const ELECTRO_VERIFY_MAX_AGE_MS = 48 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Flood & water damage — published prices. 1 Dec 2026 (owner call, Benji:
// "stop the price watch on flood jobs — ours don't have to be 15% under BFYB
// on flood jobs"): flood rates are now OUR OWN flat numbers below — nothing
// on a flood quote keys off BFYB's live prices any more, and the price watch
// no longer verifies a flood undercut (their flood rates are still scraped
// into the model as intel only). Before this, inspection + antimicrobial
// tracked 15% under their live rates and the constants were the fallbacks
// (verified 3 Nov 2026).
//
// 12 Nov 2026: BFYB's flood PAGE (not the machine-readable config, so these
// stay flat — verified from their site 12 Nov) also publishes labour bands
// ($120 weekday / $168 after-hours / $199 Sat / $229 Sun per tech), travel
// ($1.30/km + $84/hr tech time from Armidale) and admin ($77) / insurer
// report ($264) fees. Ours run 15% under each (owner call 18 Nov, briefly
// 20% on 29 Nov then back to 15% same night: "their shape, better and more
// profitable" — the flat extraction callout carries the bundle comparison
// now, so labour is a straight 15% under their hourly again).
export const FLOOD_UNDERCUT_PERCENT = 15;

export const FLOOD_RATES = {
  inspection: 154, // floor(182 × 0.85) — moisture readings, photos, insurer-ready scope
  labourPerHour: 102, // floor(120 × 0.85) — Mon–Fri standard hours, per technician
  labourAfterHours: 142, // floor(168 × 0.85) — Mon–Fri 7 PM – 7 AM, per technician
  labourSaturday: 169, // floor(199 × 0.85) — Saturday, all day, per technician
  labourSunday: 194, // floor(229 × 0.85) — Sunday, all day, per technician
  // 29 Nov 2026 (owner call): first-attendance extraction priced like BFYB's
  // $409 flat 2-tech 2-hour callout, 15% under. Covers the arrival, set-up
  // and the main suck-out; hours beyond the first 2 bill on the labour
  // bands above.
  extractionCallout: 347, // floor(409 × 0.85) — initial extraction, up to 2 techs × 2h
  // 27 Nov 2026 (owner call): flat $45/fan/day, $1 under Hubbed Hire
  // Armidale ($46) — the actual local hire option, and the rate Benji pays
  // when he has to hire extra fans himself (so $34 was hiring out at a LOSS).
  // No longer keyed to BFYB's $41 — they don't hire fans in Armidale.
  fanPerDay: 45, // drying fans, per fan per day
  // 30 Nov 2026 (owner call, Benji: "95 is good"): he owns the LARGEST
  // Thorair dehumidifier (90L-class). Market check same day — 90L hires at
  // $95/day, restorers bill $110–149/day — so $95 sits under everyone while
  // paying the unit off in ~20 billed days.
  dehumidifierPerDay: 95, // refrigerant dehumidifier, per unit per day
  // 29 Nov 2026 late (owner call): EVERY logged return visit bills at least
  // $150 — on-site time (per operator, day's labour band) and travel count
  // toward it, like BFYB's hourly shape. Their equivalent is the $289
  // minimum callout hitting every single visit; ours is cheaper AND
  // profitable for a moisture-reading run.
  visitMinimum: 150, // per logged return visit, minimum
  travelPerKm: 1.1, // 1.30 × 0.85 — distance from Armidale, insurer-itemised
  travelTechPerHour: 71, // floor(84 × 0.85) — technician time on the road
  adminFee: 65, // floor(77 × 0.85) — administration & job coordination
  reportFee: 224, // floor(264 × 0.85) — written insurer report
  // After-flood recovery clean (added 15 Nov 2026). BFYB treat the return
  // visit as a fresh booking — their $289 minimum callout hits AGAIN, so a
  // hallway clean + antimicrobial costs their customer another $289+.
  // Ours rides on the same job at the standard carpet rate, no second callout.
  returnCleanPerM2: 4, // per m² of soaked carpet cleaned on the return visit
  antimicroPerArea: 33, // floor(39 × 0.85) — anti-microbial treatment, per area
  // 29 Nov 2026 (owner calls: "the use of the suction machine after the
  // initial visit also gets charged", then "re suck should be 150"). Flat
  // fee per return visit where the machine pulled more water — covers
  // setup, the extraction pass and pack-down. Sits ON TOP of the $150
  // per-visit minimum (travel counts toward the minimum, the machine
  // work doesn't).
  reextractPerVisit: 150,
};

/** Our flood prices — flat owner-set rates, always. 1 Dec 2026 (owner call):
 *  NO LONGER tracks BFYB's live model 15% under (inspection + antimicrobial
 *  used to); flood work is priced to be profitable on its own, not to win a
 *  comparison. The model argument stays in the signature so callers don't
 *  change — it is ignored. Fan hire has been FLAT local-priced since 27 Nov
 *  2026 ($45, $1 under Hubbed Hire Armidale's $46 — BFYB don't hire fans
 *  locally). */
export function floodPrices(_model?: Pick<BfybModel, "flood" | "extras"> | null) {
  return { ...FLOOD_RATES };
}

// ---------------------------------------------------------------------------
// Flood job report — what Ben logs after attending, and the priced lines it
// produces. The SAME function backs the admin preview, the stored quote and
// the insurer PDF, so every surface always agrees.
export interface FloodReportInput {
  technicians: number; // 1–4
  standardHours: number; // hours on site, Mon–Fri 7 AM – 7 PM
  afterHoursHours: number; // hours on site, Mon–Fri 7 PM – 7 AM
  saturdayHours?: number; // Saturday on-site hours (added 12 Nov 2026)
  sundayHours?: number; // Sunday on-site hours
  travelKm?: number; // road distance from Armidale — insurer-itemised
  travelHours?: number; // technician time on the road
  adminCharged?: boolean; // administration & coordination fee
  reportCharged?: boolean; // written insurer report fee
  // 30 Nov 2026 (Benji: "when u select customer option … automatically
  // charges 50% less on admin fee and insurance report … on insurance jobs
  // they are already added"): private customers cop the admin + report fees
  // at HALF; insurer/agency jobs pay them in full. The checkboxes still
  // add/remove either fee outright on any job.
  privateCustomerDiscount?: boolean;
  fans: number; // drying fans left on site
  fanDays: number; // days the fans stayed
  dehumidifiers?: number; // dehumidifiers left on site (added 29 Nov 2026 late)
  dehumidifierDays?: number; // days the dehumidifiers stayed
  inspectionCharged: boolean; // the flat emergency inspection & assessment
  extractionCallout?: boolean; // flat first-attendance extraction, up to 2 techs × 2h (added 29 Nov 2026, priced like BFYB's $409 bundle 15% under)
  returnCleanM2?: number; // m² of soaked carpet cleaned on the return visit (added 15 Nov 2026)
  returnCleanDate?: string; // yyyy-mm-dd the crew went back for the recovery clean (added 17 Nov 2026)
  antimicroAreas?: number; // areas anti-microbial treated on the return visit
}

export type FloodPrices = ReturnType<typeof floodPrices>;

/** Travel + time for one logged return visit (29 Nov 2026, Benji: "each
 *  visit is more travel fees") — round-trip km and road minutes for that
 *  trip out, plus the minutes spent on site. */
export interface FloodVisitTravel {
  visitedAt: string; // yyyy-mm-dd
  travelKm: number;
  travelMinutes: number;
  /** Operators who made the trip — on-site time and road time bill PER
   *  OPERATOR, km once for the van (29 Nov 2026, Benji: "if it's one
   *  operator traveling there or 2"). */
  technicians?: number;
  /** Minutes spent on site this visit — bills per operator at the day's
   *  labour band, Sat/Sun auto by visit date (29 Nov 2026 late, Benji:
   *  "it should be like BFYB per hour after the initial"). */
  minutesOnSite?: number;
  /** Suction machine pulled more water on this visit — bills
   *  prices.reextractPerVisit (29 Nov 2026, Benji: re-extraction gets
   *  charged to the total). */
  extractedWater?: boolean;
}

export function floodReportCharges(
  input: FloodReportInput,
  prices: FloodPrices,
  visits?: FloodVisitTravel[],
): { lines: { label: string; amount: number }[]; total: number } {
  const lines: { label: string; amount: number }[] = [];
  const techs = Math.max(1, Math.round(input.technicians));
  const round = (n: number) => Math.round(n * 100) / 100;
  if (input.inspectionCharged) {
    lines.push({
      label: "Emergency inspection & assessment — moisture readings, photos, insurer-ready scope",
      amount: prices.inspection,
    });
  }
  // Flat first-attendance extraction, priced like BFYB's 2-tech 2-hour
  // callout 15% under (29 Nov 2026, Benji: "build it like theirs"). The
  // "?? FLOOD_RATES" guard covers reports saved before the rate existed.
  if (input.extractionCallout) {
    lines.push({
      label: "Initial water extraction — first attendance, up to 2 technicians × 2 hours on site",
      amount: prices.extractionCallout ?? FLOOD_RATES.extractionCallout,
    });
  }
  if (input.standardHours > 0) {
    lines.push({
      label: `Extraction & drying labour — ${techs} technician${techs > 1 ? "s" : ""} × ${input.standardHours}h (standard hours)`,
      amount: round(techs * input.standardHours * prices.labourPerHour),
    });
  }
  if (input.afterHoursHours > 0) {
    lines.push({
      label: `After-hours labour — ${techs} technician${techs > 1 ? "s" : ""} × ${input.afterHoursHours}h (Mon–Fri 7 PM – 7 AM)`,
      amount: round(techs * input.afterHoursHours * prices.labourAfterHours),
    });
  }
  const saturdayHours = input.saturdayHours ?? 0;
  if (saturdayHours > 0) {
    lines.push({
      label: `Weekend labour — ${techs} technician${techs > 1 ? "s" : ""} × ${saturdayHours}h (Saturday)`,
      amount: round(techs * saturdayHours * prices.labourSaturday),
    });
  }
  const sundayHours = input.sundayHours ?? 0;
  if (sundayHours > 0) {
    lines.push({
      label: `Weekend labour — ${techs} technician${techs > 1 ? "s" : ""} × ${sundayHours}h (Sunday)`,
      amount: round(techs * sundayHours * prices.labourSunday),
    });
  }
  if (input.fans > 0 && input.fanDays > 0) {
    lines.push({
      label: `Drying fans — ${input.fans} fan${input.fans > 1 ? "s" : ""} × ${input.fanDays} day${input.fanDays > 1 ? "s" : ""}`,
      amount: round(input.fans * input.fanDays * prices.fanPerDay),
    });
  }
  // Dehumidifiers bill their own hire line like the fans (29 Nov 2026 late
  // gap audit — they were being logged on visits but never billed).
  const dehum = Math.max(0, Math.round(input.dehumidifiers ?? 0));
  const dehumDays = Math.max(0, Math.round(input.dehumidifierDays ?? 0));
  if (dehum > 0 && dehumDays > 0) {
    lines.push({
      label: `Dehumidifier${dehum > 1 ? "s" : ""} — ${dehum} × ${dehumDays} day${dehumDays > 1 ? "s" : ""} (refrigerant, continuous drain)`,
      amount: round(dehum * dehumDays * (prices.dehumidifierPerDay ?? FLOOD_RATES.dehumidifierPerDay)),
    });
  }
  const returnCleanM2 = input.returnCleanM2 ?? 0;
  if (returnCleanM2 > 0) {
    const backWhen = input.returnCleanDate
      ? ` — back ${new Date(`${input.returnCleanDate}T12:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}`
      : "";
    lines.push({
      label: `Return-visit carpet clean${backWhen} — ${returnCleanM2} m² (after-flood recovery, no second callout fee)`,
      amount: round(returnCleanM2 * prices.returnCleanPerM2),
    });
  }
  const antimicroAreas = input.antimicroAreas ?? 0;
  if (antimicroAreas > 0) {
    lines.push({
      label: `Anti-microbial treatment — ${antimicroAreas} area${antimicroAreas > 1 ? "s" : ""}`,
      amount: round(antimicroAreas * prices.antimicroPerArea),
    });
  }
  const travelKm = input.travelKm ?? 0;
  if (travelKm > 0) {
    lines.push({
      label: `Travel — ${travelKm} km from Armidale`,
      amount: round(travelKm * prices.travelPerKm),
    });
  }
  const travelHours = input.travelHours ?? 0;
  if (travelHours > 0) {
    lines.push({
      label: techs > 1
        ? `Travel — ${techs} technicians × ${travelHours}h on the road`
        : `Travel — technician time on the road (${travelHours}h)`,
      amount: round(techs * travelHours * prices.travelTechPerHour),
    });
  }
  // Return visits bill BFYB's per-hour shape (29 Nov 2026 late, Benji:
  // "it should be like BFYB per hour after the initial"): time ON SITE
  // bills per operator at the day's labour band (Sat/Sun auto by visit
  // date), plus travel — km once for the van, road time per operator —
  // and every logged visit floors at the $150 visit minimum (their $289
  // every-visit shape, ours cheaper AND still profitable).
  const visitMin = prices.visitMinimum ?? FLOOD_RATES.visitMinimum;
  for (const v of visits ?? []) {
    const km = Math.max(0, v.travelKm || 0);
    const roadH = Math.round((Math.max(0, v.travelMinutes || 0) / 60) * 10) / 10;
    const siteH = Math.round((Math.max(0, v.minutesOnSite || 0) / 60) * 10) / 10;
    const ops = Math.max(1, Math.round(v.technicians ?? 1));
    const date = new Date(`${v.visitedAt}T12:00:00`);
    const when = date.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
    const dow = date.getDay();
    const band = dow === 0 ? prices.labourSunday : dow === 6 ? prices.labourSaturday : prices.labourPerHour;
    const bits: string[] = [];
    if (siteH > 0) {
      const rateNote = dow === 0 ? " (Sunday rate)" : dow === 6 ? " (Saturday rate)" : "";
      bits.push(ops > 1 ? `${ops} operators × ${siteH}h on site${rateNote}` : `${siteH}h on site${rateNote}`);
    }
    if (km > 0) bits.push(`${km} km round trip`);
    if (roadH > 0) bits.push(ops > 1 ? `${ops} operators × ${roadH}h on the road` : `${roadH}h on the road`);
    const work = round(siteH * ops * band + km * prices.travelPerKm + roadH * ops * prices.travelTechPerHour);
    lines.push({
      label: work >= visitMin
        ? `Return visit — ${when} — ${bits.join(" + ")}`
        : bits.length > 0
          ? `Return visit — ${when} — ${bits.join(" + ")} (visit minimum)`
          : `Return visit — ${when} — attendance & moisture readings (visit minimum)`,
      amount: Math.max(visitMin, work),
    });
    // Re-extraction on a monitoring visit bills its own flat line ON TOP of
    // the visit minimum — the "?? FLOOD_RATES" guard covers reports saved
    // before the rate existed.
    if (v.extractedWater) {
      lines.push({
        label: `Water re-extraction — ${when} — suction machine pulled more water on the return visit`,
        amount: prices.reextractPerVisit ?? FLOOD_RATES.reextractPerVisit,
      });
    }
  }
  if (input.adminCharged) {
    lines.push({
      label: input.privateCustomerDiscount
        ? "Administration & job coordination — private customer (50% off)"
        : "Administration & job coordination",
      amount: input.privateCustomerDiscount ? round(prices.adminFee / 2) : prices.adminFee,
    });
  }
  if (input.reportCharged) {
    lines.push({
      label: input.privateCustomerDiscount
        ? "Written job report — scope, moisture readings & drying documentation (private customer, 50% off)"
        : "Written insurer report — scope, moisture readings & drying documentation",
      amount: input.privateCustomerDiscount ? round(prices.reportFee / 2) : prices.reportFee,
    });
  }
  return { lines, total: round(lines.reduce((s, l) => s + l.amount, 0)) };
}

export interface LoungeItem {
  seats: number; // 1–10
  dirtiness: Dirtiness;
  reclinerSeats: number;
  added?: boolean; // tacked on via the cross-sell card — this item gets the 10%
}

export interface MattressItem {
  size: MattressSize;
  dirtiness: Dirtiness;
  qty: number;
  added?: boolean;
}

// ---------------------------------------------------------------------------
// Rugs — pick-up & clean service. Prices from the printed flyer.
// ---------------------------------------------------------------------------

export type RugSize = "xs" | "s" | "m" | "l" | "xl";

export interface RugItem {
  size: RugSize;
  qty: number;
  added?: boolean;
}

export const RUG_SIZES: {
  id: RugSize;
  label: string;
  area: string;
  price: number;
}[] = [
  { id: "xs", label: "Extra Small", area: "up to 1.5 m²", price: 39 },
  { id: "s", label: "Small", area: "up to 2.5 m²", price: 50 },
  { id: "m", label: "Medium", area: "up to 4 m²", price: 72 },
  { id: "l", label: "Large", area: "up to 6 m²", price: 94 },
  { id: "xl", label: "Extra Large", area: "over 6 m²", price: 110 },
];

// ---------------------------------------------------------------------------
// Adjustable rates — every customer-facing figure can be overridden from
// Admin → Settings (saved in the database, applied to new quotes only).
// Anything not overridden falls back to the built-in figures above.
// ---------------------------------------------------------------------------

/** The full, ready-to-use rate card: RATES plus per-size rug prices. */
export interface Rates {
  carpet: {
    tiers: { upTo: number; perM2: number }[];
    perM2: Record<Dirtiness, number>;
    multiplier: Record<Dirtiness, number>;
    /** Per flight of up to 16 steps, before the clean-level multiplier. */
    stairsPerFlight: number;
  };
  minimumCharge: number;
  lounge: { perSeat: Record<Dirtiness, number>; reclinerPerSeat: number };
  mattress: {
    base: Record<MattressSize, number>;
    dirtinessMultiplier: Record<Dirtiness, number>;
  };
  stainCauseFee: Record<StainType, number>;
  extras: { stainPackage: number; enzymePreSpray: number; preVacuumPerRoom: number };
  petTreatment: { firstRoom: number; extraRoom: number };
  petTreatmentHeavy: { firstRoom: number; extraRoom: number };
  protection: { perRoom: number };
  rug: { bulkCount: number; bulkPercentOff: number };
  rugPrices: Record<RugSize, number>;
  travel: {
    freeRadiusKm: number;
    perKmEachWay: number;
    maxServiceKm: number;
    rugPerKm: number;
    flatByTown: Record<string, number>;
  };
  volumeDiscount: { every: number; off: number };
  maintenance: Record<MaintenancePlan, number>;
}

/** Numbers the owner has changed in Admin → Settings. Everything optional —
 *  anything missing keeps the built-in figure. Stored as plain JSON, so the
 *  last carpet tier's upTo is null (meaning "no ceiling"), never Infinity. */
export interface RateOverrides {
  minimumCharge?: number;
  carpetTiers?: { upTo: number | null; perM2: number }[];
  carpetMultiplier?: Partial<Record<Dirtiness, number>>;
  stairsPerFlight?: number;
  loungePerSeat?: Partial<Record<Dirtiness, number>>;
  reclinerPerSeat?: number;
  mattressBase?: Partial<Record<MattressSize, number>>;
  stainCauseFee?: Partial<Record<StainType, number>>;
  petTreatmentFirstRoom?: number;
  petTreatmentExtraRoom?: number;
  petTreatmentHeavyFirstRoom?: number;
  petTreatmentHeavyExtraRoom?: number;
  protectionPerRoom?: number;
  rugPrices?: Partial<Record<RugSize, number>>;
  rugBulkPercentOff?: number;
  travelFreeRadiusKm?: number;
  travelPerKmEachWay?: number;
  travelFlatByTown?: Record<string, number>;
  rugPerKm?: number;
  volumeEvery?: number;
  volumeOff?: number;
  maintenanceTwoOff?: number;
}

export const DEFAULT_RATES: Rates = {
  carpet: {
    tiers: RATES.carpet.tiers.map((t) => ({ upTo: t.upTo, perM2: t.perM2 })),
    perM2: { ...RATES.carpet.perM2 },
    multiplier: { ...RATES.carpet.multiplier },
    stairsPerFlight: RATES.carpet.stairsPerFlight,
  },
  minimumCharge: RATES.minimumCharge,
  lounge: {
    perSeat: { ...RATES.lounge.perSeat },
    reclinerPerSeat: RATES.lounge.reclinerPerSeat,
  },
  mattress: {
    base: { ...RATES.mattress.base },
    dirtinessMultiplier: { ...RATES.mattress.dirtinessMultiplier },
  },
  stainCauseFee: { ...RATES.stainCauseFee },
  extras: { ...RATES.extras },
  petTreatment: { ...RATES.petTreatment },
  petTreatmentHeavy: { ...RATES.petTreatmentHeavy },
  protection: { ...RATES.protection },
  rug: { ...RATES.rug },
  rugPrices: Object.fromEntries(RUG_SIZES.map((x) => [x.id, x.price])) as Record<RugSize, number>,
  travel: { ...RATES.travel, flatByTown: { ...RATES.travel.flatByTown } },
  volumeDiscount: { ...RATES.volumeDiscount },
  maintenance: { ...RATES.maintenance },
};

/** Merge the owner's saved overrides over the built-in rate card. */
export function resolveRates(o?: RateOverrides | null): Rates {
  if (!o) return DEFAULT_RATES;
  const d = DEFAULT_RATES;
  return {
    carpet: {
      tiers: o.carpetTiers?.length
        ? o.carpetTiers.map((t, i, arr) => ({
            upTo: t.upTo ?? (i === arr.length - 1 ? Infinity : (d.carpet.tiers[i]?.upTo ?? Infinity)),
            perM2: t.perM2,
          }))
        : d.carpet.tiers,
      perM2: d.carpet.perM2,
      multiplier: { ...d.carpet.multiplier, ...o.carpetMultiplier },
      stairsPerFlight: o.stairsPerFlight ?? d.carpet.stairsPerFlight,
    },
    minimumCharge: o.minimumCharge ?? d.minimumCharge,
    lounge: {
      perSeat: { ...d.lounge.perSeat, ...o.loungePerSeat },
      reclinerPerSeat: o.reclinerPerSeat ?? d.lounge.reclinerPerSeat,
    },
    mattress: {
      base: { ...d.mattress.base, ...o.mattressBase },
      dirtinessMultiplier: d.mattress.dirtinessMultiplier,
    },
    stainCauseFee: { ...d.stainCauseFee, ...o.stainCauseFee },
    extras: d.extras,
    petTreatment: {
      firstRoom: o.petTreatmentFirstRoom ?? d.petTreatment.firstRoom,
      extraRoom: o.petTreatmentExtraRoom ?? d.petTreatment.extraRoom,
    },
    petTreatmentHeavy: {
      firstRoom: o.petTreatmentHeavyFirstRoom ?? d.petTreatmentHeavy.firstRoom,
      extraRoom: o.petTreatmentHeavyExtraRoom ?? d.petTreatmentHeavy.extraRoom,
    },
    protection: { perRoom: o.protectionPerRoom ?? d.protection.perRoom },
    rug: { ...d.rug, bulkPercentOff: o.rugBulkPercentOff ?? d.rug.bulkPercentOff },
    rugPrices: { ...d.rugPrices, ...o.rugPrices },
    travel: {
      freeRadiusKm: o.travelFreeRadiusKm ?? d.travel.freeRadiusKm,
      perKmEachWay: o.travelPerKmEachWay ?? d.travel.perKmEachWay,
      maxServiceKm: d.travel.maxServiceKm,
      rugPerKm: o.rugPerKm ?? d.travel.rugPerKm,
      flatByTown: { ...d.travel.flatByTown, ...o.travelFlatByTown },
    },
    volumeDiscount: {
      every: o.volumeEvery ?? d.volumeDiscount.every,
      off: o.volumeOff ?? d.volumeDiscount.off,
    },
    maintenance: { ...d.maintenance, two: o.maintenanceTwoOff ?? d.maintenance.two },
  };
}

export function rugCount(rugs: RugItem[]): number {
  return rugs.reduce((s, r) => s + r.qty, 0);
}

/** Pickup days for rug-only bookings: Friday afternoons only (owner call
 *  5 Nov 2026 — Thursdays dropped). Existing Thursday pickups already on the
 *  board are honoured. */
export const RUG_PICKUP_DAYS = [5]; // getDay(): 5=Fri
export const RUG_PICKUP_LABEL = "3:00 – 5:00 PM";

/** Holiday closure for RUG PICKUPS: pickups run Fridays until 12 Dec 2026,
 *  then pause for the Christmas break — pickups resume Fri 15 Jan 2027.
 *  (Owner calls: closed from 16 Nov on 14 Nov — "book out rug pickups until
 *  I'm back from holidays"; REOPENED 16 Nov — "reopen rug clean and pickup
 *  until I go away", holiday start = the 19 Dec Christmas closure, so the
 *  last pickup is Fri 12 Dec with rugs back Mon 15 Dec.) Cleans keep running
 *  through Fri 18 Dec (on-site days are opened/closed via
 *  availability_blocks, not here). rugPickupDays() doesn't consult
 *  availability_blocks, so closure Fridays are excluded here. */
export const CLOSURE_START = "2026-12-19";
export const CLOSURE_END = "2027-01-08";
export function isClosureDay(iso: string): boolean {
  return iso >= CLOSURE_START && iso <= CLOSURE_END;
}

/** All Thu/Fri dates in the booking window that can take a rug pickup. */
export function rugPickupDays(): string[] {
  const out: string[] = [];
  const start = sydneyToday();
  for (
    let d = new Date(start);
    ;
    d.setDate(d.getDate() + 1)
  ) {
    const diff = Math.round((d.getTime() - start.getTime()) / 86400000);
    if (diff > BOOKING_DAYS_AHEAD) break;
    if (diff >= BOOKING_NOTICE_DAYS && RUG_PICKUP_DAYS.includes(d.getDay())) {
      const iso = isoDay(d);
      if (isClosureDay(iso)) continue;
      // same-day pickup stays bookable until the 2pm cutoff
      if (diff === 0 && sydneyNowMinutesLocal() >= RUG_PICKUP_CUTOFF_MINUTES) continue;
      out.push(iso);
    }
  }
  return out;
}

export function isRugPickupDay(iso: string): boolean {
  return rugPickupDays().includes(iso);
}

/** The Monday after a Thu/Fri pickup — when the rugs come back. */
export function rugReturnDay(pickupIso: string): string {
  const d = new Date(pickupIso + "T12:00:00");
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return isoDay(d);
}

/** Invoice terms: payment is due 5 days after the job's done — for rug
 *  runs, 5 days after the Monday return (owner call 6 Nov 2026, was 7). */
export function paymentDueDay(b: { preferredDate: string | null; rugPickup?: boolean }): string | null {
  if (!b.preferredDate) return null;
  const base = b.rugPickup ? rugReturnDay(b.preferredDate) : b.preferredDate;
  const d = new Date(base + "T12:00:00");
  d.setDate(d.getDate() + 5);
  return isoDay(d);
}

// Sydney-local date helpers (shared by client + server so pickup days and
// booking windows line up exactly).
function sydneyToday(): Date {
  const s = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
  return new Date(s + "T12:00:00");
}
// Mirror of the Sydney-clock helper — rates can't import from calendar
// (calendar imports rates), so the helper lives here too.
function sydneyNowMinutesLocal(): number {
  const hm = new Date().toLocaleTimeString("en-GB", {
    timeZone: "Australia/Sydney",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}
function isoDay(d: Date): string {
  return d.toLocaleDateString("en-CA");
}

// ---------------------------------------------------------------------------
// The site's seasonal calendar — one table drives everything: the falling
// page art in the gutters, the header strip, the footer line, and the
// automatic promo discount in computeQuote. Christmas carries a 0% promo
// from 16 Nov 2026 (owner call: "get rid of the Christmas discount but keep
// the discount images and price tags — we are still cheaper than BFYB") —
// the tag imagery, banner and hero badge stay up, but nothing comes off the
// price. The other 10% deals fire in the quiet windows
// (set 6 Nov 2026, with the 5% price rise so a 10% promo still lands
// above the old prices' margin). All dates Sydney time; Easter is computed,
// so the calendar never needs touching.
// ---------------------------------------------------------------------------

export interface SeasonDef {
  id: string;
  /** header strip text when there's no promo (promos show their own strip) */
  banner: string | null;
  /** footer sign-off while the season runs */
  footer: string | null;
  /** automatic discount while the season runs (the clean only, never rugs) */
  promo: { percent: number; label: string } | null;
}

const SEASONS: Record<string, SeasonDef> = {
  christmas: {
    id: "christmas",
    banner: "🎄 Booked in before Christmas? December is nearly full — grab a spot while there's room 🦌",
    footer: "🎄🦌 Merry Christmas from the Marshall's team — and thanks for backing a local business this year.",
    promo: { percent: 0, label: "Christmas" },
  },
  boxingday: {
    id: "boxingday",
    banner: null,
    footer: "🎁 Happy Boxing Day — Australia's biggest sale day, and we're in.",
    promo: { percent: 10, label: "Boxing Day sale" },
  },
  newyear: {
    id: "newyear",
    banner: null,
    footer: "🎆 Happy New Year — thanks for backing a local business.",
    promo: { percent: 10, label: "New Year freshen-up" },
  },
  summer: {
    id: "summer",
    banner: null,
    footer: null,
    promo: null,
  },
  easter: {
    id: "easter",
    banner: null,
    footer: "🐰 Happy Easter from the Marshall's team.",
    promo: { percent: 10, label: "Easter refresh" },
  },
  autumn: {
    id: "autumn",
    banner: null,
    footer: null,
    promo: null,
  },
  winter: {
    id: "winter",
    banner: null,
    footer: null,
    promo: { percent: 10, label: "Winter warm-up" },
  },
  latewinter: {
    id: "latewinter",
    banner: null,
    footer: null,
    promo: null,
  },
  spring: {
    id: "spring",
    banner: null,
    footer: null,
    promo: { percent: 10, label: "Spring clean" },
  },
  latespring: {
    id: "latespring",
    banner: null,
    footer: null,
    promo: null,
  },
};

/** Easter Sunday (Gregorian computus) — keeps the Easter window right forever. */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = March, 4 = April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12);
}

const NOON = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

/** The year's season windows, in priority order (first match wins). */
function seasonWindows(year: number): { season: SeasonDef; start: Date; end: Date }[] {
  const easter = easterSunday(year);
  const easterStart = new Date(easter);
  easterStart.setDate(easterStart.getDate() - 10); // ~1½ weeks out
  const easterEnd = new Date(easter);
  easterEnd.setDate(easterEnd.getDate() + 2); // through Easter Monday
  return [
    { season: SEASONS.christmas, start: NOON(year, 11, 6), end: NOON(year, 12, 26) },
    { season: SEASONS.boxingday, start: NOON(year, 12, 26), end: NOON(year + 1, 1, 1) },
    { season: SEASONS.newyear, start: NOON(year + 1, 1, 1), end: NOON(year + 1, 2, 1) },
    { season: SEASONS.easter, start: easterStart, end: easterEnd },
    { season: SEASONS.spring, start: NOON(year, 9, 1), end: NOON(year, 10, 16) },
    { season: SEASONS.winter, start: NOON(year, 6, 1), end: NOON(year, 8, 1) },
    { season: SEASONS.latewinter, start: NOON(year, 8, 1), end: NOON(year, 9, 1) },
    { season: SEASONS.latespring, start: NOON(year, 10, 16), end: NOON(year, 11, 6) },
    { season: SEASONS.summer, start: NOON(year, 2, 1), end: easterStart },
    { season: SEASONS.autumn, start: easterEnd, end: NOON(year, 6, 1) },
  ];
}

/** The season window a Sydney date falls in (null only if the table has a gap). */
export function seasonWindowFor(
  at: Date = sydneyToday(),
): { season: SeasonDef; start: Date; end: Date } | null {
  const y = at.getFullYear();
  for (const year of [y, y - 1]) {
    for (const w of seasonWindows(year)) {
      if (at >= w.start && at < w.end) return w;
    }
  }
  return null;
}

/** The season a Sydney date falls in (null only if the table has a gap). */
export function seasonFor(at: Date = sydneyToday()): SeasonDef | null {
  return seasonWindowFor(at)?.season ?? null;
}

/** The automatic seasonal promo running right now, if any. */
export function seasonalPromoFor(at: Date = sydneyToday()): { percent: number; label: string } | null {
  return seasonFor(at)?.promo ?? null;
}

/** Display text for a promo — appends the percent unless the label already
 *  says it ("Winter warm-up" → "Winter warm-up — 10% off"). A 0% promo
 *  (Christmas — owner call 16 Nov 2026: tag imagery stays, discount gone,
 *  "we are still cheaper than BFYB") is just the label, no percent. */
export function promoText(p: { percent: number; label: string }): string {
  if (p.percent <= 0) return p.label;
  return p.label.includes("%") ? p.label : `${p.label} — ${p.percent}% off`;
}

/** Christmas window check — kept for the fairy lights, Santa hat and snow. */
export function christmasOn(at: Date = sydneyToday()): boolean {
  return seasonFor(at)?.id === "christmas";
}

export interface QuoteInput {
  carpetAreaM2: number;
  carpetDirtiness: Dirtiness;
  maintenance: MaintenancePlan;
  lounges: LoungeItem[];
  mattresses: MattressItem[];
  rugs: RugItem[];
  stainPackage: boolean;
  dirtGum: boolean;
  enzymePreSpray: boolean;
  petTreatmentRooms?: number; // full pet odour & urine treatment — $150 first room, $50 each extra (includes the enzyme pre-spray)
  // 1 Dec 2026 (Benji: "more pet stains add to more restorations clean"):
  // HEAVY tier ($250 first, $75 extra) for repeat marking/several stains;
  // SATURATED tier ($0 online — soaked through to the underlay, priced on
  // site as restoration work). Both include the enzyme pre-spray too.
  petTreatmentHeavyRooms?: number;
  petTreatmentSaturatedRooms?: number;
  protectionRooms?: number; // carpet protection (stain shield), per room
  stainTypes: StainType[]; // causes ticked in the condition questions — prices stain treatment
  stainsBand?: StainsAnswer; // how many stains — gates our own stain fee; BFYB never auto-adds theirs
  preVacuumRooms: number; // rooms pre-vacuumed FREE with every clean (feeds the time estimate)
  dryingFans: number; // 0–4 fans, left for the day
  travelFee: number; // computed from the address module
  discountPercent: number; // from a validated discount code (0–100)
  roomCounts?: Record<string, number>; // rooms mode — feeds the BFYB comparison
  crossSellApplied?: boolean; // legacy flag from the old same-visit 10% — no discount applies (removed 8 Nov 2026)
}

export interface QuoteLine {
  label: string;
  detail?: string;
  amount: number;
}

export interface QuoteBreakdown {
  lines: QuoteLine[];
  carpetSubtotal: number;
  cleaningSubtotal: number;
  rugCount: number;
  rugDiscount: number;
  maintenanceDiscount: number;
  codeDiscount: number;
  seasonalDiscount: number; // the automatic seasonal promo, when one's running
  seasonalPromo: { percent: number; label: string } | null; // what fired (for labels on quotes, invoices)
  crossSellDiscount: number; // always 0 — added-service discount removed 8 Nov 2026
  volumeDiscount: number; // $10 off every full $150
  undercutDiscount: number; // the under-BFYB backstop, when it fires
  bfybTotal: number | null; // their comparable total, for the check + panel
  minimumApplied: boolean;
  onsiteWork: boolean; // false = rug-only pickup (no minimum charge)
  cleaningTotal: number;
  travelFee: number;
  total: number;
  isEmpty: boolean;
}

const round = (n: number) => Math.round(n);

/** Travel fee: $1/km each way, charged from the first kilometre outside
 *  Armidale (no free allowance). */
export function travelFeeForKm(oneWayKm: number, rates: Rates = DEFAULT_RATES): number {
  const chargeable = Math.max(0, oneWayKm - rates.travel.freeRadiusKm);
  return round(chargeable * 2 * rates.travel.perKmEachWay);
}

/**
 * Travel fee for a known destination: the flat town rate when we've set
 * one, otherwise per-km.
 */
export function travelFeeForTown(
  town: string | undefined | null,
  oneWayKm: number,
  rates: Rates = DEFAULT_RATES,
): number {
  if (town) {
    const flat = rates.travel.flatByTown[town.trim().toLowerCase()];
    if (flat !== undefined) return flat;
  }
  return travelFeeForKm(oneWayKm, rates);
}

/** Rug-only pickup travel: $1/km from Armidale for the full trip, rounded
 *  up to the nearest $5 (Uralla ≈ $25, Guyra ≈ $40, Walcha ≈ $100). Free
 *  in Armidale itself; the town flats and each-way rate are for on-site
 *  jobs. */
export function rugPickupTravelFee(
  oneWayKm: number,
  rates: Rates = DEFAULT_RATES,
  town?: string | null,
): number {
  if (town && town.trim().toLowerCase() === "armidale") return 0;
  if (oneWayKm <= rates.travel.freeRadiusKm) return 0;
  return Math.ceil((oneWayKm * rates.travel.rugPerKm) / 5) * 5;
}

/**
 * Standard-clean carpet figure for an area, before the clean-level
 * multiplier. Walks the stepped rate ladder: $4.20/m² to 40m², $4.00 to
 * 60m², $3.80 to 80m², $3.90 beyond — each band prices only its own metres.
 */
export function carpetStandardForArea(areaM2: number, rates: Rates = DEFAULT_RATES): number {
  let remaining = areaM2;
  let lower = 0;
  let total = 0;
  for (const tier of rates.carpet.tiers) {
    const inBand = Math.min(remaining, tier.upTo - lower);
    if (inBand <= 0) break;
    total += inBand * tier.perM2;
    remaining -= inBand;
    lower = tier.upTo;
    if (remaining <= 0) break;
  }
  return total;
}

/** Steps a quote carries (rooms mode only — area mode has no stairs). */
export function stairStepsOf(q: Pick<QuoteInput, "roomCounts">): number {
  return Math.min(40, Math.max(0, Math.round(q.roomCounts?.stairs ?? 0)));
}

/** Our stairs price: per flight of up to 16 steps — BFYB's own shape at 15%
 *  under ($66 vs their $78), scaled by the clean-level multiplier (2 Dec
 *  2026, owner call). Steps no longer bill as m² — that priced a 17-step job
 *  at $68 against their $156. */
export function stairsChargeFor(
  steps: number,
  rates: Rates = DEFAULT_RATES,
  dirtiness: Dirtiness = "light",
): number {
  if (steps <= 0) return 0;
  return round(
    Math.ceil(steps / 16) * rates.carpet.stairsPerFlight * rates.carpet.multiplier[dirtiness],
  );
}

/** Our stain-treatment charge from the customer's stain answers: toughest
 *  type full price, each extra type half. Restoration Clean includes it. */
export function stainTreatmentFee(
  q: Pick<QuoteInput, "carpetAreaM2" | "carpetDirtiness" | "stainTypes">,
  rates: Rates = DEFAULT_RATES,
): number {
  if (q.carpetAreaM2 <= 0 || q.carpetDirtiness === "heavy" || q.stainTypes.length === 0) {
    return 0;
  }
  const fees = q.stainTypes.map((t) => rates.stainCauseFee[t]).sort((a, b) => b - a);
  return fees[0] + Math.round(fees.slice(1).reduce((sum, f) => sum + f, 0) / 2);
}

export function computeQuote(input: QuoteInput, rates: Rates = DEFAULT_RATES, bfybModel: BfybModel = BFYB_MODEL, at?: Date): QuoteBreakdown {
  const lines: QuoteLine[] = [];

  // Carpet — tiered standard figure × the clean-level multiplier.
  const mult = rates.carpet.multiplier[input.carpetDirtiness];
  const carpetSubtotal = round(carpetStandardForArea(input.carpetAreaM2, rates) * mult);
  if (input.carpetAreaM2 > 0) {
    const levelWord = (
      { light: "standard", medium: "deep", heavy: "restoration" } as const
    )[input.carpetDirtiness];
    const detail =
      input.carpetAreaM2 <= rates.carpet.tiers[0].upTo
        ? `${input.carpetAreaM2} m² @ $${(rates.carpet.tiers[0].perM2 * mult).toFixed(2)}/m² (${levelWord} clean)`
        : `${input.carpetAreaM2} m² on stepped rates ($${rates.carpet.tiers[0].perM2.toFixed(2)} down to $${rates.carpet.tiers[rates.carpet.tiers.length - 1].perM2.toFixed(2)}/m²)` +
          (mult !== 1 ? `, ×${mult} ${levelWord}` : ` (${levelWord} clean)`);
    lines.push({
      label: "Carpet cleaning",
      detail,
      amount: carpetSubtotal,
    });
  }

  // Stairs — their own line, priced per flight of ≤16 steps (2 Dec 2026).
  const stairSteps = stairStepsOf(input);
  if (stairSteps > 0) {
    const flights = Math.ceil(stairSteps / 16);
    const perFlight = round(rates.carpet.stairsPerFlight * mult);
    lines.push({
      label: "Stairs",
      detail: `${stairSteps} carpeted step${stairSteps > 1 ? "s" : ""} — ${flights} flight${flights > 1 ? "s" : ""} × $${perFlight}${mult !== 1 ? ` (${({ light: "standard", medium: "deep", heavy: "restoration" } as const)[input.carpetDirtiness]} clean)` : ""}`,
      amount: stairsChargeFor(stairSteps, rates, input.carpetDirtiness),
    });
  }

  // Lounges
  let loungeSubtotal = 0;
  input.lounges.forEach((l, i) => {
    if (l.seats <= 0) return;
    const seatRate = rates.lounge.perSeat[l.dirtiness];
    const amount = round(
      l.seats * seatRate + l.reclinerSeats * rates.lounge.reclinerPerSeat,
    );
    loungeSubtotal += amount;
    lines.push({
      label: `Lounge ${input.lounges.length > 1 ? `#${i + 1}` : ""}`.trim(),
      detail: `${l.seats} seat${l.seats > 1 ? "s" : ""} × $${seatRate}/seat (${l.dirtiness})${l.reclinerSeats > 0 ? ` + ${l.reclinerSeats} recliner${l.reclinerSeats > 1 ? "s" : ""} × $${rates.lounge.reclinerPerSeat}` : ""}`,
      amount,
    });
  });

  // Mattresses
  let mattressSubtotal = 0;
  input.mattresses.forEach((m) => {
    if (m.qty <= 0) return;
    const each = round(
      rates.mattress.base[m.size] * rates.mattress.dirtinessMultiplier[m.dirtiness],
    );
    mattressSubtotal += each * m.qty;
    lines.push({
      label: `${m.size[0].toUpperCase()}${m.size.slice(1)} mattress`,
      detail: `${m.qty} × $${each} (${m.dirtiness})`,
      amount: each * m.qty,
    });
  });

  // Rugs — pick-up & clean, priced from the flyer
  let rugSubtotal = 0;
  input.rugs.forEach((r) => {
    if (r.qty <= 0) return;
    const size = RUG_SIZES.find((x) => x.id === r.size);
    const price = rates.rugPrices[r.size];
    if (!size || price === undefined) return;
    rugSubtotal += price * r.qty;
    lines.push({
      label: `${size.label} rug${r.qty > 1 ? "s" : ""}`,
      detail: `${r.qty} × $${price} · pick-up, clean & dry, back Monday`,
      amount: price * r.qty,
    });
  });
  const rugs = rugCount(input.rugs);
  const rugDiscount =
    rugs >= rates.rug.bulkCount
      ? round(rugSubtotal * (rates.rug.bulkPercentOff / 100))
      : 0;

  // Pet treatment room counts — hoisted above the stain block so the
  // pet-urine STAIN fee can fold into any pet TREATMENT tier (2 Dec 2026,
  // owner call: never double-charge the same urine). The $68 pet-urine
  // stain fee is surface spot work; any pet treatment tier already treats
  // those spots as part of the flush & neutralise.
  const petRooms = Math.min(20, Math.max(0, Math.round(input.petTreatmentRooms ?? 0)));
  const petHeavyRooms = Math.min(20, Math.max(0, Math.round(input.petTreatmentHeavyRooms ?? 0)));
  const petSatRooms = Math.min(20, Math.max(0, Math.round(input.petTreatmentSaturatedRooms ?? 0)));
  const anyPetTreatment = petRooms + petHeavyRooms + petSatRooms > 0;

  // Stain treatment — priced straight from the stain answers, on a
  // structured scale (pet accidents dearest, then food & drink, then mud &
  // traffic). Toughest ticked type at full price, each extra type at half.
  // Restoration Clean already includes stain treatment — no extra charge.
  if (
    input.carpetAreaM2 > 0 &&
    input.carpetDirtiness !== "heavy" &&
    input.stainTypes.length > 0
  ) {
    // When a pet treatment tier is on, pet urine drops out of the stain-fee
    // calc — the visible stains are treated as part of the flush.
    const effectiveTypes = anyPetTreatment
      ? input.stainTypes.filter((t) => t !== "pet-urine")
      : input.stainTypes;
    if (effectiveTypes.length > 0) {
      const amount = stainTreatmentFee({ ...input, stainTypes: effectiveTypes }, rates);
      const toughest = effectiveTypes
        .slice()
        .sort((a, b) => rates.stainCauseFee[b] - rates.stainCauseFee[a])[0];
      lines.push({
        label: `Stain treatment — ${STAIN_TYPE_LABELS[toughest]}`,
        detail:
          effectiveTypes.length > 1
            ? "Priced for the toughest stain, each extra type at half — spot-treated before the main clean"
            : "Spot-treated with dedicated stain product before the main clean",
        amount,
      });
    } else {
      // Pet urine was the only stain ticked and a pet treatment covers it —
      // show the $0 line so it's visibly INCLUDED, not silently dropped.
      lines.push({
        label: "Stain treatment — pet urine",
        detail: "Included in your pet treatment — the visible stains are treated as part of the flush & neutralise",
        amount: 0,
      });
    }
  } else if (
    input.carpetAreaM2 > 0 &&
    input.carpetDirtiness === "heavy" &&
    input.stainTypes.length > 0
  ) {
    // 23 Nov 2026 (owner confusion, seen on his screenshots): on Restoration
    // jobs the stain-cause pills never move the price, because the work is
    // already in the level. Show the $0 line so it's visibly INCLUDED, not
    // silently dropped.
    lines.push({
      label: "Stain treatment",
      detail: "Included free in the Restoration Clean — every marked spot treated by hand",
      amount: 0,
    });
  }
  // Full pet odour & urine treatment (29 Nov 2026, owner call) — per room,
  // $150 first + $50 each extra. INCLUDES the enzyme pre-spray, so picking
  // it suppresses the $39 enzyme line below (never charged twice).
  if (petRooms > 0 && input.carpetAreaM2 > 0) {
    lines.push({
      label: `Pet odour & urine treatment — ${petRooms} room${petRooms > 1 ? "s" : ""}`,
      detail:
        "Enzyme flush through the backing plus odour neutraliser — treats the source, not just the surface. Enzyme pre-spray included.",
      amount: rates.petTreatment.firstRoom + (petRooms - 1) * rates.petTreatment.extraRoom,
    });
  }
  // 1 Dec 2026 (Benji: "more pet stains add to more restorations clean") —
  // the HEAVY tier: repeat marking / several stains in a room. More enzyme,
  // extra flush passes, longer dwell — priced like the heavier work it is.
  if (petHeavyRooms > 0 && input.carpetAreaM2 > 0) {
    lines.push({
      label: `Pet odour & urine — HEAVY — ${petHeavyRooms} room${petHeavyRooms > 1 ? "s" : ""}`,
      detail:
        "Repeat marking or several stains: extra enzyme flush passes, more product and longer dwell time — the heavier restoration-grade treatment. Enzyme pre-spray included.",
      amount: rates.petTreatmentHeavy.firstRoom + (petHeavyRooms - 1) * rates.petTreatmentHeavy.extraRoom,
    });
  }
  // SATURATED tier — soaked through to the underlay. Not a standard clean:
  // assessed and priced on site as restoration work, so $0 online with the
  // line kept visible on the quote.
  if (petSatRooms > 0 && input.carpetAreaM2 > 0) {
    lines.push({
      label: `Pet urine — through to the underlay (${petSatRooms} room${petSatRooms > 1 ? "s" : ""})`,
      detail:
        "Priced on site after we assess — this is a restoration job (extraction, treatment, drying), not a standard clean.",
      amount: 0,
    });
  }
  // Carpet protection — stain shield applied after the clean (29 Nov 2026).
  const protectionRoomCount = Math.min(20, Math.max(0, Math.round(input.protectionRooms ?? 0)));
  if (protectionRoomCount > 0 && input.carpetAreaM2 > 0) {
    lines.push({
      label: `Carpet protection — ${protectionRoomCount} room${protectionRoomCount > 1 ? "s" : ""}`,
      detail: "Invisible stain shield sprayed on after the clean — spills bead up instead of soaking in",
      amount: protectionRoomCount * rates.protection.perRoom,
    });
  }
  if (input.enzymePreSpray && petRooms === 0 && petHeavyRooms === 0 && petSatRooms === 0) {
    lines.push({
      label: "Enzyme pre-spray",
      detail: "Treats pet odour & urine in the backing, not just the fibre",
      amount: rates.extras.enzymePreSpray,
    });
  }
  // Pre-vacuum is FREE with every clean — preVacuumRooms now only feeds the
  // on-site time estimate. No charge line.

  // No discount on added services (owner call 8 Nov 2026): extra services
  // tacked onto a booking are full price now. The field stays on the
  // breakdown (always 0) so stored quotes and receipts keep their shape.
  const crossSellDiscount = 0;

  // The $150 minimum covers the truck and the trip — it exists for on-site
  // work. A rug-only pickup runs with the Friday pickup run, so it
  // doesn't carry the minimum.
  const onsiteWork =
    input.carpetAreaM2 > 0 ||
    stairSteps > 0 ||
    input.lounges.some((l) => l.seats > 0) ||
    input.mattresses.some((m) => m.qty > 0);

  const cleaningSubtotal =
    lines.reduce((s, l) => s + l.amount, 0) - rugDiscount;
  const isEmpty = cleaningSubtotal === 0;

  // 2-cleans-a-year plan: 10% off the whole clean, every clean
  const maintenanceDiscount = round(
    cleaningSubtotal * rates.maintenance[input.maintenance],
  );

  // Discount code applies to the cleaning subtotal after the plan discount
  const afterMaintenance = cleaningSubtotal - maintenanceDiscount;
  const codeDiscount = round(afterMaintenance * (input.discountPercent / 100));

  // Seasonal promo — automatic, straight off the site calendar (New Year,
  // Easter, winter, spring clean). Never touches the rugs: set prices, and
  // their only discount is the 3+ bulk deal (same rule as volume below).
  const afterCode = afterMaintenance - codeDiscount;
  const rugNet = rugSubtotal - rugDiscount;
  const seasonalPromo = seasonalPromoFor(at);
  const seasonalBase = Math.max(0, afterCode - rugNet);
  const seasonalDiscount =
    seasonalPromo && seasonalBase > 0 ? round(seasonalBase * (seasonalPromo.percent / 100)) : 0;

  // $10 off every full $150 — stacks with any discount code.
  // Rugs are EXCLUDED: they're set prices, and the only rug discount is
  // 10% off for 3+ rugs (owner call 5 Nov 2026).
  const afterSeasonal = afterCode - seasonalDiscount;
  const volumeBase = Math.max(0, afterSeasonal - rugNet);
  const volumeDiscount =
    Math.floor(volumeBase / rates.volumeDiscount.every) * rates.volumeDiscount.off;

  let cleaningTotal = afterSeasonal - volumeDiscount;
  let minimumApplied = false;
  if (!isEmpty && onsiteWork && cleaningTotal < rates.minimumCharge) {
    cleaningTotal = rates.minimumCharge;
    minimumApplied = true;
  }

  // The under-BFYB check, run live on every quote: if their comparable
  // total exists and ours isn't at least the required margin under after our
  // own discounts, the difference comes off automatically. The comparison
  // covers the WHOLE carpet job — every clean level plus any matched
  // treatments (19 Nov 2026, owner call: "15% price beat on all carpet
  // cleaning and variations of carpet cleaning"). Their side carries their
  // published price for the same treatments (stain product $39,
  // anti-microbial $39), so an add-on can only be discounted down to the
  // required margin under what BFYB charge for the same thing — never
  // swallowed whole (the 7 Nov 2026 bug: 100m² + pet stains + enzyme
  // totalled $424 with or without the $39 enzyme). The required margin
  // TAPERS with job size (bfybUndercutPercent — 10% base since 17 Dec 2026,
  // owner call): 10% under up to their $500, easing 1.5 points per $100
  // over, floored at 7.5%. Mattresses and rugs stay out (BFYB publish no
  // rate for them);
  // travel stays out of both sides.
  const bfybTotal = isEmpty ? null : bfybComparableTotal(input, bfybModel);
  let undercutDiscount = 0;
  if (bfybTotal !== null && cleaningSubtotal > 0) {
    const discountRatio = cleaningTotal / cleaningSubtotal;
    const oursComparable = round(
      comparableSubtotal(input, carpetSubtotal, rates, true) * discountRatio,
    );
    const target = Math.floor(bfybTotal * (1 - bfybUndercutPercent(bfybTotal) / 100));
    if (oursComparable > target) {
      undercutDiscount = Math.min(oursComparable - target, cleaningTotal);
      // 3 Dec 2026 (owner call: "$150 minimum"): the price beat can never
      // take an on-site job below the minimum charge — the minimum is the
      // floor on every job, no exceptions. (Rug-only pickups carry no
      // minimum, unchanged.)
      if (onsiteWork) {
        undercutDiscount = Math.min(
          undercutDiscount,
          Math.max(0, cleaningTotal - rates.minimumCharge),
        );
      }
      cleaningTotal -= undercutDiscount;
    }
  }

  const travelFee = isEmpty ? 0 : round(input.travelFee);
  const total = cleaningTotal + travelFee;

  return {
    lines,
    carpetSubtotal,
    cleaningSubtotal,
    rugCount: rugs,
    rugDiscount,
    maintenanceDiscount,
    codeDiscount,
    seasonalDiscount,
    seasonalPromo: seasonalDiscount > 0 ? seasonalPromo : null,
    crossSellDiscount,
    volumeDiscount,
    undercutDiscount,
    bfybTotal,
    minimumApplied,
    onsiteWork,
    cleaningTotal,
    travelFee,
    total,
    isEmpty,
  };
}

export const money = (n: number) =>
  `$${n.toLocaleString("en-AU", { maximumFractionDigits: 0 })}`;

/**
 * First name for greetings — "Mr Rob Smith" → "Rob", "ROB" → "Rob".
 * Shared by the /thanks page stash and every customer email (confirmation,
 * reminder, invoice, receipt, job-complete, nudge) so a customer who types
 * their title or SHOUTS in caps is still greeted by their actual first name.
 * Returns "there" when nothing usable is left ("Hi there," reads fine).
 */
// AU phone check — shared by the wizard and the server (18 Nov 2026, owner:
// "make correct phone number mandatory" after a booking arrived with a word
// in the phone field). Accepts mobiles + landlines: 04xx xxx xxx,
// 0x xxxx xxxx, +61… — spaces, dashes and brackets are fine.
export function phoneOk(raw: string): boolean {
  const n = raw.replace(/[\s()-]/g, "");
  return /^(\+61|61|0)\d{9}$/.test(n);
}

export function firstNameOf(fullName: string): string {
  const TITLES = new Set([
    "mr", "mrs", "ms", "miss", "mx", "dr", "prof", "rev", "fr", "sir",
    "madam", "master", "mt", "st",
  ]);
  const trimmed = fullName.trim();
  // Business / agency names have no first name — greet with "there" rather
  // than chopping the first word (30 Nov 2026, after the First National
  // Real Estate invoice went out headed "Hi First,"). Keywords cover the
  // usual agencies and local businesses; "&", "/", "—" and "–" are dead
  // giveaways too ("Smith & Jones", "Ray White — Armidale").
  if (
    /[&/—–]/.test(trimmed) ||
    /\b(real estate|realty|pty|ltd|limited|national|properties|property|group|council|motel|hotel|inn|kitchens|library|club|strata|agency|holdings|developments?|constructions?|builders|church|school|college|centre|center|services|solutions|homes|apartments|estates?|company|invest\w*|bank|association|inc|corp|partners|brokers)\b/i.test(trimmed)
  ) {
    return "there";
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  let first = parts[0] ?? "";
  if (parts.length > 1 && TITLES.has(first.toLowerCase().replace(/\./g, ""))) {
    first = parts[1];
  }
  if (!first) return "there";
  // ALL-CAPS or all-lowercase entries get title-cased ("ROB" → "Rob",
  // "rob" → "Rob"); mixed case ("McLeod", "de Silva") is left alone.
  if (first === first.toUpperCase() || first === first.toLowerCase()) {
    first = first[0].toUpperCase() + first.slice(1).toLowerCase();
  }
  return first;
}

// ---------------------------------------------------------------------------
// Booking wizard — everything below describes the job beyond the price.
// ---------------------------------------------------------------------------

export type CleanPurpose = "moving-out" | "living" | "selling";
export type PropertyType = "single" | "double";
export type PetsAnswer = "none" | "outside" | "inside";
export type SmellAnswer = "no" | "up-close" | "noticeable";
export type StainsAnswer = "none" | "under-5" | "over-5" | "ten-plus";
export type StainType = "pet-urine" | "food-drink" | "mud-traffic" | "not-sure";
export type VacuumAnswer = "week" | "month" | "longer";
export type AccessMethod = "be-there" | "agent" | "lockbox" | "someone-else" | "leave-out";
export type ParkingAccess = "close" | "stairs-or-far";
// Payment choices (9 Nov 2026, Ben): card now, PayID to the Hnry account, or
// bank transfer to the Hnry account. "invoice" and "cash" are LEGACY — kept
// in the union so bookings made before the change still render everywhere.
export type PaymentChoice = "pay-now" | "payid" | "bank-transfer" | "invoice" | "cash";
export type ConfirmBy = "either" | "phone" | "email";

export const PURPOSE_LABELS: Record<CleanPurpose, string> = {
  "moving-out": "End of lease",
  living: "Freshening up",
  selling: "Selling or re-letting",
};

export const ACCESS_LABELS: Record<AccessMethod, string> = {
  "be-there": "I'll be there to let you in",
  agent: "The agent has the key",
  lockbox: "Key in a lockbox or a safe spot",
  "someone-else": "Someone else will be there",
  "leave-out": "Left out for collection",
};

/** Rug-pickup wording — "be there" reads differently when there's no house to enter. */
export const RUG_PICKUP_LABELS: Record<string, string> = {
  "be-there": "Someone will be home, 3–5 PM",
  "leave-out": "Rugs left out for collection",
};

export const PAYMENT_LABELS: Record<PaymentChoice, string> = {
  "pay-now": "Pay now — card, online",
  payid: "PayID — instant transfer",
  "bank-transfer": "Bank transfer — Hnry account",
  // Legacy options (bookings made before 9 Nov 2026):
  invoice: "Invoice me after the job",
  cash: "Cash or PayID on the day",
};

export const STAIN_TYPE_LABELS: Record<StainType, string> = {
  "pet-urine": "pet accidents",
  "food-drink": "food & drink spills",
  "mud-traffic": "mud & heavy traffic",
  "not-sure": "stains — cause confirmed on arrival",
};

// ---------------------------------------------------------------------------
// "What's being done" — one human sentence shared by the run sheet, the jobs
// list, confirmation emails and receipts, plus the colour-dot kinds.
// ---------------------------------------------------------------------------
const ROOM_LABELS: Record<string, [string, string]> = {
  bed: ["bedroom", "bedrooms"],
  bedLarge: ["large bedroom", "large bedrooms"],
  wir: ["walk-in robe", "walk-in robes"],
  wirLarge: ["large walk-in robe", "large walk-in robes"],
  living: ["living room", "living rooms"],
  livingLg: ["large living room", "large living rooms"],
  dining: ["dining room", "dining rooms"],
  hall: ["hallway", "hallways"],
  hall2: ["double hallway", "double hallways"],
  hall3: ["triple hallway", "triple hallways"],
  hall4: ["long hallway", "long hallways"],
  stairs: ["carpeted step", "carpeted steps"], // count is STEPS since 1 Dec 2026
};

const CLEAN_LABEL: Record<string, string> = {
  light: "Standard Clean",
  medium: "Deep Clean",
  heavy: "Restoration Clean",
};

/** The job broken into readable lines — main work items separate from extras. */
export interface ServiceParts {
  main: string[];
  extras: string[];
}

export function serviceParts(input: QuoteInput | null, rugPickup = false): ServiceParts {
  if (!input) return { main: ["Cleaning"], extras: [] };
  const main: string[] = [];
  const counts = input.roomCounts ?? {};
  const rooms = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([key, n]) => {
      const [one, many] = ROOM_LABELS[key] ?? ["room", "rooms"];
      return n === 1 ? `1 ${one}` : `${n} ${many}`;
    });
  if (input.carpetAreaM2 > 0 || rooms.length > 0) {
    const what =
      rooms.length > 0
        ? rooms.join(", ").replace(/, ([^,]*)$/, " and $1")
        : `carpet (~${input.carpetAreaM2} m²)`;
    main.push(`Carpet — ${what} (${CLEAN_LABEL[input.carpetDirtiness]})`);
  }
  for (const l of input.lounges) {
    if (l.seats > 0)
      main.push(
        `Lounge — ${l.seats}-seat${l.reclinerSeats > 0 ? ` incl. ${l.reclinerSeats} recliner${l.reclinerSeats > 1 ? "s" : ""}` : ""} (${CLEAN_LABEL[l.dirtiness]})`,
      );
  }
  for (const m of input.mattresses) {
    if (m.qty > 0)
      main.push(`${m.qty}× ${m.size} mattress${m.qty > 1 ? "es" : ""} (${CLEAN_LABEL[m.dirtiness]})`);
  }
  const rugs = input.rugs.reduce((s, r) => s + r.qty, 0);
  if (rugs > 0) {
    const bySize = input.rugs
      .filter((r) => r.qty > 0)
      .map((r) => `${r.qty}× ${(RUG_SIZES.find((x) => x.id === r.size)?.label ?? r.size).toLowerCase()}`)
      .join(", ");
    main.push(`${rugs} rug${rugs > 1 ? "s" : ""} (${bySize})${rugPickup ? " — pick-up & return" : ""}`);
  }
  const extras: string[] = [];
  if (input.stainTypes.length)
    extras.push(input.stainTypes.map((t) => STAIN_TYPE_LABELS[t]).join(", "));
  if (input.stainPackage) extras.push("stain package");
  if (input.enzymePreSpray) extras.push("enzyme pre-spray");
  if (input.dirtGum) extras.push("dirt & gum treatment");
  if (input.preVacuumRooms > 0)
    extras.push(`pre-vacuum ${input.preVacuumRooms} room${input.preVacuumRooms > 1 ? "s" : ""}`);
  if (input.dryingFans > 0)
    extras.push(`${input.dryingFans} drying fan${input.dryingFans > 1 ? "s" : ""}`);
  return { main, extras };
}

/** Human list of what's being done — "2 bedrooms (Restoration Clean); 5-seat lounge; Extras — pet accidents, enzyme pre-spray". */
export function serviceSummary(input: QuoteInput | null, rugPickup: boolean): string {
  if (!input) return "Cleaning";
  const { main, extras } = serviceParts(input, rugPickup);
  const parts = [...main];
  if (extras.length) parts.push(`Extras — ${extras.join(", ")}`);
  return parts.length ? parts.join("; ") : "Cleaning";
}

/** Colour-dot categories for the admin job list / run sheet. */
export type ServiceKind = "rug" | "carpet" | "lounge";

export function serviceKinds(input: QuoteInput | null): ServiceKind[] {
  if (!input) return [];
  const kinds: ServiceKind[] = [];
  const counts = input.roomCounts ?? {};
  if (input.rugs.reduce((s, r) => s + r.qty, 0) > 0) kinds.push("rug");
  if (input.carpetAreaM2 > 0 || Object.values(counts).some((n) => n > 0)) kinds.push("carpet");
  if (input.lounges.some((l) => l.seats > 0)) kinds.push("lounge");
  return kinds;
}

export const CONFIRM_LABELS: Record<ConfirmBy, string> = {
  either: "Either",
  phone: "Phone",
  email: "Email",
};

/** Answers to the four carpet-condition questions. */
export interface ConditionAnswers {
  pets: PetsAnswer | null;
  smell: SmellAnswer | null;
  stains: StainsAnswer | null;
  stainTypes: StainType[];
  vacuumed: VacuumAnswer | null;
}

export const emptyCondition: ConditionAnswers = {
  pets: null,
  smell: null,
  stains: null,
  stainTypes: [],
  vacuumed: null,
};

/**
 * One glanceable line for the admin Jobs list + run sheet (17 Nov 2026, Ben —
 * "tells me key details like amount of stains, restoration clean or what
 * types of clean"): "5+ stains (pet accidents) · indoor pets · noticeable
 * smell · last vacuumed over a month ago". Only the answered parts show.
 */
export function conditionLine(c: ConditionAnswers | null | undefined): string | null {
  if (!c) return null;
  const parts: string[] = [];
  const STAINS: Record<StainsAnswer, string> = {
    none: "no stains",
    "under-5": "a few stains",
    "over-5": "5+ stains",
    "ten-plus": "10+ stains",
  };
  if (c.stains) {
    let s = STAINS[c.stains];
    if (c.stains !== "none" && c.stainTypes.length > 0)
      s += ` (${c.stainTypes.map((t) => STAIN_TYPE_LABELS[t]).join(", ")})`;
    parts.push(s);
  }
  if (c.pets === "inside") parts.push("indoor pets");
  else if (c.pets === "outside") parts.push("outdoor pets");
  else if (c.pets === "none") parts.push("no pets");
  if (c.smell === "noticeable") parts.push("noticeable smell");
  else if (c.smell === "up-close") parts.push("slight smell up close");
  if (c.vacuumed === "week") parts.push("vacuumed this week");
  else if (c.vacuumed === "month") parts.push("vacuumed this month");
  else if (c.vacuumed === "longer") parts.push("not vacuumed in over a month");
  return parts.length ? parts.join(" · ") : null;
}

export function conditionComplete(c: ConditionAnswers): boolean {
  return Boolean(
    c.pets &&
      c.smell &&
      c.stains &&
      c.vacuumed &&
      (c.stains === "none" || c.stainTypes.length > 0),
  );
}

/**
 * Scores the condition answers into a recommended soiling level.
 * Individually small things (a slight whiff, a handful of stains) nudge to
 * medium; pets inside, noticeable odour, pet urine or ten-plus stains stack
 * up quickly to heavy.
 *
 * 23 Nov 2026 (owner calls, final): keep the trigger-happy ladder exactly as
 * BFYB's style — heavy at 5 points — and win on PRICE, not cheaper levels
 * (CBR comes out for any stain anyway, so Deep-priced stain jobs cost
 * Restoration time). An 8-point retier and a 6-point nudge were both
 * trialled and rejected the same day ("keep it the same as bfyb").
 */
export function recommendDirtiness(c: ConditionAnswers): Dirtiness | null {
  if (!conditionComplete(c)) return null;
  let score = 0;
  if (c.pets === "inside") score += 2;
  if (c.smell === "up-close") score += 1;
  if (c.smell === "noticeable") score += 2;
  if (c.stains === "under-5") score += 1;
  if (c.stains === "over-5") score += 2;
  if (c.stains === "ten-plus") score += 3;
  if (c.stainTypes.includes("pet-urine")) score += 2;
  // 23 Nov 2026 (owner call): the vacuum question no longer moves the price —
  // stains drive the level, vacuuming is info-only (free pre-vac + time est).
  if (score <= 1) return "light";
  if (score <= 4) return "medium";
  return "heavy";
}

/** Why we recommended that level — short, human, shown under the cards. */
export function recommendationReasons(c: ConditionAnswers): string[] {
  const r: string[] = [];
  if (c.pets === "inside") r.push("an indoor pet");
  if (c.smell === "up-close") r.push("a slight odour up close");
  if (c.smell === "noticeable") r.push("an odour you notice walking in");
  if (c.stains === "under-5") r.push("a few stains to treat");
  if (c.stains === "over-5") r.push("more than five stains");
  if (c.stains === "ten-plus") r.push("ten or more stains");
  if (c.stainTypes.includes("pet-urine")) r.push("pet urine in the carpet");
  return r;
}

/**
 * Extras recommendations, mirroring the competitor's logic:
 * pre-vacuum for pet hair and dry grit, enzyme pre-spray for odour and urine.
 * Returns a short "why" for the badge, or null when not recommended.
 */
export function recommendPreVacuum(c: ConditionAnswers): string | null {
  if (c.pets === "inside")
    return "pet hair works down into the pile where a household vacuum can't reach";
  if (c.vacuumed === "longer")
    return "dry grit has to come out before any water goes down";
  if (c.stainTypes.includes("mud-traffic"))
    return "traffic marks are mostly dry grit — vacuuming first stops it turning to mud";
  if (c.vacuumed === "month") return "a month of traffic puts real grit down in the pile";
  if (c.pets === "outside")
    return "outdoor pets still carry hair and dander inside on the way through";
  return null;
}

export function recommendEnzyme(c: ConditionAnswers): string | null {
  if (c.stainTypes.includes("pet-urine"))
    return "urine soaks through to the backing — this treats what's underneath";
  if (c.smell === "noticeable")
    return "a smell you notice from the door is bacteria in the backing, not the fibre";
  if (c.smell === "up-close")
    return "an early smell is far cheaper to treat now than once it sets in";
  if (c.pets === "inside")
    return "pet odour lives in what hair and skin leave behind — steam alone shifts it for a week";
  return null;
}

export interface AccessDetails {
  method: AccessMethod | null;
  agency: string;
  spot: string;
  code: string;
  name: string;
  mobile: string;
  parking: ParkingAccess | null;
}

export const emptyAccess: AccessDetails = {
  method: null,
  agency: "",
  spot: "",
  code: "",
  name: "",
  mobile: "",
  parking: null,
};

/** Everything the wizard collects beyond the priced quote. */
export interface BookingDetails {
  purpose: CleanPurpose | null;
  propertyType: PropertyType | null;
  condition: ConditionAnswers;
  recommended: Dirtiness | null;
  access: AccessDetails;
  payment: PaymentChoice | null;
  preferredDate: string | null; // yyyy-mm-dd, null = "call me to arrange"
  preferredSlot: number | null; // index into TIME_SLOTS; null for rug pickups
  /** Display-only nudge: minutes past the slot start the job actually begins
   *  (owner-squeezed bookings, e.g. 30 = on the half hour). The calendar
   *  still blocks the whole hourly slot — this only moves the run-sheet and
   *  job-window times. */
  startOffsetMinutes?: number | null;
  confirmBy: ConfirmBy;
  notes: string;
  town: string; // suburb/town from the address — drives travel-time spacing
  jobMinutes: number; // estimated minutes on site (server recomputes)
  rugPickup: boolean; // rug-only booking: Thu/Fri 3–5pm pickup, back Monday
  /** 2-cleans-a-year plan — the second visit, picked on the calendar and
   *  booked into the schedule at the same time as the first. */
  secondVisit: { date: string; slot: number } | null;
  /** Agency jobs (owner call 12 Nov 2026): who the invoice/receipt is MADE
   *  OUT TO when it's not the booking contact — e.g. the tenant or owner,
   *  while the email still goes to the real estate. Set from the Jobs board,
   *  never asked in the wizard. Null/blank = the booking name. */
  invoiceTo?: string | null;
  /** Agency work-order number (e.g. PropertyTree "8017a-4358") — prints on
   *  the invoice/receipt so the agency accounts team can match the payment.
   *  Set from the Jobs board, never asked in the wizard. */
  workOrderNumber?: string | null;
  /** File name of the uploaded work-order document. The document itself is
   *  a data URL under the workorder_doc:<leadId> settings key — keeping it
   *  out of booking_json so the admin list payload stays light. */
  workOrderDoc?: string | null;
}

// Day/time picker — hourly windows 8:00 AM–5:00 PM, Monday to Friday, from
// two days out. Owner call 4 Nov 2026: weekdays start at 8 (no more 7am
// starts), and Saturdays stopped being offered from 14 Nov 2026 — weekends
// are for the rug run and rest (see bookableDates in contracts/calendar.ts).
export const TIME_SLOTS = [
  "8:00 – 9:00 AM",
  "9:00 – 10:00 AM",
  "10:00 – 11:00 AM",
  "11:00 AM – 12:00 PM",
  "12:00 – 1:00 PM",
  "1:00 – 2:00 PM",
  "2:00 – 3:00 PM",
  "3:00 – 4:00 PM",
  "4:00 – 5:00 PM",
  // Slots 9–10 (5–6 PM, 6–7 PM) added 17 Dec 2026 — extended-hours evenings.
  // Blocked everywhere by default via availability_blocks; only opened on
  // specific days the operator extends (first: Fri 18 Dec 2026, work till 7pm).
  "5:00 – 6:00 PM",
  "6:00 – 7:00 PM",
] as const;

export const SLOT_MINUTES = 60;
export const BOOKING_DAYS_AHEAD = 365; // a full year forward in the calendar
export const BOOKING_NOTICE_DAYS = 0; // rugs only — today's Friday pickup stays bookable until the cutoff below (owner calls 11 Nov 2026, was 2 then 0)
/** Same-day rug pickup cutoff: today's Friday 3–5pm window stays bookable
 *  until 2:00 PM Sydney time (owner call 11 Nov 2026: "rugs cut off at 2pm
 *  Fridays"). Cleans have their own rule — no same-day at all, tomorrow is
 *  the earliest bookable day (slotAllowedNow in calendar.ts). */
export const RUG_PICKUP_CUTOFF_MINUTES = 14 * 60; // 2:00 PM

/** Minutes after midnight each slot starts at (8:00 AM through 6:00 PM). */
export const SLOT_START_MINUTES = [480, 540, 600, 660, 720, 780, 840, 900, 960, 1020, 1080] as const;

/** "7:00 AM" style label for a minutes-after-midnight time. */
export function clockLabel(mins: number): string {
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const h12 = ((h24 + 11) % 12) + 1;
  const ampm = h24 < 12 ? "AM" : "PM";
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

/** "Wednesday 21 October 2026" from a yyyy-mm-dd day. */
export function longDateLabel(iso: string): string {
  const [y, mo, d] = iso.split("-").map(Number);
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return `${weekdays[wd]} ${d} ${months[mo - 1]} ${y}`;
}

// ---------------------------------------------------------------------------
// Job duration + travel — how long a job ties up the day, and how far it is.
// Used to space bookings so there's always enough time before the next one.
//
// Times anchored on the operator's rule (4 Nov 2026): an average house takes
// 2 hours on site. The reference house is a standard-clean 3-bed + living +
// hall — the raw per-room model puts it at ~93 minutes, so every estimate is
// scaled to land that reference at exactly 120, and bigger or dirtier jobs
// stretch proportionally beyond it (a deep-clean 3-bed comes out ~2½ hours).
// Generous times = the day never over-books. Still consistent with published
// production rates: portable/box-unit hot water extraction runs 600–1,200
// sq ft/hour (CMM/ISSA), and heavy soil slowing production ~2× matches ISSA's
// 400 sq ft/hr heavy-soil floor.
// ---------------------------------------------------------------------------

export const TIME_MODEL = {
  // What a 3-bed + living + hall standard clean actually blocks, including
  // the free pre-vacuum. Operator-measured 9 Nov 2026: clean 3-bed ≈ 2h on
  // site, dirty ≈ 2½h, restoration ≈ 3h (anchor was 195 min from 8 Nov —
  // overshot his real times and was burning 4 slots on 2-hour jobs).
  // Trimmed 5% (120→114) on 10 Nov 2026 at the operator's request — the
  // 15-min rounding absorbs it on small jobs; 4-bed+ jobs drop 15–30 min.
  // Trimmed a further 15% (114→97) on 17 Dec 2026 at the operator's request —
  // "tighten by 15% and we can test that out". Actuals were running ~30–36%
  // of estimates (Ellen 225→80, Dimity 135→40); this is the cautious first
  // step, not the full 25% proposed. Watch bookings for cramming.
  averageHouseMinutes: 97,
  arriveSetupMinutes: 20, // machine out, hoses run, pre-spray bottles filled
  packUpMinutes: 15, // pack down and load up
  // Per-room minutes for a Standard clean, split into pre-spray + clean pass.
  // Deep/Restoration multiply the clean pass only (pre-spray time is constant).
  roomMinutes: {
    bed: { pre: 4, clean: 8 }, // up to 4×4 m
    bedLarge: { pre: 6, clean: 11 }, // up to 5×5 m
    wir: { pre: 2, clean: 4 },
    wirLarge: { pre: 3, clean: 6 },
    living: { pre: 6, clean: 11 },
    livingLg: { pre: 6, clean: 16 }, // up to 6×6 m
    dining: { pre: 4, clean: 8 },
    hall: { pre: 2, clean: 3 },
    hall2: { pre: 2, clean: 5 },
    hall3: { pre: 3, clean: 6 },
    hall4: { pre: 3, clean: 6 },
    stairs: { pre: 0.2, clean: 0.45 }, // per STEP since 1 Dec 2026 (per-step pricing) — a 14-step flight ≈ the old 9 min
  } as Record<string, { pre: number; clean: number }>,
  conditionCleanFactor: { light: 1, medium: 1.4, heavy: 1.9 } as Record<Dirtiness, number>,
  // Stain work per stained room: counter-rotating brush then steam treat.
  stainRoomMinutes: 10,
  // How many rooms we assume need stain work from the customer's answer.
  stainedRoomsByBand: { "under-5": 2, "over-5": 4, "ten-plus": 6 } as Record<string, number>,
  // Fallback when the customer types an exact m² instead of counting rooms —
  // bundles pre-spray + clean into one rate per m².
  perM2: { light: 0.65, medium: 0.95, heavy: 1.3 } as Record<Dirtiness, number>,
  loungePerSeat: { light: 12, medium: 15, heavy: 19 } as Record<Dirtiness, number>,
  reclinerSeatExtra: 6, // mechanisms + extra panels per recliner seat
  mattressEach: 15,
  preVacuumPerRoom: 4, // commercial pre-vacuum pass (free with every clean)
  perSpecialExtra: 12, // stain pack / enzyme / dirt-gum setup each
  dryingFanSetup: 10, // place fans, quick walkthrough
  rugLoad: 10, // rugs coming along with an on-site job
  rugPickupStop: 30, // rug-only pickup stop
} as const;

/** Estimated minutes on site for a quote (rounded up to 15, capped at one
 *  full working day — every job is done in a single day, never split). */
export function estimateJobMinutes(q: QuoteInput): number {
  let m = 0;
  const roomCounts = q.roomCounts ?? {};
  const totalRooms = Object.values(roomCounts).reduce((s, n) => s + n, 0);
  // Counted rooms mean carpet work even if the area wasn't sent through.
  const hasCarpet = q.carpetAreaM2 > 0 || totalRooms > 0;
  const onsite =
    hasCarpet ||
    q.lounges.some((l) => l.seats > 0) ||
    q.mattresses.some((x) => x.qty > 0);
  if (onsite) {
    m += TIME_MODEL.arriveSetupMinutes + TIME_MODEL.packUpMinutes;
    const factor = TIME_MODEL.conditionCleanFactor[q.carpetDirtiness];
    if (hasCarpet) {
      if (totalRooms > 0) {
        // Counted rooms — the operator's per-room times, clean pass scaled
        // by condition.
        for (const [key, n] of Object.entries(roomCounts)) {
          const t = TIME_MODEL.roomMinutes[key] ?? TIME_MODEL.roomMinutes.bed;
          m += n * (t.pre + t.clean * factor);
        }
      } else {
        m += q.carpetAreaM2 * TIME_MODEL.perM2[q.carpetDirtiness];
      }
      // Stain rooms take brush + steam time on top, whatever the clean level.
      const stained = TIME_MODEL.stainedRoomsByBand[q.stainsBand ?? "none"] ?? 0;
      if (stained > 0) {
        const rooms = totalRooms > 0 ? totalRooms : Math.max(1, Math.round(q.carpetAreaM2 / 16));
        m += Math.min(stained, rooms) * TIME_MODEL.stainRoomMinutes;
      }
    }
    m += q.lounges.reduce(
      (s, l) =>
        s +
        l.seats * TIME_MODEL.loungePerSeat[l.dirtiness] +
        l.reclinerSeats * (TIME_MODEL.loungePerSeat[l.dirtiness] + TIME_MODEL.reclinerSeatExtra),
      0,
    );
    m += q.mattresses.reduce((s, x) => s + x.qty * TIME_MODEL.mattressEach, 0);
    m += q.preVacuumRooms * TIME_MODEL.preVacuumPerRoom;
    if (q.stainPackage) m += TIME_MODEL.perSpecialExtra;
    if (q.enzymePreSpray) m += TIME_MODEL.perSpecialExtra;
    if (q.dirtGum) m += TIME_MODEL.perSpecialExtra;
    if (q.dryingFans > 0) m += TIME_MODEL.dryingFanSetup;
  }
  const rugs = rugCount(q.rugs);
  if (rugs > 0) m += onsite ? TIME_MODEL.rugLoad : TIME_MODEL.rugPickupStop;
  // Owner calibration: anchor the day on the average house. The reference
  // house (3 bed + living + hall, standard clean, incl. the free pre-vacuum
  // pass real bookings always carry) is derived from the room times above,
  // then every estimate scales so that reference lands exactly on the anchor
  // (minimum 30 min stays). Anchor set to the operator's measured 2 hours
  // for a clean 3-bed on 9 Nov 2026.
  const t = TIME_MODEL;
  const referenceHouseRaw =
    t.arriveSetupMinutes +
    t.packUpMinutes +
    3 * (t.roomMinutes.bed.pre + t.roomMinutes.bed.clean) +
    (t.roomMinutes.living.pre + t.roomMinutes.living.clean) +
    (t.roomMinutes.hall.pre + t.roomMinutes.hall.clean) +
    5 * t.preVacuumPerRoom;
  const scaled = m * (t.averageHouseMinutes / referenceHouseRaw);
  // The -0.5 kills float dust so an exact anchor hit (e.g. 120.000…01)
  // doesn't round up a whole extra quarter-hour.
  const rounded = Math.max(30, Math.ceil((scaled - 0.5) / 15) * 15);
  // Never longer than one working day — jobs are done in a single day, so a
  // monster quote simply takes the whole day instead of spilling into the next.
  return Math.min(rounded, SLOT_MINUTES * TIME_SLOTS.length);
}

/** How many consecutive hourly slots a job of this length occupies. */
export function slotsNeededFor(jobMinutes: number): number {
  return Math.max(1, Math.ceil(jobMinutes / SLOT_MINUTES));
}

// Base of operations — every day starts and ends here. Drive times below are
// from Armidale; the base sits inside town so town figures apply as-is.
export const HOME_BASE = {
  address: "35 Campion Parade, Armidale NSW 2350",
  town: "Armidale",
} as const;

// One-way drive minutes from Armidale (home base) by town — road time, not
// straight-line.
const TOWN_DRIVE_MINUTES: Record<string, number> = {
  armidale: 0,
  uralla: 25,
  "black mountain": 25,
  hillgrove: 30,
  guyra: 35,
  walcha: 75,
};

/** One-way drive minutes to a town; falls back to road km when unknown. */
export function driveMinutesFor(
  town: string | null | undefined,
  km?: number | null,
): number {
  const key = (town ?? "")
    .toLowerCase()
    .replace(/\b(nsw|2350|2354|2358|2359|2365)\b/g, "")
    .replace(/[^a-z ]/g, "")
    .trim()
    .replace(/\s+/g, " ");
  if (key in TOWN_DRIVE_MINUTES) return TOWN_DRIVE_MINUTES[key];
  for (const [name, mins] of Object.entries(TOWN_DRIVE_MINUTES)) {
    if (key.includes(name)) return mins;
  }
  if (km && km > 0) return Math.round(km * 0.8); // rural roads ~75 km/h
  return 0;
}

/** Drive minutes between two towns — routed via Armidale, the realistic run. */
export function driveBetween(
  townA: string,
  townB: string,
  kmA?: number | null,
  kmB?: number | null,
): number {
  const norm = (t: string) =>
    t.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  if (norm(townA) === norm(townB)) return 0;
  return driveMinutesFor(townA, kmA) + driveMinutesFor(townB, kmB);
}

/** Minimum breathing room between any two jobs on a day, even same-town
 *  (cross-town drive, a job running over, packing the van properly). Owner
 *  call 29 Nov 2026: 10 minutes ("squeeze the jobs together… just 10
 *  minutes", was 20). The calendar works in whole hourly slots, so any
 *  value 1–60 lands as one spare slot between bookings. */
export const BETWEEN_JOBS_MINUTES = 10;

/** Towns this far out are morning-only — the afternoon stays free for the
 *  drive back and any second job in town. (Walcha, and anything further.) */
export const FAR_DRIVE_MINUTES = 60;
export function isMorningOnlyTown(driveMinutes: number): boolean {
  return driveMinutes >= FAR_DRIVE_MINUTES;
}

/** Slots a far-town job may start in — the morning windows only. */
export function morningOnlySlotAllowed(slotIndex: number): boolean {
  return slotIndex <= 3; // 8:00, 9:00, 10:00, 11:00 starts
}

// ---------------------------------------------------------------------------
// The 2-cleans-a-year plan — both visits are picked on the calendar up front
// and booked straight into the schedule.
// ---------------------------------------------------------------------------

export const PLAN_LABELS: Record<MaintenancePlan, string> = {
  none: "Just this clean",
  two: "2 cleans a year — 10% off",
};

// Fallback road distances (km, one way from Armidale) when the live
// geocoding/routing services can't be reached.
export const FALLBACK_TOWNS: { name: string; km: number }[] = [
  { name: "Armidale", km: 0 },
  { name: "Uralla", km: 23 },
  { name: "Guyra", km: 38 },
  { name: "Walcha", km: 96 },
  { name: "Glen Innes", km: 100 },
  { name: "Dorrigo", km: 128 },
  { name: "Inverell", km: 140 },
  { name: "Tamworth", km: 110 },
];
