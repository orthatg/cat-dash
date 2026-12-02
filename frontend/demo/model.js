// Demo data model: one small, editable state object (`settings`) that the demo turns into the
// same JSON the backend serves (status, Roomba, history). Times are stored as "minutes/hours
// ago" and converted at read time, so a scenario looks the same whenever it's opened.

import { dayList } from "../src/derive.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const STORE_KEY = "catdash-demo-settings";

export const CATS = {
  Maui: { weight: 14.1, litterPerDay: 2, eatMinPerDay: 17 },
  Zora: { weight: 5.5, litterPerDay: 8, eatMinPerDay: 22 },
};
export const FEEDERS = { Octavius: "Maui", Mipha: "Zora" };
const USUAL_EMPTY = 87; // % the drawer usually gets emptied at
const FILL_PER_DAY = 19.5; // % a day

/** The default (all clear) state. Every control in the panel edits one of these fields. */
export function defaults() {
  return {
    connection: "live", // live | connecting | down
    reportAgeMin: 1, // how long ago the devices last reported
    integrationError: "none", // none | litterrobot | petlibro
    historySource: "snapshot", // snapshot (real history saved in snapshot.json) | generated
    box: {
      status: "RDY", // Litter-Robot status code (OFFLINE / OFF included)
      drawer: 42, // %
      emptiedDaysAgo: 2,
      hopper: 70, // estimated % left; 0 = ran dry
      litter: "OPTIMAL", // OPTIMAL | REFILL | EMPTY
      lastCat: "Zora",
      visitMinAgo: 55,
      cleanMinAgo: 48,
      sleeping: false,
    },
    feeders: {
      Octavius: { online: true, foodLow: false, problem: "none", eatMin: 14, nextMealHours: 3 },
      Mipha: { online: true, foodLow: false, problem: "none", eatMin: 19, nextMealHours: 3 },
    },
    litterToday: { Maui: 1, Zora: 6 },
    roomba: {
      phase: "ok", // ok | unreachable | unconfigured
      state: "docked", // docked | charging | cleaning | paused | returning | idle | stuck | error
      battery: 100,
      binFull: false,
      binMissing: false,
      ranHoursAgo: 4,
      nextRunHours: 20,
    },
  };
}

// ---------- scenarios ----------

