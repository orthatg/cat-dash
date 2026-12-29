// @ts-check
// What the dashboard derives from a range of history: which cats eat where, each cat's
// identity color, and each cat's usual day. Pure.

import { isoDay } from "../js/format.js";

/** @typedef {import("./dataSource.js").History} History */
/** @typedef {import("../js/readouts.js").CatStats} CatStats */

// Identity colors (fixed slot per entity, never by rank). A cat keeps the same color in
// both sections; a feeder takes its cat's color when it serves one cat.
export const SLOTS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

/** The last `days` local calendar days, oldest first, as "YYYY-MM-DD". */
export function dayList(/** @type {number} */ days, now = Date.now()) {
  const today = new Date(now);
  return Array.from({ length: days }, (_, index) =>
    isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - index))),
  );
}

/**
 * Rows grouped by `key`, groups in first-seen order.
 * @template T @param {T[]} rows @param {(row: T) => string} key @returns {Record<string, T[]>}
 */
function groupBy(rows, key) {
  return rows.reduce((groups, row) => {
    (groups[key(row)] ||= []).push(row);
    return groups;
  }, /** @type {Record<string, T[]>} */ ({}));
}

/** Feeder id → the cats seen eating there (RFID), sorted. @param {History} history */
export function feederCatsOf(history) {
  return Object.fromEntries(
    history.feeds.map(({ feeder, visits }) => [
      feeder.device_id,
      [...new Set(visits.map((visit) => visit.pet_name).filter(Boolean))].sort(),
    ]),
  );
}

/**
 * Each cat's and feeder's color. Cats in a stable order (by feeder, then litter-only cats by
 * name) each take a slot. The color is `var(--cat-<name>, <slot>)`, so a cat with its own token
 * in styles.css shows that (and follows the theme), and others show their slot. A feeder takes
 * its cat's color when it serves one cat; feeders shared by several cats take the slots after.
 * @param {History} history
 * @param {Record<string, string[]>} feederCats
 */
export function assignColors(history, feederCats) {
  const catsAt = (/** @type {{ feeder: { device_id: string } }} */ { feeder }) => feederCats[feeder.device_id] || [];
  const cats = [
    ...new Set([
      ...history.feeds.flatMap(catsAt),
      ...history.litter.flatMap(({ box }) => (box.cats || []).map((cat) => cat.name)).sort(),
    ]),
  ];
  const slot = (/** @type {number} */ index) => SLOTS[index % SLOTS.length];
  /** @type {Record<string, string>} */
  const catColors = Object.fromEntries(cats.map((cat, index) => [cat, `var(${catToken(cat)}, ${slot(index)})`]));
  const shared = history.feeds.filter((entry) => catsAt(entry).length !== 1);
  /** @type {Record<string, string>} */
  const feederColors = Object.fromEntries(
    history.feeds.map((entry) => {
      const served = catsAt(entry);
      const color = served.length === 1 ? catColors[served[0]] : slot(cats.length + shared.indexOf(entry));
      return [entry.feeder.device_id, color];
    }),
  );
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
  const sum = (/** @type {number[]} */ values) => values.reduce((total, value) => total + value, 0);
  const mean = (/** @type {number[]} */ values) => (values.length ? sum(values) / values.length : null);
  const isToday = (/** @type {{ date: string }} */ row) => row.date === today;

  const eatingRows = history.feeds.flatMap((feed) => feed.visits).filter((row) => row.pet_name && !isToday(row));
  /** @type {[string, CatStats][]} */
  const eating = Object.entries(groupBy(eatingRows, (row) => row.pet_name)).map(([cat, rows]) => [
    cat,
    { usualEatMin: mean(rows.map((row) => row.eating_seconds / 60)) },
  ]);

  const litterRows = history.litter.flatMap((entry) => entry.cats).filter((row) => row.cat !== "Unknown");
  /** @type {[string, CatStats][]} */
  const litter = Object.entries(groupBy(litterRows, (row) => row.cat)).map(([cat, rows]) => [
    cat,
    {
      litterToday: sum(rows.filter(isToday).map((row) => row.visits)),
      usualLitter: mean(rows.filter((row) => !isToday(row)).map((row) => row.visits)),
    },
  ]);

  return [...eating, ...litter].reduce(
    (out, [cat, stats]) => ({ ...out, [cat]: { ...out[cat], ...stats } }),
    /** @type {Record<string, CatStats>} */ ({}),
  );
}

/** Changes when something that changes history happens: a cycle, an empty, a feed. @param {import("../js/types.js").Status} status */
export function historyKey(status) {
  return JSON.stringify([
    status.litter_boxes.map((box) => [box.last_clean_cycle_at, box.last_emptied_at, box.last_cat_detected_at]),
    status.feeders.map((feeder) => [feeder.last_feed_at, feeder.today_eat_count]),
  ]);
}

/**
 * A numeric property's changes as chart points, oldest first. A change from before `start` (ms)
 * is the value the range begins with, so it moves to `start`.
 * @param {import("./dataSource.js").PropertyChanges[string] | undefined} changes
 * @param {number} start
 */
export function propertyPoints(changes, start) {
  return (changes ?? []).flatMap(({ timestamp, value }) =>
    typeof value === "number" ? [{ time: Math.max(start, Date.parse(timestamp)), value }] : [],
  );
}
