import { minutesFromTime, startOfWeekMonday, weekdayOf, windowsForDay } from "../lib/dates";
import type { AvailabilityState, DateException, TimeWindow } from "../types";

function overlapsWindow(start: number, end: number, window: TimeWindow): boolean {
  return start >= minutesFromTime(window.start) && end <= minutesFromTime(window.end);
}

function subtractBlocked(windows: TimeWindow[], blocked: DateException[]): TimeWindow[] {
  let current = [...windows];
  for (const block of blocked) {
    if (block.allDay || !block.windows.length) return [];
    const next: TimeWindow[] = [];
    for (const window of current) {
      for (const cut of block.windows) {
        const windowStart = minutesFromTime(window.start);
        const windowEnd = minutesFromTime(window.end);
        const cutStart = minutesFromTime(cut.start);
        const cutEnd = minutesFromTime(cut.end);
        if (cutEnd <= windowStart || cutStart >= windowEnd) {
          next.push(window);
          continue;
        }
        if (cutStart > windowStart) {
          next.push({ start: window.start, end: cut.start });
        }
        if (cutEnd < windowEnd) {
          next.push({ start: cut.end, end: window.end });
        }
      }
    }
    current = next;
  }
  return current.filter((window) => minutesFromTime(window.end) > minutesFromTime(window.start));
}

export function windowsOnDate(availability: AvailabilityState, date: string): TimeWindow[] {
  const exceptions = availability.exceptions.filter((item) => item.date === date);
  const blocked = exceptions.filter((item) => item.kind === "blocked");
  if (blocked.some((item) => item.allDay || !item.windows.length)) return [];

  const extra = exceptions.find((item) => item.kind === "available");
  const weekStart = startOfWeekMonday(date);
  const override = availability.weekOverrides.find((item) => item.weekStart === weekStart);
  const weekday = weekdayOf(date);
  const base = extra
    ? extra.allDay
      ? [{ start: "00:00", end: "23:59" }]
      : extra.windows
    : windowsForDay((override?.days || availability.weekly)[weekday]);

  return subtractBlocked(base, blocked);
}

export function screeningFitsAvailability(
  availability: AvailabilityState,
  date: string,
  startMinutes: number,
  endMinutes: number,
): boolean {
  return windowsOnDate(availability, date).some((window) => overlapsWindow(startMinutes, endMinutes, window));
}
