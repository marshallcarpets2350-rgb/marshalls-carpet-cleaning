// Flood-job site visits (28 Nov 2026, Benji: "each visit we need to do new
// checks… a button so each new visit you click new visit"). Every return to a
// flood job — the moisture re-checks while the fans run — is logged as its
// own visit: date, conditions, the checklist, moisture readings per spot,
// and meter/thermal photos. The visits print as the drying-log section of
// the insurer report PDF, so the assessor sees the full drying curve, not
// just day one.
//
// Same storage pattern as flood photos and work orders: JSON in the settings
// table (the host filesystem is ephemeral), admin-only, loaded on demand.
import { deleteSetting, getSetting, setSetting } from "./queries/settings";
import type { FloodVisitTravel } from "@contracts/rates";

const KEY_PREFIX = "flood_visits:";
const MAX_BYTES = 5 * 1024 * 1024;
export const FLOOD_VISIT_PHOTO_CAP = 6;
export const FLOOD_VISIT_CAP = 40;

export interface FloodVisitReading {
  location: string;
  percent: number;
}

export interface FloodVisitPhoto {
  fileName: string;
  dataUrl: string;
  kind: "meter" | "thermal" | "general";
}

export interface FloodVisitChecks {
  underlayRemoved: boolean;
  antimicrobialApplied: boolean;
  windowsClosed: boolean;
  fansRepositioned: boolean;
  dehumidifierEmptied: boolean;
  extractedWater: boolean; // suction machine ran again this visit (29 Nov 2026, Benji)
  equipmentCollected: boolean; // final visit — gear pulled out
  // Occupant safety instructions given on the day (1 Dec 2026, Benji: "rooms
  // off limits tick box … if room can't be slept in or not") — they print in
  // the drying log as proof the occupant was told, and the day-1 update email
  // only says it when it's ticked.
  roomsOffLimits: boolean;
  noSleeping: boolean;
}

export interface FloodVisit {
  id: string;
  visitedAt: string; // yyyy-mm-dd
  workDone: string; // what happened on the day — extraction, checks, re-set…
  minutesOnSite: number;
  // Travel for THIS trip out (29 Nov 2026, Benji: "each visit is more travel
  // fees") — round-trip km and road minutes, auto-worked from the property
  // address, editable. floodReportCharges turns them into per-visit lines.
  travelKm: number;
  travelMinutes: number;
  technicians: number; // operators who made the trip — road time bills per operator
  tempC: number | null;
  rhPercent: number | null;
  fansRunning: number;
  dehumidifiersRunning: number;
  checks: FloodVisitChecks;
  readings: FloodVisitReading[];
  notes: string;
  photos: FloodVisitPhoto[];
  // Occupant sign-off on the day (29 Nov 2026 late gap audit, Benji: "tenant
  // sign-off") — the tenant signs the phone that today's work and readings
  // are right. Prints in the drying log and on the drying certificate.
  signedBy: string;
  signatureDataUrl: string | null; // small PNG from the signature pad
  createdAt: string;
}

function keyFor(leadId: number): string {
  return `${KEY_PREFIX}${leadId}`;
}

/** Signature pad output — PNG only, and small (it's a scribble, not a photo;
 *  300 KB is generous). Anything else gets dropped rather than rejected so a
 *  visit never fails to save over the signature. */
function cleanSignature(dataUrl: unknown): string | null {
  if (typeof dataUrl !== "string") return null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!m) return null;
  const bytes = Buffer.from(m[2].replace(/\s/g, ""), "base64").length;
  if (bytes === 0 || bytes > 300_000) return null;
  return dataUrl.trim();
}

/** Photos only (JPEG/PNG) — the report PDF embeds them, so no PDFs here. */
function decodePhotoDataUrl(dataUrl: string): void {
  const m = /^data:(image\/jpeg|image\/jpg|image\/png);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!m) throw new Error("Photos need to be a JPEG or PNG image.");
  const bytes = Buffer.from(m[2].replace(/\s/g, ""), "base64").length;
  if (bytes === 0) throw new Error("That photo came through empty — try saving it again.");
  if (bytes > MAX_BYTES) throw new Error("That photo is over 5 MB — send yourself a smaller copy and try again.");
}

