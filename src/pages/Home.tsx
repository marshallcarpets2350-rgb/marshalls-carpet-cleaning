import { useEffect } from "react";
import { Link } from "react-router";
import Header from "@/sections/Header";
import FlowArt from "@/components/FlowArt";
import { Snowfall } from "@/components/Seasonal";
import { RatingBadge } from "@/sections/Reviews";
import { trpc } from "@/providers/trpc";
import { BUSINESS, promoText, seasonWindowFor } from "@contracts/rates";
import vanImg from "@/assets/van.webp";

/** Keeps the aggregateRating in the homepage's LocalBusiness schema in step
 *  with the live Google numbers — the static value in index.html is just the
 *  baseline until this lands (it's what earns the ★ stars in search results). */
function useLiveRatingSchema() {
  const q = trpc.public.googleReviews.useQuery(undefined, { staleTime: 60 * 60 * 1000, retry: 1 });
  const rating = q.data?.rating;
  const count = q.data?.userRatingCount;
  useEffect(() => {
    if (!rating || !count) return;
    const el = document.head.querySelector<HTMLScriptElement>('script[type="application/ld+json"]');
    if (!el) return;
    try {
      const data = JSON.parse(el.textContent || "{}");
      if (data["@type"] !== "LocalBusiness") return;
      data.aggregateRating = {
        "@type": "AggregateRating",
        ratingValue: rating.toFixed(1),
        reviewCount: String(count),
      };
      el.textContent = JSON.stringify(data);
    } catch {
      /* malformed schema — leave it as-is */
    }
  }, [rating, count]);
}

const TILES: { title: string; under?: string; sub: string; to: string }[] = [
  {
    title: "Carpet Cleaning",
    sub: "Rooms, stairs, hallways — priced per m² as you tap.",
    to: "/quote",
  },
  {
    title: "Rug Pick-Up & Clean",
    sub: "Collected Friday, back on your floor Monday.",
    to: "/rugs",
  },
  {
    title: "Lounge, Mattress",
    under: "and Upholstery",
    sub: "Priced per seat, cleaned same visit.",
    to: "/lounge",
  },
  {
    title: "Flood & Water Damage",
    under: "24/7 emergency",
    sub: "Fast extraction, drying gear, insurer-ready reports.",
    to: "/flood",
  },
];

const STEPS: { n: string; title: string; sub: string }[] = [
  { n: "1", title: "Pick what you need", sub: "Tap the job — carpet, rugs, lounges or flood." },
  { n: "2", title: "Watch the price build", sub: "Your exact total on screen in about 60 seconds." },
  { n: "3", title: "Book your day", sub: "Pick a slot — no callbacks, no surprises on the day." },
];

/** Homepage (28 Nov 2026 rework, Benji: "more full and taller, buttons
 *  larger vertically, more filling in the gaps") — the one-screen height
 *  lock and the .mcc-fit scaling are GONE; the page now flows naturally and
 *  scrolls, with a bigger hero, the van on every screen size, a how-it-
 *  works strip, and taller tiles with bigger buttons. */
