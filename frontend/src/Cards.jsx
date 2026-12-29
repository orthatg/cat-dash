// The dashboard's cards. Drawing only: what each card says comes from js/readouts.js.

import { useCallback, useState } from "react";
import { columnChart } from "../js/charts.js";
import { number } from "../js/format.js";
import { CatAvatar, ImperativeChart, Pictogram, Ring, cardMemo } from "./ui.jsx";

function CardHead({ icon, label }) {
  return (
    <p className="card-head">
      <Pictogram name={icon} size={20} />
      <span>{label}</span>
    </p>
  );
}

// ---------- attention bar ----------

const TAG = { critical: "Now", warning: "Soon" };

/** The cat's face when the problem is about a cat, otherwise the problem's icon. */
function AlertPic({ item, catColors }) {
  if (item.cat) return <CatAvatar name={item.cat} color={catColors[item.cat]} />;
  return (
    <span className="alert-icon">
      <Pictogram name={item.icon} size={30} />
    </span>
  );
}

function Alert({ item, catColors }) {
  return (
    <div className="alert" data-level={item.level} role={item.level === "critical" ? "alert" : "status"}>
      <AlertPic item={item} catColors={catColors} />
      <div className="alert-body">
        <p className="alert-title">
          <span>{item.title}</span>
          <span className="alert-tag">{TAG[item.level] || ""}</span>
        </p>
        {item.hint && <p className="alert-hint">{item.hint}</p>}
      </div>
    </div>
  );
}

/** `readout` from readAttention. */
export const AttentionBar = cardMemo(function AttentionBar({ readout, catColors }) {
  return (
    <section className="attention" data-level={readout.level} aria-label="What needs you" aria-live="polite">
      {!readout.items.length && (
        <div className="calm">
          <Pictogram name="check" size={28} />
          <p>
            <strong>All clear. </strong>
            <span>{readout.calm}</span>
          </p>
        </div>
      )}
      {readout.items.map((item) => (
        <Alert key={`${item.source}-${item.title}`} item={item} catColors={catColors} />
      ))}
    </section>
  );
});

/** One line per message from readErrors. */
export const ErrorsBanner = cardMemo(function ErrorsBanner({ messages }) {
  return (
    <div className="errors" hidden={!messages.length}>
      {messages.map((message) => (
        <p key={message}>
          <Pictogram name="alert" size={16} />
          <span>{message}</span>
        </p>
      ))}
    </div>
  );
});

// ---------- waste drawer ----------

/** `d` from readDrawer. */
export const DrawerCard = cardMemo(function DrawerCard({ drawer }) {
  return (
    <section className="card card-drawer" data-level={drawer.level} aria-label="Waste drawer">
      <CardHead icon="drawer" label="Waste drawer" />
      <div className="dial">
        <Ring
          size={200}
          radius={84}
          width={16}
          fraction={drawer.p}
          cls="ring-drawer"
          mark={drawer.mark}
          label={drawer.ringLabel}
        />
        <div className="dial-read">
          <p className="dial-num">
            <span>{number(drawer.percent)}</span>
            <span className="dial-unit">%</span>
          </p>
          <p className="dial-dir">
            <Pictogram name="arrowUp" size={14} />
            <span>filling</span>
          </p>
        </div>
      </div>
      <div className="card-read">
        <p className="card-kicker">
          <Pictogram name="calendar" size={16} />
          <span>{drawer.kicker}</span>
        </p>
        <p className="card-value">{drawer.when}</p>
        {drawer.sub && <p className="card-sub">{drawer.sub}</p>}
      </div>
    </section>
  );
});

// ---------- litter ----------

// The tub full of sand: the inside runs from y=40 down to its rounded bottom at y=114, the walls
// sloping in. CSS trims the top off for the fill level (`--fill`, see .tub-sand in styles.css).
const SAND = "M19 40H131L121 106a10 10 0 0 1-10 8H39a10 10 0 0 1-10-8Z";
// Rows of grains inside the walls, top to bottom.
const GRAIN = "M32.1 54H117.9M34.5 70H115.5M37 86H113M39.2 101H110.8";

