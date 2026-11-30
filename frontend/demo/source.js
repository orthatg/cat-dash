// @ts-check
// The demo data source: the local demo model and history snapshot (demo/api.js), no backend.
import { fetchHistory } from "../src/data/source.js";
import { api, subscribe } from "./api.js";

/** @type {import("../src/data/source.js").DataSource} */
export const demoSource = {
  subscribe,
  history: (status, days) => fetchHistory(api, status, days),
  roomba: () => api.roombaStatus(),
};
