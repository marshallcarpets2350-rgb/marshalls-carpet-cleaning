/**
 * Tile & grout landing page — BUILT 30 Nov 2026, hidden behind
 * FEATURES.tileGrout (contracts/features.ts) until the truck mount lands
 * (Benji: "we will turn on the tile cleaning when we are ready").
 *
 * Copy rules kept: no truck-mount/equipment claims on the site, personal
 * name never appears, CTA is "Book your clean.", brand colours only.
 * Deliberately names NO per-m² rate — pricing is "quoted in writing" until
 * the owner sets the rate at flip time (see contracts/features.ts).
 */
import { Link } from "react-router";
import Header from "@/sections/Header";
import Footer from "@/sections/Footer";
import { usePageMeta } from "@/lib/usePageMeta";

const JOBS = [
  {
    title: "Kitchens & dining",
    body: "Grease and mop-film build up in the grout lines until the floor never looks clean no matter how often it's mopped. Hot extraction lifts it out instead of spreading it around.",
  },
  {
    title: "Bathrooms & laundries",
    body: "Soap scum, mould staining and that grey film on floor grout. We flush the lines clean and rinse everything away — no harsh smell left behind.",
  },
  {
    title: "Entryways & hallways",
    body: "The highest-traffic tiles in the house cop the red New England dirt. Pre-treat, scrub, extract — the grout comes back to the colour it was laid.",
  },
  {
    title: "Rental & end-of-lease",
    body: "Bond inspections look at kitchens and wet areas first. Pairs naturally with an end-of-lease carpet clean — one visit, whole house done.",
  },
];

const STEPS = [
  { n: "1", title: "Pre-treat", body: "Tile-safe solution breaks down the grease and grime sitting in the grout." },
  { n: "2", title: "Scrub", body: "Machine agitation works the lines loose — the part a mop never reaches." },
  { n: "3", title: "Hot extract", body: "High-pressure hot water flushes the grout and the dirty water is vacuumed straight out — not pushed into the next room." },
  { n: "4", title: "Speed dry", body: "Air movers on the way out, so floors are back in service fast." },
];

export function TileGroutPage() {
  usePageMeta(
    "Tile & Grout Cleaning Armidale — Grout Lines Back to New | Marshall's",
    "Professional tile and grout cleaning in Armidale & the New England. Pre-treat, machine scrub and hot water extraction lifts years out of grout lines — kitchens, bathrooms, entries and rentals.",
    "/tile-grout",
  );
  return (
    <div className="min-h-screen bg-background font-body text-charcoal">
      <Header />
      <main>
        {/* hero */}
        <section className="border-b-[1.5px] border-charcoal bg-creamlight py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-4 md:px-6">
            <p className="text-sm font-bold uppercase tracking-widest text-forest">Tile &amp; grout cleaning — Armidale &amp; the New England</p>
            <h1 className="mt-3 max-w-3xl font-display text-4xl font-black leading-tight text-charcoal md:text-6xl">
              Your grout isn't grey. It's dirty.
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-charcoal/75">
              Mopping moves dirty water into the grout lines and leaves it there.
              We pre-treat, machine-scrub and hot-extract the lines so the floor
              comes back to the colour it was laid — kitchens, bathrooms,
              laundries, entries and rentals.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link to="/quote" className="btn-pill no-underline">Book your clean.</Link>
              <p className="text-sm text-charcoal/60">Priced per m², quoted in writing before we start.</p>
            </div>
          </div>
        </section>

        {/* what we do */}
        <section className="py-14 md:py-20">
          <div className="mx-auto max-w-6xl px-4 md:px-6">
            <p className="text-sm font-bold uppercase tracking-widest text-forest">Where it earns</p>
            <h2 className="mt-2 font-display text-3xl font-black text-charcoal md:text-5xl">
              The rooms that never look clean.
            </h2>
            <div className="mt-8 grid gap-5 md:grid-cols-2">
              {JOBS.map((j) => (
                <div key={j.title} className="border-[1.5px] border-charcoal bg-background p-6">
                  <p className="font-bold text-charcoal">{j.title}</p>
                  <p className="mt-2 text-sm leading-relaxed text-charcoal/75">{j.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* how it works */}
        <section className="border-t-[1.5px] border-charcoal bg-creamlight py-14 md:py-20">
          <div className="mx-auto max-w-6xl px-4 md:px-6">
            <p className="text-sm font-bold uppercase tracking-widest text-forest">How it works</p>
            <h2 className="mt-2 font-display text-3xl font-black text-charcoal md:text-5xl">
              Four passes, no residue.
            </h2>
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s) => (
                <div key={s.n} className="border-[1.5px] border-charcoal bg-background p-5">
                  <p className="font-display text-3xl font-black text-forest">{s.n}</p>
                  <p className="mt-2 font-bold text-charcoal">{s.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-charcoal/75">{s.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* honest notes */}
        <section className="border-t-[1.5px] border-charcoal py-14 md:py-20">
          <div className="mx-auto max-w-6xl px-4 md:px-6">
            <h2 className="font-display text-3xl font-black text-charcoal md:text-5xl">
              Straight answers before we start.
            </h2>
            <div className="mt-8 grid gap-5 md:grid-cols-3">
              <div className="border-[1.5px] border-charcoal bg-background p-5">
                <p className="font-bold text-charcoal">Stained grout</p>
                <p className="mt-1 text-sm leading-relaxed text-charcoal/75">
                  Some grout is permanently discoloured, not dirty — we'll tell
                  you honestly on the day which lines will come back and which
                  won't, before you pay for anything.
                </p>
              </div>
              <div className="border-[1.5px] border-charcoal bg-background p-5">
                <p className="font-bold text-charcoal">Pricing</p>
                <p className="mt-1 text-sm leading-relaxed text-charcoal/75">
                  Per square metre, measured on the day, quoted in writing
                  before work starts. Bundles well with a carpet clean in the
                  same visit — one callout, both done.
                </p>
              </div>
              <div className="border-[1.5px] border-charcoal bg-background p-5">
                <p className="font-bold text-charcoal">Where we go</p>
                <p className="mt-1 text-sm leading-relaxed text-charcoal/75">
                  Armidale, Uralla, Guyra, Walcha and the New England — same
                  travel pricing as every other job, shown up front.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="border-t-[1.5px] border-charcoal bg-charcoal py-14 text-background md:py-20">
          <div className="mx-auto max-w-6xl px-4 text-center md:px-6">
            <h2 className="font-display text-3xl font-black md:text-5xl">
              Floors next, or floors with the carpets?
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-background/80">
              Build a quote online in a minute, or call and talk to the person
              who'll be doing the clean.
            </p>
            <Link to="/quote" className="btn-pill mt-8 inline-block no-underline">Book your clean.</Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
