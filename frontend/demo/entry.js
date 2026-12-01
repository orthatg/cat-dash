// The demo page: the real dashboard code on the local demo model, plus the settings panel.
import { setSource } from "../js/source.js";
import * as demo from "./api.js";

setSource(demo);
await import("../js/main.js");
await import("./panel.js");
