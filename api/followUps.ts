// Post-job follow-up timer — the single job-complete email goes out in one
// batch at 5:00 PM on the job day (a job still running past 5 gets theirs at
// its own finish time), and the job ticks itself off — completed + finishedAt,
// so it leaves the Jobs board for Awaiting payment / Done on its own. That one
// email carries everything: job summary + receipt (paid) or invoice with
// card/PayID options (unpaid) + the review ask (owner call 10 Nov 2026).
// Rug pickups are skipped: their "done" moment is the return delivery days
// later, so those go from the admin button.
import { eq, isNotNull, isNull, ne, and } from "drizzle-orm";
import { getDb } from "./queries/connection";
import { leads } from "@db/schema";
import { SLOT_START_MINUTES } from "@contracts/rates";
import { parseBooking, type LeadRow } from "./messages";
import { sendJobCompleteFor } from "./jobComplete";

const END_OF_DAY_MIN = 17 * 60; // 5:00 PM — thank-yous batch at close of day
const TICK_MS = 5 * 60 * 1000;

/** Current date (yyyy-mm-dd) and minutes-after-midnight in business time. */
function sydneyNow(): { iso: string; minutes: number } {
  const now = new Date();
  const iso = now.toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
  const hm = now.toLocaleTimeString("en-GB", {
    timeZone: "Australia/Sydney",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const [h, m] = hm.split(":").map(Number);
  return { iso, minutes: h * 60 + m };
}

async function sendDueFollowUps(): Promise<void> {
  const db = getDb();
  const rows = await db
    .select()
    .from(leads)
    .where(
      and(
        isNotNull(leads.bookingJson),
        isNull(leads.followUpSentAt),
        ne(leads.status, "completed"),
      ),
    );
  if (rows.length === 0) return;

  const { iso, minutes } = sydneyNow();

  for (const row of rows) {
    const b = parseBooking(row as LeadRow);
    if (!b || !b.preferredDate || b.preferredSlot === null || b.preferredSlot === undefined)
      continue;
    if (b.rugPickup) continue; // pickups complete on return delivery — manual button
    const endMin = (SLOT_START_MINUTES[b.preferredSlot] ?? 480) + (b.jobMinutes || 60);
    const sendAt = Math.max(END_OF_DAY_MIN, endMin);
    const due =
      b.preferredDate < iso ||
      (b.preferredDate === iso && minutes >= sendAt);
    if (!due) continue;

    // One email for everyone — paid get their receipt in it, unpaid get the
    // invoice with card/PayID options; both get the review ask. finishedAt is
    // stamped too (9 Dec 2026, Benji: "auto ticks off and moves to the done
    // page") — the Jobs board and the money pages key off finishedAt, so
    // without it the job sat in the tick-off list until Benji ticked it by
    // hand even though the thank-you had already gone. The manual tick's
    // "paid or invoiced" guard is satisfied here: sendJobCompleteFor sends
    // the invoice for unpaid jobs before we stamp.
    const res = await sendJobCompleteFor(row.id);
    console.log(`Job-complete for MCC-${row.id}: ${res.emailSent ? "email " : ""}${res.smsSent ? "SMS " : ""}${res.detail}`);
    await db
      .update(leads)
      .set({ followUpSentAt: new Date(), status: "completed", finishedAt: new Date() })
      .where(eq(leads.id, row.id));
  }
}

export function scheduleFollowUps(): void {
  setTimeout(() => {
    sendDueFollowUps().catch((e) => console.error("follow-up tick failed:", e));
    setInterval(() => {
      sendDueFollowUps().catch((e) => console.error("follow-up tick failed:", e));
    }, TICK_MS);
  }, 20_000); // let the server settle before the first tick
}
