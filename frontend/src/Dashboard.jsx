// The whole dashboard page. Data comes from useDashboard (and so from whichever data source
// the page provides); what each card says comes from js/readouts.js.

import { useCallback, useEffect, useMemo, useRef } from "react";
import { chartCard } from "../js/charts.js";
import {
  readAttention, readCats, readCleaning, readDrawer, readErrors, readGaps, readLitter, readMeals, readPatterns, readUpdated,
} from "../js/readouts.js";
import {
  AttentionBar, CatCard, CleaningCard, DrawerCard, ErrorsBanner, GapsTile, LitterCard, MealsTile,
} from "./Cards.jsx";
import { byName } from "./data/source.js";
import { catToken } from "./derive.js";
import { historyCharts } from "./historyCharts.js";
import { ImperativeNode } from "./ui.jsx";
import { RANGES, useDashboard } from "./useDashboard.js";

const LIVE_TEXT = { live: "Live", down: "Disconnected", connecting: "Connecting" };

function Header({ live, status, now, badge, extra }) {
  const updated = readUpdated(status, now);
  return (
    <header className="bar">
      <h1>Cat Dash</h1>
      {badge}
      <span className="today">{new Date(now).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</span>
      {updated && <span className="today updated" data-stale={String(updated.stale)}>{updated.text}</span>}
      <span className="live" data-state={live} role="status">
        <span className="live-dot" aria-hidden="true" /><span className="live-text">{LIVE_TEXT[live]}</span>
      </span>
      {extra}
    </header>
  );
}

function History({ dash }) {
  const { history, days, setDays, historyLoading, catColors, feederColors, feederCats } = dash;
  const facts = useMemo(() => (history ? readPatterns(history, days) : []), [history, days]);
  const gaps = useMemo(() => (history ? readGaps(history.insights.cats) : []), [history]);
  const meals = useMemo(() => (history ? readMeals(history.insights.cats) : []), [history]);
  const builders = useMemo(() => (history
    ? historyCharts(history, days, { catColors, feederColors, feederCats }).map((spec) => ({ key: spec.title, build: () => chartCard(spec) }))
    : []), [history, days, catColors, feederColors, feederCats]);
  const loading = historyLoading ? " loading" : "";
  return (
    <details className="more">
      <summary>
        <span className="more-label">History</span>
        <span className="facts">
          {facts.map((fact, i) => (
            <span key={i} className="fact">{fact.map((part, j) => (part.strong ? <strong key={j}>{part.text}</strong> : part.text))}</span>
          ))}
        </span>
      </summary>
      <div className="more-bar">
        <span className="more-bar-label" id="range-label">Last</span>
        <span className="range" role="radiogroup" aria-labelledby="range-label">
          {RANGES.map((d) => (
            <button key={d} type="button" role="radio" aria-checked={d === days} onClick={() => setDays(d)}>{d}d</button>
          ))}
        </span>
      </div>
      <div className={`insight-grid${loading}`}>
        {history && <GapsTile gaps={gaps} catColors={catColors} />}
        {history && <MealsTile meals={meals} catColors={catColors} />}
      </div>
      <div className={`charts${loading}`}>
        {builders.map((b) => <ImperativeNode key={b.key} build={b.build} />)}
      </div>
    </details>
  );
}

/** A drawer and a litter card per box, then the cleaning card. */
function HeroCards({ boxes, roomba, now, catColors }) {
  return (
    <>
      {boxes.length === 0 && <p className="muted">No litter box connected.</p>}
      {boxes.map((box) => [
        <DrawerCard key={`${box.device_id}-drawer`} d={readDrawer(box, now)} />,
        <LitterCard key={`${box.device_id}-litter`} l={readLitter(box)} />,
      ])}
      <CleaningCard c={readCleaning(boxes[0] || null, roomba, now)} catColors={catColors} />
    </>
  );
}

/** Cat cards appear once history says which cat eats where. */
function CatCards({ cats, catColors }) {
  if (cats.length === 0) return <p className="muted">Loading the cats…</p>;
  return cats.map((cat) => <CatCard key={cat.name} cat={cat} color={catColors[cat.name]} />);
}

/**
 * @param {{ badge?: React.ReactNode, headerExtra?: React.ReactNode, children?: React.ReactNode }} props
 *   `badge` goes after the title, `headerExtra` at the end of the header, `children` inside the
 *   page root (where the color and font tokens live).
 */
export function Dashboard({ badge, headerExtra, children }) {
  const root = useRef(null);
  // A cat with its own --cat-<name> color in styles.css keeps it.
  const named = useCallback((cat) => {
    const token = catToken(cat);
    return root.current && getComputedStyle(root.current).getPropertyValue(token).trim() ? `var(${token})` : null;
  }, []);
  const dash = useDashboard({ named });
  const { status, roomba, now, catColors, feederCats, catStats } = dash;

  const attention = status ? readAttention({ status, roomba: roomba.data, feederCats }, now) : null;
  const count = attention?.items.length ?? 0;
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "") || "Cat Dash"; // keeps the page's own title
    document.title = count ? `(${count}) ${base}` : base;
  }, [count]);

  const boxes = status ? status.litter_boxes.slice().sort(byName) : [];
  const feeders = status ? status.feeders.slice().sort(byName) : [];
  const cats = status ? readCats({ boxes, feeders, feederCats, catStats }) : [];

  return (
    <div className="viz-root" ref={root}>
      <Header live={dash.live} status={status} now={now} badge={badge} extra={headerExtra} />
      {attention
        ? <AttentionBar readout={attention} catColors={catColors} />
        : (
          <section className="attention" data-level="ok" aria-label="What needs you" aria-live="polite">
            <div className="calm"><p>Checking the devices…</p></div>
          </section>
        )}
      <ErrorsBanner messages={status ? readErrors(status) : []} />
      <main>
        <div className="hero" aria-label="Litter box and cleaning">
          {status
            ? <HeroCards boxes={boxes} roomba={roomba} now={now} catColors={catColors} />
            : <p className="muted">Loading…</p>}
        </div>
        <div className="cats" aria-label="Cats">
          {status && <CatCards cats={cats} catColors={catColors} />}
        </div>
        <History dash={dash} />
      </main>
      <div id="tooltip" className="tooltip" role="tooltip" hidden />
      {children}
    </div>
  );
}
