// Which data source the dashboard reads: the live backend (js/api.js) or the demo model
// (demo/api.js). Each page's entry picks one before loading the dashboard, so the dashboard
// code is the same on both pages. (Replaces the demo page's import-map swap, which a bundled
// build can't do.)

let current = null;

/** Pick the data source. Call once, before importing main.js. */
export function setSource(source) {
  current = source;
}

const need = () => {
  if (!current) throw new Error("No data source: an entry must call setSource() before loading the dashboard");
  return current;
};

/** Same shape as js/api.js `api`: each call goes to the chosen source. */
export const api = new Proxy({}, { get: (_, name) => (...args) => need().api[name](...args) });

/** Same contract as js/api.js `subscribe`. */
export const subscribe = (onStatus, onState) => need().subscribe(onStatus, onState);
