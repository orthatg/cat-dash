// The charts inside History: one chart spec per chart card (title, legend, draw, table), for
// js/charts.js chartCard. Built from one range of history.

import { lineChart, columnChart } from "../js/charts.js";
import { dayPart, longDateTime, number, parseDay, shortDay } from "../js/format.js";
import { SLOTS, dayList } from "./derive.js";

// The litter box's own data (cycles, drawer) is drawn in neutral ink: hue is reserved
// for the cats (validated pair, light and dark).
const LITTER = "var(--litter-mark)";

const noon = (isoDay) => {
  const date = parseDay(isoDay);
  date.setHours(12);
  return date;
};

/** Every chart spec for `history` over `days`. `colors`: { catColors, feederColors, feederCats }. */
export function historyCharts(history, days, colors, now = Date.now()) {
  const daysList = dayList(days, now);
  const ctx = {
    days,
    daysList,
    labels: daysList.map(shortDay),
    titles: daysList.map((day) =>
      parseDay(day).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }),
    ),
    domain: [new Date(now - days * 86_400_000), new Date(now)],
    now,
  };
  return [
    ...history.litter.flatMap((entry) => litterCharts(entry, ctx, history.litter.length > 1, colors)),
    ...(history.feeds.length ? foodCharts(history.feeds, ctx, colors) : []),
  ];
}

// ---------- litter box charts ----------

export function litterCharts({ box, daily, drawer, cats }, ctx, multipleBoxes, { catColors }) {
  const prefix = multipleBoxes ? `${box.name}: ` : "";
  const { daysList, labels, titles, domain } = ctx;
  const cards = [];
  const byDay = Object.fromEntries(daily.map((row) => [row.date, row]));

  // Clean cycles per day
  const cycles = daysList.map((day) => byDay[day]?.clean_cycles ?? 0);
  const avg = cycles.reduce((sum, count) => sum + count, 0) / Math.max(1, cycles.length);
  cards.push({
    title: `${prefix}Clean cycles per day`,
    sub: `Average ${number(avg, 1)} a day`,
    draw: (el) =>
      columnChart(el, {
        categories: daysList,
        labels,
        titles,
        ariaLabel: "Clean cycles per day",
        series: [{ name: "Clean cycles", color: LITTER, values: cycles }],
        format: (value) => number(value),
      }),
    table: {
      columns: ["Date", "Clean cycles"],
      rows: daysList.map((day, index) => [titles[index], cycles[index]]).reverse(),
    },
  });

  // Litter box visits per day, by cat (matched by weight to Whisker pet profiles)
  const catNames = [...new Set(cats.map((row) => row.cat))].sort(
    (first, second) => (first === "Unknown") - (second === "Unknown") || first.localeCompare(second),
  );
  if (catNames.length) {
    const series = catNames.map((cat) => {
      const byCatDay = Object.fromEntries(cats.filter((row) => row.cat === cat).map((row) => [row.date, row.visits]));
      return {
        name: cat,
        color: catColors[cat] || "var(--text-muted)",
        values: daysList.map((day) => byCatDay[day] ?? 0),
      };
    });
    cards.push({
      title: `${prefix}Litter box visits per day`,
      sub: "By cat, matched by weight to the Whisker pet profiles",
      legend: series.map((entry) => ({ name: entry.name, color: entry.color, kind: "rect" })),
      draw: (el) =>
        columnChart(el, {
          categories: daysList,
          labels,
          titles,
          series,
          ariaLabel: "Litter box visits per day by cat",
          format: (value) => number(value),
        }),
      table: {
        columns: ["Date", ...series.map((entry) => entry.name)],
        rows: daysList.map((day, index) => [titles[index], ...series.map((entry) => entry.values[index])]).reverse(),
      },
    });
  }

  // Waste drawer level, with each inferred empty marked
  const levels = drawer.levels.map((level) => ({ t: new Date(level.timestamp), v: level.percent }));
  const empties = drawer.emptied.map((emptying) => ({
    t: new Date(emptying.timestamp),
    v: 0,
    color: LITTER,
    note: `Emptied (was ${number(emptying.level_before_percent)}%${emptying.clean_cycles != null ? `, ${emptying.clean_cycles} cycles` : ""})`,
  }));
  const every = drawer.average_days_between_empties
    ? `Emptied every ~${number(drawer.average_days_between_empties, 1)} days (~${number(drawer.average_cycles_between_empties)} cycles)`
    : "No empties recorded in this range";
  // Forecast: dashed line from now to "empty it by" and "full", if within two weeks.
  const series = [{ name: "Drawer", color: LITTER, points: levels }];
  let chartDomain = domain;
  const fullAt = box.drawer_full_at ? new Date(box.drawer_full_at) : null;
  if (fullAt && box.drawer_needs_emptying_at && fullAt.getTime() - ctx.now < 14 * 86_400_000) {
    const now = new Date(ctx.now);
    const dueAt = new Date(box.drawer_needs_emptying_at);
    series.push({
      name: "Forecast",
      color: LITTER,
      dashed: true,
      points: [
        { t: now, v: box.waste_drawer_percent },
        ...(dueAt > now ? [{ t: dueAt, v: box.drawer_usual_empty_percent, extra: "empty by" }] : []),
        ...(fullAt > now ? [{ t: fullAt, v: 100, extra: "full" }] : []),
      ],
    });
    chartDomain = [domain[0], new Date(Math.max(domain[1], fullAt) + 6 * 3_600_000)];
    if (dueAt > now) {
      empties.push({
        t: dueAt,
        v: box.drawer_usual_empty_percent,
        color: LITTER,
        note: `Forecast: empty it by ${dayPart(dueAt)} (~${number(box.drawer_usual_empty_percent)}%)`,
      });
    }
  }
  cards.push({
    title: `${prefix}Waste drawer level`,
    sub: `${every} · dots mark empties · dashed line is the forecast`,
    draw: (el) =>
      lineChart(el, {
        series,
        markers: empties,
        domain: chartDomain,
        yMin: 0,
        yMax: 100,
        ariaLabel: "Waste drawer level",
        format: (value) => `${number(value)}%`,
        titleFormat: longDateTime,
        tolerance: 45 * 60_000,
      }),
    table: {
      columns: ["Emptied", "Drawer before", "Cycles", "Days since previous"],
      rows: drawer.emptied
        .slice()
        .reverse()
        .map((emptying) => [
          longDateTime(emptying.timestamp),
          `${number(emptying.level_before_percent)}%`,
          emptying.clean_cycles ?? "—",
          emptying.days_since_previous != null ? number(emptying.days_since_previous, 1) : "—",
        ]),
    },
  });

  // Weight: small multiples, one chart per cat (their scales differ ~3x)
  const weightCards = catNames
    .filter((cat) => cat !== "Unknown")
    .map((cat) => {
      const points = cats
        .filter((row) => row.cat === cat)
        .map((row) => ({ t: noon(row.date), v: row.weight_lbs, date: row.date, extra: `${row.visits} visits` }));
      const values = points.map((point) => point.v);
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      const pad = Math.max(0.5, (hi - lo) * 0.25);
      return {
        title: `${prefix}${cat}'s weight`,
        sub: `Median of each day's readings · latest ${number(values.at(-1), 2)} lb`,
        draw: (el) =>
          lineChart(el, {
            series: [{ name: cat, color: catColors[cat] || LITTER, points }],
            domain,
            yMin: Math.max(0, lo - pad),
            yMax: hi + pad,
            ariaLabel: `${cat}'s weight`,
            format: (value) => `${number(value, 1)} lb`,
            titleFormat: (time) => shortDay(time),
          }),
        table: {
          columns: ["Date", "Median weight (lb)", "Visits"],
          rows: points
            .slice()
            .reverse()
            .map((point) => [shortDay(point.date), number(point.v, 2), point.extra.split(" ")[0]]),
        },
      };
    });
  return [...cards, ...weightCards];
}

