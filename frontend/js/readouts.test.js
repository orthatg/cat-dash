// @ts-check
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FEEDERS, SCENARIOS, roombaJson, scenario, statusJson } from "../demo/model.js";
import {
  CLEAN_OVERDUE_MIN,
  CLEAN_WAIT_MIN,
  DRAWER_FULL_PERCENT,
  HOPPER_LOW_PERCENT,
  litterProblems,
  STALE_MIN,
  cycleState,
  drawerLevel,
  readAttention,
  readCats,
  readCleaning,
  readDrawer,
  readErrors,
  readGaps,
  readLitter,
  readProperties,
  readMeals,
  readPatterns,
  readUpdated,
} from "./readouts.js";

/** @typedef {import("./types.js").LitterBox} LitterBox */
/** @typedef {import("./types.js").Feeder} Feeder */
/** @typedef {import("./types.js").RoombaWatch} RoombaWatch */

const MIN = 60_000;
// A fixed afternoon, so "today" and "tomorrow" wording is stable.
const NOW = new Date(2026, 10, 30, 14, 0).getTime();
const ago = (/** @type {number} */ minutes) => new Date(NOW - minutes * MIN).toISOString();
const ahead = (/** @type {number} */ minutes) => new Date(NOW + minutes * MIN).toISOString();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

// ---------- demo scenarios: every named state, read end to end ----------

/** Everything the page reads for one demo scenario. */
function readScenario(/** @type {string} */ id) {
  const config = scenario(id);
  const status = statusJson(config, NOW);
  /** @type {RoombaWatch} */
  let roomba;
  try {
    roomba = { phase: "ok", data: roombaJson(config, NOW), failure: null };
  } catch (err) {
    const httpError = /** @type {{ status: number }} */ (err);
    roomba =
      httpError.status === 503
        ? { phase: "unconfigured", data: null, failure: null }
        : { phase: "error", data: null, failure: { status: httpError.status } };
  }
  /** @type {Record<string, string[]>} */
  const feederCats = Object.fromEntries(
    status.feeders.map((feeder) => [feeder.device_id, [FEEDERS[/** @type {keyof FEEDERS} */ (feeder.name)]]]),
  );
  const box = status.litter_boxes[0];
  return {
    attention: readAttention({ status, roomba: roomba.data, feederCats }, NOW),
    drawer: readDrawer(box, NOW),
    litter: readLitter(box, NOW),
    cleaning: readCleaning(box, roomba, NOW),
    cats: readCats({ boxes: status.litter_boxes, feeders: status.feeders, feederCats, catStats: {} }),
    errors: readErrors(status),
    updated: readUpdated(status, NOW),
  };
}

/** @typedef {ReturnType<typeof readScenario>} Read */
const titles = (/** @type {Read} */ read) => read.attention.items.map((item) => item.title);

