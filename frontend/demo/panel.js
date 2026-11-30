// The demo's settings panel: a gear button in the header opens a small panel with scenario
// presets and a control for every field of the demo model. Changes apply live.

import { historySource } from "./api.js";
import { CATS, FEEDERS, SCENARIOS, STATUS_CODES, store } from "./model.js";

const NS = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children.filter(Boolean));
  return node;
}

function gearIcon() {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = '<path d="M10.3 3.3a1.7 1.7 0 0 1 3.4 0 1.7 1.7 0 0 0 2.6 1.1 1.7 1.7 0 0 1 2.4 2.4 1.7 1.7 0 0 0 1 2.6 1.7 1.7 0 0 1 0 3.4 1.7 1.7 0 0 0-1 2.6 1.7 1.7 0 0 1-2.4 2.4 1.7 1.7 0 0 0-2.6 1 1.7 1.7 0 0 1-3.4 0 1.7 1.7 0 0 0-2.6-1 1.7 1.7 0 0 1-2.4-2.4 1.7 1.7 0 0 0-1-2.6 1.7 1.7 0 0 1 0-3.4 1.7 1.7 0 0 0 1-2.6 1.7 1.7 0 0 1 2.4-2.4 1.7 1.7 0 0 0 2.6-1.1Z"/><circle cx="12" cy="12" r="3"/>';
  return svg;
}

// ---------- the fields ----------

const STATUS_LABELS = {
  RDY: "Ready", CCP: "Cleaning", CCC: "Clean complete", CD: "Cat detected (waiting)", P: "Paused",
  DF1: "Drawer almost full (1)", DF2: "Drawer almost full (2)", DFS: "Drawer full", SDF: "Drawer full at startup",
  DHF: "Fault: dump + home", DPF: "Fault: dump position", HPF: "Fault: home position", OTF: "Fault: globe jammed",
  BR: "Bonnet removed", CSF: "Cat sensor fault", PD: "Pinch detected", OFF: "Switched off", OFFLINE: "Offline",
};
const opts = (pairs) => pairs.map(([value, label]) => ({ value, label }));

function sections() {
  const feederFields = Object.entries(FEEDERS).flatMap(([feeder, cat]) => [
    { heading: `${feeder} (${cat})` },
    { path: `feeders.${feeder}.online`, label: "Online", type: "check" },
    { path: `feeders.${feeder}.foodLow`, label: "Food low", type: "check" },
    { path: `feeders.${feeder}.problem`, label: "Problem", type: "select",
      options: opts([["none", "None"], ["blocked", "Dispenser blocked"], ["rotor", "Rotor stuck"], ["message", "Device message"]]) },
    { path: `feeders.${feeder}.eatMin`, label: "Eating today", type: "range", min: 0, max: 60, step: 1, unit: "min" },
    { path: `feeders.${feeder}.nextMealHours`, label: "Next meal in", type: "range", min: 0.5, max: 12, step: 0.5, unit: "h" },
  ]);
  return [
    { title: "Litter box", open: true, fields: [
      { path: "box.status", label: "Status", type: "select", options: STATUS_CODES.map((c) => ({ value: c, label: STATUS_LABELS[c] || c })) },
      { path: "box.drawer", label: "Waste drawer", type: "range", min: 0, max: 110, step: 1, unit: "%" },
      { path: "box.emptiedDaysAgo", label: "Emptied", type: "range", min: 0.1, max: 8, step: 0.1, unit: "days ago" },
      { path: "box.hopper", label: "Hopper (estimate)", type: "range", min: 0, max: 100, step: 5, unit: "%" },
      { path: "box.litter", label: "Litter", type: "select", options: opts([["OPTIMAL", "Good"], ["REFILL", "Needs refill"], ["EMPTY", "Empty"]]) },
      { path: "box.lastCat", label: "Last cat", type: "select", options: Object.keys(CATS).map((c) => ({ value: c, label: c })) },
      { path: "box.visitMinAgo", label: "Last visit", type: "range", min: 0, max: 600, step: 1, unit: "min ago" },
      { path: "box.cleanMinAgo", label: "Last clean", type: "range", min: 0, max: 600, step: 1, unit: "min ago" },
      { path: "box.sleeping", label: "Sleep mode", type: "check" },
    ] },
    { title: "Feeders", fields: feederFields },
    { title: "Litter visits today", fields: Object.keys(CATS).map((cat) => (
      { path: `litterToday.${cat}`, label: cat, type: "range", min: 0, max: 20, step: 1, unit: "visits" })) },
    { title: "Roomba", fields: [
      { path: "roomba.phase", label: "Connection", type: "select", options: opts([["ok", "Reachable"], ["unreachable", "Can't reach it"], ["unconfigured", "Not set up"]]) },
      { path: "roomba.state", label: "State", type: "select",
        options: opts([["docked", "Docked"], ["charging", "Charging"], ["cleaning", "Cleaning"], ["paused", "Paused"], ["returning", "Heading home"], ["idle", "Off the dock"], ["stuck", "Stuck"], ["error", "Error"]]) },
      { path: "roomba.battery", label: "Battery", type: "range", min: 0, max: 100, step: 1, unit: "%" },
      { path: "roomba.binFull", label: "Bin full", type: "check" },
      { path: "roomba.binMissing", label: "Bin missing", type: "check" },
      { path: "roomba.ranHoursAgo", label: "Last run", type: "range", min: 0.1, max: 48, step: 0.1, unit: "h ago" },
      { path: "roomba.nextRunHours", label: "Next run in", type: "range", min: 0.5, max: 48, step: 0.5, unit: "h" },
    ] },
    { title: "History", fields: [
      { path: "historySource", label: "Charts use", type: "select", options: opts([["snapshot", "Real data (snapshot)"], ["generated", "Generated data"]]) },
      { note: true },
    ] },
    { title: "Connection", fields: [
      { path: "connection", label: "Live stream", type: "select", options: opts([["live", "Live"], ["connecting", "Connecting"], ["down", "Disconnected"]]) },
      { path: "reportAgeMin", label: "Last report", type: "range", min: 0, max: 120, step: 1, unit: "min ago" },
      { path: "integrationError", label: "Integration error", type: "select", options: opts([["none", "None"], ["litterrobot", "Whisker login"], ["petlibro", "Petlibro login"]]) },
    ] },
  ];
}

