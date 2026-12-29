// @ts-check
// Read-outs: what each card says. Every rule that turns device data into words, levels and
// 0–1 fractions lives here; the cards only draw what these return. Pure: no DOM, and every
// time-dependent rule takes `now`. See CONTEXT.md ("Read-out", "Attention item").

import { clock, dayClock, number, shortIn, toDate } from "./format.js";

/** @typedef {import("./types.js").LitterBox} LitterBox */
/** @typedef {import("./types.js").Feeder} Feeder */
/** @typedef {import("./types.js").Status} Status */
/** @typedef {import("./types.js").RoombaStatus} RoombaStatus */
/** @typedef {import("./types.js").RoombaWatch} RoombaWatch */

const MIN = 60_000;
/** The box waits this long after the last visit before it cleans. */
export const CLEAN_WAIT_MIN = 10;
/** A clean should have started by now; if not, something is wrong. */
export const CLEAN_OVERDUE_MIN = 20;
export const DRAWER_FULL_PERCENT = 95;
/** The hopper estimate counts as low at or under this. */
export const HOPPER_LOW_PERCENT = 25;
/** The least the hopper is drawn at until a dispense shows it's out. */
const NEARLY_EMPTY_FILL = 0.05;
/** Device reports older than this are shown as stale. */
export const STALE_MIN = 30;

// Status codes where the box can't work until someone steps in.
/** @type {Record<string, [name: string, hint: string]>} */
const FAULTS = {
  BR: ["Bonnet removed", "Put the bonnet back on."],
  CSF: ["Cat sensor fault", "Wipe the sensor and restart the box."],
  SCF: ["Cat sensor fault at startup", "Wipe the sensor and restart the box."],
  DHF: ["Dump and home position fault", "Check the globe for clumps, then power-cycle it."],
  DPF: ["Dump position fault", "Check the globe for clumps, then power-cycle it."],
  HPF: ["Home position fault", "Check the globe for clumps, then power-cycle it."],
  OTF: ["Globe is jammed", "Clear anything stuck in the globe."],
  PD: ["Pinch detected", "Check the globe opening is clear."],
  SPF: ["Pinch detected at startup", "Check the globe opening is clear."],
};

/** @param {string | null | undefined} code */
const faultOf = (code) => (code ? FAULTS[code] : undefined);

/** Feeder problem codes that mean food can't come out. */
const BLOCKING = new Set(["dispenser_blocked", "rotor_stuck", "lid_blocked", "stopped_working"]);

/** @param {string | null | undefined} iso */
const ms = (iso) => (iso ? Date.parse(iso) : null);

/** "Today 7 PM" → "today 7 PM" inside a sentence. @param {string} text */
const lowerDay = (text) => text.replace(/^(Today|Tomorrow|Yesterday) /, (word) => word.toLowerCase());

/** "57 min ago" stays on one line, so a narrow card wraps before it, not inside it. @param {string} text */
const keep = (text) => text.replace(/ /g, " ");

/** @param {number} first @param {number} second */
function sameDay(first, second) {
  const firstDate = new Date(first);
  const secondDate = new Date(second);
  return (
    firstDate.getFullYear() === secondDate.getFullYear() &&
    firstDate.getMonth() === secondDate.getMonth() &&
    firstDate.getDate() === secondDate.getDate()
  );
}

// ---------- shared wording ----------

/** @param {number | null | undefined} minutes */
export function agoText(minutes) {
  if (minutes == null) return "never";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}

/** "Last clean 10:32 AM (35 min ago)", or "Yesterday 9:10 PM" / "Sat 4:02 PM" for older ones. */
export function lastCleanText(/** @type {LitterBox} */ box, now = Date.now()) {
  const at = ms(box.last_clean_cycle_at);
  if (at == null) return "No clean on record";
  const when = sameDay(at, now) ? clock(at) : dayClock(at, now);
  return `Last clean ${when} (${agoText(Math.round((now - at) / MIN))})`;
}

/** "57m ago" style hours for the insights: "45m", "3.5h", "12h". @param {number | null | undefined} value */
export function hours(value) {
  if (value == null) return "—";
  return value < 1 ? `${Math.round(value * 60)}m` : `${number(value, value < 10 ? 1 : 0)}h`;
}

// ---------- litter box state ----------

/**
 * @typedef {object} Cycle
 * @property {"clean" | "running" | "waiting" | "overdue" | "unknown"} kind
 *   clean = cleaned since the last visit
 * @property {number | null} sinceVisit minutes
 * @property {number | null} sinceClean minutes
 * @property {number} [minutesLeft] while waiting
 */

