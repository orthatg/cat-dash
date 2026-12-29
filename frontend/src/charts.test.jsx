// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test } from "vitest";
import { ChartCard, StepChart } from "./charts.jsx";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const HOUR = 3_600_000;
const start = new Date(2026, 11, 28).getTime();
const domain = [start, start + 24 * HOUR];
const format = (value) => `${value} mm`;
const level = {
  name: "litterLevel",
  color: "gray",
  points: [
    { time: start, value: 448 },
    { time: start + 6 * HOUR, value: 452 },
  ],
};

test("arrow keys read the value in force at each change", () => {
  render(<StepChart series={[level]} domain={domain} format={format} ariaLabel="Litter level" />);
  const plot = screen.getByLabelText(/Use arrow keys/);
  fireEvent.focus(plot); // starts at the latest value, held to the end of the range
  expect(screen.getByRole("tooltip").textContent).toContain("452 mm");
  fireEvent.keyDown(plot, { key: "ArrowLeft" });
  fireEvent.keyDown(plot, { key: "ArrowLeft" });
  expect(screen.getByRole("tooltip").textContent).toContain("448 mm");
  fireEvent.blur(plot);
  expect(screen.queryByRole("tooltip")).toBeNull();
});

test("says so when there is nothing to draw", () => {
  render(<StepChart series={[{ ...level, points: [] }]} domain={domain} format={format} ariaLabel="Empty" />);
  expect(screen.getByText("No data in this range yet.")).toBeTruthy();
});

test("the card switches between chart and table", () => {
  render(
    <ChartCard title="Litter level" table={{ columns: ["Since", "Value"], rows: [["Mon", "448 mm"]] }}>
      <p>the chart</p>
    </ChartCard>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Table" }));
  expect(screen.getByRole("cell", { name: "448 mm" })).toBeTruthy();
  expect(screen.queryByText("the chart")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Chart" }));
  expect(screen.getByText("the chart")).toBeTruthy();
});
