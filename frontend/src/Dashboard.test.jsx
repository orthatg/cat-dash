// @vitest-environment jsdom
// The whole page on the demo data source: checks the wiring from data source to read-outs to
// cards. What each read-out says is tested in js/readouts.test.js.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { demoSource } from "../demo/source.js";
import { store } from "../demo/model.js";
import { Dashboard } from "./Dashboard.jsx";
import { DataSourceProvider } from "./data/source.js";

beforeAll(() => {
  // jsdom has no layout: charts and cards only need these to exist.
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
  vi.spyOn(console, "info").mockImplementation(() => {}); // "no snapshot, using generated data"
});
afterEach(cleanup);

function renderScenario(id) {
  store.set("historySource", "generated"); // jsdom can't fetch snapshot.json
  store.useScenario(id); // keeps the history source
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DataSourceProvider source={demoSource}>
        <Dashboard />
      </DataSourceProvider>
    </QueryClientProvider>,
  );
}

describe("Dashboard", () => {
  test("before the first status it says it's checking", () => {
    renderScenario("all-clear");
    expect(screen.getByText("Checking the devices…")).toBeTruthy();
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  test("all clear: every card, both cats, the Roomba", async () => {
    renderScenario("all-clear");
    await screen.findByText("All clear.");
    expect(screen.getByRole("region", { name: "Waste drawer" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Litter" })).getByText("Good")).toBeTruthy();
    // Cat cards appear once history says which cat eats where.
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Maui" })).getByText("Octavius feeder")).toBeTruthy(),
    );
    expect(screen.getByRole("region", { name: "Zora" })).toBeTruthy();
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Cleaning" })).getByText("Roomba · Geoffrey")).toBeTruthy(),
    );
    expect(document.title).not.toMatch(/^\(\d+\)/);
  });

  test("problems reach the attention bar, the cards and the tab title", async () => {
    renderScenario("drawer-full");
    await screen.findByText("Waste drawer is full (100%)");
    expect(within(screen.getByRole("region", { name: "Waste drawer" })).getByText("Empty it now")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Cleaning" })).getByText("Not cleaning")).toBeTruthy();
    expect(document.title).toMatch(/^\(1\) /);
  });

  test("a blocked feeder shows on its cat", async () => {
    renderScenario("feeder-blocked");
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Maui" })).getByText("Feeder blocked")).toBeTruthy(),
    );
    expect(screen.getByText("Maui's feeder is blocked")).toBeTruthy();
  });

  test("history that fails to load says so, even while collapsed, and can be retried", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.set("historySource", "generated");
    store.useScenario("all-clear");
    let fail = true;
    const source = {
      ...demoSource,
      history: vi.fn((status, days) =>
        fail ? Promise.reject(new Error("HTTP 500")) : demoSource.history(status, days),
      ),
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <DataSourceProvider source={source}>
          <Dashboard />
        </DataSourceProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("Didn't load");
    expect(screen.getByRole("alert", { hidden: true }).textContent).toContain("Couldn't load the history.");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again", hidden: true }));
    await waitFor(() => expect(screen.queryByText("Didn't load")).toBeNull());
    expect(source.history).toHaveBeenCalledTimes(2);
  });

  test("integration errors show in the banner; an unset Roomba says so calmly", async () => {
    renderScenario("integration-error");
    await screen.findByText("Petlibro: Petlibro login failed; retrying in 30 min");
    cleanup();
    renderScenario("roomba-unset");
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Cleaning" })).getByText("Not set up")).toBeTruthy(),
    );
  });
});
