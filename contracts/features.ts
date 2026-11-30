/**
 * Feature flags — flip when the real-world capability lands.
 *
 * tileGrout: page built 30 Nov 2026 (Benji: "build them all and we will
 * turn on the tile cleaning when we are ready"). Stays OFF until the truck
 * mount is in the van — flipping true puts /tile-grout live, adds it to the
 * header "More" menu, the footer services list and the route table.
 * REMEMBER at flip: add /tile-grout to public/sitemap.xml, and confirm the
 * per-m² rate with the owner before any number goes in the copy (the page
 * deliberately names no price until then).
 */
export const FEATURES = {
  tileGrout: false,
} as const;