/** Where the clean cycle is relative to the last visit. @returns {Cycle} */
export function cycleState(/** @type {LitterBox} */ box, now = Date.now()) {
  const visit = ms(box.last_cat_detected_at);
  const clean = ms(box.last_clean_cycle_at);
  const sinceVisit = visit ? Math.round((now - visit) / MIN) : null;
  const sinceClean = clean ? Math.round((now - clean) / MIN) : null;
  if (box.status_code === "CCP" || box.status_code === "EC") return { kind: "running", sinceVisit, sinceClean };
  if (visit == null || sinceVisit == null || (clean != null && clean >= visit)) {
    return { kind: visit == null && clean == null ? "unknown" : "clean", sinceVisit, sinceClean };
  }
  if (box.status_code === "CD") return { kind: "waiting", sinceVisit, sinceClean, minutesLeft: CLEAN_WAIT_MIN };
  if (sinceVisit < CLEAN_WAIT_MIN)
    return { kind: "waiting", sinceVisit, sinceClean, minutesLeft: CLEAN_WAIT_MIN - sinceVisit };
  if (sinceVisit <= CLEAN_OVERDUE_MIN) return { kind: "waiting", sinceVisit, sinceClean, minutesLeft: 0 };
  return { kind: "overdue", sinceVisit, sinceClean };
}

/** The drawer: full, past its usual emptying level/time, or fine. @returns {"ok" | "due" | "full"} */
export function drawerLevel(/** @type {LitterBox} */ box, now = Date.now()) {
  const pct = box.waste_drawer_percent ?? 0;
  const due = ms(box.drawer_needs_emptying_at);
  if (box.waste_drawer_full || box.waste_drawer_state === "full" || pct >= DRAWER_FULL_PERCENT) return "full";
  if ((due && due <= now) || (box.drawer_usual_empty_percent && pct >= box.drawer_usual_empty_percent)) return "due";
  return "ok";
}

/**
 * The robot's litter percentage isn't reliable, so the dashboard only says Good or Needs refill.
 * @returns {"good" | "refill" | "empty"}
 */
export function litterLevel(/** @type {LitterBox} */ box) {
  const state = box.litter_level_state;
  if (state === "EMPTY") return "empty";
  if (state === "REFILL" || state === "LOW") return "refill";
  return "good";
}

/** @param {Feeder} feeder */
export const isBlocked = (feeder) =>
  (feeder.problems || []).some((problem) => BLOCKING.has(problem) || String(problem).startsWith("device_error"));

/** Plain-language Roomba state. @param {RoombaStatus | null | undefined} roomba */
export function roombaState(roomba) {
  switch (roomba?.state) {
    case "stuck":
      return { word: "Stuck", tone: "critical" };
    case "error":
      return { word: "Needs attention", tone: "critical" };
    case "cleaning":
      return { word: "Cleaning now", tone: "info" };
    case "paused":
      return { word: "Paused", tone: "info" };
    case "returning":
      return { word: "Heading home", tone: "info" };
    case "charging":
      return { word: "Docked", tone: "ok" };
    case "docked":
      return { word: "Docked", tone: "ok" };
    case "idle":
      return { word: "Off the dock", tone: "info" };
    default:
      return { word: "Status unknown", tone: "info" };
  }
}

// ---------- attention ----------

/**
 * Something that needs a person.
 * @typedef {object} AttentionItem
 * @property {"critical" | "warning"} level
 * @property {string} icon pictogram name
 * @property {string} title
 * @property {string} hint
 * @property {"litter" | "feeder" | "roomba"} source
 * @property {string | null} [cat] the one cat it's about, shown as their portrait
 */

