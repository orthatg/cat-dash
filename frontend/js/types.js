// @ts-check
// Shapes of what the backend sends, written from backend/src/cat_dash/models.py and
// roomba/models.py. Dates arrive as ISO strings. Types only: nothing here runs.

/**
 * @typedef {object} CatProfile
 * @property {string} name
 * @property {number} weight_lbs
 */

/**
 * A Litter-Robot (models.LitterBoxStatus).
 * @typedef {object} LitterBox
 * @property {string} device_id
 * @property {string} name
 * @property {boolean} online
 * @property {boolean} powered_on
 * @property {string | null} status_code
 * @property {number} waste_drawer_percent
 * @property {boolean} waste_drawer_full
 * @property {string | null} [waste_drawer_state] "empty" | "partial" | "full"
 * @property {string | null} [litter_level_state] "OPTIMAL" | "REFILL" | "LOW" | "EMPTY"
 * @property {boolean} sleeping
 * @property {string | null} [last_clean_cycle_at]
 * @property {string | null} [last_cat_detected_at]
 * @property {CatProfile[]} [cats]
 * @property {string | null} [last_cat]
 * @property {string | null} [last_emptied_at]
 * @property {number | null} [drawer_fill_rate_per_day]
 * @property {number | null} [drawer_usual_empty_percent]
 * @property {string | null} [drawer_needs_emptying_at]
 * @property {string | null} [drawer_full_at]
 * @property {number | null} [hopper_percent]
 * @property {boolean | null} [hopper_empty]
 * @property {string | null} [hopper_refilled_at]
 * @property {number | null} [hopper_dispenses_since_refill]
 * @property {number | null} [hopper_capacity_dispenses]
 * @property {string | null} [hopper_empty_at]
 * @property {boolean | null} [hopper_stalled]
 * @property {string | null} [hopper_last_dispensed_at]
 * @property {number | null} [hopper_cycles_since_dispense]
 * @property {Record<string, string | number | boolean | null>} [api_properties] every litter, DFI
 *   and dirty property, by its API name
 * @property {string} updated_at
 */

/**
 * A Petlibro feeder (models.FeederStatus).
 * @typedef {object} Feeder
 * @property {string} device_id
 * @property {string} name
 * @property {boolean | null} online
 * @property {boolean | null} food_low
 * @property {number | null} [today_eat_count]
 * @property {number | null} [today_eat_seconds]
 * @property {string | null} [last_feed_at]
 * @property {string | null} next_feed_at
 * @property {string[]} [problems]
 * @property {string} updated_at
 */

/**
 * What /api/status and the SSE stream send (models.DashboardStatus).
 * @typedef {object} Status
 * @property {LitterBox[]} litter_boxes
 * @property {Feeder[]} feeders
 * @property {Record<string, string>} [errors]
 * @property {Record<string, boolean>} [configured]
 */

/**
 * /api/roomba/status (roomba.models.RoombaStatus).
 * @typedef {object} RoombaStatus
 * @property {string | null} [name]
 * @property {string} state docked | charging | cleaning | paused | returning | stuck | idle | error | unknown
 * @property {string | null} [error_text]
 * @property {number | null} [battery_percent]
 * @property {boolean | null} [bin_present]
 * @property {boolean | null} [bin_full]
 * @property {string | null} [last_mission_started_at]
 * @property {string | null} [last_command_at]
 * @property {string | null} [next_scheduled_at]
 * @property {string} fetched_at
 */

/**
 * The Roomba as the dashboard last saw it. `data` is the last good status, kept while the
 * robot can't be reached; `failure` is set when the latest check failed.
 * @typedef {object} RoombaWatch
 * @property {"loading" | "ok" | "error" | "unconfigured"} phase
 * @property {RoombaStatus | null} data
 * @property {{ status?: number, detail?: string } | null} failure
 */

export {};
