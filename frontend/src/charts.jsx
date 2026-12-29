// React chart pieces: a card with a chart/table toggle, and a step chart for values that hold
// until they next change. They look like the older DOM charts in js/charts.js and share its scales.

import { useEffect, useMemo, useRef, useState } from "react";
import { dayTicks, leftMargin, niceScale } from "../js/charts.js";
import { longDateTime, shortDay } from "../js/format.js";

const PLOT_H = 180;
const TOP = 10;
const AXIS_H = 22;
const RIGHT = 10;

/** The element's width, kept current. Stays at the last one while the element is hidden. */
function useWidth(initial = 400) {
  const ref = useRef(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const measured = Math.round(entry.contentRect.width);
      if (measured) setWidth(measured);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function DataTable({ columns, rows }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, index) => (
                <td key={columns[index]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Title, legend (for two or more series) and a chart/table toggle around a chart (`children`). */
export function ChartCard({ title, sub, legend = [], table, children }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className="chart-card" aria-label={title}>
      <div className="chart-head">
        <div>
          <h3 className="chart-title">{title}</h3>
          {sub && <p className="chart-sub">{sub}</p>}
        </div>
        <button
          type="button"
          className="chart-toggle"
          aria-pressed={showTable}
          onClick={() => setShowTable((shown) => !shown)}
        >
          {showTable ? "Chart" : "Table"}
        </button>
      </div>
      {legend.length > 1 && (
        <ul className="legend">
          {legend.map((entry) => (
            <li key={entry.name}>
              <span className="key-line" style={{ background: entry.color }} />
              <span>{entry.name}</span>
            </li>
          ))}
        </ul>
      )}
      {showTable ? <DataTable {...table} /> : <div className="chart-body">{children}</div>}
    </section>
  );
}

/** Beside the pointer, on whichever side has room. */
function Tooltip({ clientX, clientY, title, rows }) {
  const onLeft = clientX > window.innerWidth / 2;
  const below = clientY < 120;
  return (
    <div
      className="tooltip"
      role="tooltip"
      style={{
        width: "max-content",
        left: clientX + (onLeft ? -14 : 14),
        top: clientY + (below ? 16 : -12),
        transform: `translate(${onLeft ? "-100%" : "0"}, ${below ? "0" : "-100%"})`,
      }}
    >
      <div className="tt-title">{title}</div>
      {rows.map((row) => (
        <div key={row.name} className="tt-row">
          <span className="tt-key" style={{ background: row.color }} />
          <span className="tt-value">{row.value}</span>
          <span className="tt-name">{row.name}</span>
        </div>
      ))}
    </div>
  );
}

const pointAt = (points, time) => points.findLast((point) => point.time <= time);

/**
 * Lines that hold each value until the next change, up to the end of the domain.
 * @param {{
 *   series: { name: string, color: string, thin?: boolean, points: { time: number, value: number }[] }[],
 *   domain: [number, number], format: (value: number) => string, ariaLabel: string }} props
 *   `points` oldest first. `domain` in ms. `thin` is for a reference such as a target.
 */
export function StepChart({ series, domain, format, ariaLabel }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null); // { time, clientX, clientY }
  const [start, end] = domain;

  const plot = useMemo(() => {
    const values = series.flatMap((entry) => entry.points.map((point) => point.value));
    if (!values.length) return null;
    // Room above and below, so a value that never changes is a line mid-chart.
    const scale = niceScale(Math.min(...values) - 4, Math.max(...values) + 4);
    const left = leftMargin(scale, format);
    const plotW = Math.max(100, width - left - RIGHT);
    const x = (time) => left + ((time - start) / Math.max(1, end - start)) * plotW;
    const y = (value) => TOP + PLOT_H - ((value - scale.min) / (scale.max - scale.min)) * PLOT_H;
    const paths = series
      .filter((entry) => entry.points.length)
      .map((entry) => {
        const [first, ...rest] = entry.points;
        const steps = rest.map((point) => `H${x(point.time).toFixed(1)}V${y(point.value).toFixed(1)}`);
        const line = `M${x(first.time).toFixed(1)},${y(first.value).toFixed(1)}${steps.join("")}H${x(end).toFixed(1)}`;
        // Too short a line to see, such as a property first saved just now, gets a dot.
        const dot = x(end) - x(first.time) < 6 ? { x: x(end), y: y(entry.points.at(-1).value) } : null;
        return { name: entry.name, color: entry.color, thin: entry.thin, line, dot };
      });
    const times = [...new Set(series.flatMap((entry) => entry.points.map((point) => point.time)))].sort(
      (first, second) => first - second,
    );
    return { scale, left, plotW, x, y, paths, times, days: dayTicks(start, end, plotW) };
  }, [series, start, end, width, format]);

  if (!plot)
    return (
      <div ref={ref} className="chart-empty">
        No data in this range yet.
      </div>
    );
  const { scale, left, plotW, x, y, paths, times, days } = plot;

  const onPointerMove = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    setHover({ time: start + fraction * (end - start), clientX: e.clientX, clientY: e.clientY });
  };
  const showTime = (overlay, time) => {
    const box = overlay.getBoundingClientRect();
    const fraction = (time - start) / Math.max(1, end - start);
    setHover({ time, clientX: box.left + fraction * box.width, clientY: box.top + 30 });
  };
  /** Arrow keys go from change to change. */
  const onKeyDown = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const from = hover?.time ?? end;
    const next =
      e.key === "ArrowLeft" ? times.findLast((time) => time < from) : (times.find((time) => time > from) ?? end);
    if (next != null) showTime(e.currentTarget, next);
  };

  const read = hover
    ? series
        .map((entry) => ({ ...entry, point: pointAt(entry.points, hover.time) }))
        .filter((entry) => entry.point)
        .map((entry) => ({ name: entry.name, color: entry.color, value: entry.point.value }))
    : [];
  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${width} ${TOP + PLOT_H + AXIS_H}`} role="group" aria-label={ariaLabel}>
        {scale.ticks.map((tick) => (
          <g key={tick}>
            <line
              className={tick === scale.min ? "baseline" : "grid"}
              x1={left}
              x2={left + plotW}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text x={left - 6} y={y(tick) + 4} textAnchor="end">
              {format(tick)}
            </text>
          </g>
        ))}
        {days.map((midnight) => (
          <text key={midnight.getTime()} x={x(midnight.getTime())} y={TOP + PLOT_H + 15} textAnchor="middle">
            {shortDay(midnight)}
          </text>
        ))}
        {paths.map((path) => (
          <path
            key={path.name}
            d={path.line}
            fill="none"
            style={{ stroke: path.color }}
            strokeWidth={path.thin ? 1 : 2}
            strokeLinejoin="round"
          />
        ))}
        {paths
          .filter((path) => path.dot)
          .map((path) => (
            <circle key={path.name} cx={path.dot.x} cy={path.dot.y} r={4} style={{ fill: path.color }} />
          ))}
        {hover && <line className="crosshair" x1={x(hover.time)} x2={x(hover.time)} y1={TOP} y2={TOP + PLOT_H} />}
        {read.map((row) => (
          <circle
            key={row.name}
            cx={x(hover.time)}
            cy={y(row.value)}
            r={4}
            strokeWidth={2}
            style={{ fill: row.color, stroke: "var(--surface-1)" }}
          />
        ))}
        <rect
          className="hit"
          x={left}
          y={TOP}
          width={plotW}
          height={PLOT_H}
          tabIndex={0}
          role="img"
          aria-label={`${ariaLabel}. Use arrow keys to read values.`}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHover(null)}
          onFocus={(e) => showTime(e.currentTarget, end)}
          onBlur={() => setHover(null)}
          onKeyDown={onKeyDown}
        />
      </svg>
      {hover && (
        <Tooltip
          clientX={hover.clientX}
          clientY={hover.clientY}
          title={longDateTime(new Date(hover.time))}
          rows={read.map((row) => ({ ...row, value: format(row.value) }))}
        />
      )}
    </div>
  );
}
