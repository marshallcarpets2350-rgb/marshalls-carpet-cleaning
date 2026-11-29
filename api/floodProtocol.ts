// On-site flood protocol state per job (29 Nov 2026, Benji) — the water
// category and the ticked checklist items, stored as JSON in the settings
// table like the flood photos/visits/work orders (the host filesystem is
// ephemeral). Ticks are written from the phone on site, so the whole blob
// saves in one go and unknown item keys are stripped on the way in.
import {
  EMPTY_PROTOCOL,
  FLOOD_PROTOCOL_STAGES,
  type FloodProtocolState,
  type FloodWaterCategory,
} from "@contracts/floodProtocol";
import { getSetting, setSetting } from "./queries/settings";

const KEY_PREFIX = "flood_protocol:";
const KNOWN_KEYS = new Set(FLOOD_PROTOCOL_STAGES.flatMap((s) => s.items.map((i) => i.key)));

function keyFor(leadId: number): string {
  return `${KEY_PREFIX}${leadId}`;
}

export function cleanProtocol(raw: unknown): FloodProtocolState {
  if (!raw || typeof raw !== "object") return { ...EMPTY_PROTOCOL };
  const o = raw as Partial<FloodProtocolState>;
  const cat = o.waterCategory;
  const ticks: Record<string, string> = {};
  if (o.ticks && typeof o.ticks === "object") {
    for (const [k, v] of Object.entries(o.ticks)) {
      if (KNOWN_KEYS.has(k) && typeof v === "string") ticks[k] = v.slice(0, 40);
    }
  }
  return {
    waterCategory: cat === 1 || cat === 2 || cat === 3 ? (cat as FloodWaterCategory) : null,
    ticks,
  };
}

export async function getFloodProtocol(leadId: number): Promise<FloodProtocolState> {
  const raw = await getSetting(keyFor(leadId));
  if (!raw) return { ...EMPTY_PROTOCOL };
  try {
    return cleanProtocol(JSON.parse(raw));
  } catch {
    return { ...EMPTY_PROTOCOL };
  }
}

export async function saveFloodProtocol(leadId: number, state: FloodProtocolState): Promise<FloodProtocolState> {
  const clean = cleanProtocol(state);
  await setSetting(keyFor(leadId), JSON.stringify(clean));
  return clean;
}
