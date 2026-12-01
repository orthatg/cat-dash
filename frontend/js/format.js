// Small formatting helpers. All times are shown in the viewer's local time.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function toDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function clock(value) {
  const d = toDate(value);
  return d ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—";
}

/** "Today 7:00 PM", "Tomorrow 7:00 AM", or "Mon 7:00 AM", relative to `now`. */
export function dayClock(value, now = Date.now()) {
  const d = toDate(value);
  if (!d) return "—";
  const today = new Date(now);
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round((startOf(d) - startOf(today)) / DAY);
  const label =
    dayDiff === 0
      ? "Today"
      : dayDiff === 1
        ? "Tomorrow"
        : dayDiff === -1
          ? "Yesterday"
          : d.toLocaleDateString([], { weekday: "short" });
  return `${label} ${clock(d)}`;
}

/** "YYYY-MM-DD" for a date's local calendar day (the inverse of parseDay). */
export function isoDay(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local calendar date from "YYYY-MM-DD" (avoids the UTC-midnight shift). */
export function parseDay(isoDay) {
  const [y, m, d] = isoDay.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function shortDay(value) {
  const d = typeof value === "string" ? parseDay(value) : toDate(value);
  return d ? d.toLocaleDateString([], { month: "short", day: "numeric" }) : "—";
}

export function longDateTime(value) {
  const d = toDate(value);
  return d
    ? d.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "—";
}

export function number(value, digits = 0) {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toLocaleString([], { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** "Tue, Nov 24 · evening": a forecast is approximate, so name the part of the day. */
export function dayPart(value) {
  const d = toDate(value);
  return d ? `${shortDate(d)} · ${partOfDay(d).split(" ").pop()}` : "—";
}

/** "Tue, Nov 24" */
export function shortDate(value) {
  const d = toDate(value);
  return d ? d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) : "—";
}

/** "Tuesday evening" */
export function partOfDay(value) {
  const d = toDate(value);
  if (!d) return "—";
  const hour = d.getHours();
  const part = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
  return `${d.toLocaleDateString([], { weekday: "long" })} ${part}`;
}

/** Compact time until: "45m", "22h", "3d". */
export function shortIn(value, now = Date.now()) {
  const d = toDate(value);
  if (!d) return "—";
  const minutes = Math.max(0, Math.round((d.getTime() - now) / MIN));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / (24 * 60))}d`;
}