/** @returns {AttentionItem[]} */
export function litterProblems(/** @type {LitterBox} */ box, now = Date.now()) {
  /** @type {AttentionItem[]} */
  const out = [];
  /** @type {(level: AttentionItem["level"], icon: string, title: string, hint: string) => void} */
  const add = (level, icon, title, hint) => {
    out.push({ level, icon, title, hint, source: "litter" });
  };
  const code = box.status_code;
  const fault = faultOf(code);

  if (box.online === false || code === "OFFLINE") {
    add("critical", "wifi", "Litter box is offline", "Check its power and Wi-Fi.");
    return out; // nothing else about it can be trusted
  }
  if (box.powered_on === false || code === "OFF")
    add("critical", "alert", "Litter box is switched off", "Turn it on at the box or in the Whisker app.");

  if (fault) add("critical", "alert", fault[0], fault[1]);
  else if (code === "P")
    add("warning", "pause", "Clean cycle is paused", "A cat may be in the way. It should resume on its own.");

  const cycle = cycleState(box, now);
  const drawer = drawerLevel(box, now);
  const pct = box.waste_drawer_percent ?? 0;
  if (drawer === "full" || code === "DFS" || code === "SDF") {
    const visited = cycle.kind !== "clean" && cycle.sinceVisit != null;
    add(
      "critical",
      "drawer",
      `Waste drawer is full (${number(pct)}%)`,
      visited
        ? "A cat has visited since the last clean, and the box won't clean until you empty the drawer."
        : "The box won't clean until you empty the drawer.",
    );
  } else if (code === "DF1" || code === "DF2") {
    add("warning", "drawer", "Waste drawer is almost full", "Empty it before the next few cycles.");
  } else if (drawer === "due") {
    const usual = box.drawer_usual_empty_percent;
    add(
      "warning",
      "drawer",
      `Time to empty the drawer (${number(pct)}%)`,
      usual ? `You usually empty it at ${number(usual)}%.` : `It's at ${number(pct)}%.`,
    );
  }

  // A full drawer already explains a missed clean, so don't list both.
  if (cycle.kind === "overdue" && drawer !== "full" && !fault && !box.sleeping) {
    add(
      "critical",
      "broom",
      "Clean cycle didn't run",
      `Last visit was ${cycle.sinceVisit} min ago. It should start ${CLEAN_WAIT_MIN} min after a visit. ${lastCleanText(box, now)}.`,
    );
  }

  const litter = litterLevel(box);
  if (litter === "empty") add("critical", "litter", "Out of litter", "Refill the box.");
  else if (litter === "refill")
    add("warning", "litter", "Litter needs a refill", "Top it up, or check the hopper isn't empty.");
  if (box.hopper_stalled) {
    const last = toDate(box.hopper_last_dispensed_at);
    add(
      "warning",
      "litter",
      "Hopper has stopped dispensing",
      `No litter added in ${number(box.hopper_cycles_since_dispense)} clean cycles${
        last ? ` (last: ${dayClock(last, now)})` : ""
      }. Check it for a jam, that it's seated properly, and that it has litter.`,
    );
  } else if (litter === "good" && box.hopper_empty)
    add(
      "warning",
      "litter",
      "Hopper is likely out of litter",
      "Refill it. A top-up since the last refill read low, which usually means the hopper has run out.",
    );
  return out;
}

/** "the 7:00 PM" today, "tomorrow's 1:00 AM", or "the Sun 7:00 PM" further out. @param {string} at @param {number} now */
function mealWhen(at, now) {
  const when = dayClock(at, now);
  if (when.startsWith("Today ")) return `the ${when.slice(6)}`;
  if (when.startsWith("Tomorrow ")) return `tomorrow's ${when.slice(9)}`;
  return `the ${when}`;
}

/**
 * A feeder can report the same blockage twice (a problem code and a device-error message), so
 * they fold into one item: the code sets the title, the message the hint. `cats` are the cats
 * that eat there; with one, the item is about that cat.
 * @param {Feeder} feeder @param {string[]} [cats] @returns {AttentionItem[]}
 */
export function feederProblems(feeder, cats = [], now = Date.now()) {
  /** @type {AttentionItem[]} */
  const out = [];
  const cat = cats.length === 1 ? cats[0] : null;
  const whose = cat ? `${cat}'s feeder` : `${feeder.name} feeder`;
  /** @type {(level: AttentionItem["level"], icon: string, title: string, hint: string) => void} */
  const add = (level, icon, title, hint) => {
    out.push({ level, icon, title, hint, source: "feeder", cat });
  };
  if (feeder.online === false) {
    add("warning", "wifi", `${whose} is offline`, "Check its power and Wi-Fi.");
    return out;
  }
  const codes = (feeder.problems || []).map(String);
  const message = codes
    .find((code) => code.startsWith("device_error:"))
    ?.slice("device_error:".length)
    .trim();
  const blocked = codes.some((code) => BLOCKING.has(code));
  if (blocked || message) {
    const detail = message ? `${feeder.name} reports ${message.toLowerCase()}.` : `${feeder.name} can't dispense food.`;
    const meal = feeder.next_feed_at ? ` Clear it before ${mealWhen(feeder.next_feed_at, now)} meal.` : "";
    add("warning", "bowlEmpty", blocked ? `${whose} is blocked` : `${whose} reported a problem`, detail + meal);
  }
  if (feeder.food_low) add("warning", "bowlEmpty", `${whose} is low on food`, "Top up the hopper.");
  return out;
}

