// The dashboard's cards: waste drawer (ring), litter (good / needs refill), cleaning (litter box +
// Roomba), one card per cat (portrait + two rings), the pattern charts inside History, and the
// attention bar. Drawing only: what each card says comes from readouts.js.

import { columnChart } from "./charts.js";
import { catAvatar, h, pictogram } from "./dom.js";
import { number } from "./format.js";

const SVG = "http://www.w3.org/2000/svg";

function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  el.append(...children.filter(Boolean));
  return el;
}

/** Redraw a chart whenever its box changes width. */
function responsive(el, draw) {
  let last = 0;
  new ResizeObserver(() => {
    const w = el.clientWidth;
    if (w && Math.abs(w - last) > 4) {
      last = w;
      draw(el);
    }
  }).observe(el);
  return el;
}

function cardHead(icon, label) {
  return h("p", { class: "card-head" }, pictogram(icon, { size: 20 }), h("span", { text: label }));
}

/** A progress ring. `p` 0..1; `cls` styles the fill; `mark` (0..1) draws a notch across the ring. */
function ring({ size, r, width, p, cls, label, mark }) {
  const c = 2 * Math.PI * r;
  const mid = size / 2;
  const notch = mark == null ? null : (() => {
    const a = mark * 2 * Math.PI - Math.PI / 2;
    const at = (rad) => [mid + rad * Math.cos(a), mid + rad * Math.sin(a)];
    // Stays inside the ring's band (r ± width/2), so it reads as a mark on the ring, not a hand.
    const [x1, y1] = at(r - width / 2 + 1);
    const [x2, y2] = at(r + width / 2 - 1);
    return svg("line", { class: "ring-notch", x1, y1, x2, y2 });
  })();
  return svg("svg", { class: `ring ${cls || ""}`, viewBox: `0 0 ${size} ${size}`, role: "img", "aria-label": label },
    svg("circle", { class: "ring-track", cx: mid, cy: mid, r, "stroke-width": width }),
    svg("circle", {
      class: "ring-fill", cx: mid, cy: mid, r, "stroke-width": width,
      "stroke-dasharray": `${(Math.max(0, Math.min(1, p)) * c).toFixed(1)} ${c.toFixed(1)}`,
      transform: `rotate(-90 ${mid} ${mid})`,
    }),
    notch);
}

// ---------- attention bar ----------

const TAG = { critical: "Now", warning: "Soon" };

/** `readout` from readAttention. */
export function renderAttention(container, readout, catColors = {}) {
  container.dataset.level = readout.level;
  if (!readout.items.length) {
    container.replaceChildren(h("div", { class: "calm" }, pictogram("check", { size: 28 }),
      h("p", {}, h("strong", { text: "All clear. " }), h("span", { text: readout.calm }))));
    return;
  }
  container.replaceChildren(...readout.items.map((p) =>
    h("div", { class: "alert", "data-level": p.level, role: p.level === "critical" ? "alert" : "status" },
      p.cat
        ? catAvatar(p.cat, catColors[p.cat], { size: 60, image: 54 })
        : h("span", { class: "alert-icon" }, pictogram(p.icon, { size: 30 })),
      h("div", { class: "alert-body" },
        h("p", { class: "alert-title" }, h("span", { text: p.title }), h("span", { class: "alert-tag", text: TAG[p.level] || "" })),
        p.hint ? h("p", { class: "alert-hint", text: p.hint }) : null))));
}

// ---------- waste drawer ----------

/** `d` from readDrawer. */
export function drawerCard(d) {
  return h("section", { class: "card card-drawer", "data-level": d.level, "aria-label": "Waste drawer" },
    cardHead("drawer", "Waste drawer"),
    h("div", { class: "dial" },
      ring({ size: 200, r: 84, width: 16, p: d.p, cls: "ring-drawer", mark: d.mark, label: d.ringLabel }),
      h("div", { class: "dial-read" },
        h("p", { class: "dial-num" }, h("span", { text: number(d.percent) }), h("span", { class: "dial-unit", text: "%" })),
        h("p", { class: "dial-dir" }, pictogram("arrowUp", { size: 14 }), h("span", { text: "filling" })))),
    h("div", { class: "card-read" },
      h("p", { class: "card-kicker" }, pictogram("calendar", { size: 16 }), h("span", { text: d.kicker })),
      h("p", { class: "card-value", text: d.when }),
      d.sub ? h("p", { class: "card-sub", text: d.sub }) : null));
}

// ---------- litter ----------

