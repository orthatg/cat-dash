// The dashboard page: live data from the backend.
import * as live from "./api.js";
import { setSource } from "./source.js";

setSource(live);
await import("./main.js");
