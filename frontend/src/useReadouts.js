// @ts-check
// Memoized selectors from the dashboard's data to what each card says (js/readouts.js). Each
// read-out is worked out again only when its own inputs change: the clock tick reworks the
// time-worded ones, a new status the status ones, a new history range the History ones.

import { useMemo } from "react";
import {
  readAttention,
  readCats,
  readCleaning,
  readDrawer,
  readErrors,
  readGaps,
  readLitter,
  readMeals,
  readPatterns,
  readProperties,
} from "../js/readouts.js";
import { byName } from "./dataSource.js";

/** @param {import("./useDashboard.js").Dashboard} dash */
export function useReadouts({ status, roomba, now, feederCats, catStats, history, days }) {
  const boxes = useMemo(() => (status ? status.litter_boxes.slice().sort(byName) : []), [status]);
  const feeders = useMemo(() => (status ? status.feeders.slice().sort(byName) : []), [status]);

  const attention = useMemo(
    () => (status ? readAttention({ status, roomba: roomba.data, feederCats }, now) : null),
    [status, roomba.data, feederCats, now],
  );
  const errors = useMemo(() => (status ? readErrors(status) : []), [status]);
  const litterBoxes = useMemo(
    () => boxes.map((box) => ({ id: box.device_id, drawer: readDrawer(box, now), litter: readLitter(box, now) })),
    [boxes, now],
  );
  const properties = useMemo(
    () => boxes.map((box) => ({ id: box.device_id, name: box.name, rows: readProperties(box) })),
    [boxes],
  );
  const cleaning = useMemo(() => readCleaning(boxes[0] || null, roomba, now), [boxes, roomba, now]);
  const cats = useMemo(
    () => (status ? readCats({ boxes, feeders, feederCats, catStats }) : []),
    [status, boxes, feeders, feederCats, catStats],
  );

  const facts = useMemo(() => (history ? readPatterns(history, days) : []), [history, days]);
  const gaps = useMemo(() => (history ? readGaps(history.insights.cats) : []), [history]);
  const meals = useMemo(() => (history ? readMeals(history.insights.cats) : []), [history]);

  return { attention, errors, litterBoxes, properties, cleaning, cats, facts, gaps, meals };
}