export const SCENARIOS = [
  { id: "all-clear", label: "All clear", apply: () => {} },
  {
    id: "drawer-due",
    label: "Drawer due",
    apply: (s) => {
      s.box.drawer = 89;
      s.box.emptiedDaysAgo = 4.4;
    },
  },
  {
    id: "drawer-full",
    label: "Drawer full",
    apply: (s) => {
      Object.assign(s.box, { drawer: 100, status: "DFS", emptiedDaysAgo: 5.2, visitMinAgo: 25, cleanMinAgo: 190 });
    },
  },
  {
    id: "litter-refill",
    label: "Litter low",
    apply: (s) => {
      s.box.litter = "REFILL";
    },
  },
  {
    id: "litter-empty",
    label: "Out of litter",
    apply: (s) => {
      s.box.litter = "EMPTY";
    },
  },
  {
    id: "hopper-low",
    label: "Hopper low",
    apply: (s) => {
      s.box.hopper = 15;
      s.box.drawer = 80;
      s.box.emptiedDaysAgo = 4.1;
    },
  },
  {
    id: "hopper-empty",
    label: "Hopper empty",
    apply: (s) => {
      s.box.hopper = 0;
      s.box.drawer = 89;
      s.box.emptiedDaysAgo = 4.6;
    },
  },
  {
    id: "cleaning-now",
    label: "Cleaning now",
    apply: (s) => {
      Object.assign(s.box, { status: "CCP", visitMinAgo: 11, cleanMinAgo: 140 });
    },
  },
  {
    id: "cat-waiting",
    label: "Clean pending",
    apply: (s) => {
      Object.assign(s.box, { status: "CD", lastCat: "Maui", visitMinAgo: 3, cleanMinAgo: 140 });
    },
  },
  {
    id: "clean-overdue",
    label: "Clean didn't run",
    apply: (s) => {
      Object.assign(s.box, { visitMinAgo: 42, cleanMinAgo: 200 });
    },
  },
  {
    id: "box-fault",
    label: "Box fault",
    apply: (s) => {
      s.box.status = "DHF";
    },
  },
  {
    id: "box-offline",
    label: "Box offline",
    apply: (s) => {
      s.box.status = "OFFLINE";
    },
  },
  {
    id: "feeder-blocked",
    label: "Feeder blocked",
    apply: (s) => {
      s.feeders.Octavius.problem = "blocked";
      s.feeders.Octavius.eatMin = 0;
      s.litterToday.Maui = 0;
    },
  },
  {
    id: "food-low",
    label: "Food low",
    apply: (s) => {
      s.feeders.Mipha.foodLow = true;
    },
  },
  {
    id: "feeder-offline",
    label: "Feeder offline",
    apply: (s) => {
      s.feeders.Mipha.online = false;
    },
  },
  {
    id: "roomba-bin",
    label: "Roomba bin full",
    apply: (s) => {
      s.roomba.binFull = true;
    },
  },
  {
    id: "roomba-stuck",
    label: "Roomba stuck",
    apply: (s) => {
      Object.assign(s.roomba, { state: "stuck", ranHoursAgo: 0.3, battery: 61 });
    },
  },
  {
    id: "roomba-cleaning",
    label: "Roomba cleaning",
    apply: (s) => {
      Object.assign(s.roomba, { state: "cleaning", ranHoursAgo: 0.2, battery: 84 });
    },
  },
  {
    id: "roomba-unreachable",
    label: "Roomba unreachable",
    apply: (s) => {
      s.roomba.phase = "unreachable";
    },
  },
  {
    id: "roomba-unset",
    label: "Roomba not set up",
    apply: (s) => {
      s.roomba.phase = "unconfigured";
    },
  },
  {
    id: "disconnected",
    label: "Server down",
    apply: (s) => {
      s.connection = "down";
    },
  },
  {
    id: "stale",
    label: "Stale data",
    apply: (s) => {
      s.reportAgeMin = 48;
    },
  },
  {
    id: "integration-error",
    label: "Petlibro login error",
    apply: (s) => {
      s.integrationError = "petlibro";
    },
  },
  {
    id: "everything",
    label: "Everything wrong",
    apply: (s) => {
      Object.assign(s.box, {
        drawer: 100,
        status: "DFS",
        litter: "EMPTY",
        visitMinAgo: 25,
        cleanMinAgo: 190,
        emptiedDaysAgo: 5.2,
      });
      s.feeders.Octavius.problem = "blocked";
      s.feeders.Mipha.foodLow = true;
      Object.assign(s.roomba, { state: "stuck", binFull: true, battery: 23, ranHoursAgo: 0.5 });
      s.integrationError = "petlibro";
    },
  },
];

export function scenario(id) {
  const s = defaults();
  SCENARIOS.find((x) => x.id === id)?.apply(s);
  return s;
}

// ---------- the store ----------

const listeners = new Set();
let active = null; // id of the scenario the settings came from, until something is edited
let settings = load();

function load() {
  // No `location` outside a browser (the read-out tests import this model).
  const fromUrl = globalThis.location ? new URLSearchParams(location.search).get("scenario") : null;
  if (fromUrl && SCENARIOS.some((x) => x.id === fromUrl)) {
    active = fromUrl;
    return scenario(fromUrl);
  }
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (saved?.settings) {
      active = saved.active || null;
      const s = merge(defaults(), saved.settings);
      if (!["snapshot", "generated"].includes(s.historySource)) s.historySource = "snapshot";
      return s;
    }
  } catch {
    /* storage blocked or bad JSON: start from the defaults */
  }
  active = "all-clear";
  return defaults();
}

/** Deep-merge saved values onto the defaults, so new fields get a value after an upgrade. */
function merge(base, saved) {
  Object.entries(saved || {}).forEach(([key, value]) => {
    if (value && typeof value === "object" && !Array.isArray(value) && base[key] && typeof base[key] === "object")
      merge(base[key], value);
    else if (key in base) base[key] = value;
  });
  return base;
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ settings, active }));
  } catch {
    /* fine without */
  }
}

function changed() {
  save();
  listeners.forEach((fn) => fn(settings));
}

export const store = {
  get: () => settings,
  active: () => active,
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Set one field by dotted path, e.g. set("box.drawer", 90). */
  set(path, value) {
    const keys = path.split(".");
    const parent = keys.slice(0, -1).reduce((node, key) => node[key], settings);
    parent[keys.at(-1)] = value;
    active = null;
    changed();
  },
  /** Load a preset. The history source is a viewing choice, not part of the scenario: keep it. */
  useScenario(id) {
    const source = settings.historySource;
    settings = scenario(id);
    settings.historySource = source;
    active = id;
    changed();
  },
};

