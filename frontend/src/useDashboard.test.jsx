// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DataSourceProvider } from "./dataSource.js";
import { useDashboard } from "./useDashboard.js";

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
const feeder = {
  device_id: "f1",
  name: "Octavius",
  online: true,
  food_low: false,
  next_feed_at: null,
  last_feed_at: null,
  today_eat_count: 0,
  updated_at: "2026-11-30T10:01:00Z",
};
const status = (over = {}) => ({ litter_boxes: [box(over)], feeders: [feeder], errors: {}, configured: {} });

/** A history for `days` that says which range it is. */
const historyFor = (days) => ({
  litter: [
    {
      box: box(),
      daily: [],
      drawer: { levels: [], emptied: [] },
      cats: [{ date: "2026-11-01", cat: "Zora", visits: 4 }],
      properties: {},
    },
  ],
  feeds: [{ feeder, daily: [], visits: [{ date: "2026-11-01", pet_name: "Maui", visits: 2, eating_seconds: 600 }] }],
  insights: { cats: [], days },
});

/** An in-memory data source the test drives: push statuses, control what history and the Roomba answer. */
function memorySource() {
  let emit = () => {};
  const source = {
    subscribe: vi.fn((onStatus, onState) => {
      emit = (nextStatus) => {
        onStatus(nextStatus);
        onState("live");
      };
      onState("connecting");
      return () => {
        emit = () => {};
      };
    }),
    history: vi.fn(async (_status, days) => historyFor(days)),
    roomba: vi.fn(async () => ({ name: "Geoffrey", state: "docked", fetched_at: new Date().toISOString() })),
    push: (nextStatus) => act(() => emit(nextStatus)),
  };
  return source;
}