// The tub's inside runs from y=40 (full) down to its rounded bottom at y=114; the walls
// slope in from x 19..131 at the top to 29..121 at y=106.
const sandEdges = (y) => { const k = ((Math.min(y, 106) - 40) * 10) / 66; return [19 + k, 131 - k]; };
/** The sand's top edge for a 0..1 fill, or null for none at all. */
function sandTop(p) {
  if (!(p > 0)) return null;
  return Math.min(104, 114 - Math.min(1, p) * 74); // a sliver stays visible down to ~1%
}
function sandPath(y) {
  const [l, r] = sandEdges(y);
  return `M${l.toFixed(1)} ${y.toFixed(1)}H${r.toFixed(1)}L121 106a10 10 0 0 1-10 8H39a10 10 0 0 1-10-8Z`;
}

/** `l` from readLitter. */
export function litterCard(l) {
  const top = sandTop(l.fill);
  const named = l.tubLabel != null;
  const tub = svg("svg", { class: "tub", viewBox: "0 0 150 120", role: named ? "img" : null,
    "aria-label": l.tubLabel, "aria-hidden": named ? null : "true" },
    svg("rect", { class: "tub-rim", x: 6, y: 20, width: 138, height: 8, rx: 4 }),
    svg("path", { class: "tub-body", d: "M16 28h118l-12 78a10 10 0 0 1-10 8H38a10 10 0 0 1-10-8L16 28Z" }),
    top == null ? null : svg("path", { class: "tub-sand", d: sandPath(top) }),
    top == null || l.low ? null : svg("path", { class: "tub-grain",
      d: [54, 70, 86, 101].filter((y) => y > top + 8).map((y) => { const [a, b] = sandEdges(y); return `M${(a + 11).toFixed(1)} ${y}H${(b - 11).toFixed(1)}`; }).join("") }));
  return h("section", { class: "card card-litter", "data-level": l.level, "data-hopper": l.hopper?.level, "aria-label": "Litter" },
    cardHead("litter", "Litter"),
    h("div", { class: "tub-disc" }, tub, l.hopper
      ? ring({ size: 220, r: 105, width: 10, p: l.hopper.p, cls: "ring-hopper", label: l.hopper.label })
      : null),
    h("div", { class: "card-read" },
      h("p", { class: "card-value" }, pictogram(l.low ? "alert" : "check", { size: 24 }), h("span", { text: l.word })),
      h("p", { class: "card-sub", text: l.sub, title: l.hopper?.why })));
}

// ---------- cleaning: litter box + Roomba ----------

function badge(kind) {
  const icon = { ok: "check", critical: "x", info: "clock", warning: "alert" }[kind] || "clock";
  return h("span", { class: "badge", "data-kind": kind }, pictogram(icon, { size: 14 }));
}

function cleanRow(row, pic) {
  return h("div", { class: "clean-row", "data-kind": row.kind },
    h("div", { class: "row-pic-wrap" }, pic, badge(row.kind)),
    h("div", { class: "row-text" },
      h("p", { class: "row-label", text: row.label }),
      h("p", { class: "row-title", text: row.title }),
      row.sub ? h("p", { class: row.short ? "row-sub sub-full" : "row-sub", text: row.sub }) : null,
      row.short ? h("p", { class: "row-sub sub-short", text: row.short }) : null));
}

/** `c` from readCleaning. */
export function cleaningCard(c, catColors) {
  const boxPic = c.box?.cat
    ? catAvatar(c.box.cat, catColors[c.box.cat], { size: 64, image: 56 })
    : h("span", { class: "row-pic" }, pictogram("broom", { size: 32 }));
  return h("section", { class: "card card-cleaning", "aria-label": "Cleaning" },
    cardHead("sparkle", "Cleaning"),
    c.box ? cleanRow(c.box, boxPic) : null,
    cleanRow(c.roomba, h("span", { class: "row-pic" }, pictogram("robot", { size: 36 }))));
}

// ---------- cats ----------

const BOWL = ["M3.5 10h17a8.5 8.5 0 0 1-17 0Z", "M8.5 6.5h.01M12 5h.01M15.5 6.5h.01"];
const TUB = ["M3.5 7.5h17l-1.5 8a2 2 0 0 1-2 1.6H7a2 2 0 0 1-2-1.6l-1.5-8Z", "M7 12c1.7-1.5 3.3-1.5 5 0s3.3 1.5 5 0"];