// ---------- status (what /api/status and the SSE stream send) ----------

const iso = (ms) => new Date(ms).toISOString();
const HOPPER_DISPENSES = 8; // a full hopper lasts about 8 top-ups (live LR4, Nov 2026)
const DISPENSES_PER_DAY = 1.7;

export function statusJson(s = settings, now = Date.now()) {
  const reported = now - s.reportAgeMin * MIN;
  const b = s.box;
  const offline = b.status === "OFFLINE";
  const pct = b.drawer;
  const daysToUsual = (USUAL_EMPTY - pct) / FILL_PER_DAY;
  const daysToFull = (100 - pct) / FILL_PER_DAY;
  const box = {
    device_id: "demo-litter-robot",
    name: "Rocket",
    model: "Litter-Robot 4",
    serial: "DEMO0001",
    online: !offline,
    powered_on: b.status !== "OFF",
    status_code: b.status,
    status_text: STATUS_TEXT[b.status] || b.status,
    waste_drawer_percent: pct,
    waste_drawer_full: pct >= 100,
    waste_drawer_state: pct >= 100 ? "full" : pct < 5 ? "empty" : "partial",
    litter_level_percent: { OPTIMAL: 90, REFILL: 55, EMPTY: 20 }[b.litter],
    litter_level_state: b.litter,
    cat_weight_lbs: CATS[b.lastCat]?.weight ?? null,
    lifetime_cycles: 7400,
    sleeping: b.sleeping,
    last_clean_cycle_at: b.cleanMinAgo == null ? null : iso(now - b.cleanMinAgo * MIN),
    last_cat_detected_at: b.visitMinAgo == null ? null : iso(now - b.visitMinAgo * MIN),
    cats: Object.entries(CATS).map(([name, c]) => ({ name, weight_lbs: c.weight })),
    last_cat: b.lastCat || null,
    last_emptied_at: iso(now - b.emptiedDaysAgo * DAY),
    cycles_since_emptied: Math.round(b.emptiedDaysAgo * 10),
    drawer_fill_rate_per_day: FILL_PER_DAY,
    drawer_usual_empty_percent: USUAL_EMPTY,
    drawer_needs_emptying_at: iso(now + daysToUsual * DAY),
    drawer_full_at: iso(now + daysToFull * DAY),
    hopper_percent: b.hopper,
    hopper_empty: b.hopper <= 0,
    hopper_refilled_at: iso(now - b.emptiedDaysAgo * DAY),
    hopper_dispenses_since_refill: Math.round(((100 - b.hopper) / 100) * HOPPER_DISPENSES),
    hopper_capacity_dispenses: HOPPER_DISPENSES,
    hopper_empty_at: b.hopper > 0 ? iso(now + (((b.hopper / 100) * HOPPER_DISPENSES) / DISPENSES_PER_DAY) * DAY) : null,
    updated_at: iso(reported),
  };
  const feeders = Object.entries(s.feeders).map(([name, f], i) => {
    const problems = [];
    if (f.problem === "blocked") problems.push("dispenser_blocked", "device_error:Foreign objects in the food outlet");
    if (f.problem === "rotor") problems.push("rotor_stuck");
    if (f.problem === "message") problems.push("device_error:Desiccant needs replacing");
    const next = now + f.nextMealHours * HOUR;
    return {
      device_id: `demo-feeder-${i + 1}`,
      name,
      model: "One RFID Smart Feeder",
      online: f.online,
      food_low: f.foodLow,
      battery_percent: null,
      battery_state: "low",
      today_dispensed_portions: 3,
      today_feed_count: 2,
      today_eat_count: Math.round(f.eatMin / 1.5),
      today_eat_seconds: Math.round(f.eatMin * 60),
      last_feed_at: iso(next - 8 * HOUR),
      last_feed_portions: 2,
      next_feed_at: iso(next),
      next_feed_portions: 1,
      desiccant_days_left: 20,
      desiccant_state: "NORMAL",
      problems,
      updated_at: iso(reported),
    };
  });
  /** @type {Record<string, string>} */
  const errors = {};
  if (s.integrationError === "petlibro") errors.petlibro = "Petlibro login failed; retrying in 30 min";
  if (s.integrationError === "litterrobot") errors.litterrobot = "Whisker login failed; retrying in 30 min";
  return {
    litter_boxes: [box],
    feeders,
    errors,
    configured: { litterrobot: true, petlibro: true, roomba: s.roomba.phase !== "unconfigured" },
  };
}

