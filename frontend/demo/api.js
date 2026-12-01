// Demo stand-in for ../js/api.js: same exports. demo.html swaps it in with an import map, so
// the dashboard code runs unchanged. It never contacts the backend:
//
// - Status, the Roomba and today's numbers come from the local demo model (the panel edits them).
// - History (the charts and the cats' "usual") comes from snapshot.json, a static copy of real
//   history (refresh it with backend/scripts/capture_demo_snapshot.py), with every date moved
//   forward so it ends today. Without the file, or with "Generated" picked, it's generated.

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
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`snapshot.json: HTTP ${r.status}`))))
    .then(shiftToToday)
    .catch((err) => {
      console.info("Demo: no history snapshot, using generated data.", err.message);
      return null;
    });
  return snapshotPromise;
}

const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (day, n) => {
  const [y, m, d] = day.split("-").map(Number);
  return localDay(new Date(y, m - 1, d + n));
};

/** Move every date and timestamp forward by the days since the capture, so it ends today. */
function shiftToToday(snap) {
  const [y, m, d] = snap.captured_day.split("-").map(Number);
  const today = new Date();
  const shift = Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(y, m - 1, d)) / DAY,
  );
  if (!shift) return snap;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const STAMP = /^\d{4}-\d{2}-\d{2}T/;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    if (typeof v === "string" && DATE.test(v)) return addDays(v, shift);
    if (typeof v === "string" && STAMP.test(v)) return new Date(Date.parse(v) + shift * DAY).toISOString();
    return v;
  };
  return walk(snap);
}

// The snapshot holds the longest range; shorter ones keep the last `days` days.
const sinceDay = (days) => addDays(localDay(), -(days - 1));
const lastDays = (rows, days) => rows.filter((r) => r.date >= sinceDay(days));
function drawerFor(drawer, days) {
  const since = Date.now() - days * DAY;
  return {
    ...drawer,
    levels: drawer.levels.filter((p) => Date.parse(p.timestamp) >= since),
    emptied: drawer.emptied.filter((e) => Date.parse(e.timestamp) >= since),
  };
}
function insightsFor(insights, days) {
  const keys = Object.keys(insights)
    .map(Number)
    .sort((a, b) => a - b);
  return insights[keys.find((k) => k >= days) ?? keys.at(-1)];
}

/** Which history the page is showing: "snapshot" or "generated" (read by the panel). */
export const historySource = { current: "generated", listeners: new Set() };
function using(source) {
  if (historySource.current === source) return;
  historySource.current = source;
  for (const fn of historySource.listeners) fn(source);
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
  const s = store.get();
  return [
    ...rows.filter((r) => r.date !== today),
    ...Object.entries(s.litterToday)
      .filter(([, visits]) => visits > 0)
      .map(([cat, visits]) => ({
        date: today,
        cat,
        visits,
        weight_lbs: rows.findLast((r) => r.cat === cat)?.weight_lbs ?? null,
      })),
  ];
}

function withTodayEating(rows, feeder) {
  const today = localDay();
  const f = store.get().feeders[feeder];
  const cat = rows.findLast((r) => r.pet_name)?.pet_name;
  if (!f || !cat) return rows;
  return [
    ...rows.filter((r) => r.date !== today),
    {
      date: today,
      pet_name: cat,
      visits: Math.max(1, Math.round(f.eatMin / 1.4)),
      eating_seconds: Math.round(f.eatMin * 60),
    },
  ];
}

const feederName = (id) => Object.keys(store.get().feeders)[Number(String(id).split("-").pop()) - 1];
const snapFeeder = (snap, id) => snap.feeders[feederName(id)] || { daily: [], visits_daily: [] };

export const api = {
  status: () => reply(() => statusJson()),
  litterDaily: (id, days) =>
    fromHistory(
      (s) => lastDays(s.litter_daily, days),
      () => history.litterDaily(days),
    ),
  litterDrawer: (id, days) =>
    fromHistory(
      (s) => drawerFor(s.litter_drawer, days),
      () => history.litterDrawer(days, store.get()),
    ),
  litterCatsDaily: (id, days) =>
    fromHistory(
      (s) => withTodayLitter(lastDays(s.litter_cats_daily, days)),
      () => history.litterCatsDaily(days),
    ),
  feederDaily: (id, days) =>
    fromHistory(
      (s) => lastDays(snapFeeder(s, id).daily, days),
      () => history.feederDaily(feederName(id), days),
    ),
  feederVisitsDaily: (id, days) =>
    fromHistory(
      (s) => withTodayEating(lastDays(snapFeeder(s, id).visits_daily, days), feederName(id)),
      () => history.feederVisitsDaily(feederName(id), days),
    ),
  insights: (days) =>
    fromHistory(
      (s) => insightsFor(s.insights, days),
      () => history.insights(days),
    ),
  roombaStatus: () => reply(() => roombaJson(), 400),
};

/** Same contract as the live stream: onStatus(status) on connect and on every change. */
export function subscribe(onStatus, onState) {
  let sent = false;
  const emit = () => {
    const s = store.get();
    // A dropped stream keeps showing the last status. The very first one is always sent, so a
    // "Server down" scenario opened fresh still has cards to show under the Disconnected badge.
    if (s.connection === "live" || !sent) {
      onStatus(statusJson());
      sent = true;
    }
    onState(s.connection);
  };
  onState("connecting");
  setTimeout(emit, 150);
  return store.onChange(emit);
}
