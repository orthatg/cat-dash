// Demo stand-in for ../js/api.js: the same exports, used by the demo data source (source.js),
// so the dashboard code runs unchanged. It never contacts the backend:
//
// - Status, the Roomba and today's numbers come from the local demo model (the panel edits them).
// - History (the charts and the cats' "usual") comes from snapshot.json, a static copy of real
//   history (refresh it with backend/scripts/capture_demo_snapshot.py), with every date moved
//   forward so it ends today. Without the file, or with "Generated" picked, it's generated.

import { isoDay } from "../js/format.js";
import { history, roombaJson, statusJson, store } from "./model.js";

const DAY = 86_400_000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Answer like the network would: a beat later, and as a fresh copy. */
async function reply(make, ms = 120) {
  await wait(ms);
  return structuredClone(make());
}

// ---------- the snapshot ----------

let snapshotPromise = null;
function snapshot() {
  snapshotPromise ||= fetch(new URL("./snapshot.json", import.meta.url))
    .then((response) =>
      response.ok ? response.json() : Promise.reject(new Error(`snapshot.json: HTTP ${response.status}`)),
    )
    .then(shiftToToday)
    .catch((err) => {
      console.info("Demo: no history snapshot, using generated data.", err.message);
      return null;
    });
  return snapshotPromise;
}

const localDay = (date = new Date()) => isoDay(date);
const addDays = (day, count) => {
  const [year, month, dayOfMonth] = day.split("-").map(Number);
  return localDay(new Date(year, month - 1, dayOfMonth + count));
};

/** Move every date and timestamp forward by the days since the capture, so it ends today. */
function shiftToToday(snap) {
  const [year, month, dayOfMonth] = snap.captured_day.split("-").map(Number);
  const today = new Date();
  const shift = Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(year, month - 1, dayOfMonth)) / DAY,
  );
  if (!shift) return snap;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const STAMP = /^\d{4}-\d{2}-\d{2}T/;
  const walk = (value) => {
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, walk(child)]));
    if (typeof value === "string" && DATE.test(value)) return addDays(value, shift);
    if (typeof value === "string" && STAMP.test(value)) return new Date(Date.parse(value) + shift * DAY).toISOString();
    return value;
  };
  return walk(snap);
}

// The snapshot holds the longest range; shorter ones keep the last `days` days.
const sinceDay = (days) => addDays(localDay(), -(days - 1));
const lastDays = (rows, days) => rows.filter((row) => row.date >= sinceDay(days));
function drawerFor(drawer, days) {
  const since = Date.now() - days * DAY;
  return {
    ...drawer,
    levels: drawer.levels.filter((level) => Date.parse(level.timestamp) >= since),
    emptied: drawer.emptied.filter((emptying) => Date.parse(emptying.timestamp) >= since),
  };
}
function insightsFor(insights, days) {
  const keys = Object.keys(insights)
    .map(Number)
    .sort((first, second) => first - second);
  return insights[keys.find((key) => key >= days) ?? keys.at(-1)];
}

/** Which history the page is showing: "snapshot" or "generated" (read by the panel). */
export const historySource = { current: "generated", listeners: new Set() };
function using(source) {
  if (historySource.current === source) return;
  historySource.current = source;
  historySource.listeners.forEach((fn) => fn(source));
}

/** Snapshot history if wanted and present, else generated. */
async function fromHistory(fromSnapshot, generated) {
  if (store.get().historySource === "snapshot") {
    const snap = await snapshot();
    if (snap) {
      using("snapshot");
      return reply(() => fromSnapshot(snap), 60);
    }
  }
  using("generated");
  return reply(generated);
}

/** Today's numbers belong to the panel (so the cat rings stay controllable): swap them in. */
function withTodayLitter(rows) {
  const today = localDay();
  const config = store.get();
  return [
    ...rows.filter((row) => row.date !== today),
    ...Object.entries(config.litterToday)
      .filter(([, visits]) => visits > 0)
      .map(([cat, visits]) => ({
        date: today,
        cat,
        visits,
        weight_lbs: rows.findLast((row) => row.cat === cat)?.weight_lbs ?? null,
      })),
  ];
}

function withTodayEating(rows, feeder) {
  const today = localDay();
  const feederSettings = store.get().feeders[feeder];
  const cat = rows.findLast((row) => row.pet_name)?.pet_name;
  if (!feederSettings || !cat) return rows;
  return [
    ...rows.filter((row) => row.date !== today),
    {
      date: today,
      pet_name: cat,
      visits: Math.max(1, Math.round(feederSettings.eatMin / 1.4)),
      eating_seconds: Math.round(feederSettings.eatMin * 60),
    },
  ];
}

const feederName = (id) => Object.keys(store.get().feeders)[Number(String(id).split("-").pop()) - 1];
const snapFeeder = (snap, id) => snap.feeders[feederName(id)] || { daily: [], visits_daily: [] };

export const api = {
  status: () => reply(() => statusJson()),
  litterDaily: (id, days) =>
    fromHistory(
      (snap) => lastDays(snap.litter_daily, days),
      () => history.litterDaily(days),
    ),
  litterDrawer: (id, days) =>
    fromHistory(
      (snap) => drawerFor(snap.litter_drawer, days),
      () => history.litterDrawer(days, store.get()),
    ),
  litterCatsDaily: (id, days) =>
    fromHistory(
      (snap) => withTodayLitter(lastDays(snap.litter_cats_daily, days)),
      () => history.litterCatsDaily(days),
    ),
  // Not in the snapshot, so always generated.
  litterProperties: (id, days) => reply(() => history.litterProperties(days, store.get())),
  feederDaily: (id, days) =>
    fromHistory(
      (snap) => lastDays(snapFeeder(snap, id).daily, days),
      () => history.feederDaily(feederName(id), days),
    ),
  feederVisitsDaily: (id, days) =>
    fromHistory(
      (snap) => withTodayEating(lastDays(snapFeeder(snap, id).visits_daily, days), feederName(id)),
      () => history.feederVisitsDaily(feederName(id), days),
    ),
  insights: (days) =>
    fromHistory(
      (snap) => insightsFor(snap.insights, days),
      () => history.insights(days),
    ),
  roombaStatus: () => reply(() => roombaJson(), 400),
};

/** Same contract as the live stream: onStatus(status) on connect and on every change. */
export function subscribe(onStatus, onState) {
  let sent = false;
  const emit = () => {
    const config = store.get();
    // A dropped stream keeps showing the last status. The very first one is always sent, so a
    // "Server down" scenario opened fresh still has cards to show under the Disconnected badge.
    if (config.connection === "live" || !sent) {
      onStatus(statusJson());
      sent = true;
    }
    onState(config.connection);
  };
  onState("connecting");
  setTimeout(emit, 150);
  return store.onChange(emit);
}