/** @param {RoombaStatus | null | undefined} roomba @returns {AttentionItem[]} */
export function roombaProblems(roomba) {
  if (!roomba) return [];
  /** @type {AttentionItem[]} */
  const out = [];
  const who = roomba.name || "it";
  /** @type {(level: AttentionItem["level"], icon: string, title: string, hint: string) => void} */
  const add = (level, icon, title, hint) => {
    out.push({ level, icon, title, hint, source: "roomba" });
  };
  const err = roomba.error_text && roomba.error_text !== "Error" ? roomba.error_text : null;
  if (roomba.state === "stuck")
    add("critical", "robot", "Roomba is stuck", err || `Check under ${who} and around the wheels.`);
  else if (roomba.state === "error")
    add("critical", "robot", "Roomba needs attention", err || `${roomba.name || "It"} reported a problem.`);
  if (roomba.bin_full)
    add(
      "warning",
      "bin",
      "Roomba bin is full",
      `Empty ${roomba.name ? `${roomba.name}'s` : "its"} bin so the next run can finish.`,
    );
  else if (roomba.bin_present === false)
    add("warning", "bin", "Roomba bin is missing", "Put it back before the next run.");
  return out;
}

/**
 * @typedef {object} AttentionReadout
 * @property {"ok" | "warning" | "critical"} level the worst item's level
 * @property {AttentionItem[]} items worst first
 * @property {string} calm what's coming up next, for when nothing needs a person
 */

/**
 * The attention bar: everything that needs a person, worst first.
 * @param {{ status: Status | null, roomba?: RoombaStatus | null, feederCats?: Record<string, string[]> }} input
 * @returns {AttentionReadout}
 */
export function readAttention({ status, roomba = null, feederCats = {} }, now = Date.now()) {
  const items = [
    ...(status?.litter_boxes || []).flatMap((box) => litterProblems(box, now)),
    ...(status?.feeders || []).flatMap((feeder) => feederProblems(feeder, feederCats[feeder.device_id] || [], now)),
    ...roombaProblems(roomba),
  ];
  const rank = { critical: 0, warning: 1 };
  items.sort((first, second) => rank[first.level] - rank[second.level]);
  const box = status?.litter_boxes?.[0];
  const calm = box?.drawer_needs_emptying_at
    ? `Next: empty the drawer by ${lowerDay(dayClock(box.drawer_needs_emptying_at, now))}.`
    : "Nothing needs you right now.";
  return { level: items[0]?.level || "ok", items, calm };
}

// ---------- header: integration errors, last report ----------

/** @param {string} name */
const integrationLabel = (name) => (name === "litterrobot" ? "Litter-Robot" : name === "petlibro" ? "Petlibro" : name);

/** Integration errors and missing setup, one line each. @param {Status} status @returns {string[]} */
export function readErrors(status) {
  const failing = Object.entries(status.errors || {}).map(([name, message]) => `${integrationLabel(name)}: ${message}`);
  const unconfigured = Object.entries(status.configured || {})
    // The Roomba row has its own calm "not set up yet" state.
    .filter(([name, ok]) => !ok && name !== "roomba")
    .map(([name]) => `${integrationLabel(name)} isn't configured (see backend/README.md).`);
  return [...failing, ...unconfigured];
}

/** When the devices last reported: the newest update in the status, or null. */
export function readUpdated(/** @type {Status | null} */ status, now = Date.now()) {
  const stamps = [...(status?.litter_boxes || []), ...(status?.feeders || [])]
    .map((device) => Date.parse(device.updated_at))
    .filter(Number.isFinite);
  if (!stamps.length) return null;
  const newest = Math.max(...stamps);
  return { text: `Updated ${clock(newest)}`, stale: now - newest > STALE_MIN * MIN };
}

// ---------- waste drawer card ----------

/**
 * @typedef {object} DrawerReadout
 * @property {"ok" | "due" | "full"} level
 * @property {number} percent
 * @property {number} p ring fill, 0–1
 * @property {number | null} mark the usual emptying level as a notch, 0–1
 * @property {string} ringLabel
 * @property {string} kicker
 * @property {string} when
 * @property {string} sub
 */