/** `l` from readLitter. */
export const LitterCard = cardMemo(function LitterCard({ litter }) {
  const named = litter.tubLabel != null;
  const sand = litter.fill > 0;
  return (
    <section
      className="card card-litter"
      data-level={litter.level}
      data-hopper={litter.hopper?.level}
      aria-label="Litter"
    >
      <CardHead icon="litter" label="Litter" />
      <div className="tub-disc">
        <svg
          className="tub"
          viewBox="0 0 150 120"
          style={{ "--fill": litter.fill }}
          {...(named ? { role: "img", "aria-label": litter.tubLabel } : { "aria-hidden": "true" })}
        >
          <rect className="tub-rim" x={6} y={20} width={138} height={8} rx={4} />
          <path className="tub-body" d="M16 28h118l-12 78a10 10 0 0 1-10 8H38a10 10 0 0 1-10-8L16 28Z" />
          {sand && <path className="tub-sand" d={SAND} />}
          {sand && !litter.low && (
            <g className="tub-grains">
              {/* Spans the tub's inside, so the grains are trimmed against the same box as the sand. */}
              <rect x={19} y={40} width={112} height={74} fill="none" />
              <path className="tub-grain" d={GRAIN} />
            </g>
          )}
        </svg>
        {litter.hopper && (
          <Ring
            size={220}
            radius={105}
            width={10}
            fraction={litter.hopper.p}
            cls="ring-hopper"
            label={litter.hopper.label}
          />
        )}
      </div>
      <div className="card-read">
        <p className="card-value">
          <Pictogram name={litter.low ? "alert" : "check"} size={24} />
          <span>{litter.word}</span>
        </p>
        <p className="card-sub" title={litter.hopper?.why}>
          {litter.sub}
        </p>
      </div>
    </section>
  );
});

// ---------- cleaning: litter box + Roomba ----------

const BADGE = { ok: "check", critical: "x", info: "clock", warning: "alert" };

function CleanRow({ row, pic }) {
  return (
    <div className="clean-row" data-kind={row.kind}>
      <div className="row-pic-wrap">
        {pic}
        <span className="badge" data-kind={row.kind}>
          <Pictogram name={BADGE[row.kind] || "clock"} size={14} />
        </span>
      </div>
      <div className="row-text">
        <p className="row-label">{row.label}</p>
        <p className="row-title">{row.title}</p>
        {row.sub && <p className={row.short ? "row-sub sub-full" : "row-sub"}>{row.sub}</p>}
        {row.short && <p className="row-sub sub-short">{row.short}</p>}
      </div>
    </div>
  );
}

/** The cat in the box while one is, otherwise a broom. */
function BoxPic({ cat, catColors }) {
  if (cat) return <CatAvatar name={cat} color={catColors[cat]} />;
  return (
    <span className="row-pic">
      <Pictogram name="broom" size={32} />
    </span>
  );
}

/** `c` from readCleaning. */
export const CleaningCard = cardMemo(function CleaningCard({ cleaning, catColors }) {
  return (
    <section className="card card-cleaning" aria-label="Cleaning">
      <CardHead icon="sparkle" label="Cleaning" />
      {cleaning.box && <CleanRow row={cleaning.box} pic={<BoxPic cat={cleaning.box.cat} catColors={catColors} />} />}
      <CleanRow
        row={cleaning.roomba}
        pic={
          <span className="row-pic">
            <Pictogram name="robot" size={36} />
          </span>
        }
      />
    </section>
  );
});

// ---------- cats ----------

const BOWL = ["M3.5 10h17a8.5 8.5 0 0 1-17 0Z", "M8.5 6.5h.01M12 5h.01M15.5 6.5h.01"];
const TUB = ["M3.5 7.5h17l-1.5 8a2 2 0 0 1-2 1.6H7a2 2 0 0 1-2-1.6l-1.5-8Z", "M7 12c1.7-1.5 3.3-1.5 5 0s3.3 1.5 5 0"];

/** A ring with the number and unit inside and a one-line caption under it. */
function StatRing({ stat, caption, icon }) {
  return (
    <div className="stat">
      <div className="stat-dial">
        <Ring size={92} radius={38} width={8} fraction={stat.p} cls="ring-cat" label={stat.label} />
        <p className="stat-read">
          <span className="stat-num">{stat.value}</span>
          <span className="stat-unit">{stat.unit}</span>
        </p>
      </div>
      <p className="stat-cap">
        <svg className="cap-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d={icon[0]} />
          <path d={icon[1]} />
        </svg>
        <span>{caption}</span>
      </p>
    </div>
  );
}

function CatArt({ name }) {
  const [missing, setMissing] = useState(false);
  return (
    <div className="cat-art">
      {missing ? (
        <CatAvatar name={name} />
      ) : (
        <>
          <span className="cat-halo" />
          <img
            className="cutout"
            src={`assets/cats/${encodeURIComponent(name.toLowerCase())}-cutout.png`}
            alt={`Drawing of ${name}`}
            loading="lazy"
            onError={() => setMissing(true)}
          />
        </>
      )}
    </div>
  );
}

