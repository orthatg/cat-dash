// @ts-check
// The live data source: the backend's HTTP endpoints and its SSE status stream.
import { api, subscribe } from "../js/api.js";
import { fetchHistory } from "./dataSource.js";

/** @type {import("./dataSource.js").DataSource} */
export const liveSource = {
  subscribe,
  history: (status, days) => fetchHistory(api, status, days),
  roomba: (refresh = false) => api.roombaStatus(refresh),
};