/** @returns {DrawerReadout} */
export function readDrawer(/** @type {LitterBox} */ box, now = Date.now()) {
  const percent = Math.max(0, box.waste_drawer_percent ?? 0);
  const usual = box.drawer_usual_empty_percent ?? null;
  const level = drawerLevel(box, now);
  const due = toDate(box.drawer_needs_emptying_at);
  const full = toDate(box.drawer_full_at);
  const kicker =
    level === "full"
      ? "Drawer is full"
      : level === "due"
        ? `Usually emptied at ${number(usual)}%`
        : due
          ? "Empty by"
          : "Waste drawer";
  const when =
    level === "full"
      ? "Empty it now"
      : level === "due"
        ? "Empty it today"
        : due
          ? dayClock(due, now)
          : `${number(percent)}% full`;
  const sub =
    level === "full"
      ? "The box has stopped cleaning"
      : [
          full ? `Full ${lowerDay(dayClock(full, now))}` : null,
          box.drawer_fill_rate_per_day ? `fills ~${number(box.drawer_fill_rate_per_day)}% a day` : null,
        ]
          .filter(Boolean)
          .join(" · ");
  return {
    level,
    percent,
    p: percent / 100,
    mark: usual ? usual / 100 : null,
    ringLabel: `Waste drawer ${number(percent)}% full${usual ? `; usually emptied at ${number(usual)}%` : ""}`,
    kicker,
    when,
    sub,
  };
}

// ---------- litter card ----------

/**
 * The hopper has no sensor: the backend estimates it from "Litter Dispensed" activity, assuming
 * it's refilled whenever the drawer is emptied.
 * @typedef {object} HopperReadout
 * @property {"ok" | "low" | "empty"} level
 * @property {number} p ring fill, 0–1
 * @property {string} label
 * @property {string} text
 * @property {string} why how the estimate is made, for a tooltip
 */

/** @returns {HopperReadout | null} */
function readHopper(/** @type {LitterBox} */ box, now = Date.now()) {
  const pct = box.hopper_percent;
  if (pct == null) return null;
  const empty = !!box.hopper_empty;
  const out = toDate(box.hopper_empty_at);
  const level = empty ? "empty" : pct <= HOPPER_LOW_PERCENT ? "low" : "ok";
  // The usual number of dispenses is used up, but none has read low yet.
  const nearlyEmpty = !empty && pct <= 0;
  const text = box.hopper_stalled
    ? "Hopper isn't dispensing: check it"
    : empty
      ? "Hopper is likely out: refill it"
      : nearlyEmpty
        ? "Hopper is nearly empty"
        : `Hopper ~${number(pct)}%${out ? ` · lasts to ${lowerDay(dayClock(out, now))}` : ""}`;
  const refilled = toDate(box.hopper_refilled_at);
  const why = `Estimate: the hopper has no sensor. Assumes it was refilled when the drawer was last emptied${
    refilled ? ` (${dayClock(refilled, now)})` : ""
  }; ${box.hopper_dispenses_since_refill ?? 0} of about ${number(box.hopper_capacity_dispenses)} dispenses used since.`;
  return {
    level,
    p: empty ? 0 : Math.max(NEARLY_EMPTY_FILL, pct / 100),
    text,
    why,
    label: empty
      ? "Litter hopper is likely empty (estimate)"
      : nearlyEmpty
        ? "Litter hopper is nearly empty (estimate)"
        : `Litter hopper about ${number(pct)}% full (estimate)`,
  };
}

/**
 * @typedef {object} LitterReadout
 * @property {"good" | "refill" | "empty"} level
 * @property {boolean} low
 * @property {string} word
 * @property {string} sub
 * @property {number} fill how full to draw the tub, 0–1
 * @property {string | null} tubLabel the tub drawing's label; null when the hopper ring carries it
 * @property {HopperReadout | null} hopper
 */

/** @returns {LitterReadout} */
export function readLitter(/** @type {LitterBox} */ box, now = Date.now()) {
  const level = litterLevel(box);
  const low = level !== "good";
  const hopper = readHopper(box, now);
  return {
    level,
    low,
    hopper,
    word: level === "empty" ? "Empty" : low ? "Needs refill" : "Good",
    sub:
      level === "empty"
        ? "Refill the box"
        : low
          ? "Top it up, or check the hopper"
          : hopper
            ? hopper.text
            : "The level sensor reads optimal",
    // The robot's own low reading wins; otherwise the hopper estimate; otherwise full.
    fill: low ? 0.3 : hopper ? hopper.p : 1,
    tubLabel: low ? "Litter is low and needs a refill" : hopper ? null : "Litter level is good",
  };
}

// ---------- cleaning card ----------

/**
 * One row of the Cleaning card.
 * @typedef {object} CleaningRow
 * @property {"ok" | "info" | "warning" | "critical"} kind
 * @property {string} label
 * @property {string} title
 * @property {string | null} sub
 * @property {string | null} [short] a shorter sub for narrow cards
 * @property {string | null} [cat] the cat in the row's picture
 */

/** The raw API properties History shows, in this order. The backend saves more than these. */
const SHOWN_PROPERTIES = ["litterLevel", "optimalLitterLevel", "litterLevelState", "DFILevelMM"];