const read = (path) => path.split(".").reduce((o, k) => o?.[k], store.get());

// ---------- building it ----------

function control(f, bindings) {
  const id = `demo-${f.path.replace(/\./g, "-")}`;
  const set = (v) => { store.set(f.path, v); refreshSoon(); };
  if (f.type === "check") {
    const input = el("input", { type: "checkbox", id, onchange: (e) => set(e.target.checked) });
    bindings.push(() => { input.checked = !!read(f.path); });
    return el("label", { class: "demo-row demo-check", for: id }, input, el("span", { text: f.label }));
  }
  if (f.type === "select") {
    const select = el("select", { id, onchange: (e) => set(e.target.value) },
      ...f.options.map((o) => el("option", { value: o.value, text: o.label })));
    bindings.push(() => { select.value = read(f.path); });
    return el("div", { class: "demo-row" }, el("label", { for: id, text: f.label }), select);
  }
  const out = el("output", { for: id });
  const input = el("input", { type: "range", id, min: f.min, max: f.max, step: f.step,
    oninput: (e) => { out.textContent = `${e.target.value} ${f.unit}`; set(Number(e.target.value)); } });
  bindings.push(() => { input.value = read(f.path); out.textContent = `${read(f.path)} ${f.unit}`; });
  return el("div", { class: "demo-row demo-range" }, el("label", { for: id, text: f.label }), out, input);
}

/** Says which history the charts are showing; the snapshot falls back to generated without the file. */
function sourceNote() {
  const note = el("p", { class: "demo-note" });
  const show = () => {
    const wanted = store.get().historySource;
    note.textContent = historySource.current === "snapshot"
      ? "Real history saved in snapshot.json, moved to end today. Today's numbers come from the panel."
      : wanted === "snapshot" ? "No snapshot.json, so the charts show generated history." : "Showing generated history.";
  };
  historySource.listeners.add(show);
  store.onChange(show);
  show();
  return note;
}

// History and the Roomba are fetched, not pushed: ask the page to fetch them again after edits.
let refreshTimer = null;
function refreshSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    for (const what of ["roomba", "history"]) window.dispatchEvent(new CustomEvent("catdash:refresh", { detail: { what } }));
  }, 250);
}

function build() {
  const bindings = [];
  const chips = SCENARIOS.map((sc) => el("button", { type: "button", class: "demo-chip", "data-id": sc.id, text: sc.label,
    onclick: () => { store.useScenario(sc.id); refreshSoon(); } }));
  const panel = el("div", { class: "demo-panel", id: "demo-panel", role: "dialog", "aria-label": "Demo data", hidden: true },
    el("div", { class: "demo-head" },
      el("p", { class: "demo-title", text: "Demo data" }),
      el("button", { type: "button", class: "demo-link", text: "Reset", onclick: () => { store.useScenario("all-clear"); refreshSoon(); } }),
      el("button", { type: "button", class: "demo-close", "aria-label": "Close", text: "×", onclick: () => toggle(false) })),
    el("p", { class: "demo-label", text: "Scenarios" }),
    el("div", { class: "demo-chips" }, ...chips),
    ...sections().map((sec) => el("details", { class: "demo-section", open: sec.open },
      el("summary", { text: sec.title }),
      ...sec.fields.map((f) => (f.heading ? el("p", { class: "demo-sub", text: f.heading })
        : f.note ? sourceNote() : control(f, bindings))))));

  const sync = () => {
    for (const bind of bindings) bind();
    for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset.id === store.active()));
    const url = new URL(location.href);
    if (store.active()) url.searchParams.set("scenario", store.active()); else url.searchParams.delete("scenario");
    history.replaceState(null, "", url);
  };
  store.onChange(sync);
  sync();
  return panel;
}

// ---------- open / close ----------

const gear = el("button", { type: "button", class: "demo-gear", "aria-label": "Demo settings", "aria-controls": "demo-panel", "aria-expanded": "false" }, gearIcon());
const panel = build();

function toggle(open = panel.hidden) {
  panel.hidden = !open;
  gear.setAttribute("aria-expanded", String(open));
}

gear.addEventListener("click", () => toggle());
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { toggle(false); gear.focus(); } });
document.addEventListener("pointerdown", (e) => {
  if (!panel.hidden && !panel.contains(e.target) && !gear.contains(e.target)) toggle(false);
});

document.querySelector(".bar").append(gear);
document.querySelector(".viz-root").append(panel); // inside, where the color and font tokens live
