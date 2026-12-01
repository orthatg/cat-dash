// @ts-check
// What the dashboard derives from a range of history: which cats eat where, each cat's
// identity color, and each cat's usual day. Pure.

/** @typedef {import("./data/source.js").History} History */
/** @typedef {import("../js/readouts.js").CatStats} CatStats */

// Identity colors (fixed slot per entity, never by rank). A cat keeps the same color in
// both sections; a feeder takes its cat's color when it serves one cat.
export const SLOTS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

/** The last `days` local calendar days, oldest first, as "YYYY-MM-DD". */
export function dayList(/** @type {number} */ days, now = Date.now()) {
  const out = [];
  const today = new Date(now);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }
  return out;
}

/** Feeder id → the cats seen eating there (RFID), sorted. @param {History} history */
export function feederCatsOf(history) {
  /** @type {Record<string, string[]>} */
  const out = {};
  for (const { feeder, visits } of history.feeds) {
    out[feeder.device_id] = [...new Set(visits.map((v) => v.pet_name).filter(Boolean))].sort();
  }
  return out;
}

/**
 * Cats in a stable order: by feeder (sorted), then any litter-only cats by name. A cat with its
 * own `--cat-<name>` color token keeps it (`named` returns it, or null); others take a slot.
 * @param {History} history
 * @param {Record<string, string[]>} feederCats
 * @param {(cat: string) => string | null} named
 */
export function assignColors(history, feederCats, named) {
  /** @type {Record<string, string>} */
  const catColors = {};
  /** @type {Record<string, string>} */
  const feederColors = {};
  let next = 0;
  const take = () => SLOTS[next++ % SLOTS.length];
  const colorFor = (/** @type {string} */ cat) => named(cat) || take();
  for (const { feeder } of history.feeds) {
    const cats = feederCats[feeder.device_id] || [];
    for (const cat of cats) if (!catColors[cat]) catColors[cat] = colorFor(cat);
    feederColors[feeder.device_id] = cats.length === 1 ? catColors[cats[0]] : take();
  }
  const litterCats = history.litter.flatMap(({ box }) => (box.cats || []).map((c) => c.name));
  for (const cat of litterCats.slice().sort()) if (!catColors[cat]) catColors[cat] = colorFor(cat);
  return { catColors, feederColors };
}

/** The `--cat-<name>` token for a cat. @param {string} cat */
export const catToken = (cat) => `--cat-${cat.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

/**
 * Today and each cat's usual day (mean of the other days in range).
 * @param {History} history @returns {Record<string, CatStats>}
 */
export function catStatsOf(history, now = Date.now()) {
  const today = dayList(1, now)[0];
  const mean = (/** @type {number[]} */ xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  /** @type {Record<string, CatStats>} */
  const out = {};
  const at = (/** @type {string} */ cat) => (out[cat] ||= {});
  /** @type {Record<string, number[]>} */
  const eating = {};
  for (const { visits } of history.feeds) {
    for (const row of visits) {
      if (!row.pet_name || row.date === today) continue;
      (eating[row.pet_name] ||= []).push(row.eating_seconds / 60);
    }
  }
  for (const [cat, mins] of Object.entries(eating)) at(cat).usualEatMin = mean(mins);
  /** @type {Record<string, { today: number, other: number[] }>} */
  const visitsByCat = {};
  for (const { cats } of history.litter) {
    for (const row of cats) {
      if (row.cat === "Unknown") continue;
      const c = (visitsByCat[row.cat] ||= { today: 0, other: [] });
      if (row.date === today) c.today += row.visits;
      else c.other.push(row.visits);
    }
  }
  for (const [cat, v] of Object.entries(visitsByCat)) {
    at(cat).litterToday = v.today;
    at(cat).usualLitter = mean(v.other);
  }
  return out;
}

/** Changes when something that changes history happens: a cycle, an empty, a feed. @param {import("../js/types.js").Status} status */
export function historyKey(status) {
  return JSON.stringify([
    status.litter_boxes.map((b) => [b.last_clean_cycle_at, b.last_emptied_at, b.last_cat_detected_at]),
    status.feeders.map((f) => [f.last_feed_at, f.today_eat_count]),
  ]);
}
