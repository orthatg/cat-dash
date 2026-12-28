// The demo settings panel's fields: scenario presets aside, one control for every field of the
// demo model (demo/model.js).

import { CATS, FEEDERS, STATUS_CODES } from "./model.js";

const STATUS_LABELS = {
  RDY: "Ready",
  CCP: "Cleaning",
  CCC: "Clean complete",
  CD: "Cat detected (waiting)",
  P: "Paused",
  DF1: "Drawer almost full (1)",
  DF2: "Drawer almost full (2)",
  DFS: "Drawer full",
  SDF: "Drawer full at startup",
  DHF: "Fault: dump + home",
  DPF: "Fault: dump position",
  HPF: "Fault: home position",
  OTF: "Fault: globe jammed",
  BR: "Bonnet removed",
  CSF: "Cat sensor fault",
  PD: "Pinch detected",
  OFF: "Switched off",
  OFFLINE: "Offline",
};
const opts = (pairs) => pairs.map(([value, label]) => ({ value, label }));

export function sections() {
  const feederFields = Object.entries(FEEDERS).flatMap(([feeder, cat]) => [
    { heading: `${feeder} (${cat})` },
    { path: `feeders.${feeder}.online`, label: "Online", type: "check" },
    { path: `feeders.${feeder}.foodLow`, label: "Food low", type: "check" },
    {
      path: `feeders.${feeder}.problem`,
      label: "Problem",
      type: "select",
      options: opts([
        ["none", "None"],
        ["blocked", "Dispenser blocked"],
        ["rotor", "Rotor stuck"],
        ["message", "Device message"],
      ]),
    },
    { path: `feeders.${feeder}.eatMin`, label: "Eating today", type: "range", min: 0, max: 60, step: 1, unit: "min" },
    {
      path: `feeders.${feeder}.nextMealHours`,
      label: "Next meal in",
      type: "range",
      min: 0.5,
      max: 12,
      step: 0.5,
      unit: "h",
    },
  ]);
  return [
    {
      title: "Litter box",
      open: true,
      fields: [
        {
          path: "box.status",
          label: "Status",
          type: "select",
          options: STATUS_CODES.map((code) => ({ value: code, label: STATUS_LABELS[code] || code })),
        },
        { path: "box.drawer", label: "Waste drawer", type: "range", min: 0, max: 110, step: 1, unit: "%" },
        { path: "box.emptiedDaysAgo", label: "Emptied", type: "range", min: 0.1, max: 8, step: 0.1, unit: "days ago" },
        { path: "box.hopper", label: "Hopper (estimate)", type: "range", min: 0, max: 100, step: 5, unit: "%" },
        {
          path: "box.cyclesSinceDispense",
          label: "Last dispense",
          type: "range",
          min: 0,
          max: 60,
          step: 1,
          unit: "cycles ago",
        },
        {
          path: "box.litter",
          label: "Litter",
          type: "select",
          options: opts([
            ["OPTIMAL", "Good"],
            ["REFILL", "Needs refill"],
            ["EMPTY", "Empty"],
          ]),
        },
        {
          path: "box.lastCat",
          label: "Last cat",
          type: "select",
          options: Object.keys(CATS).map((cat) => ({ value: cat, label: cat })),
        },
        { path: "box.visitMinAgo", label: "Last visit", type: "range", min: 0, max: 600, step: 1, unit: "min ago" },
        { path: "box.cleanMinAgo", label: "Last clean", type: "range", min: 0, max: 600, step: 1, unit: "min ago" },
        { path: "box.sleeping", label: "Sleep mode", type: "check" },
      ],
    },
    { title: "Feeders", fields: feederFields },
    {
      title: "Litter visits today",
      fields: Object.keys(CATS).map((cat) => ({
        path: `litterToday.${cat}`,
        label: cat,
        type: "range",
        min: 0,
        max: 20,
        step: 1,
        unit: "visits",
      })),
    },
    {
      title: "Roomba",
      fields: [
        {
          path: "roomba.phase",
          label: "Connection",
          type: "select",
          options: opts([
            ["ok", "Reachable"],
            ["unreachable", "Can't reach it"],
            ["unconfigured", "Not set up"],
          ]),
        },
        {
          path: "roomba.state",
          label: "State",
          type: "select",
          options: opts([
            ["docked", "Docked"],
            ["charging", "Charging"],
            ["cleaning", "Cleaning"],
            ["paused", "Paused"],
            ["returning", "Heading home"],
            ["idle", "Off the dock"],
            ["stuck", "Stuck"],
            ["error", "Error"],
          ]),
        },
        { path: "roomba.battery", label: "Battery", type: "range", min: 0, max: 100, step: 1, unit: "%" },
        { path: "roomba.binFull", label: "Bin full", type: "check" },
        { path: "roomba.binMissing", label: "Bin missing", type: "check" },
        { path: "roomba.ranHoursAgo", label: "Last run", type: "range", min: 0.1, max: 48, step: 0.1, unit: "h ago" },
        { path: "roomba.nextRunHours", label: "Next run in", type: "range", min: 0.5, max: 48, step: 0.5, unit: "h" },
      ],
    },
    {
      title: "History",
      fields: [
        {
          path: "historySource",
          label: "Charts use",
          type: "select",
          options: opts([
            ["snapshot", "Real data (snapshot)"],
            ["generated", "Generated data"],
          ]),
        },
        { note: true },
      ],
    },
    {
      title: "Connection",
      fields: [
        {
          path: "connection",
          label: "Live stream",
          type: "select",
          options: opts([
            ["live", "Live"],
            ["connecting", "Connecting"],
            ["down", "Disconnected"],
          ]),
        },
        { path: "reportAgeMin", label: "Last report", type: "range", min: 0, max: 120, step: 1, unit: "min ago" },
        {
          path: "integrationError",
          label: "Integration error",
          type: "select",
          options: opts([
            ["none", "None"],
            ["litterrobot", "Whisker login"],
            ["petlibro", "Petlibro login"],
          ]),
        },
      ],
    },
  ];
}
