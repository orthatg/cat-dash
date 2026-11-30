// Node 25+ has its own `localStorage` global, which is undefined unless Node is started with
// --localstorage-file, and it hides jsdom's. Point it at jsdom's in jsdom tests.
const dom = /** @type {any} */ (globalThis).jsdom;
if (dom?.window?.localStorage && !globalThis.localStorage) {
  Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: dom.window.sessionStorage, configurable: true });
}
