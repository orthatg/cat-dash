// History charts of the litter box's raw numeric API properties, under their API names.

import { memo, useMemo } from "react";
import { longDateTime, number } from "../js/format.js";
import { ChartCard, StepChart } from "./charts.jsx";
import { propertyPoints } from "./derive.js";

const DAY = 86_400_000;
const millimetres = (value) => `${number(value, 1)} mm`;

// One chart per scale: the two litter distances are close together, the drawer's is far below.
const CHARTS = [
  {
    title: "Litter level",
    sub: "Distance from the sensor down to the litter: higher means less litter",
    lines: [
      { name: "litterLevel", color: "var(--litter-mark)" },
      { name: "optimalLitterLevel", color: "var(--ink)", thin: true },
    ],
  },
  {
    title: "DFILevelMM",
    sub: "The waste drawer sensor's own distance reading",
    lines: [{ name: "DFILevelMM", color: "var(--litter-mark)" }],
  },
];

function PropertyChart({ chart, title, properties, domain }) {
  const series = useMemo(
    () => chart.lines.map((line) => ({ ...line, points: propertyPoints(properties[line.name], domain[0]) })),
    [chart, properties, domain],
  );
  const rows = series
    .flatMap((entry) => entry.points.map((point) => ({ ...point, name: entry.name })))
    .sort((first, second) => second.time - first.time)
    .map((point) => [longDateTime(new Date(point.time)), point.name, millimetres(point.value)]);
  return (
    <ChartCard title={title} sub={chart.sub} legend={series} table={{ columns: ["Since", "Property", "Value"], rows }}>
      <StepChart series={series} domain={domain} format={millimetres} ariaLabel={title} />
    </ChartCard>
  );
}

/** `litter` from History: one set of charts per litter box, over the last `days` days. */
export const PropertyCharts = memo(function PropertyCharts({ litter, days }) {
  // Ends when this history was loaded, like the other History charts.
  const domain = useMemo(() => {
    const now = Date.now();
    return [now - days * DAY, now];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [litter, days]);
  return litter.flatMap(({ box, properties }) =>
    CHARTS.map((chart) => (
      <PropertyChart
        key={`${box.device_id}-${chart.title}`}
        chart={chart}
        title={litter.length > 1 ? `${box.name}: ${chart.title}` : chart.title}
        properties={properties}
        domain={domain}
      />
    )),
  );
});