/**
 * The litter box's raw sensor values. Names stay as the API has them.
 * @returns {{ name: string, value: string }[]}
 */
export function readProperties(/** @type {LitterBox} */ box) {
  const properties = box.api_properties || {};
  return SHOWN_PROPERTIES.filter((name) => name in properties).map((name) => ({
    name,
    value: String(properties[name] ?? "—"),
  }));
}

/** @returns {CleaningRow} */
function readBoxRow(/** @type {LitterBox} */ box, now = Date.now()) {
  const cycle = cycleState(box, now);
  const drawer = drawerLevel(box, now);
  const cat = box.last_cat || null;
  const visited = cycle.sinceVisit != null ? `${cat || "A cat"} visited ${agoText(cycle.sinceVisit)}` : null;
  const code = box.status_code;
  const fault = faultOf(code)?.[0];
  /** Whenever it isn't cleaning as it should, say when it last did. @param {(string | null)[]} why */
  const stuck = (...why) => {
    const last = lastCleanText(box, now);
    const parts = why.filter(Boolean);
    return parts.length ? [...parts, last[0].toLowerCase() + last.slice(1)].join(" · ") : last;
  };
  /** @type {[string, string | null, CleaningRow["kind"]]} */
  let row;
  if (box.online === false || code === "OFFLINE") row = ["Offline", stuck(), "critical"];
  else if (box.powered_on === false || code === "OFF") row = ["Switched off", stuck(), "critical"];
  else if (fault) row = ["Not cleaning", stuck(fault, visited), "critical"];
  else if (drawer === "full") row = ["Not cleaning", stuck("Waiting for the drawer", visited), "critical"];
  else if (cycle.kind === "running") row = ["Cleaning now", visited, "info"];
  else if (cycle.kind === "waiting")
    row = [cycle.minutesLeft ? `Cleans in ${cycle.minutesLeft} min` : "Cleaning soon", visited, "info"];
  else if (cycle.kind === "overdue") row = ["Clean didn't run", stuck(visited), "critical"];
  else if (cycle.sinceClean != null)
    row = [`Cleaned ${keep(agoText(cycle.sinceClean))}`, cat ? `After ${cat}'s visit` : visited, "ok"];
  else row = ["No clean yet", null, "info"];
  let [title, sub, kind] = row;
  if (box.sleeping) sub = [sub, "sleep mode"].filter(Boolean).join(" · ");
  return { kind, label: "Litter box", title, sub, cat };
}

/** @returns {CleaningRow} */
function readRoombaRow(/** @type {RoombaWatch | null} */ rb, now = Date.now()) {
  const roomba = rb?.data;
  const label = roomba?.name ? `Roomba · ${roomba.name}` : "Roomba";
  if (rb?.phase === "unconfigured")
    return { kind: "info", label, title: "Not set up", sub: "Add its address and password to the backend settings" };
  if (!roomba) {
    return rb?.phase === "error"
      ? { kind: "warning", label, title: "Can't reach it", sub: "It may be asleep or off Wi-Fi" }
      : { kind: "info", label, title: "Checking…", sub: null };
  }
  const st = roombaState(roomba);
  const last = toDate(roomba.last_mission_started_at) || toDate(roomba.last_command_at);
  const cleaning = roomba.state === "cleaning";
  const critical = st.tone === "critical";
  const title = cleaning
    ? "Cleaning now"
    : critical
      ? st.word
      : last
        ? `Ran ${keep(agoText(Math.round((now - last.getTime()) / MIN)))}`
        : "No runs yet";
  const bin = roomba.bin_full ? "bin full" : roomba.bin_present === false ? "bin missing" : "bin OK";
  const unreachable = rb?.failure ? "can't reach it now" : null;
  const bits = [];
  if (last && !cleaning) bits.push(sameDay(last.getTime(), now) ? clock(last) : dayClock(last, now));
  if (!cleaning && !critical) bits.push(st.word.toLowerCase());
  if (roomba.battery_percent != null) bits.push(`${number(roomba.battery_percent)}%`);
  bits.push(bin);
  const next = toDate(roomba.next_scheduled_at);
  if (next && next.getTime() > now) bits.push(`next in ${shortIn(next, now)}`);
  if (unreachable) bits.push(unreachable);
  // Narrow cards show only what it's doing and the bin.
  const short = [!cleaning && !critical ? st.word : null, bin, unreachable].filter(Boolean).join(" · ");
  const kind = critical
    ? "critical"
    : roomba.bin_full || roomba.bin_present === false
      ? "warning"
      : cleaning
        ? "info"
        : "ok";
  return { kind, label, title, sub: bits.join(" · "), short };
}

