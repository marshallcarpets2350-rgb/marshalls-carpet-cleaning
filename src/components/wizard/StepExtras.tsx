// Step 4 — add-ons. Pre-vacuum and pre-spray are included free in every
// carpet clean, and stain treatment is priced straight from the customer's
// stain answers (or bundled into the Restoration Clean). Optional extras:
// the full per-room pet odour & urine treatment (includes the enzyme
// pre-spray, which swaps to an "included" note when it's on), the $39
// enzyme pre-spray on its own, and per-room carpet protection.
import { RATES, money } from "@contracts/rates";
import { StepHeading } from "./ui";

function AddOnCard({
  title, price, priceNote, desc, selected, onToggle,
}: {
  title: string;
  price: number;
  priceNote?: string;
  desc: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button type="button" onClick={onToggle} aria-pressed={selected}
      className={`relative w-full border-[1.5px] p-5 text-left transition-colors ${selected ? "border-forest bg-mintlight" : "border-charcoal/30 bg-background hover:border-charcoal"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold text-charcoal">{title}</p>
          <p className="mt-1 text-sm text-charcoal/60">{desc}</p>
        </div>
        <p className="shrink-0 text-right">
          <span className="font-display text-xl font-black text-forest">{money(price)}</span>
          {priceNote && <span className="block text-xs font-semibold text-charcoal/60">{priceNote}</span>}
        </p>
      </div>
      <p className={`mt-3 inline-block px-3 py-1 text-sm font-bold ${selected ? "bg-forest text-background" : "border-[1.5px] border-forest text-forest"}`}>
        {selected ? "Added ✓" : `Add it — ${money(price)}`}
      </p>
    </button>
  );
}

/** Add-on priced per room — toggle plus a room stepper (1–10). priceLabel
 *  overrides the money display (e.g. the saturated pet tier is priced on
 *  site, so it shows "On-site quote" instead of $0). */
function RoomAddOnCard({
  title, desc, rooms, setRooms, priceFor, priceNote, priceLabel,
}: {
  title: string;
  desc: string;
  rooms: number;
  setRooms: (n: number) => void;
  priceFor: (rooms: number) => number;
  priceNote: string;
  priceLabel?: string;
}) {
  const selected = rooms > 0;
  // 1 Dec 2026 (Benji): the whole card toggles like the flat add-on cards —
  // before, only the little "Add it" button responded, which read as broken.
  // The stepper stops propagation so +/− doesn't toggle the card off.
  const toggle = () => setRooms(selected ? 0 : 1);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={toggle}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } }}
      className={`cursor-pointer border-[1.5px] p-5 transition-colors ${selected ? "border-forest bg-mintlight" : "border-charcoal/30 bg-background hover:border-charcoal"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold text-charcoal">{title}</p>
          <p className="mt-1 text-sm text-charcoal/60">{desc}</p>
        </div>
        <p className="shrink-0 text-right">
          <span className="font-display text-xl font-black text-forest">{priceLabel ?? (selected ? money(priceFor(rooms)) : money(priceFor(1)))}</span>
          <span className="block text-xs font-semibold text-charcoal/60">{priceNote}</span>
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className={`inline-block px-3 py-1 text-sm font-bold ${selected ? "bg-forest text-background" : "border-[1.5px] border-forest text-forest"}`}>
          {selected ? "Added ✓" : priceLabel ? `Add it — ${priceLabel}` : `Add it — ${money(priceFor(1))}`}
        </span>
        {selected && (
          <span className="inline-flex items-center gap-2 text-sm font-bold text-charcoal" onClick={(e) => e.stopPropagation()}>
            Rooms:
            <button type="button" aria-label="One less room" className="h-8 w-8 border-[1.5px] border-charcoal bg-background" onClick={() => setRooms(Math.max(1, rooms - 1))}>−</button>
            <span className="w-6 text-center">{rooms}</span>
            <button type="button" aria-label="One more room" className="h-8 w-8 border-[1.5px] border-charcoal bg-background" onClick={() => setRooms(Math.min(10, rooms + 1))}>+</button>
          </span>
        )}
      </div>
    </div>
  );
}

export function StepExtras({
  stainPackage, setStainPackage,
  enzymePreSpray, setEnzymePreSpray,
  rugsOnly,
  fabricOnly,
  petRooms = 0, setPetRooms = () => {},
  petHeavyRooms = 0, setPetHeavyRooms = () => {},
  petSatRooms = 0, setPetSatRooms = () => {},
  protectionRooms = 0, setProtectionRooms = () => {},
}: {
  stainPackage: boolean;
  setStainPackage: (v: boolean) => void;
  enzymePreSpray: boolean;
  setEnzymePreSpray: (v: boolean) => void;
  rugsOnly: boolean;
  fabricOnly?: boolean; // lounge/mattress page — fabric treatments only
  petRooms?: number; // carpet page — full pet odour & urine treatment, per room
  setPetRooms?: (n: number) => void;
  petHeavyRooms?: number; // carpet page — HEAVY pet treatment, per room (1 Dec 2026)
  setPetHeavyRooms?: (n: number) => void;
  petSatRooms?: number; // carpet page — saturated (through to underlay), priced on site
  setPetSatRooms?: (n: number) => void;
  protectionRooms?: number; // carpet page — stain shield, per room
  setProtectionRooms?: (n: number) => void;
}) {
  if (rugsOnly) {
    return (
      <div className="space-y-8">
        <StepHeading
          kicker="Add-ons"
          title="Nothing else needed for rugs"
          sub="Rugs are washed, dried and finished at our place — the price on the items step covers everything."
        />
        <p className="border-[1.5px] border-charcoal/30 bg-creamlight px-4 py-3 text-sm text-charcoal/70">
          Carpet, lounges or mattresses to do as well? They have their own quote
          pages — priced just as clearly.
        </p>
      </div>
    );
  }

  if (fabricOnly) {
    return (
      <div className="space-y-8">
        <StepHeading
          kicker="Add-ons"
          title="Any stains or odours to treat?"
          sub="Treatments we put on before the main clean — only where they're actually needed."
        />
        <div className="space-y-5">
          <AddOnCard
            title="Enzyme pre-spray"
            price={RATES.extras.enzymePreSpray}
            priceNote="once per job"
            desc="Pet smells sink deep into the fabric. This enzyme spray breaks down the source of the smell instead of covering it with perfume. Sprayed on before the main clean."
            selected={enzymePreSpray}
            onToggle={() => setEnzymePreSpray(!enzymePreSpray)}
          />
          <AddOnCard
            title="Stain treatment package"
            price={RATES.extras.stainPackage}
            priceNote="once per job"
            desc="We pre-spray and hand-treat every marked spot before the main clean — the best shot at getting stubborn marks out of lounges and mattresses."
            selected={stainPackage}
            onToggle={() => setStainPackage(!stainPackage)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <StepHeading
        kicker="Step 4 · Add-ons"
        title="Included free — plus pet options"
        sub="Every carpet clean already includes a proper vacuum and a pre-spray — free. Stain treatment is priced from your stain answers, and it's part of a Restoration Clean. Nothing gets added unless you tick it."
      />

      <ul className="space-y-2 border-[1.5px] border-forest bg-mintlight px-5 py-4 text-sm text-charcoal">
        <li><strong>✓ A proper vacuum</strong> — every room, every clean. Free.</li>
        <li><strong>✓ Pre-spray before the wash</strong> — every clean. Free.</li>
        <li><strong>✓ Stain treatment</strong> — priced from your stain answers, or included free in a Restoration Clean.</li>
      </ul>

      <div className="border-[1.5px] border-charcoal/30 bg-creamlight px-5 py-4">
        <p className="font-bold text-charcoal">Pet smells — which option do I need?</p>
        <ul className="mt-2 space-y-1.5 text-sm text-charcoal/70">
          <li><strong className="text-charcoal">Enzyme pre-spray</strong> — for a mild, general pet smell with no specific accidents. One application over the carpet before the clean.</li>
          <li><strong className="text-charcoal">Pet odour &amp; urine treatment</strong> — for a few urine accidents. Flushed through the backing and neutralised, room by room.</li>
          <li><strong className="text-charcoal">HEAVY pet treatment</strong> — repeat marking or several stains in a room. Extra flush passes, more product, longer dwell — the restoration-grade version.</li>
          <li><strong className="text-charcoal">Through to the underlay</strong> — carpet soaked right through. We assess it on site and price it as a restoration job, not a clean.</li>
        </ul>
      </div>

      <div className="space-y-5">
        <RoomAddOnCard
          title="Pet odour & urine treatment — the full fix"
          desc="For urine accidents and smells that keep coming back. We flush enzyme solution right through the carpet backing — where the urine actually sits — then follow with a professional odour neutraliser, room by room. The enzyme pre-spray below is included."
          rooms={petRooms}
          setRooms={setPetRooms}
          priceFor={(n) => RATES.petTreatment.firstRoom + (n - 1) * RATES.petTreatment.extraRoom}
          priceNote={`first room, then ${money(RATES.petTreatment.extraRoom)}/room`}
        />
        {/* 1 Dec 2026 (Benji: "more pet stains add to more restorations
            clean") — HEAVY tier for repeat marking / several stains, and a
            saturated tier that's priced on site as restoration work. */}
        <RoomAddOnCard
          title="Pet odour & urine — HEAVY"
          desc="For rooms with repeat marking or several stains — the dog's own spot. Extra enzyme flush passes, more product and longer dwell time, then the odour neutraliser. Enzyme pre-spray included."
          rooms={petHeavyRooms}
          setRooms={setPetHeavyRooms}
          priceFor={(n) => RATES.petTreatmentHeavy.firstRoom + (n - 1) * RATES.petTreatmentHeavy.extraRoom}
          priceNote={`first room, then ${money(RATES.petTreatmentHeavy.extraRoom)}/room`}
        />
        <RoomAddOnCard
          title="Pet urine — through to the underlay"
          desc="Carpet soaked right through to the underlay or floor. That's a restoration job, not a clean — we assess it on site (extraction, treatment, drying) and give you the price there before any work starts."
          rooms={petSatRooms}
          setRooms={setPetSatRooms}
          priceFor={() => 0}
          priceNote="per room, assessed on site"
          priceLabel="On-site quote"
        />
        {petRooms > 0 || petHeavyRooms > 0 || petSatRooms > 0 ? (
          <p className="border-[1.5px] border-forest bg-mintlight px-4 py-3 text-sm font-semibold text-forest">
            ✓ Enzyme pre-spray — included in your pet treatment, no extra charge.
          </p>
        ) : (
          <AddOnCard
            title="Enzyme pre-spray — for a light pet smell"
            price={RATES.extras.enzymePreSpray}
            priceNote="once per job"
            desc="For a mild, general pet smell — no specific accidents. One application over the carpet before the main clean; it breaks down the odour-causing bacteria instead of masking the smell. For urine accidents, choose the full treatment above."
            selected={enzymePreSpray}
            onToggle={() => setEnzymePreSpray(!enzymePreSpray)}
          />
        )}
        {/* Carpet protection (Scotchgard stain shield) — hidden 30 Nov 2026,
            restored 1 Dec 2026 (Benji: "Scotch guard ordered"). */}
        <RoomAddOnCard
          title="Carpet protection — stain shield"
          desc="An invisible shield sprayed on after the clean. Spills bead up on top instead of soaking in, so the next accident or knocked-over cuppa blots straight out. Handy with pets, kids or renters."
          rooms={protectionRooms}
          setRooms={setProtectionRooms}
          priceFor={(n) => n * RATES.protection.perRoom}
          priceNote="per room"
        />
      </div>
    </div>
  );
}
