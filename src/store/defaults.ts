import type { AvailabilityState, CinemaPreferences, DayAvailability, PlannerState, Weekday } from "../types";

function day(available: boolean, allDay: boolean, start?: string, end?: string): DayAvailability {
  return {
    available,
    allDay,
    windows: start && end ? [{ start, end }] : [],
  };
}

export const DEFAULT_WEEKLY: Record<Weekday, DayAvailability> = {
  0: day(true, true),
  1: day(true, false, "17:00", "23:59"),
  2: day(false, false),
  3: day(true, true),
  4: day(true, false, "12:00", "18:00"),
  5: day(true, false, "19:00", "23:59"),
  6: day(true, true),
};

export const DEFAULT_AVAILABILITY: AvailabilityState = {
  weekly: DEFAULT_WEEKLY,
  exceptions: [],
  weekOverrides: [],
};

export const DEFAULT_CINEMAS: CinemaPreferences = {
  selected: [],
  homeCinema: "pathe-schouwburgplein",
  allowOtherPathe: false,
  sameCinemaBuffer: 20,
  travelPadding: 15,
};

export const DEFAULT_STATE: PlannerState = {
  watchlist: [],
  notInterested: [],
  catalogueSlugs: [],
  homeCinemaMovies: [],
  availability: DEFAULT_AVAILABILITY,
  cinemas: DEFAULT_CINEMAS,
  locked: [],
  excludedScreeningIds: [],
  lastSchedule: null,
};