/** `cat` from readCats; `color` is the cat's identity color, set once as `--ring` for the card. */
export const CatCard = cardMemo(function CatCard({ cat, color }) {
  return (
    <section className="card card-cat" aria-label={cat.name} style={{ "--ring": color }}>
      <span className="cat-badge" aria-hidden="true">
        <Pictogram name="bowl" size={20} />
      </span>
      <CatArt name={cat.name} />
      <div className="cat-main">
        <div className="cat-top">
          <div>
            <h2 className="cat-name">
              <span className="cat-dot" />
              <span>{cat.name}</span>
            </h2>
            {cat.feeder && <p className="card-sub">{cat.feeder.name} feeder</p>}
          </div>
          {cat.blocked && (
            <p className="chip-warn">
              <Pictogram name="alert" size={16} />
              <span>Feeder blocked</span>
            </p>
          )}
        </div>
        <div className="stats">
          <StatRing stat={cat.eat} caption="Eating today" icon={BOWL} />
          <StatRing stat={cat.litter} caption="Litter today" icon={TUB} />
        </div>
        {cat.nextMeal && (
          <p className="cat-next">
            <Pictogram name="clock" size={18} />
            <span>{cat.nextMeal}</span>
          </p>
        )}
      </div>
    </section>
  );
});

// ---------- raw sensor values ----------

/** `rows` from readProperties. */
export const PropertiesCard = cardMemo(function PropertiesCard({ title, rows }) {
  return (
    <section className="card card-properties" aria-label={title}>
      <CardHead icon="litter" label={title} />
      <dl className="properties">
        {rows.map((row) => (
          <div key={row.name} className="property">
            <dt>{row.name}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
});

// ---------- pattern tiles (inside History) ----------

/** One cat's mini chart. `options` gives columnChart its options beyond the data. */
function Insight({ name, color, headline, sub, chart, options }) {
  // Redraw only when the data or color changes, not on every render: `options` is a new
  // object each render, and `name` changes only with `chart`.
  const draw = useCallback(
    (el) => columnChart(el, { ...chart, series: [{ name, color, values: chart.values }], ...options }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chart, color],
  );
  return (
    <div className="insight">
      <div className="insight-head">
        <div className="who">
          <CatAvatar name={name} color={color} />
          <span>{name}</span>
        </div>
        <div className="insight-num">{headline}</div>
        <div className="insight-sub">{sub}</div>
      </div>
      <ImperativeChart className="mini-chart" draw={draw} />
    </div>
  );
}

/** `gaps` from readGaps. */
export const GapsTile = cardMemo(function GapsTile({ gaps, catColors }) {
  return (
    <article className="card tile-insight">
      <h2 className="tile-title">
        <Pictogram name="clock" />
        <span>Between litter visits</span>
      </h2>
      <p className="tile-note">Hours between visits, share of all gaps</p>
      {gaps.length ? (
        gaps.map((gap) => (
          <Insight
            key={gap.name}
            name={gap.name}
            color={catColors[gap.name]}
            headline={<span>{gap.headline}</span>}
            sub={gap.sub}
            chart={gap.chart}
            options={{
              height: 84,
              line: true,
              format: (value) => `${number(value)}%`,
              ariaLabel: `${gap.name}: time between litter box visits`,
            }}
          />
        ))
      ) : (
        <p className="muted">Not enough visits yet</p>
      )}
    </article>
  );
});

/** `meals` from readMeals. */
export const MealsTile = cardMemo(function MealsTile({ meals, catColors }) {
  return (
    <article className="card tile-insight">
      <h2 className="tile-title">
        <Pictogram name="bowl" />
        <Pictogram name="chevron" size={14} />
        <Pictogram name="litter" />
        <span>Litter after meals</span>
      </h2>
      <p className="tile-note">Litter box visits before and after each meal. Line = chance (1×).</p>
      {meals.length ? (
        meals.map((meal) => (
          <Insight
            key={meal.name}
            name={meal.name}
            color={catColors[meal.name]}
            sub={meal.sub}
            chart={meal.chart}
            headline={
              <>
                <span>{meal.ratio}</span>
                <span className="unit">×</span>
              </>
            }
            options={{
              height: 84,
              reference: { value: 1, label: "" },
              format: (value) => `${number(value, 1)}×`,
              ariaLabel: `${meal.name}: litter box visits around meals, relative to chance`,
            }}
          />
        ))
      ) : (
        <p className="muted">Not enough overlap yet.</p>
      )}
    </article>
  );
});