function setup(source = memorySource()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }) => (
    <QueryClientProvider client={client}>
      <DataSourceProvider source={source}>{children}</DataSourceProvider>
    </QueryClientProvider>
  );
  return { source, ...renderHook(() => useDashboard(), { wrapper }) };
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("useDashboard", () => {
  test("status comes from the stream; history loads once there's a status", async () => {
    const { source, result } = setup();
    expect(result.current.live).toBe("connecting");
    expect(source.history).not.toHaveBeenCalled();
    source.push(status());
    expect(result.current.status?.litter_boxes[0].name).toBe("Box");
    expect(result.current.live).toBe("live");
    await waitFor(() => expect(result.current.history?.insights.days).toBe(30));
    expect(source.history).toHaveBeenCalledWith(expect.objectContaining({ feeders: [feeder] }), 30);
  });

  test("changing the range loads that range and remembers it", async () => {
    const { source, result } = setup();
    source.push(status());
    await waitFor(() => expect(result.current.history).toBeDefined());
    act(() => result.current.setDays(7));
    expect(result.current.days).toBe(7);
    await waitFor(() => expect(result.current.history?.insights.days).toBe(7));
    expect(localStorage.getItem("catdash.days")).toBe("7");
    expect(source.history).toHaveBeenLastCalledWith(expect.anything(), 7);
  });

  test("a failed refresh says so and keeps what was loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const source = memorySource();
    const { result } = setup(source);
    source.push(status());
    await waitFor(() => expect(result.current.history?.insights.days).toBe(30));
    expect(result.current.historyFailed).toBe(false);
    source.history.mockRejectedValue(Object.assign(new Error("HTTP 500"), { status: 500 }));
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.historyFailed).toBe(true));
    expect(result.current.history?.insights.days).toBe(30);
  });

  test("a range that fails to load says so, with nothing from another range", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const source = memorySource();
    const { result } = setup(source);
    source.push(status());
    await waitFor(() => expect(result.current.history?.insights.days).toBe(30));
    source.history.mockRejectedValue(new Error("HTTP 500"));
    act(() => result.current.setDays(7));
    await waitFor(() => expect(result.current.historyFailed).toBe(true));
    expect(result.current.history).toBeUndefined();
  });

  test("history that never loaded fails with nothing to show", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const source = memorySource();
    source.history.mockRejectedValue(new Error("HTTP 500"));
    const { result } = setup(source);
    source.push(status());
    await waitFor(() => expect(result.current.historyFailed).toBe(true));
    expect(result.current.history).toBeUndefined();
  });

  test("a slow answer for an old range never replaces the new one", async () => {
    const source = memorySource();
    /** @type {(v: unknown) => void} */
    let finishSlow = () => {};
    source.history.mockImplementation((_s, days) =>
      days === 30
        ? new Promise((resolve) => {
            finishSlow = () => resolve(historyFor(30));
          })
        : Promise.resolve(historyFor(days)),
    );
    const { result } = setup(source);
    source.push(status());
    act(() => result.current.setDays(7));
    await waitFor(() => expect(result.current.history?.insights.days).toBe(7));
    await act(async () => finishSlow());
    expect(result.current.history?.insights.days).toBe(7);
  });

  test("history reloads when a clean, visit, empty or feed happens, not on other changes", async () => {
    const { source, result } = setup();
    source.push(status());
    await waitFor(() => expect(source.history).toHaveBeenCalledTimes(1));
    source.push(status({ waste_drawer_percent: 41 }));
    await act(async () => {});
    expect(source.history).toHaveBeenCalledTimes(1);
    source.push(status({ last_clean_cycle_at: "2026-11-30T11:00:00Z" }));
    await waitFor(() => expect(source.history).toHaveBeenCalledTimes(2));
    expect(result.current.history).toBeDefined();
  });

  test("history keeps the previous range on screen while the next one loads", async () => {
    const source = memorySource();
    const { result } = setup(source);
    source.push(status());
    await waitFor(() => expect(result.current.history?.insights.days).toBe(30));
    source.history.mockImplementation(() => new Promise(() => {})); // never answers
    act(() => result.current.setDays(90));
    await waitFor(() => expect(result.current.historyLoading).toBe(true));
    expect(result.current.history?.insights.days).toBe(30);
  });

  test("derives which cats eat where, their colors and their usual day", async () => {
    const { source, result } = setup();
    source.push(status());
    await waitFor(() => expect(result.current.history).toBeDefined());
    expect(result.current.feederCats).toEqual({ f1: ["Maui"] });
    // Each cat's own token when styles.css has one, else its slot: CSS picks.
    expect(result.current.catColors).toEqual({
      Maui: "var(--cat-maui, var(--series-1))",
      Zora: "var(--cat-zora, var(--series-2))",
    });
    expect(result.current.feederColors).toEqual({ f1: "var(--cat-maui, var(--series-1))" });
    expect(result.current.catStats).toMatchObject({
      Maui: { usualEatMin: 10 },
      Zora: { litterToday: 0, usualLitter: 4 },
    });
  });

  describe("Roomba", () => {
    test("answers become phase ok", async () => {
      const { result } = setup();
      expect(result.current.roomba.phase).toBe("loading");
      await waitFor(() => expect(result.current.roomba).toMatchObject({ phase: "ok", failure: null }));
      expect(result.current.roomba.data?.name).toBe("Geoffrey");
    });

    test("503 means not set up", async () => {
      const source = memorySource();
      source.roomba.mockRejectedValue(Object.assign(new Error("HTTP 503"), { status: 503 }));
      const { result } = setup(source);
      await waitFor(() => expect(result.current.roomba).toEqual({ phase: "unconfigured", data: null, failure: null }));
    });

    test("can't reach it: keeps the last good status and notes the failure", async () => {
      const source = memorySource();
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { result } = setup(source);
      await waitFor(() => expect(result.current.roomba.phase).toBe("ok"));
      source.roomba.mockRejectedValue(Object.assign(new Error("HTTP 504"), { status: 504, detail: "timeout" }));
      act(() => result.current.refresh());
      await waitFor(() => expect(result.current.roomba.failure).toEqual({ status: 504, detail: "timeout" }));
      expect(result.current.roomba).toMatchObject({ phase: "ok", data: { name: "Geoffrey" } });
    });

    test("never reached: phase error", async () => {
      const source = memorySource();
      source.roomba.mockRejectedValue(Object.assign(new Error("HTTP 504"), { status: 504 }));
      const { result } = setup(source);
      await waitFor(() => expect(result.current.roomba).toMatchObject({ phase: "error", data: null }));
    });
  });

  test("refresh asks the Roomba for a fresh reading and reloads history", async () => {
    const { source, result } = setup();
    source.push(status());
    await waitFor(() => expect(source.history).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(source.roomba).toHaveBeenCalledTimes(1));
    expect(source.roomba).toHaveBeenLastCalledWith(false);
    act(() => result.current.refresh());
    await waitFor(() => expect(source.history).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(source.roomba).toHaveBeenLastCalledWith(true));
  });
});