// ---------- food charts ----------

export function foodCharts(feeds, ctx, { catColors, feederColors, feederCats }) {
  const { daysList, labels, titles, domain } = ctx;
  const cards = [];

  // Food dispensed per day, one series per feeder
  const series = feeds.map(({ feeder, daily }) => {
    const byDay = Object.fromEntries(daily.map((row) => [row.date, row.portions]));
    const cats = feederCats[feeder.device_id] || [];
    return {
      name: cats.length ? `${cats.join(" & ")} (${feeder.name})` : feeder.name,
      color: feederColors[feeder.device_id] || SLOTS[0],
      values: daysList.map((day) => byDay[day] ?? 0),
    };
  });
  cards.push({
    title: "Food dispensed per day",
    sub: "Portions (1 portion = 1/12 cup)",
    legend: series.map((entry) => ({ name: entry.name, color: entry.color, kind: "rect" })),
    draw: (el) =>
      columnChart(el, {
        categories: daysList,
        labels,
        titles,
        series,
        ariaLabel: "Food dispensed per day",
        format: (value) => number(value),
      }),
    table: {
      columns: ["Date", ...series.map((entry) => entry.name)],
      rows: daysList.map((day, index) => [titles[index], ...series.map((entry) => entry.values[index])]).reverse(),
    },
  });

  // Time eating per cat per day (RFID)
  const catSeries = feeds.flatMap(({ feeder, visits }) => {
    const cats = [...new Set(visits.map((visit) => visit.pet_name))].sort();
    return cats.map((cat) => ({
      name: cats.length > 1 || feeds.length > 1 ? `${cat} (${feeder.name})` : cat,
      color: catColors[cat] || "var(--text-muted)",
      points: visits
        .filter((visit) => visit.pet_name === cat)
        .map((visit) => ({
          t: noon(visit.date),
          v: visit.eating_seconds / 60,
          extra: `${visit.visits} visits`,
          date: visit.date,
        })),
    }));
  });
  cards.push({
    title: "Time eating per day",
    sub: "Minutes at the feeder, by cat (RFID)",
    legend: catSeries.map((entry) => ({ name: entry.name, color: entry.color, kind: "line" })),
    draw: (el) =>
      lineChart(el, {
        series: catSeries,
        domain,
        yMin: 0,
        endLabels: catSeries.length <= 4,
        ariaLabel: "Time eating per day",
        format: (value) => `${number(value)} min`,
        titleFormat: (time) => shortDay(time),
      }),
    table: {
      columns: ["Date", "Cat", "Minutes", "Visits"],
      rows: catSeries
        .flatMap((entry) =>
          entry.points.map((point) => [point.date, entry.name, number(point.v, 1), point.extra.split(" ")[0]]),
        )
        .sort((first, second) => second[0].localeCompare(first[0]))
        .map(([date, ...rest]) => [shortDay(date), ...rest]),
    },
  });
  return cards;
}
