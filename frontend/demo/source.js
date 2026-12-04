// @ts-check
// The demo data source: the local demo model and history snapshot (demo/api.js), no backend.
import { fetchHistory } from "../src/dataSource.js";
import { api, subscribe } from "./api.js";

/** @type {import("../src/dataSource.js").DataSource} */
export const demoSource = {
  subscribe,
  history: (status, days) => fetchHistory(api, status, days),
  roomba: () => api.roombaStatus(),
};
