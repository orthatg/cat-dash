// Small formatting helpers. All times are shown in the viewer's local time.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function clock(value) {
  const date = toDate(value);
  return date ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—";
}

/** "Today 7:00 PM", "Tomorrow 7:00 AM", or "Mon 7:00 AM", relative to `now`. */
export function dayClock(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) return "—";
  const today = new Date(now);
  const startOf = (when) => new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime();
  const dayDiff = Math.round((startOf(date) - startOf(today)) / DAY);
  const label =
    dayDiff === 0
      ? "Today"
      : dayDiff === 1
        ? "Tomorrow"
        : dayDiff === -1
          ? "Yesterday"
          : date.toLocaleDateString([], { weekday: "short" });
  return `${label} ${clock(date)}`;
}

/** "YYYY-MM-DD" for a date's local calendar day (the inverse of parseDay). */
export function isoDay(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local calendar date from "YYYY-MM-DD" (avoids the UTC-midnight shift). */
export function parseDay(isoDay) {
  const [year, month, day] = isoDay.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function shortDay(value) {
  const date = typeof value === "string" ? parseDay(value) : toDate(value);
  return date ? date.toLocaleDateString([], { month: "short", day: "numeric" }) : "—";
}

export function longDateTime(value) {
  const date = toDate(value);
  return date
    ? date.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "—";
}

export function number(value, digits = 0) {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toLocaleString([], { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** "Tue, Nov 24 · evening": a forecast is approximate, so name the part of the day. */
export function dayPart(value) {
  const date = toDate(value);
  return date ? `${shortDate(date)} · ${partOfDay(date).split(" ").pop()}` : "—";
}

/** "Tue, Nov 24" */
export function shortDate(value) {
  const date = toDate(value);
  return date ? date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) : "—";
}

/** "Tuesday evening" */
export function partOfDay(value) {
  const date = toDate(value);
  if (!date) return "—";
  const hour = date.getHours();
  const part = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
  return `${date.toLocaleDateString([], { weekday: "long" })} ${part}`;
}

/** Compact time until: "45m", "22h", "3d". */
export function shortIn(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) return "—";
  const minutes = Math.max(0, Math.round((date.getTime() - now) / MIN));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / (24 * 60))}d`;
}