export default function Home() {
  const win = seasonWindowFor();
  const promo = win?.season.promo ?? null;
  const promoEnd = win?.end.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
  useLiveRatingSchema();
  return (
    <div className="flex min-h-svh flex-col">
      <Header />
      <Snowfall />
      <FlowArt />

      <main className="flex-1 bg-creamlight">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 md:px-6 md:py-12 lg:py-16">
          {/* ── Hero ── */}
          <div className="grid items-center gap-8 lg:grid-cols-[1.15fr_1fr] lg:gap-12">
            <div className="text-center lg:text-left">
              <p className="inline-block border-[1.5px] border-charcoal bg-background px-4 py-2 text-sm font-bold uppercase tracking-widest text-charcoal md:text-base">
                Armidale · Uralla · Guyra · Walcha
              </p>
              {promo && (
                <p className="mt-3 inline-block border-[1.5px] border-charcoal bg-[#FEF2F2] px-3 py-2 text-sm font-bold text-[#B91C1C] md:ml-2 md:mt-0">
                  {promoText(promo)}, ends {promoEnd}
                </p>
              )}
              <h1 className="mt-5 font-display text-4xl font-black leading-[1.05] text-charcoal md:text-6xl lg:mt-6">
                Your price, before we knock on the door.
              </h1>
              <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-charcoal/80 md:text-xl lg:mx-0">
                Steam carpet cleaning across Armidale &amp; the New England. Pick
                what you need cleaned below and the price builds on screen while
                you tap — 60 seconds, no callbacks, no surprises on the day.
              </p>

              <div className="mt-6 flex justify-center lg:justify-start">
                <RatingBadge />
              </div>
            </div>

            <div>
              <img
                src={vanImg}
                alt="The Marshall's Carpet Cleaning van"
                width="1400"
                height="753"
                className="offset-shadow mx-auto w-full -rotate-1 border-[1.5px] border-charcoal"
              />
            </div>
          </div>

          {/* ── How it works ── */}
          <div className="mt-10 grid gap-3 sm:grid-cols-3 md:mt-14 md:gap-5">
            {STEPS.map((s) => (
              <div key={s.n} className="flex items-start gap-3 border-[1.5px] border-charcoal bg-background p-4 md:p-5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center border-[1.5px] border-charcoal bg-[#1A6FD1] font-display text-lg font-black text-white">
                  {s.n}
                </span>
                <div>
                  <p className="font-display text-lg font-black leading-tight text-charcoal">{s.title}</p>
                  <p className="mt-1 text-sm leading-snug text-charcoal/70">{s.sub}</p>
                </div>
              </div>
            ))}
          </div>

          {/* ── The four ways in ── */}
          <p className="mt-10 text-center font-display text-3xl font-black text-charcoal md:mt-14 md:text-4xl">
            What do you need cleaned?
          </p>
          <div className="mt-6 grid grid-cols-2 gap-4 md:mt-8 md:gap-6 lg:grid-cols-4">
            {TILES.map((t) => (
              <Link
                key={t.title}
                to={t.to}
                className="group flex flex-col border-[1.5px] border-charcoal bg-background p-5 text-center no-underline transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_14px_28px_-12px_rgb(30_30_30/0.4)] md:p-7"
              >
                <h2 className="flex flex-col justify-center font-display text-2xl font-black leading-tight text-charcoal md:min-h-[6.5rem] md:text-3xl">
                  <span>{t.title}</span>
                  {t.under && (
                    <span className="block text-xl font-black text-charcoal md:text-2xl">
                      {t.under}
                    </span>
                  )}
                </h2>
                <p className="mx-auto mt-3 max-w-xs flex-1 text-base leading-snug text-charcoal/70 md:mt-4 md:leading-relaxed">
                  {t.sub}
                </p>
                <span className="btn-pill mt-5 w-full whitespace-nowrap !px-3 !py-4 text-base md:mt-6 md:!py-4 md:text-lg group-hover:-translate-y-0.5">
                  {t.to === "/flood" ? "Get help now →" : "Start quote →"}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </main>

      <footer className="border-t-[1.5px] border-charcoal bg-charcoal py-5 text-center text-sm text-background/80 md:text-base">
        <p>
          <span className="font-bold text-background">Marshall's Carpet Cleaning</span>
          {" · "}Armidale NSW 2350{" · "}
          <a href={BUSINESS.phoneHref} className="whitespace-nowrap font-bold text-mint no-underline">
            {BUSINESS.phone}
          </a>
          {" · "}
          <a href={`mailto:${BUSINESS.email}`} className="text-background/80 no-underline hover:underline">
            {BUSINESS.email}
          </a>
          {" · "}
          <a href="/terms" className="text-background/60 no-underline hover:text-mint">
            Terms
          </a>
        </p>
      </footer>
      {/* Sticky mobile booking bar — the quote is always one tap away */}
      <div className="h-16 lg:hidden" aria-hidden="true" />
      <div className="fixed inset-x-0 bottom-0 z-40 border-t-[1.5px] border-charcoal bg-[#1A6FD1] lg:hidden">
        <Link
          to="/quote"
          className="flex items-center justify-center gap-2 py-4 text-center text-base font-bold text-white no-underline sm:text-lg"
        >
          {promo ? `🏷️ ${promoText(promo)} — book your clean →` : "Book your clean — 60-second price →"}
        </Link>
      </div>
    </div>
  );
}