/** The Cleaning card: the litter box's cycle and the Roomba. */
export function readCleaning(
  /** @type {LitterBox | null} */ box,
  /** @type {RoombaWatch | null} */ roomba,
  now = Date.now(),
) {
  return { box: box ? readBoxRow(box, now) : null, roomba: readRoombaRow(roomba, now) };
}

// ---------- cat cards ----------

/**
 * Each cat's day so far and their usual day (mean of the other days in range).
 * @typedef {object} CatStats
 * @property {number | null} [usualEatMin]
 * @property {number | null} [litterToday]
 * @property {number | null} [usualLitter]
 */

/**
 * @typedef {object} StatRing
 * @property {string} value
 * @property {string} unit
 * @property {number} p today against the usual day, 0–1 (can pass 1)
 * @property {string} label
 */

/**
 * @typedef {object} CatReadout
 * @property {string} name
 * @property {Feeder | null} feeder the feeder this cat eats at
 * @property {boolean} blocked that feeder can't dispense
 * @property {StatRing} eat
 * @property {StatRing} litter
 * @property {string | null} nextMeal
 */

/** @param {number | null | undefined} value @param {number | null | undefined} usual */
const ratio = (value, usual) => (value == null ? 0 : usual ? value / usual : value > 0 ? 1 : 0);

/** @returns {CatReadout} */
function readCat(
  /** @type {string} */ name,
  /** @type {Feeder | null} */ feeder,
  /** @type {number | null} */ eat,
  /** @type {CatStats} */ stats,
) {
  const litter = stats.litterToday ?? null;
  return {
    name,
    feeder,
    blocked: feeder ? isBlocked(feeder) : false,
    eat: {
      value: eat == null ? "—" : number(eat),
      unit: "min",
      p: ratio(eat, stats.usualEatMin),
      label:
        eat == null
          ? "No feeder data"
          : `${number(eat)} minutes eating today${stats.usualEatMin ? `, of about ${number(stats.usualEatMin)} usually` : ""}`,
    },
    litter: {
      value: litter == null ? "—" : number(litter),
      unit: litter === 1 ? "visit" : "visits",
      p: ratio(litter, stats.usualLitter),
      label:
        litter == null
          ? "No litter data"
          : `${number(litter)} litter box visits today${stats.usualLitter ? `, of about ${number(stats.usualLitter, 1)} usually` : ""}`,
    },
    nextMeal: feeder?.next_feed_at ? `Next meal ${clock(feeder.next_feed_at)}` : null,
  };
}

/**
 * One read-out per cat: cats seen at a feeder first (in feeder order), then litter-only cats by
 * name. Eating time is only known per cat when a feeder serves one cat.
 * @param {{ boxes: LitterBox[], feeders: Feeder[], feederCats: Record<string, string[]>, catStats: Record<string, CatStats> }} input
 * @returns {CatReadout[]}
 */
export function readCats({ boxes, feeders, feederCats, catStats }) {
  const stats = (/** @type {string} */ cat) => catStats[cat] || {};
  const atFeeders = feeders.flatMap((feeder) => {
    const cats = feederCats[feeder.device_id] || [];
    const eat = cats.length === 1 && feeder.today_eat_seconds != null ? feeder.today_eat_seconds / 60 : null;
    return cats.map((cat) => readCat(cat, feeder, eat, stats(cat)));
  });
  const seen = new Set(atFeeders.map((read) => read.name));
  const litterOnly = [...new Set(boxes.flatMap((box) => (box.cats || []).map((cat) => cat.name)))]
    .sort()
    .filter((cat) => !seen.has(cat))
    .map((cat) => readCat(cat, null, null, stats(cat)));
  return [...atFeeders, ...litterOnly];
}

// ---------- History ----------

/**
 * A fact for the History header: text runs, some emphasized.
 * @typedef {{ text: string, strong?: boolean }[]} Fact
 */

/**
 * The pattern facts in the History header.
 * @param {{ litter: { daily: { clean_cycles: number }[], drawer: { average_days_between_empties?: number | null } }[], insights: any }} input
 * @param {number} days
 * @returns {Fact[]}
 */
