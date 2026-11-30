// On-site flood job protocol (29 Nov 2026, Benji: "we need a protocol and
// steps — things before we start to tick off, things after we're done… a
// page to tick off in person at the job that unlocks the flood page
// further, safety things etc"). IICRC S500-aligned. Three progressive
// stages — ticking a stage out unlocks the next, and dirtier water
// categories unlock extra safety items. Shared client + server so the
// checklist only ever validates against known item keys.

export type FloodWaterCategory = 1 | 2 | 3;

export interface FloodProtocolItem {
  key: string;
  label: string;
  /** Shown only once the water category is at least this dirty. */
  minCategory?: 2 | 3;
}

export interface FloodProtocolStage {
  key: "arrival" | "setup" | "closeout";
  title: string;
  blurb: string;
  items: FloodProtocolItem[];
}

export const WATER_CATEGORIES: { value: FloodWaterCategory; label: string; hint: string }[] = [
  { value: 1, label: "CAT 1 — clean water", hint: "Burst pipe, hot water system, sink overflow" },
  { value: 2, label: "CAT 2 — grey water", hint: "Washing machine, dishwasher, aquarium" },
  { value: 3, label: "CAT 3 — black water", hint: "Sewage, stormwater, river flooding" },
];

export const FLOOD_PROTOCOL_STAGES: FloodProtocolStage[] = [
  {
    key: "arrival",
    title: "On arrival — safety first",
    blurb: "Before a single thing is touched. Power and people first, photos before anything moves.",
    items: [
      { key: "power", label: "Power isolated at the mains — or confirmed no water near outlets or appliances" },
      { key: "source", label: "Water source stopped (tap, flexi hose, mains) — or the owner/agent's been told" },
      { key: "occupants", label: "Occupants safe — kids, pets and renters kept out of the wet areas" },
      { key: "sleeping", label: "Sleeping arrangements sorted — nobody sleeps in a wet room; if bedrooms are hit, occupants have somewhere dry to sleep" },
      { key: "photos", label: "Photos of every affected room taken BEFORE anything's moved" },
      { key: "claimref", label: "Insurer claim reference written down (insured jobs)" },
      { key: "gloves", label: "Gloves and boots on — grey/black water", minCategory: 2 },
      { key: "mask", label: "Mask on — don't breathe grey/black water vapour", minCategory: 2 },
      { key: "nosleep", label: "Kids, elderly and asthmatics stay OUT of the affected rooms until it's sanitised and dry", minCategory: 2 },
      { key: "keepout", label: "No occupant or pet access to the area until it's disinfected", minCategory: 3 },
      { key: "contain", label: "Area contained — doors shut / plastic up so it can't spread", minCategory: 3 },
      { key: "bagged", label: "Contaminated porous stuff (underlay, plasterboard) bagged for the tip — nothing kept", minCategory: 3 },
    ],
  },
  {
    key: "setup",
    title: "Extraction & drying — as the work's done",
    blurb: "Tick each one only AFTER it's done — water out first, then treatment, gear placed last.",
    items: [
      { key: "extracted", label: "Standing water sucked up from every affected area" },
      { key: "underlay", label: "Underlay checked — pulled where it's saturated or contaminated" },
      { key: "antimicro", label: "Anti-microbial down while everything's still wet" },
      { key: "furniture", label: "Furniture off the wet carpet — beds, drawers and wardrobes up on blocks/tabs or into a dry room" },
      { key: "contents", label: "Contents damage photographed & logged in the report — bed legs, furniture, anything the water touched" },
      { key: "fans", label: "Fans aimed at the wettest spots — dehumidifier placed, drain set" },
      { key: "cordsafe", label: "Cords and hoses taped down or routed safe — kids and pets can't trip or get at the gear" },
      { key: "windows", label: "Windows and doors shut so the gear can do its job" },
      { key: "readings", label: "First moisture readings logged per affected room (log visit 1 below)" },
      { key: "gearcount", label: "Gear count noted — how many fans/dehumidifiers are staying on site" },
      { key: "plan", label: "Customer/agent told the plan — gear stays ON 24/7, expect noise, wet rooms stay off-limits, re-check day booked" },
    ],
  },
  {
    key: "closeout",
    title: "Pack-up — before it's done",
    blurb: "Dry, verified, gear back, everyone knows what happened.",
    items: [
      { key: "drystandard", label: "Final readings at dry standard — 16% or under in every affected area" },
      { key: "gearback", label: "All fans and dehumidifiers collected and counted back" },
      { key: "finalphotos", label: "Final photos of every area — dry and put back together" },
      { key: "waste", label: "Rubbish and pulled underlay off site" },
      { key: "clean", label: "Recovery clean done — or booked and written down" },
      { key: "accom", label: "Occupants can't stay? — flagged to the agent/insurer for temporary accommodation, noted in the report" },
      { key: "handover", label: "Customer/agent walked through — what we did, what to watch for" },
      { key: "report", label: "Report saved and emailed (insured jobs)" },
      { key: "invoice", label: "Invoice sent" },
    ],
  },
];

export interface FloodProtocolState {
  waterCategory: FloodWaterCategory | null;
  /** itemKey → ISO timestamp of when it was ticked on site. */
  ticks: Record<string, string>;
}

export const EMPTY_PROTOCOL: FloodProtocolState = { waterCategory: null, ticks: {} };

/** The items actually in play for this job — CAT 2/3 safety items only
 *  appear once the water's been classed that dirty. */
export function protocolItemsFor(stage: FloodProtocolStage, category: FloodWaterCategory | null): FloodProtocolItem[] {
  const cat = category ?? 1;
  return stage.items.filter((i) => !i.minCategory || cat >= i.minCategory);
}

export function stageComplete(stage: FloodProtocolStage, category: FloodWaterCategory | null, ticks: Record<string, string>): boolean {
  return protocolItemsFor(stage, category).every((i) => Boolean(ticks[i.key]));
}

/** Total unticked items across every stage — used to gate job completion. */
export function protocolRemaining(state: FloodProtocolState): number {
  return FLOOD_PROTOCOL_STAGES.reduce(
    (n, s) => n + protocolItemsFor(s, state.waterCategory).filter((i) => !state.ticks[i.key]).length,
    0,
  );
}