/** @type {Record<string, (r: Read) => void>} */
const expectations = {
  "all-clear": (read) => {
    expect(read.attention.level).toBe("ok");
    expect(read.attention.calm).toMatch(/^Next: empty the drawer by /);
    expect(read.drawer).toMatchObject({ level: "ok", kicker: "Empty by" });
    expect(read.litter).toMatchObject({ level: "good", word: "Good", fill: 0.7 });
    expect(read.cleaning.box).toMatchObject({
      kind: "ok",
      title: "Cleaned 48\u00a0min\u00a0ago",
      sub: "After Zora's visit",
    });
    expect(read.cleaning.roomba).toMatchObject({ kind: "ok", label: "Roomba · Geoffrey" });
    expect(read.errors).toEqual([]);
    expect(read.updated?.stale).toBe(false);
  },
  "drawer-due": (read) => {
    expect(titles(read)).toEqual(["Time to empty the drawer (89%)"]);
    expect(read.attention.level).toBe("warning");
    expect(read.drawer).toMatchObject({ level: "due", when: "Empty it today", kicker: "Usually emptied at 87%" });
  },
  "drawer-full": (read) => {
    expect(titles(read)).toEqual(["Waste drawer is full (100%)"]);
    expect(read.attention.items[0].hint).toMatch(/A cat has visited since the last clean/);
    expect(read.drawer).toMatchObject({ level: "full", when: "Empty it now", sub: "The box has stopped cleaning" });
    expect(read.cleaning.box).toMatchObject({ kind: "critical", title: "Not cleaning" });
    expect(read.cleaning.box?.sub).toMatch(/^Waiting for the drawer · Zora visited 25 min ago · last clean /);
  },
  "litter-refill": (read) => {
    expect(titles(read)).toEqual(["Litter needs a refill"]);
    expect(read.litter).toMatchObject({
      word: "Needs refill",
      low: true,
      fill: 0.3,
      tubLabel: "Litter is low and needs a refill",
    });
  },
  "litter-empty": (read) => {
    expect(titles(read)).toEqual(["Out of litter"]);
    expect(read.attention.level).toBe("critical");
    expect(read.litter).toMatchObject({ word: "Empty", sub: "Refill the box" });
  },
  "hopper-low": (read) => {
    expect(read.attention.level).toBe("ok");
    expect(read.litter.hopper).toMatchObject({ level: "low", p: 0.15 });
    expect(read.litter.fill).toBe(0.15);
  },
  "hopper-empty": (read) => {
    expect(titles(read)).toEqual(["Time to empty the drawer (89%)", "Hopper is likely out of litter"]);
    expect(read.litter.hopper).toMatchObject({ level: "empty", p: 0, text: "Hopper is likely out: refill it" });
    expect(read.litter.fill).toBe(0);
  },
  "hopper-stalled": (read) => {
    expect(titles(read)).toEqual(["Hopper has stopped dispensing"]);
    expect(read.attention.level).toBe("warning");
    expect(read.attention.items[0].hint).toMatch(/^No litter added in 33 clean cycles \(last: /);
    expect(read.litter.hopper?.text).toBe("Hopper isn't dispensing: check it");
  },
  "cleaning-now": (read) => {
    expect(read.attention.level).toBe("ok");
    expect(read.cleaning.box).toMatchObject({ kind: "info", title: "Cleaning now", sub: "Zora visited 11 min ago" });
  },
  "cat-waiting": (read) => {
    expect(read.cleaning.box).toMatchObject({ kind: "info", title: `Cleans in ${CLEAN_WAIT_MIN} min`, cat: "Maui" });
  },
  "clean-overdue": (read) => {
    expect(titles(read)).toEqual(["Clean cycle didn't run"]);
    expect(read.cleaning.box).toMatchObject({ kind: "critical", title: "Clean didn't run" });
  },
  "box-fault": (read) => {
    expect(titles(read)).toEqual(["Dump and home position fault"]);
    expect(read.cleaning.box).toMatchObject({ kind: "critical", title: "Not cleaning" });
  },
  "box-offline": (read) => {
    expect(titles(read)).toEqual(["Litter box is offline"]);
    expect(read.cleaning.box).toMatchObject({ kind: "critical", title: "Offline" });
  },
  "feeder-blocked": (read) => {
    expect(titles(read)).toEqual(["Maui's feeder is blocked"]);
    expect(read.attention.items[0]).toMatchObject({ cat: "Maui", icon: "bowlEmpty" });
    expect(read.attention.items[0].hint).toMatch(
      /^Octavius reports foreign objects in the food outlet\. Clear it before /,
    );
    expect(read.cats.find((cat) => cat.name === "Maui")).toMatchObject({ blocked: true });
    expect(read.cats.find((cat) => cat.name === "Zora")).toMatchObject({ blocked: false });
  },
  "food-low": (read) => expect(titles(read)).toEqual(["Zora's feeder is low on food"]),
  "feeder-offline": (read) => expect(titles(read)).toEqual(["Zora's feeder is offline"]),
  "roomba-bin": (read) => {
    expect(titles(read)).toEqual(["Roomba bin is full"]);
    expect(read.cleaning.roomba).toMatchObject({ kind: "warning", short: "Docked · bin full" });
  },
  "roomba-stuck": (read) => {
    expect(read.attention.items[0]).toMatchObject({
      level: "critical",
      title: "Roomba is stuck",
      hint: "Left wheel is stuck",
    });
    expect(read.cleaning.roomba).toMatchObject({ kind: "critical", title: "Stuck" });
  },
  "roomba-cleaning": (read) => {
    expect(read.cleaning.roomba).toMatchObject({ kind: "info", title: "Cleaning now", short: "bin OK" });
  },
  "roomba-unreachable": (read) => {
    expect(read.cleaning.roomba).toMatchObject({ kind: "warning", title: "Can't reach it" });
  },
  "roomba-unset": (read) => {
    expect(read.cleaning.roomba).toMatchObject({ kind: "info", title: "Not set up" });
  },
  disconnected: (read) => expect(read.attention.level).toBe("ok"), // the connection badge, not a read-out
  stale: (read) => expect(read.updated?.stale).toBe(true),
  "integration-error": (read) => expect(read.errors).toEqual(["Petlibro: Petlibro login failed; retrying in 30 min"]),
  everything: (read) => {
    const levels = read.attention.items.map((item) => item.level);
    expect(levels).toEqual([...levels].sort((first, second) => (first === second ? 0 : first === "critical" ? -1 : 1)));
    expect(titles(read)).toEqual(
      expect.arrayContaining([
        "Waste drawer is full (100%)",
        "Out of litter",
        "Roomba is stuck",
        "Maui's feeder is blocked",
        "Roomba bin is full",
      ]),
    );
  },
};

describe("demo scenarios", () => {
  test("every scenario has expectations", () => {
    expect(SCENARIOS.map((entry) => entry.id).sort()).toEqual(Object.keys(expectations).sort());
  });
  test.each(SCENARIOS.map((entry) => entry.id))("%s", (id) => {
    expectations[id](readScenario(id));
  });
});

// ---------- thresholds: either side of each line ----------

/** A healthy litter box, cleaned after the last visit; override what a test needs. @returns {LitterBox} */
function makeBox(/** @type {Partial<LitterBox>} */ over = {}) {
  return {
    device_id: "box",
    name: "Box",
    online: true,
    powered_on: true,
    status_code: "RDY",
    waste_drawer_percent: 40,
    waste_drawer_full: false,
    waste_drawer_state: "partial",
    litter_level_state: "OPTIMAL",
    sleeping: false,
    last_cat_detected_at: ago(60),
    last_clean_cycle_at: ago(50),
    drawer_usual_empty_percent: 87,
    drawer_needs_emptying_at: ahead(2 * 24 * 60),
    updated_at: ago(1),
    ...over,
  };
}

/** @returns {Feeder} */
function makeFeeder(/** @type {Partial<Feeder>} */ over = {}) {
  return {
    device_id: "f1",
    name: "Octavius",
    online: true,
    food_low: false,
    next_feed_at: ahead(180),
    problems: [],
    updated_at: ago(1),
    ...over,
  };
}

describe("clean cycle timing", () => {
  const visited = (/** @type {number} */ minutes) =>
    makeBox({ last_cat_detected_at: ago(minutes), last_clean_cycle_at: ago(300) });

  test(`waits ${CLEAN_WAIT_MIN} min after a visit, counting down`, () => {
    expect(cycleState(visited(3), NOW)).toMatchObject({ kind: "waiting", minutesLeft: CLEAN_WAIT_MIN - 3 });
    expect(cycleState(visited(CLEAN_WAIT_MIN - 1), NOW)).toMatchObject({ kind: "waiting", minutesLeft: 1 });
  });
  test(`"cleaning soon" from ${CLEAN_WAIT_MIN} to ${CLEAN_OVERDUE_MIN} min`, () => {
    expect(cycleState(visited(CLEAN_WAIT_MIN), NOW)).toMatchObject({ kind: "waiting", minutesLeft: 0 });
    expect(cycleState(visited(CLEAN_OVERDUE_MIN), NOW)).toMatchObject({ kind: "waiting", minutesLeft: 0 });
    expect(readCleaning(visited(CLEAN_OVERDUE_MIN), null, NOW).box?.title).toBe("Cleaning soon");
  });
  test(`overdue after ${CLEAN_OVERDUE_MIN} min`, () => {
    expect(cycleState(visited(CLEAN_OVERDUE_MIN + 1), NOW).kind).toBe("overdue");
    expect(
      readAttention({ status: { litter_boxes: [visited(CLEAN_OVERDUE_MIN + 1)], feeders: [] } }, NOW).items[0].title,
    ).toBe("Clean cycle didn't run");
  });
  test("an overdue clean isn't flagged in sleep mode or behind a full drawer", () => {
    const asleep = makeBox({ last_cat_detected_at: ago(60), last_clean_cycle_at: ago(300), sleeping: true });
    expect(readAttention({ status: { litter_boxes: [asleep], feeders: [] } }, NOW).items).toEqual([]);
    expect(readCleaning(asleep, null, NOW).box?.sub).toMatch(/ · sleep mode$/);
    const full = makeBox({ last_cat_detected_at: ago(60), last_clean_cycle_at: ago(300), waste_drawer_percent: 100 });
    expect(
      readAttention({ status: { litter_boxes: [full], feeders: [] } }, NOW).items.map((item) => item.title),
    ).toEqual(["Waste drawer is full (100%)"]);
  });
  test("cleaned since the last visit, or nothing on record", () => {
    expect(cycleState(makeBox(), NOW).kind).toBe("clean");
    expect(cycleState(makeBox({ last_cat_detected_at: null, last_clean_cycle_at: null }), NOW).kind).toBe("unknown");
    expect(readCleaning(makeBox({ last_cat_detected_at: null, last_clean_cycle_at: null }), null, NOW).box?.title).toBe(
      "No clean yet",
    );
  });
});

describe("waste drawer", () => {
  test(`full at ${DRAWER_FULL_PERCENT}%`, () => {
    expect(
      drawerLevel(makeBox({ waste_drawer_percent: DRAWER_FULL_PERCENT - 1, drawer_usual_empty_percent: null }), NOW),
    ).toBe("ok");
    expect(drawerLevel(makeBox({ waste_drawer_percent: DRAWER_FULL_PERCENT }), NOW)).toBe("full");
  });
  test("full when the box says so, whatever the level", () => {
    expect(drawerLevel(makeBox({ waste_drawer_full: true }), NOW)).toBe("full");
    expect(drawerLevel(makeBox({ waste_drawer_state: "full" }), NOW)).toBe("full");
  });
  test("due at the usual emptying level, or once the forecast date passes", () => {
    expect(drawerLevel(makeBox({ waste_drawer_percent: 86 }), NOW)).toBe("ok");
    expect(drawerLevel(makeBox({ waste_drawer_percent: 87 }), NOW)).toBe("due");
    expect(drawerLevel(makeBox({ drawer_needs_emptying_at: ago(1) }), NOW)).toBe("due");
  });
  test("ring and notch fractions", () => {
    expect(readDrawer(makeBox({ waste_drawer_percent: 42 }), NOW)).toMatchObject({ p: 0.42, mark: 0.87, percent: 42 });
    expect(readDrawer(makeBox({ drawer_usual_empty_percent: null }), NOW).mark).toBeNull();
  });
  test("day words follow the `now` passed in, not the system clock", () => {
    // The system clock says NOW; the read-out is asked about the next day.
    const nextDay = NOW + 24 * 60 * MIN;
    const box = makeBox({ waste_drawer_percent: 30, drawer_needs_emptying_at: ahead(24 * 60 + 60) });
    expect(readDrawer(box, nextDay).when).toMatch(/^Today /);
    expect(readDrawer(box, NOW).when).toMatch(/^Tomorrow /);
  });
  test("without a forecast it says how full it is", () => {
    expect(readDrawer(makeBox({ drawer_needs_emptying_at: null, waste_drawer_percent: 30 }), NOW)).toMatchObject({
      kicker: "Waste drawer",
      when: "30% full",
    });
  });
  test("DF1 / DF2 warn before the level does", () => {
    const items = readAttention(
      { status: { litter_boxes: [makeBox({ status_code: "DF1" })], feeders: [] } },
      NOW,
    ).items;
    expect(items.map((item) => item.title)).toEqual(["Waste drawer is almost full"]);
  });
});

describe("raw API properties", () => {
  test("only the chosen ones, in order, with a dash for nothing", () => {
    const box = makeBox({
      api_properties: { DFILevelMM: null, isLaserDirty: false, litterLevelState: "OPTIMAL", litterLevel: 450 },
    });
    expect(readProperties(box)).toEqual([
      { name: "litterLevel", value: "450" },
      { name: "litterLevelState", value: "OPTIMAL" },
      { name: "DFILevelMM", value: "—" },
    ]);
    expect(readProperties(makeBox())).toEqual([]);
  });
});

describe("litter and hopper", () => {
  test("LOW counts as needing a refill", () => {
    expect(readLitter(makeBox({ litter_level_state: "LOW" })).word).toBe("Needs refill");
  });
  test(`hopper low at ${HOPPER_LOW_PERCENT}% and under`, () => {
    expect(readLitter(makeBox({ hopper_percent: HOPPER_LOW_PERCENT + 1 })).hopper?.level).toBe("ok");
    expect(readLitter(makeBox({ hopper_percent: HOPPER_LOW_PERCENT })).hopper?.level).toBe("low");
  });
  test("the robot's low reading wins over the hopper estimate", () => {
    expect(readLitter(makeBox({ litter_level_state: "REFILL", hopper_percent: 90 })).fill).toBe(0.3);
  });
  test("a used-up count says nearly empty, and only a low reading raises the alert", () => {
    const usedUp = makeBox({ hopper_percent: 0, hopper_empty: false });
    expect(litterProblems(usedUp, NOW)).toEqual([]);
    expect(readLitter(usedUp).hopper).toMatchObject({ level: "low", p: 0.05, text: "Hopper is nearly empty" });
    const ranDry = makeBox({ hopper_percent: 0, hopper_empty: true });
    expect(litterProblems(ranDry, NOW).map((item) => item.title)).toEqual(["Hopper is likely out of litter"]);
  });
  test("a stall replaces the hopper-empty item, but shows beside low litter", () => {
    const stalled = { hopper_stalled: true, hopper_cycles_since_dispense: 20 };
    const titlesOf = (/** @type {Partial<LitterBox>} */ over) =>
      litterProblems(makeBox(over), NOW).map((item) => item.title);
    expect(titlesOf({ ...stalled, hopper_empty: true })).toEqual(["Hopper has stopped dispensing"]);
    expect(titlesOf({ ...stalled, litter_level_state: "REFILL" })).toEqual([
      "Litter needs a refill",
      "Hopper has stopped dispensing",
    ]);
    expect(titlesOf({ hopper_empty: true, litter_level_state: "REFILL" })).toEqual(["Litter needs a refill"]);
  });
  test("no estimate: drawn full, the tub carries the label", () => {
    expect(readLitter(makeBox())).toMatchObject({ fill: 1, hopper: null, tubLabel: "Litter level is good" });
  });
  test("with an estimate the ring carries the label", () => {
    expect(readLitter(makeBox({ hopper_percent: 60 }))).toMatchObject({ tubLabel: null, sub: "Hopper ~60%" });
  });
});

describe("feeders", () => {
  test("a problem code and a device message fold into one item", () => {
    const feeder = makeFeeder({ problems: ["dispenser_blocked", "device_error:Foreign objects"] });
    const items = readAttention(
      { status: { litter_boxes: [], feeders: [feeder] }, feederCats: { f1: ["Maui"] } },
      NOW,
    ).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Maui's feeder is blocked", cat: "Maui" });
  });
  test("a feeder shared by two cats is named by the feeder", () => {
    const items = readAttention(
      { status: { litter_boxes: [], feeders: [makeFeeder({ food_low: true })] }, feederCats: { f1: ["Maui", "Zora"] } },
      NOW,
    ).items;
    expect(items[0]).toMatchObject({ title: "Octavius feeder is low on food", cat: null });
  });
});

describe("cats", () => {
  test("feeder cats first in feeder order, then litter-only cats by name", () => {
    const box = makeBox({
      cats: [
        { name: "Zora", weight_lbs: 5 },
        { name: "Biscuit", weight_lbs: 9 },
        { name: "Maui", weight_lbs: 14 },
      ],
    });
    const cats = readCats({
      boxes: [box],
      feeders: [makeFeeder({ device_id: "a" }), makeFeeder({ device_id: "b" })],
      feederCats: { a: ["Zora"], b: ["Maui"] },
      catStats: {},
    });
    expect(cats.map((cat) => cat.name)).toEqual(["Zora", "Maui", "Biscuit"]);
  });
  test("rings compare today with the usual day", () => {
    const [cat] = readCats({
      boxes: [],
      feeders: [makeFeeder({ today_eat_seconds: 600 })],
      feederCats: { f1: ["Maui"] },
      catStats: { Maui: { usualEatMin: 20, litterToday: 1, usualLitter: 2 } },
    });
    expect(cat.eat).toMatchObject({ value: "10", p: 0.5, label: "10 minutes eating today, of about 20 usually" });
    expect(cat.litter).toMatchObject({ value: "1", unit: "visit", p: 0.5 });
  });
  test("eating time isn't split between cats sharing a feeder", () => {
    const cats = readCats({
      boxes: [],
      feeders: [makeFeeder({ today_eat_seconds: 600 })],
      feederCats: { f1: ["Maui", "Zora"] },
      catStats: {},
    });
    expect(cats.map((cat) => cat.eat.value)).toEqual(["—", "—"]);
  });
});

describe("header", () => {
  test(`reports go stale after ${STALE_MIN} min`, () => {
    expect(readUpdated({ litter_boxes: [makeBox({ updated_at: ago(STALE_MIN) })], feeders: [] }, NOW)?.stale).toBe(
      false,
    );
    expect(readUpdated({ litter_boxes: [makeBox({ updated_at: ago(STALE_MIN + 1) })], feeders: [] }, NOW)?.stale).toBe(
      true,
    );
    expect(readUpdated({ litter_boxes: [], feeders: [] }, NOW)).toBeNull();
  });
  test("an unconfigured Roomba isn't an error", () => {
    expect(readErrors({ litter_boxes: [], feeders: [], configured: { roomba: false, petlibro: false } })).toEqual([
      "Petlibro isn't configured (see backend/README.md).",
    ]);
  });
});

describe("history", () => {
  const insights = {
    cats: [
      {
        name: "Maui",
        litter_gaps: {
          median_hours: 9.5,
          p25_hours: 0.5,
          p75_hours: 14,
          histogram: [
            { from_hours: 0, to_hours: 4, count: 1 },
            { from_hours: 4, to_hours: null, count: 3 },
          ],
        },
        meal_timing: {
          after_meal: [{ within_minutes: 15, share: 0.3, chance: 0.1 }],
          offsets: {
            bin_minutes: 30,
            expected_per_bin: 2,
            bins: [
              { from_minutes: -60, count: 1 },
              { from_minutes: 0, count: 6 },
            ],
          },
        },
      },
      {
        name: "Zora",
        litter_gaps: null,
        meal_timing: {
          after_meal: [{ within_minutes: 15, share: 0.2, chance: 0.1 }],
          offsets: { bin_minutes: 30, expected_per_bin: 1, bins: [] },
        },
      },
    ],
  };
  test("pattern facts", () => {
    const facts = readPatterns(
      {
        litter: [
          { daily: [{ clean_cycles: 20 }, { clean_cycles: 15 }], drawer: { average_days_between_empties: 4.25 } },
        ],
        insights,
      },
      7,
    );
    const text = facts.map((fact) => fact.map((part) => part.text).join(""));
    expect(text).toEqual([
      "5 cleans a day",
      "Drawer emptied every 4.3 days",
      "Maui visits every 9.5h",
      "Both ~3× likelier to use the box after eating",
    ]);
  });
  test("no 'likelier' fact unless every cat is at least 1.5× chance", () => {
    const weak = {
      cats: [{ name: "Maui", meal_timing: { after_meal: [{ within_minutes: 15, share: 0.14, chance: 0.1 }] } }],
    };
    expect(readPatterns({ litter: [], insights: weak }, 7)).toEqual([]);
  });
  test("gaps: shares of all gaps, open-ended last bin", () => {
    const [gap] = readGaps(insights.cats);
    expect(gap).toMatchObject({ name: "Maui", headline: "9.5h", sub: "usually 30m–14h" });
    expect(gap.chart.values).toEqual([25, 75]);
    expect(gap.chart.labels).toEqual(["0", "4h+"]);
  });
  test("meals: ratio to chance and offsets around the meal", () => {
    const [meal] = readMeals(insights.cats);
    expect(meal).toMatchObject({ name: "Maui", ratio: "3", sub: "30% within 15 min of eating · chance 10%" });
    expect(meal.chart.labels).toEqual(["−1h", "meal"]);
    expect(meal.chart.titles).toEqual(["30–60 min before a meal", "0–30 min after a meal"]);
    expect(meal.chart.values).toEqual([0.5, 3]);
  });
});