function smallIcon([a, b]) {
  return svg("svg", { class: "cap-icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d: a }), svg("path", { d: b }));
}

/** A ring with the number and unit inside and a one-line caption under it. */
function statRing(stat, { caption, icon, color }) {
  const r = ring({ size: 92, r: 38, width: 8, p: stat.p, cls: "ring-cat", label: stat.label });
  r.style.setProperty("--ring", color);
  return h("div", { class: "stat" },
    h("div", { class: "stat-dial" }, r,
      h("p", { class: "stat-read" }, h("span", { class: "stat-num", text: stat.value }), h("span", { class: "stat-unit", text: stat.unit }))),
    h("p", { class: "stat-cap" }, smallIcon(icon), h("span", { text: caption })));
}

/** `cat` from readCats; `color` is the cat's identity color. */
export function catCard(cat, color) {
  const { name } = cat;
  const img = h("img", { class: "cutout", src: `assets/cats/${encodeURIComponent(name.toLowerCase())}-cutout.png`, alt: `Drawing of ${name}`, loading: "lazy" });
  const art = h("div", { class: "cat-art" }, h("span", { class: "cat-halo" }), img);
  img.addEventListener("error", () => art.replaceChildren(catAvatar(name, color, { size: 140, image: 124 })), { once: true });
  art.style.setProperty("--ring", color);
  return h("section", { class: "card card-cat", "aria-label": name },
    h("span", { class: "cat-badge", "aria-hidden": "true" }, pictogram("bowl", { size: 20 })),
    art,
    h("div", { class: "cat-main" },
      h("div", { class: "cat-top" },
        h("div", {},
          h("h2", { class: "cat-name" }, h("span", { class: "cat-dot", style: `background:${color}` }), h("span", { text: name })),
          cat.feeder ? h("p", { class: "card-sub", text: `${cat.feeder.name} feeder` }) : null),
        cat.blocked ? h("p", { class: "chip-warn" }, pictogram("alert", { size: 16 }), h("span", { text: "Feeder blocked" })) : null),
      h("div", { class: "stats" },
        statRing(cat.eat, { caption: "Eating today", icon: BOWL, color }),
        statRing(cat.litter, { caption: "Litter today", icon: TUB, color })),
      cat.nextMeal
        ? h("p", { class: "cat-next" }, pictogram("clock", { size: 18 }), h("span", { text: cat.nextMeal }))
        : null));
}

// ---------- pattern charts (inside History) ----------

function insightBlock(cat, color, headline, sub, draw) {
  const chart = h("div", { class: "mini-chart" });
  responsive(chart, draw);
  return h("div", { class: "insight" },
    h("div", { class: "insight-head" },
      h("div", { class: "who" }, catAvatar(cat, color, { size: 40, image: 35 }), h("span", { text: cat })),
      h("div", { class: "insight-num" }, headline),
      h("div", { class: "insight-sub", text: sub })),
    chart);
}

/** `gaps` from readGaps. */
export function gapsTile(gaps, catColors) {
  const blocks = gaps.map((g) => {
    const color = catColors[g.name];
    return insightBlock(g.name, color, [h("span", { text: g.headline })], g.sub, (el) =>
      columnChart(el, {
        ...g.chart, height: 84, line: true,
        series: [{ name: g.name, color, values: g.chart.values }],
        format: (v) => `${number(v)}%`,
        ariaLabel: `${g.name}: time between litter box visits`,
      }));
  });
  return h("article", { class: "card tile-insight" },
    h("h2", { class: "tile-title" }, pictogram("clock"), h("span", { text: "Between litter visits" })),
    h("p", { class: "tile-note", text: "Hours between visits, share of all gaps" }),
    blocks.length ? blocks : h("p", { class: "muted", text: "Not enough visits yet." }));
}

/** `meals` from readMeals. */
export function mealsTile(meals, catColors) {
  const blocks = meals.map((m) => {
    const color = catColors[m.name];
    const headline = [h("span", { text: m.ratio }), h("span", { class: "unit", text: "×" })];
    return insightBlock(m.name, color, headline, m.sub, (el) =>
      columnChart(el, {
        ...m.chart, height: 84,
        series: [{ name: m.name, color, values: m.chart.values }],
        reference: { value: 1, label: "" },
        format: (v) => `${number(v, 1)}×`,
        ariaLabel: `${m.name}: litter box visits around meals, relative to chance`,
      }));
  });
  return h("article", { class: "card tile-insight" },
    h("h2", { class: "tile-title" }, pictogram("bowl"), pictogram("chevron", { size: 14 }), pictogram("litter"),
      h("span", { text: "Litter after meals" })),
    h("p", { class: "tile-note", text: "Litter box visits before and after each meal. Line = chance (1×)." }),
    blocks.length ? blocks : h("p", { class: "muted", text: "Not enough overlap yet." }));
}