export function readPatterns({ litter, insights }, days) {
  const strong = (/** @type {string} */ text) => ({ text, strong: true });
  /** @type {Fact[]} */
  const facts = litter.flatMap(({ daily, drawer }) => {
    const cycles = daily.reduce((total, day) => total + day.clean_cycles, 0) / days;
    const emptied = drawer.average_days_between_empties
      ? [[{ text: "Drawer emptied every " }, strong(`${number(drawer.average_days_between_empties, 1)} days`)]]
      : [];
    return [[strong(number(cycles, cycles < 10 ? 1 : 0)), { text: " cleans a day" }], ...emptied];
  });
  /** @type {any[]} */
  const cats = insights?.cats || [];
  const gaps = cats.filter((cat) => cat.litter_gaps);
  if (gaps.length) {
    facts.push(
      gaps.flatMap((cat, index) => [
        ...(index ? [{ text: ", " }] : []),
        { text: `${cat.name} visits every ` },
        strong(hours(cat.litter_gaps.median_hours)),
      ]),
    );
  }
  const ratios = cats
    .map((cat) => {
      const within15 = cat.meal_timing?.after_meal.find((/** @type {any} */ entry) => entry.within_minutes === 15);
      return within15 && within15.chance ? within15.share / within15.chance : null;
    })
    .filter((value) => value != null);
  if (ratios.length && ratios.every((value) => value >= 1.5)) {
    const avg = ratios.reduce((sum, value) => sum + value, 0) / ratios.length;
    facts.push([
      { text: ratios.length > 1 ? "Both " : "" },
      strong(`~${number(avg)}×`),
      { text: " likelier to use the box after eating" },
    ]);
  }
  return facts.map((fact) => fact.filter((part) => part.text));
}

/**
 * Data for one small insight chart.
 * @typedef {object} MiniChart
 * @property {string[]} categories
 * @property {string[]} labels
 * @property {string[]} titles
 * @property {number[]} values
 * @property {((i: number) => boolean)} [labelFilter]
 */

/**
 * "Between litter visits": per cat, the median gap and the gaps' histogram (share of all gaps, %).
 * @param {any[]} cats insights.cats
 * @returns {{ name: string, headline: string, sub: string, chart: MiniChart }[]}
 */
export function readGaps(cats) {
  const label = (/** @type {any} */ bin) => (bin.to_hours == null ? `${bin.from_hours}h+` : `${bin.from_hours}`);
  return cats
    .filter((cat) => cat.litter_gaps)
    .map((cat) => {
      const gaps = cat.litter_gaps;
      /** @type {any[]} */
      const bins = gaps.histogram;
      const total = bins.reduce((sum, bin) => sum + bin.count, 0) || 1;
      return {
        name: cat.name,
        headline: hours(gaps.median_hours),
        sub: `usually ${hours(gaps.p25_hours)}–${hours(gaps.p75_hours)}`,
        chart: {
          categories: bins.map(label),
          labels: bins.map(label),
          titles: bins.map((bin) =>
            bin.to_hours == null ? `${bin.from_hours} h or more` : `${bin.from_hours}–${bin.to_hours} h apart`,
          ),
          values: bins.map((bin) => (bin.count / total) * 100),
        },
      };
    });
}

/**
 * "Litter after meals": per cat, how much likelier a litter visit is within 15 min of eating
 * than by chance, and visits around meals relative to chance (1× = chance).
 * @param {any[]} cats insights.cats
 * @returns {{ name: string, ratio: string, sub: string, chart: MiniChart }[]}
 */
export function readMeals(cats) {
  return cats
    .filter((cat) => cat.meal_timing)
    .map((cat) => {
      const timing = cat.meal_timing;
      const w15 = timing.after_meal.find((/** @type {any} */ entry) => entry.within_minutes === 15);
      const likelihood = w15 && w15.chance ? w15.share / w15.chance : null;
      /** @type {any[]} */
      const bins = timing.offsets.bins;
      const expected = timing.offsets.expected_per_bin || 1;
      const label = (/** @type {any} */ bin) =>
        bin.from_minutes === 0 ? "meal" : `${bin.from_minutes > 0 ? "+" : "−"}${Math.abs(bin.from_minutes) / 60}h`;
      return {
        name: cat.name,
        ratio: likelihood ? number(likelihood, 1) : "—",
        sub: w15 ? `${number(w15.share * 100)}% within 15 min of eating · chance ${number(w15.chance * 100)}%` : "",
        chart: {
          categories: bins.map((bin) => String(bin.from_minutes)),
          labels: bins.map(label),
          labelFilter: (/** @type {number} */ index) => bins[index].from_minutes % 60 === 0,
          titles: bins.map((bin) => {
            const start = bin.from_minutes;
            const end = start + timing.offsets.bin_minutes;
            return start >= 0 ? `${start}–${end} min after a meal` : `${-end}–${-start} min before a meal`;
          }),
          values: bins.map((bin) => bin.count / expected),
        },
      };
    });
}