function cleanVisit(v: unknown): FloodVisit | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<FloodVisit>;
  if (typeof o.id !== "string" || typeof o.visitedAt !== "string") return null;
  const checks = (o.checks ?? {}) as Partial<FloodVisitChecks>;
  return {
    id: o.id,
    visitedAt: o.visitedAt,
    workDone: typeof o.workDone === "string" ? o.workDone.slice(0, 2000) : "",
    minutesOnSite: Math.max(0, Math.round(Number(o.minutesOnSite) || 0)),
    travelKm: Math.max(0, Math.round((Number(o.travelKm) || 0) * 10) / 10),
    travelMinutes: Math.max(0, Math.round(Number(o.travelMinutes) || 0)),
    technicians: Math.min(6, Math.max(1, Math.round(Number(o.technicians) || 1))),
    tempC: typeof o.tempC === "number" && Number.isFinite(o.tempC) ? o.tempC : null,
    rhPercent: typeof o.rhPercent === "number" && Number.isFinite(o.rhPercent) ? o.rhPercent : null,
    fansRunning: Math.max(0, Math.round(Number(o.fansRunning) || 0)),
    dehumidifiersRunning: Math.max(0, Math.round(Number(o.dehumidifiersRunning) || 0)),
    checks: {
      underlayRemoved: Boolean(checks.underlayRemoved),
      antimicrobialApplied: Boolean(checks.antimicrobialApplied),
      windowsClosed: Boolean(checks.windowsClosed),
      fansRepositioned: Boolean(checks.fansRepositioned),
      dehumidifierEmptied: Boolean(checks.dehumidifierEmptied),
      extractedWater: Boolean(checks.extractedWater),
      equipmentCollected: Boolean(checks.equipmentCollected),
      roomsOffLimits: Boolean(checks.roomsOffLimits),
      noSleeping: Boolean(checks.noSleeping),
    },
    readings: (Array.isArray(o.readings) ? o.readings : [])
      .filter((r): r is FloodVisitReading => Boolean(r) && typeof r.location === "string")
      .map((r) => ({ location: r.location.slice(0, 120), percent: Math.max(0, Math.min(100, Number(r.percent) || 0)) }))
      .slice(0, 24),
    notes: typeof o.notes === "string" ? o.notes.slice(0, 2000) : "",
    signedBy: typeof o.signedBy === "string" ? o.signedBy.slice(0, 120) : "",
    signatureDataUrl: cleanSignature(o.signatureDataUrl),
    photos: (Array.isArray(o.photos) ? o.photos : [])
      .filter((p): p is FloodVisitPhoto => Boolean(p) && typeof p.fileName === "string" && typeof p.dataUrl === "string")
      .map((p) => ({
        fileName: p.fileName.slice(0, 120),
        dataUrl: p.dataUrl,
        kind: p.kind === "meter" || p.kind === "thermal" ? p.kind : ("general" as const),
      })),
    createdAt: typeof o.createdAt === "string" ? o.createdAt : new Date().toISOString(),
  };
}

/** What one logged visit contributes to the report charges — travel plus
 *  the re-extraction flag (bills prices.reextractPerVisit when the suction
 *  machine pulled more water, 29 Nov 2026 owner call). */
export function floodVisitTravel(v: FloodVisit): FloodVisitTravel {
  return {
    visitedAt: v.visitedAt,
    travelKm: v.travelKm,
    travelMinutes: v.travelMinutes,
    technicians: v.technicians,
    minutesOnSite: v.minutesOnSite,
    extractedWater: v.checks.extractedWater,
  };
}

export async function getFloodVisits(leadId: number): Promise<FloodVisit[]> {
  const raw = await getSetting(keyFor(leadId));
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown[];
    if (!Array.isArray(list)) return [];
    return list.map(cleanVisit).filter((v): v is FloodVisit => v !== null);
  } catch {
    return [];
  }
}

export async function addFloodVisit(leadId: number, visit: Omit<FloodVisit, "id" | "createdAt">): Promise<FloodVisit[]> {
  for (const p of visit.photos) decodePhotoDataUrl(p.dataUrl);
  const list = await getFloodVisits(leadId);
  if (list.length >= FLOOD_VISIT_CAP) {
    throw new Error(`${FLOOD_VISIT_CAP} visits is plenty for one job — delete an old one first.`);
  }
  if (visit.photos.length > FLOOD_VISIT_PHOTO_CAP) {
    throw new Error(`${FLOOD_VISIT_PHOTO_CAP} photos per visit is plenty — pick the best ones.`);
  }
  const clean = cleanVisit({ ...visit, id: `v${Date.now().toString(36)}`, createdAt: new Date().toISOString() });
  if (!clean) throw new Error("That visit didn't come through right — try again.");
  list.push(clean);
  // Chronological order, always — the drying curve reads day by day.
  list.sort((a, b) => a.visitedAt.localeCompare(b.visitedAt) || a.createdAt.localeCompare(b.createdAt));
  await setSetting(keyFor(leadId), JSON.stringify(list));
  return list;
}

/** Replace a visit in place (1 Dec 2026, Benji: "we need an edit button for
 *  the visits for floods"). Same id + createdAt kept so the drying log's
 *  audit trail stays honest — only the day's content changes. Photos pass
 *  through the same validation as a new visit; readings/checks go through
 *  cleanVisit like everything else. */
export async function updateFloodVisit(
  leadId: number,
  visitId: string,
  visit: Omit<FloodVisit, "id" | "createdAt">,
): Promise<FloodVisit[]> {
  for (const p of visit.photos) decodePhotoDataUrl(p.dataUrl);
  if (visit.photos.length > FLOOD_VISIT_PHOTO_CAP) {
    throw new Error(`${FLOOD_VISIT_PHOTO_CAP} photos per visit is plenty — pick the best ones.`);
  }
  const list = await getFloodVisits(leadId);
  const idx = list.findIndex((v) => v.id === visitId);
  if (idx === -1) throw new Error("That visit is already gone — refresh and try again.");
  const clean = cleanVisit({ ...visit, id: list[idx].id, createdAt: list[idx].createdAt });
  if (!clean) throw new Error("That visit didn't come through right — try again.");
  list[idx] = clean;
  // A date edit can move the visit in the drying curve — re-sort like add.
  list.sort((a, b) => a.visitedAt.localeCompare(b.visitedAt) || a.createdAt.localeCompare(b.createdAt));
  await setSetting(keyFor(leadId), JSON.stringify(list));
  return list;
}

export async function removeFloodVisit(leadId: number, visitId: string): Promise<FloodVisit[]> {
  const list = await getFloodVisits(leadId);
  const next = list.filter((v) => v.id !== visitId);
  if (next.length === list.length) throw new Error("That visit is already gone.");
  if (next.length === 0) await deleteSetting(keyFor(leadId));
  else await setSetting(keyFor(leadId), JSON.stringify(next));
  return next;
}
