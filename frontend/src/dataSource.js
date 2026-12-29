// @ts-check
// The data source seam: where the dashboard gets status, history and the Roomba. Adapters:
// live (the backend, src/liveSource.js), demo (demo/source.js) and in-memory ones in tests.
// The dashboard gets its source from <DataSourceProvider>; see CONTEXT.md ("Data source").

import { createContext, createElement, useContext } from "react";

/** @typedef {import("../js/types.js").Status} Status */
/** @typedef {import("../js/types.js").RoombaStatus} RoombaStatus */
/** @typedef {import("../js/types.js").LitterBox} LitterBox */
/** @typedef {import("../js/types.js").Feeder} Feeder */

/** @typedef {"live" | "connecting" | "down"} LiveState */

/**
 * Changes of each raw API property, oldest first, by API name. The first can be older than the
 * range: the value at its start.
 * @typedef {Record<string, { timestamp: string, value: string | number | boolean | null }[]>} PropertyChanges
 */

/**
 * History for one range: per litter box and per feeder, plus the insights.
 * @typedef {object} History
 * @property {{ box: LitterBox, daily: any[], drawer: any, cats: any[], properties: PropertyChanges }[]} litter
 * @property {{ feeder: Feeder, daily: any[], visits: any[] }[]} feeds
 * @property {any} insights
 */

/**
 * @typedef {object} DataSource
 * @property {(onStatus: (status: Status) => void, onState: (state: LiveState) => void) => () => void} subscribe
 *   Status on connect and on every change; returns an unsubscribe.
 * @property {(status: Status, days: number) => Promise<History>} history
 *   History for the devices in `status` over the last `days` days.
 * @property {(refresh?: boolean) => Promise<RoombaStatus>} roomba
 *   The Roomba's status. Slow (up to ~15 s). Rejects with `.status` 503 when it isn't set up.
 */

/**
 * The per-endpoint shape both js/api.js and demo/api.js offer.
 * @typedef {object} Endpoints
 * @property {(id: string, days: number) => Promise<any[]>} litterDaily
 * @property {(id: string, days: number) => Promise<any>} litterDrawer
 * @property {(id: string, days: number) => Promise<any[]>} litterCatsDaily
 * @property {(id: string, days: number) => Promise<PropertyChanges>} litterProperties
 * @property {(id: string, days: number) => Promise<any[]>} feederDaily
 * @property {(id: string, days: number) => Promise<any[]>} feederVisitsDaily
 * @property {(days: number) => Promise<any>} insights
 */

/** @param {{ name: string }} first @param {{ name: string }} second */
export const byName = (first, second) => first.name.localeCompare(second.name);

/**
 * History from the per-device endpoints, devices sorted by name. (A single backend endpoint
 * could replace this fan-out later without changing the dashboard.)
 * @param {Endpoints} api @param {Status} status @param {number} days @returns {Promise<History>}
 */
export async function fetchHistory(api, status, days) {
  const boxes = status.litter_boxes.slice().sort(byName);
  const feeders = status.feeders.slice().sort(byName);
  const [litter, feeds, insights] = await Promise.all([
    Promise.all(
      boxes.map(async (box) => {
        const [daily, drawer, cats, properties] = await Promise.all([
          api.litterDaily(box.device_id, days),
          api.litterDrawer(box.device_id, days),
          api.litterCatsDaily(box.device_id, days),
          api.litterProperties(box.device_id, days),
        ]);
        return { box, daily, drawer, cats, properties };
      }),
    ),
    Promise.all(
      feeders.map(async (feeder) => {
        const [daily, visits] = await Promise.all([
          api.feederDaily(feeder.device_id, days),
          api.feederVisitsDaily(feeder.device_id, days),
        ]);
        return { feeder, daily, visits };
      }),
    ),
    // The insights need at least two weeks to say anything.
    api.insights(Math.max(days, 14)),
  ]);
  return { litter, feeds, insights };
}

const Context = createContext(/** @type {DataSource | null} */ (null));

/** @param {{ source: DataSource, children?: import("react").ReactNode }} props */
export function DataSourceProvider({ source, children }) {
  return createElement(Context.Provider, { value: source }, children);
}

/** @returns {DataSource} */
export function useDataSource() {
  const source = useContext(Context);
  if (!source) throw new Error("useDataSource: wrap the dashboard in <DataSourceProvider>");
  return source;
}
