import type { DayAvailability, TimeWindow, Weekday } from "../types";

export const WEEKDAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDateKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(key: string, amount: number): string {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + amount);
  return toDateKey(date);
}

export function weekdayOf(key: string): Weekday {
  return parseDateKey(key).getDay() as Weekday;
}

export function startOfWeekMonday(key: string): string {
  const date = parseDateKey(key);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return toDateKey(date);
}

export function minutesFromTime(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function timeFromMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${pad(hours)}:${pad(minutes)}`;
}

export function parsePatheDateTime(value: string): { date: string; time: string; minutes: number } {
  const match = value.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) {
    throw new Error(`Unrecognised Pathé datetime: ${value}`);
  }
  return {
    date: match[1],
    time: `${match[2]}:${match[3]}`,
    minutes: Number(match[2]) * 60 + Number(match[3]),
  };
}

export function formatLongDate(key: string): string {
  return parseDateKey(key).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function formatFullDate(key: string): string {
  return parseDateKey(key).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export function formatDayTile(key: string): { weekday: string; day: string; month: string } {
  const date = parseDateKey(key);
  return {
    weekday: date.toLocaleDateString("en-GB", { weekday: "short" }),
    day: String(date.getDate()),
    month: date.toLocaleDateString("en-GB", { month: "short" }),
  };
}

export function formatRuntime(minutes: number | null): string {
  if (!minutes) return "Runtime unknown";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h${pad(rest)}` : `${hours}h`;
}

export function defaultDay(available: boolean, allDay: boolean, windows: TimeWindow[]): DayAvailability {
  return { available, allDay, windows };
}

export function windowsForDay(day: DayAvailability): TimeWindow[] {
  if (!day.available) return [];
  if (day.allDay) return [{ start: "00:00", end: "23:59" }];
  return day.windows.length ? day.windows : [{ start: "00:00", end: "23:59" }];
}

export function stripHtml(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function yearFromMovie(title: string, releaseDate: string | null, originalRelease: string | null): number | null {
  const fromTitle = title.match(/\((19|20)\d{2}\)/);
  if (fromTitle) return Number(fromTitle[0].slice(1, 5));
  const source = originalRelease || releaseDate;
  if (source && /^\d{4}/.test(source)) return Number(source.slice(0, 4));
  return null;
}

export function twoYearsAgo(now = new Date()): Date {
  return new Date(now.getFullYear() - 2, now.getMonth(), now.getDate());
}

export function isDateOverTwoYearsOld(dateKey: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}/.test(dateKey)) return false;
  return parseDateKey(dateKey.slice(0, 10)) < twoYearsAgo(now);
}

export function isYearOverTwoYearsOld(year: number, now = new Date()): boolean {
  return year <= now.getFullYear() - 2;
}
