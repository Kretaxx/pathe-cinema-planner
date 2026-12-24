export type MovieKind = "now" | "upcoming" | "classic" | "special" | "new";
export type Priority = "high" | "medium" | "low";
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type ScheduleKind = "best" | "alternative" | "priority";

export interface TimeWindow {
  start: string;
  end: string;
}

export interface DayAvailability {
  available: boolean;
  allDay: boolean;
  windows: TimeWindow[];
}

export interface DateException {
  date: string;
  kind: "available" | "blocked";
  allDay: boolean;
  windows: TimeWindow[];
  note?: string;
}

export interface WeekOverride {
  weekStart: string;
  days: Record<Weekday, DayAvailability>;
}

export interface Cinema {
  slug: string;
  name: string;
  city: string;
  citySlug: string;
  address: string;
  lat: number | null;
  lon: number | null;
  tags: string[];
}

export interface Movie {
  slug: string;
  title: string;
  poster: string;
  backdrop: string;
  year: number | null;
  releaseDate: string | null;
  runtime: number | null;
  genres: string[];
  synopsis: string;
  rating: string;
  ratingDescription: string;
  directors: string;
  actors: string;
  isNew: boolean;
  isComingSoon: boolean;
  isClassic: boolean;
  isSpecial: boolean;
  kind: MovieKind;
  label: string | null;
  type: string | null;
  next24ShowtimesCount: number;
  pageUrl: string;
}

export interface Screening {
  id: string;
  movieSlug: string;
  cinemaSlug: string;
  date: string;
  start: string;
  end: string;
  startMinutes: number;
  endMinutes: number;
  version: string;
  tags: string[];
  status: string;
  auditorium: string;
  bookingUrl: string;
  fallbackUrl: string;
}

export interface PlannedTicket {
  cinemaSlug: string;
  date: string;
  start: string;
}

export interface WatchlistItem {
  slug: string;
  priority: Priority;
  watched: boolean;
  planned: boolean;
  plannedTicket: PlannedTicket | null;
  ticketsBought: boolean;
  wantedDates: string[];
  blockedDates: string[];
  seeBefore: string | null;
  preferredCinema: string | null;
  willingToTravelFurther: boolean;
}

export interface CinemaPreferences {
  selected: string[];
  homeCinema: string | null;
  allowOtherPathe: boolean;
  sameCinemaBuffer: number;
  travelPadding: number;
}

export interface AvailabilityState {
  weekly: Record<Weekday, DayAvailability>;
  exceptions: DateException[];
  weekOverrides: WeekOverride[];
}

export interface LockedScreening {
  screeningId: string;
  movieSlug: string;
}

export interface PlannerState {
  watchlist: WatchlistItem[];
  notInterested: string[];
  catalogueSlugs: string[];
  homeCinemaMovies: string[];
  availability: AvailabilityState;
  cinemas: CinemaPreferences;
  locked: LockedScreening[];
  excludedScreeningIds: string[];
  lastSchedule: ScheduleBundle | null;
}

export interface ScheduledShow {
  screening: Screening;
  movieTitle: string;
  cinemaName: string;
  locked: boolean;
  travelFromPrevious: number;
}

export interface ExcludedMovie {
  slug: string;
  title: string;
  reason: string;
}

export interface ScheduleSuggestion {
  kind: ScheduleKind;
  title: string;
  explanation: string;
  shows: ScheduledShow[];
  excluded: ExcludedMovie[];
  score: number;
  movieCount: number;
  cinemaHops: number;
  totalTravelMinutes: number;
}

export interface ScheduleBundle {
  generatedAt: string;
  suggestions: ScheduleSuggestion[];
  selectedKind: ScheduleKind;
}

export interface CinemaDayMatrix {
  cinemaSlug: string;
  shows: Record<
    string,
    {
      days: string[];
      isComingSoon: boolean;
      specialEvent: boolean;
      next24ShowtimesCount: number;
    }
  >;
}