const STATUS_TEXT = {
  RDY: "Ready",
  CCP: "Clean cycle in progress",
  CCC: "Clean cycle complete",
  CD: "Cat detected",
  P: "Paused",
  DF1: "Drawer almost full",
  DF2: "Drawer almost full",
  DFS: "Drawer full",
  SDF: "Drawer full at startup",
  DHF: "Dump and home position fault",
  DPF: "Dump position fault",
  HPF: "Home position fault",
  OTF: "Over torque fault",
  BR: "Bonnet removed",
  CSF: "Cat sensor fault",
  PD: "Pinch detect",
  OFF: "Off",
  OFFLINE: "Offline",
};
export const STATUS_CODES = Object.keys(STATUS_TEXT);

// ---------- Roomba (/api/roomba/status) ----------

export function roombaJson(s = settings, now = Date.now()) {
  const r = s.roomba;
  if (r.phase === "unconfigured") throw httpError(503, "Roomba isn't configured");
  if (r.phase === "unreachable") throw httpError(504, "Roomba didn't answer");
  const errorText = r.state === "stuck" ? "Left wheel is stuck" : r.state === "error" ? "Clean the brushes" : null;
  return {
    device_id: "demo-roomba",
    name: "Geoffrey",
    model: "Roomba i7+",
    software_version: "demo",
    battery_percent: r.battery,
    state: r.state,
    phase: null,
    cycle: null,
    error_code: errorText ? 1 : 0,
    error_text: errorText,
    not_ready_code: 0,
    problems: [],
    bin_present: !r.binMissing,
    bin_full: r.binFull,
    last_mission_started_at: iso(now - r.ranHoursAgo * HOUR),
    last_command: null,
    last_command_at: null,
    last_command_initiator: null,
    last_mission_minutes: 42,
    last_mission_sqft: 410,
    next_scheduled_at: iso(now + r.nextRunHours * HOUR),
    schedule: [],
    fetched_at: iso(now),
  };
}

function httpError(status, detail) {
  const err = new Error(`HTTP ${status}`);
  err.status = status;
  err.detail = detail;
  return err;
}

// ---------- history (the History section and the cat rings' "usual") ----------

/** Small seeded random numbers, so the same day always gets the same history. */
function rand(seed) {
  let state = [...seed].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    return ((state ^= state >>> 16) >>> 0) / 4294967296;
  };
}

const around = (r, mean, spread) => Math.max(0, Math.round(mean + (r() - 0.5) * 2 * spread));

