// @ts-check
import { describe, expect, test } from "vitest";
import { assignColors, catStatsOf, dayList, feederCatsOf, propertyPoints } from "./derive.js";

const NOW = new Date(2026, 10, 30, 14, 0).getTime();

/** History with two feeders (one shared by two cats) and a litter-only cat. */
const history = /** @type {import("./dataSource.js").History} */ (
  /** @type {unknown} */ ({
    feeds: [
      {
        feeder: { device_id: "f1" },
        visits: [
          { date: "2026-11-29", pet_name: "Maui", eating_seconds: 600 },
          { date: "2026-11-28", pet_name: "Maui", eating_seconds: 1200 },
          { date: "2026-11-30", pet_name: "Maui", eating_seconds: 60 }, // today: not in the usual
        ],
      },
      {
        feeder: { device_id: "f2" },
        visits: [
          { date: "2026-11-29", pet_name: "Zora", eating_seconds: 300 },
          { date: "2026-11-29", pet_name: "Pip", eating_seconds: 300 },
        ],
      },
    ],
    litter: [
      {
        box: { cats: [{ name: "Ziggy" }, { name: "Maui" }] },
        cats: [
          { date: "2026-11-30", cat: "Maui", visits: 2 },
          { date: "2026-11-29", cat: "Maui", visits: 3 },
          { date: "2026-11-28", cat: "Maui", visits: 5 },
          { date: "2026-11-29", cat: "Unknown", visits: 9 },
        ],
      },
    ],
  })
);

describe("derive", () => {
  test("dayList: the last days, oldest first, across a month boundary", () => {
    expect(dayList(3, new Date(2026, 11, 1, 9).getTime())).toEqual(["2026-11-29", "2026-11-30", "2026-12-01"]);
  });

  test("feederCatsOf: the cats seen at each feeder, sorted", () => {
    expect(feederCatsOf(history)).toEqual({ f1: ["Maui"], f2: ["Pip", "Zora"] });
  });

  test("assignColors: cats take slots in order; a shared feeder takes the next slot", () => {
    const { catColors, feederColors } = assignColors(history, feederCatsOf(history));
    expect(catColors).toEqual({
      Maui: "var(--cat-maui, var(--series-1))",
      Pip: "var(--cat-pip, var(--series-2))",
      Zora: "var(--cat-zora, var(--series-3))",
      Ziggy: "var(--cat-ziggy, var(--series-4))",
    });
    expect(feederColors).toEqual({ f1: catColors.Maui, f2: "var(--series-1)" });
  });

  test("catStatsOf: today against the mean of the other days; Unknown visits left out", () => {
    expect(catStatsOf(history, NOW)).toEqual({
      Maui: { usualEatMin: 15, litterToday: 2, usualLitter: 4 },
      Pip: { usualEatMin: 5 },
      Zora: { usualEatMin: 5 },
    });
  });
});

describe("propertyPoints", () => {
  const start = Date.parse("2026-12-20T00:00:00Z");
  test("the value from before the range starts it, and gaps in the readings are dropped", () => {
    const changes = [
      { timestamp: "2026-12-01T00:00:00Z", value: 448 },
      { timestamp: "2026-12-21T00:00:00Z", value: null },
      { timestamp: "2026-12-22T00:00:00Z", value: 451 },
    ];
    expect(propertyPoints(changes, start)).toEqual([
      { time: start, value: 448 },
      { time: Date.parse("2026-12-22T00:00:00Z"), value: 451 },
    ]);
  });
  test("no changes, no points", () => expect(propertyPoints(undefined, start)).toEqual([]));
});
