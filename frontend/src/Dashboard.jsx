// The whole dashboard page. Data comes from useDashboard (and so from whichever data source
// the page provides); what each card says comes from useReadouts.

import { useCallback, useEffect, useMemo, useRef } from "react";
import { chartCard } from "../js/charts.js";
import { readUpdated } from "../js/readouts.js";
import {
  AttentionBar,
  CatCard,
  CleaningCard,
  DrawerCard,
  ErrorsBanner,
  GapsTile,
  LitterCard,
  MealsTile,
} from "./Cards.jsx";
import { catToken } from "./derive.js";
import { historyCharts } from "./historyCharts.js";
import { ImperativeNode, Pictogram } from "./ui.jsx";
import { RANGES, useDashboard } from "./useDashboard.js";
import { useReadouts } from "./useReadouts.js";

const LIVE_TEXT = { live: "Live", down: "Disconnected", connecting: "Connecting" };

function Header({ live, status, now, badge, extra }) {
  const updated = readUpdated(status, now);
  return (
    <header className="bar">
      <h1>Cat Dash</h1>
      {badge}
      <span className="today">
        {new Date(now).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
      </span>
      {updated && (
        <span className="today updated" data-stale={String(updated.stale)}>
          {updated.text}
        </span>
      )}
      <span className="live" data-state={live} role="status">
        <span className="live-dot" aria-hidden="true" />
        <span className="live-text">{LIVE_TEXT[live]}</span>
      </span>
      {extra}
    </header>
  );
}

/** History didn't load: said in the summary (seen while collapsed), with a retry inside. */
function HistoryError({ stale, onRetry }) {
  return (
    <p className="history-error" role="alert">
      <Pictogram name="alert" size={16} />
      <span>{stale ? "Couldn't refresh the history. Showing the last one loaded." : "Couldn't load the history."}</span>
      <button type="button" className="text-button" onClick={onRetry}>
        Try again
      </button>
    </p>
  );
}

function History({ dash, readouts }) {
  const { history, days, setDays, historyLoading, historyFailed, refresh, catColors, feederColors, feederCats } = dash;
  const { facts, gaps, meals } = readouts;
  const builders = useMemo(
    () =>
      history
        ? historyCharts(history, days, { catColors, feederColors, feederCats }).map((spec) => ({
            key: spec.title,
            build: () => chartCard(spec),
          }))
        : [],
    [history, days, catColors, feederColors, feederCats],
  );
  const loading = historyLoading ? " loading" : "";
  return (
    <details className="more">
      <summary>
        <span className="more-label">History</span>
        <span className="facts">
          {facts.map((fact, i) => (
            <span key={i} className="fact">
              {fact.map((part, j) => (part.strong ? <strong key={j}>{part.text}</strong> : part.text))}
            </span>
          ))}
          {historyFailed && <span className="fact fact-failed">Didn't load</span>}
        </span>
      </summary>
      {historyFailed && <HistoryError stale={history != null} onRetry={refresh} />}
      <div className="more-bar">
        <span className="more-bar-label" id="range-label">
          Last
        </span>
        <span className="range" role="radiogroup" aria-labelledby="range-label">
          {RANGES.map((d) => (
            <button key={d} type="button" role="radio" aria-checked={d === days} onClick={() => setDays(d)}>
              {d}d
            </button>
          ))}
        </span>
      </div>
      <div className={`insight-grid${loading}`}>
        {history && <GapsTile gaps={gaps} catColors={catColors} />}
        {history && <MealsTile meals={meals} catColors={catColors} />}
      </div>
      <div className={`charts${loading}`}>
        {builders.map((b) => (
          <ImperativeNode key={b.key} build={b.build} />
        ))}
      </div>
    </details>
  );
}

/** A drawer and a litter card per box, then the cleaning card. */
function HeroCards({ litterBoxes, cleaning, catColors }) {
  return (
    <>
      {litterBoxes.length === 0 && <p className="muted">No litter box connected.</p>}
      {litterBoxes.map((box) => [
        <DrawerCard key={`${box.id}-drawer`} d={box.drawer} />,
        <LitterCard key={`${box.id}-litter`} l={box.litter} />,
      ])}
      <CleaningCard c={cleaning} catColors={catColors} />
    </>
  );
}

/** Cat cards appear once history says which cat eats where. */
function CatCards({ cats, catColors, historyFailed }) {
  if (cats.length === 0 && historyFailed) return <p className="muted">Couldn't load the cats (no history).</p>;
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
  const { status, now, catColors } = dash;
  const readouts = useReadouts(dash);
  const { attention, errors, litterBoxes, cleaning, cats } = readouts;

  const count = attention?.items.length ?? 0;
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "") || "Cat Dash"; // keeps the page's own title
    document.title = count ? `(${count}) ${base}` : base;
  }, [count]);

  return (
    <div className="viz-root" ref={root}>
      <Header live={dash.live} status={status} now={now} badge={badge} extra={headerExtra} />
      {attention ? (
        <AttentionBar readout={attention} catColors={catColors} />
      ) : (
        <section className="attention" data-level="ok" aria-label="What needs you" aria-live="polite">
          <div className="calm">
            <p>Checking the devices…</p>
          </div>
        </section>
      )}
      <ErrorsBanner messages={errors} />
      <main>
        <div className="hero" aria-label="Litter box and cleaning">
          {status ? (
            <HeroCards litterBoxes={litterBoxes} cleaning={cleaning} catColors={catColors} />
          ) : (
            <p className="muted">Loading…</p>
          )}
        </div>
        <div className="cats" aria-label="Cats">
          {status && <CatCards cats={cats} catColors={catColors} historyFailed={dash.historyFailed} />}
        </div>
        <History dash={dash} readouts={readouts} />
      </main>
      <div id="tooltip" className="tooltip" role="tooltip" hidden />
      {children}
    </div>
  );
}