export const history = {
  litterCatsDaily(days, s = settings) {
    const list = dayList(days);
    const today = list.at(-1);
    return list.flatMap((date) =>
      Object.entries(CATS)
        .map(([cat, c]) => {
          const r = rand(`${date}-${cat}-litter`);
          const visits = date === today ? s.litterToday[cat] : around(r, c.litterPerDay, c.litterPerDay > 3 ? 2 : 1);
          return { date, cat, visits, weight_lbs: +(c.weight + (r() - 0.5) * 0.4).toFixed(2) };
        })
        .filter((row) => row.visits > 0),
    );
  },
  litterDaily(days, s = settings) {
    const all = this.litterCatsDaily(days, s);
    return dayList(days).map((date) => {
      const rows = all.filter((row) => row.date === date);
      const visits = rows.reduce((n, r) => n + r.visits, 0);
      const zora = rows.find((r) => r.cat === "Zora");
      return { date, clean_cycles: visits, cat_weight_lbs: zora?.weight_lbs ?? null, weight_readings: visits };
    });
  },
  litterDrawer(days, s = settings, now = Date.now()) {
    // A sawtooth: filling at ~19.5%/day, emptied every ~4.5 days at ~87%.
    const lastEmpty = now - s.box.emptiedDaysAgo * DAY;
    const start = now - days * DAY;
    const period = (USUAL_EMPTY / FILL_PER_DAY) * DAY;
    // Every empty since just after `start`, a period apart, ending with the last one.
    const earlier = Math.max(0, Math.ceil((lastEmpty - start) / period) - 1);
    const emptied = Array.from({ length: earlier + 1 }, (_, index) => lastEmpty - (earlier - index) * period);
    // A reading every 3 hours from `start`, then one now.
    const samples = Array.from(
      { length: Math.floor((now - start) / (3 * HOUR)) + 1 },
      (_, index) => start + index * 3 * HOUR,
    );
    const levels = [
      ...samples.map((time) => {
        const prev = emptied.filter((emptiedAt) => emptiedAt <= time).at(-1);
        const pct =
          prev == null
            ? USUAL_EMPTY - ((emptied[0] - time) / DAY) * FILL_PER_DAY
            : time >= lastEmpty
              ? 3 + (s.box.drawer - 3) * ((time - lastEmpty) / Math.max(HOUR, now - lastEmpty))
              : 3 + ((time - prev) / DAY) * FILL_PER_DAY;
        return { timestamp: iso(time), percent: Math.max(0, Math.round(pct)) };
      }),
      { timestamp: iso(now), percent: s.box.drawer },
    ];
    return {
      current_percent: s.box.drawer,
      current_state: s.box.drawer >= 100 ? "full" : "partial",
      last_emptied_at: iso(lastEmpty),
      days_since_emptied: +s.box.emptiedDaysAgo.toFixed(2),
      cycles_since_emptied: Math.round(s.box.emptiedDaysAgo * 10),
      fill_rate_per_day: FILL_PER_DAY,
      usual_empty_percent: USUAL_EMPTY,
      needs_emptying_at: iso(now + ((USUAL_EMPTY - s.box.drawer) / FILL_PER_DAY) * DAY),
      full_at: iso(now + ((100 - s.box.drawer) / FILL_PER_DAY) * DAY),
      average_days_between_empties: +(period / DAY).toFixed(1),
      average_cycles_between_empties: 45,
      emptied: emptied
        .filter((t) => t >= start)
        .map((t, i, all) => ({
          device_id: "demo-litter-robot",
          timestamp: iso(t),
          level_before_percent: USUAL_EMPTY,
          clean_cycles: 45,
          days_since_previous: i ? +((t - all[i - 1]) / DAY).toFixed(2) : null,
        })),
      levels,
    };
  },
  feederDaily(name, days) {
    return dayList(days).map((date) => ({ date, portions: 6, feeds: 3 }));
  },
  feederVisitsDaily(name, days, s = settings) {
    const cat = FEEDERS[name];
    const list = dayList(days);
    const today = list.at(-1);
    return list.map((date) => {
      const r = rand(`${date}-${cat}-eat`);
      const min = date === today ? s.feeders[name].eatMin : around(r, CATS[cat].eatMinPerDay, 5);
      return { date, pet_name: cat, visits: Math.max(1, Math.round(min / 1.4)), eating_seconds: Math.round(min * 60) };
    });
  },
  insights(days) {
    return {
      days,
      cats: [
        insightFor("Maui", {
          visits: 2 * days,
          median: 15.5,
          p25: 4,
          p75: 22,
          maxHour: 26,
          meals: 14 * days,
          shares: [0.18, 0.41, 0.55, 0.68, 0.82],
        }),
        insightFor("Zora", {
          visits: 8 * days,
          median: 2.5,
          p25: 1.8,
          p75: 3.4,
          maxHour: 8,
          meals: 16 * days,
          shares: [0.45, 0.58, 0.69, 0.78, 0.9],
        }),
      ],
    };
  },
};

function insightFor(name, o) {
  const r = rand(`${name}-insight`);
  // Hour bins, then 10-minute bins around meals; built in this order so `r` gives the same numbers.
  const histogram = Array.from({ length: o.maxHour }, (_, hr) => {
    const peak = Math.exp(-((hr + 0.5 - o.median) ** 2) / (2 * (o.p75 - o.p25 + 1) ** 2));
    return { from_hours: hr, to_hours: hr + 1, count: Math.round(peak * o.visits * 0.25 + r() * 2) };
  });
  const windows = [15, 30, 60, 90, 120];
  const chance = [0.15, 0.29, 0.5, 0.64, 0.75];
  const bins = Array.from({ length: 24 }, (_, index) => {
    const minute = -120 + index * 10;
    const after = minute >= 0 ? Math.exp(-minute / 40) * 3 : 0;
    return { from_minutes: minute, count: Math.round(((1 + after) * o.visits) / 30 + r() * 2) };
  });
  return {
    name,
    litter_gaps: { visits: o.visits, median_hours: o.median, p25_hours: o.p25, p75_hours: o.p75, histogram },
    meal_timing: {
      litter_visits: o.visits,
      meals: o.meals,
      median_minutes_after_meal: name === "Zora" ? 22 : 35,
      after_meal: windows.map((w, i) => ({ within_minutes: w, share: o.shares[i], chance: chance[i] })),
      offsets: { bin_minutes: 10, bins, expected_per_bin: +(o.visits / 24).toFixed(2) },
    },
  };
}
