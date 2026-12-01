// @ts-check
// Everything the dashboard shows, kept current: the live status stream, history for the chosen
// range (reloaded when something happens that changes it), the Roomba (polled gently while
// the tab is visible), and what's derived from history. One hook, one return shape.

import { keepPreviousData, replaceEqualDeep, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDataSource } from "./data/source.js";
import { assignColors, catStatsOf, feederCatsOf, historyKey } from "./derive.js";

/** @typedef {import("../js/types.js").Status} Status */
/** @typedef {import("../js/types.js").RoombaStatus} RoombaStatus */
/** @typedef {import("../js/types.js").RoombaWatch} RoombaWatch */
/** @typedef {import("./data/source.js").LiveState} LiveState */
/** @typedef {import("./data/source.js").History} History */

export const RANGES = [7, 30, 90];
export const HISTORY_REFRESH_MS = 10 * 60_000;
export const ROOMBA_REFRESH_MS = 60_000;
/** How often "x min ago" wording is refreshed. */
export const TICK_MS = 30_000;
const DAYS_KEY = "catdash.days";

function loadDays() {
  try {
    const saved = Number(localStorage.getItem(DAYS_KEY));
    return RANGES.includes(saved) ? saved : 30;
  } catch {
    return 30;
  }
}

function saveDays(/** @type {number} */ days) {
  try {
    localStorage.setItem(DAYS_KEY, String(days));
  } catch {
    /* storage unavailable: keep the in-memory choice */
  }
}

/** The current time, updated every `ms`. */
export function useNow(ms = TICK_MS) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** @param {unknown} err */
const httpStatus = (err) => /** @type {{ status?: number }} */ (err ?? {}).status;

/**
 * @typedef {object} Dashboard
 * @property {Status | null} status
 * @property {LiveState} live
 * @property {RoombaWatch} roomba
 * @property {History | undefined} history the latest loaded range (kept while a new one loads)
 * @property {boolean} historyLoading
 * @property {boolean} historyFailed the latest history request failed (`history` may still hold an
 *   older range)
 * @property {number} days
 * @property {(days: number) => void} setDays
 * @property {Record<string, string[]>} feederCats feeder id → cats that eat there
 * @property {Record<string, string>} catColors
 * @property {Record<string, string>} feederColors
 * @property {Record<string, import("../js/readouts.js").CatStats>} catStats
 * @property {() => void} refresh fetch history and the Roomba again now
 * @property {number} now
 */

/**
 * @param {{ named?: (cat: string) => string | null }} [options]
 *   `named`: a cat's own color, if the stylesheet has one.
 * @returns {Dashboard}
 */
export function useDashboard({ named = () => null } = {}) {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const now = useNow();

  // ---- live status ----
  const [status, setStatus] = useState(/** @type {Status | null} */ (null));
  const [live, setLive] = useState(/** @type {LiveState} */ ("connecting"));
  // Structural sharing: a status equal to the last one keeps its identity (and renders nothing),
  // and the parts that didn't change keep theirs, like TanStack Query does for query data.
  useEffect(() => source.subscribe((next) => setStatus((prev) => replaceEqualDeep(prev, next)), setLive), [source]);

  // ---- history ----
  const [days, setDaysState] = useState(loadDays);
  const setDays = useCallback((/** @type {number} */ d) => {
    saveDays(d);
    setDaysState(d);
  }, []);
  const key = status ? historyKey(status) : null;
  const history = useQuery({
    queryKey: ["history", days, key],
    queryFn: () => source.history(/** @type {Status} */ (status), days),
    enabled: status != null,
    placeholderData: keepPreviousData, // hold the previous range on screen while loading
    refetchInterval: HISTORY_REFRESH_MS,
    refetchOnWindowFocus: false,
    staleTime: HISTORY_REFRESH_MS,
  });
  useEffect(() => {
    if (history.error) console.error(history.error);
  }, [history.error]);

  // ---- Roomba: one slow local connection, so polled, not streamed ----
  const forceRoomba = useRef(false);
  const roombaQuery = useQuery({
    queryKey: ["roomba"],
    queryFn: () => {
      const force = forceRoomba.current;
      forceRoomba.current = false;
      return source.roomba(force);
    },
    retry: false,
    staleTime: ROOMBA_REFRESH_MS,
    // Not set up: stop asking until a refresh. Otherwise every minute while the tab is visible,
    // and on coming back to the tab if the last answer is older than that.
    refetchInterval: (q) => (httpStatus(q.state.error) === 503 ? false : ROOMBA_REFRESH_MS),
    refetchOnWindowFocus: (q) => httpStatus(q.state.error) !== 503,
  });
  const roombaError = roombaQuery.error;
  useEffect(() => {
    const code = httpStatus(roombaError);
    if (roombaError && ![502, 503, 504].includes(code ?? 0) && roombaError.name !== "AbortError")
      console.warn("Roomba:", roombaError);
  }, [roombaError]);
  /** @type {RoombaWatch} */
  const roomba = useMemo(() => {
    const err = /** @type {{ status?: number, detail?: string } | null} */ (roombaError);
    const failure = err ? { status: err.status, detail: err.detail } : null;
    if (err?.status === 503) return { phase: "unconfigured", data: null, failure: null };
    // The last good status stays while the robot can't be reached.
    if (roombaQuery.data) return { phase: "ok", data: roombaQuery.data, failure };
    if (err) return { phase: "error", data: null, failure };
    return { phase: "loading", data: null, failure: null };
  }, [roombaQuery.data, roombaError]);

  const refresh = useCallback(() => {
    forceRoomba.current = true;
    queryClient.invalidateQueries({ queryKey: ["roomba"] });
    queryClient.invalidateQueries({ queryKey: ["history"] });
  }, [queryClient]);

  // ---- derived from history ----
  const data = history.data;
  const derived = useMemo(() => {
    if (!data) return { feederCats: {}, catColors: {}, feederColors: {}, catStats: {} };
    const feederCats = feederCatsOf(data);
    return { feederCats, ...assignColors(data, feederCats, named), catStats: catStatsOf(data) };
    // `named` reads the stylesheet, which doesn't change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  return {
    status,
    live,
    roomba,
    history: data,
    historyLoading: history.isFetching,
    historyFailed: history.isError,
    days,
    setDays,
    refresh,
    now,
    ...derived,
  };
}
