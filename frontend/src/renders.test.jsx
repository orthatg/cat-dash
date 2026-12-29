// @vitest-environment jsdom
// Cards render only when what they say changes: an identical status push renders none, and a
// change to one device's reading renders only its card. Each card is wrapped in a counter.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, expect, test, vi } from "vitest";
import { DataSourceProvider } from "./dataSource.js";
import { Dashboard } from "./Dashboard.jsx";

const renders = vi.hoisted(() => /** @type {Record<string, number>} */ ({}));
vi.mock("./Cards.jsx", async (importOriginal) => {
  const { memo } = await import("react");
  const mod = /** @type {Record<string, any>} */ (await importOriginal());
  /** @type {Record<string, any>} */
  const out = {};
  for (const [name, Component] of Object.entries(mod)) {
    const isMemo = Component?.$$typeof === Symbol.for("react.memo");
    const inner = isMemo ? Component.type : Component;
    const counted = (props) => {
      renders[name] = (renders[name] ?? 0) + 1;
      return inner(props);
    };
    out[name] = isMemo ? memo(counted, Component.compare) : counted;
  }
  return out;
});

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

const box = (over = {}) => ({
  device_id: "box",
  name: "Box",
  online: true,
  powered_on: true,
  status_code: "RDY",
  waste_drawer_percent: 40,
  waste_drawer_full: false,
  sleeping: false,
  cats: [{ name: "Zora", weight_lbs: 5 }],
  last_clean_cycle_at: "2026-11-30T10:00:00Z",
  last_cat_detected_at: "2026-11-30T09:55:00Z",
  last_emptied_at: null,
  updated_at: "2026-11-30T10:01:00Z",
  ...over,
});
const feeder = () => ({
  device_id: "f1",
  name: "Octavius",
  online: true,
  food_low: false,
  next_feed_at: null,
  last_feed_at: null,
  today_eat_count: 0,
  updated_at: "2026-11-30T10:01:00Z",
});
const status = (over = {}) => ({ litter_boxes: [box(over)], feeders: [feeder()], errors: {}, configured: {} });
const history = {
  litter: [
    {
      box: box(),
      daily: [],
      drawer: { levels: [], emptied: [] },
      cats: [{ date: "2026-11-01", cat: "Zora", visits: 4, weight_lbs: 5 }],
      properties: {},
    },
  ],
  feeds: [
    { feeder: feeder(), daily: [], visits: [{ date: "2026-11-01", pet_name: "Maui", visits: 2, eating_seconds: 600 }] },
  ],
  insights: { cats: [], days: 30 },
};

test("a status push renders only the cards whose read-out changed", async () => {
  let emit = (_s) => {};
  const source = {
    subscribe: (onStatus, onState) => {
      emit = (nextStatus) => {
        onStatus(nextStatus);
        onState("live");
      };
      return () => {};
    },
    history: async () => history,
    roomba: async () => ({ name: "Geoffrey", state: "docked", fetched_at: "2026-11-30T10:00:00Z" }),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DataSourceProvider source={source}>
        <Dashboard />
      </DataSourceProvider>
    </QueryClientProvider>,
  );
  act(() => emit(status()));
  await waitFor(() => expect(screen.getByRole("region", { name: "Maui" })).toBeTruthy());
  await waitFor(() => expect(screen.getByText("Roomba · Geoffrey")).toBeTruthy());
  await act(async () => {});

  const take = () => {
    const counts = { ...renders };
    for (const key of Object.keys(renders)) delete renders[key];
    return counts;
  };
  take();
  for (let round = 0; round < 5; round++) act(() => emit(status()));
  const same = take();
  act(() => emit(status({ waste_drawer_percent: 41 })));
  const drawer = take();
  expect(same).toEqual({});
  expect(drawer).toEqual({ DrawerCard: 1 });
});
