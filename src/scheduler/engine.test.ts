import { describe, expect, it } from "vitest";
import { DEFAULT_AVAILABILITY, DEFAULT_CINEMAS } from "../store/defaults";
import type { Cinema, Movie, Screening, WatchlistItem } from "../types";
import { generateSchedules } from "./engine";

const cinemas: Cinema[] = [
  { slug: "pathe-a", name: "Pathé A", city: "Amsterdam", citySlug: "amsterdam", address: "", lat: 52.37, lon: 4.89, tags: [] },
  { slug: "pathe-b", name: "Pathé B", city: "Amsterdam", citySlug: "amsterdam", address: "", lat: 52.35, lon: 4.91, tags: [] },
];

function movie(slug: string, title: string, runtime = 120): Movie {
  return {
    slug,
    title,
    poster: "",
    backdrop: "",
    year: 2026,
    releaseDate: "2026-12-01",
    runtime,
    genres: ["Drama"],
    synopsis: "",
    rating: "12",
    ratingDescription: "",
    directors: "",
    actors: "",
    isNew: false,
    isComingSoon: false,
    isClassic: false,
    isSpecial: false,
    kind: "now",
    label: null,
    type: null,
    next24ShowtimesCount: 4,
    pageUrl: "",
  };
}

function screening(partial: Partial<Screening> & Pick<Screening, "id" | "movieSlug" | "cinemaSlug" | "date" | "start" | "end">): Screening {
  const [sh, sm] = partial.start.split(":").map(Number);
  const [eh, em] = partial.end.split(":").map(Number);
  return {
    startMinutes: sh * 60 + sm,
    endMinutes: eh * 60 + em,
    version: "ov",
    tags: [],
    status: "available",
    auditorium: "1",
    bookingUrl: "https://s.pathe.nl/en/TEST/booking",
    fallbackUrl: "https://www.pathe.nl/en/films/test",
    ...partial,
  };
}

function item(slug: string, extra: Partial<WatchlistItem> = {}): WatchlistItem {
  return {
    slug,
    priority: "medium",
    watched: false,
    planned: false,
    plannedTicket: null,
    ticketsBought: false,
    wantedDates: [],
    blockedDates: [],
    seeBefore: null,
    preferredCinema: null,
    willingToTravelFurther: false,
    ...extra,
  };
}

const now = new Date("2026-12-21T09:00:00");

describe("generateSchedules", () => {
  it("does not overlap screenings and respects availability", () => {
    const bundle = generateSchedules({
      movies: [movie("alpha", "Alpha"), movie("beta", "Beta")],
      watchlist: [item("alpha"), item("beta")],
      screenings: [
        screening({ id: "a1", movieSlug: "alpha", cinemaSlug: "pathe-a", date: "2026-12-21", start: "18:00", end: "20:00" }),
        screening({ id: "b1", movieSlug: "beta", cinemaSlug: "pathe-a", date: "2026-12-21", start: "19:00", end: "21:00" }),
        screening({ id: "b2", movieSlug: "beta", cinemaSlug: "pathe-a", date: "2026-12-21", start: "20:30", end: "22:30" }),
        screening({ id: "a-morning", movieSlug: "alpha", cinemaSlug: "pathe-a", date: "2026-12-21", start: "11:00", end: "13:00" }),
      ],
      cinemas,
      cinemaPrefs: { ...DEFAULT_CINEMAS, selected: ["pathe-a"] },
      availability: DEFAULT_AVAILABILITY,
      lockedScreeningIds: [],
      excludedScreeningIds: [],
      now,
    });

    const best = bundle.suggestions[0];
    expect(best.shows.map((show) => show.screening.id).sort()).toEqual(["a1", "b2"]);
    expect(best.shows.some((show) => show.screening.id === "a-morning")).toBe(false);
  });

  it("keeps locked screenings and skips excluded ones", () => {
    const bundle = generateSchedules({
      movies: [movie("alpha", "Alpha")],
      watchlist: [item("alpha", { priority: "high" })],
      screenings: [
        screening({ id: "early", movieSlug: "alpha", cinemaSlug: "pathe-a", date: "2026-12-23", start: "13:00", end: "15:00" }),
        screening({ id: "late", movieSlug: "alpha", cinemaSlug: "pathe-a", date: "2026-12-23", start: "16:00", end: "18:00" }),
      ],
      cinemas,
      cinemaPrefs: { ...DEFAULT_CINEMAS, selected: ["pathe-a"] },
      availability: DEFAULT_AVAILABILITY,
      lockedScreeningIds: ["late"],
      excludedScreeningIds: ["early"],
      now,
    });
    expect(bundle.suggestions[0].shows[0].screening.id).toBe("late");
    expect(bundle.suggestions[0].shows[0].locked).toBe(true);
  });

  it("honours movie date restrictions and cinema selection", () => {
    const bundle = generateSchedules({
      movies: [movie("classic", "Classic")],
      watchlist: [item("classic", { wantedDates: ["2026-12-25"], preferredCinema: "pathe-a" })],
      screenings: [
        screening({ id: "wrong-day", movieSlug: "classic", cinemaSlug: "pathe-a", date: "2026-12-24", start: "19:00", end: "21:00" }),
        screening({ id: "other-cinema", movieSlug: "classic", cinemaSlug: "pathe-b", date: "2026-12-25", start: "19:00", end: "21:00" }),
        screening({ id: "ok", movieSlug: "classic", cinemaSlug: "pathe-a", date: "2026-12-25", start: "19:00", end: "21:00" }),
      ],
      cinemas,
      cinemaPrefs: { ...DEFAULT_CINEMAS, selected: ["pathe-a"] },
      availability: DEFAULT_AVAILABILITY,
      lockedScreeningIds: [],
      excludedScreeningIds: [],
      now,
    });
    expect(bundle.suggestions[0].shows).toHaveLength(1);
    expect(bundle.suggestions[0].shows[0].screening.id).toBe("ok");
  });

  it("requires travel time between cinemas", () => {
    const bundle = generateSchedules({
      movies: [movie("alpha", "Alpha", 90), movie("beta", "Beta", 90)],
      watchlist: [item("alpha", { priority: "high" }), item("beta", { priority: "high" })],
      screenings: [
        screening({ id: "a", movieSlug: "alpha", cinemaSlug: "pathe-a", date: "2026-12-23", start: "13:00", end: "14:30" }),
        screening({ id: "too-soon", movieSlug: "beta", cinemaSlug: "pathe-b", date: "2026-12-23", start: "14:40", end: "16:10" }),
        screening({ id: "later", movieSlug: "beta", cinemaSlug: "pathe-b", date: "2026-12-23", start: "16:30", end: "18:00" }),
      ],
      cinemas,
      cinemaPrefs: { ...DEFAULT_CINEMAS, selected: ["pathe-a", "pathe-b"] },
      availability: DEFAULT_AVAILABILITY,
      lockedScreeningIds: [],
      excludedScreeningIds: [],
      now,
    });
    const ids = bundle.suggestions[0].shows.map((show) => show.screening.id);
    expect(ids).toContain("a");
    expect(ids).toContain("later");
    expect(ids).not.toContain("too-soon");
  });

  it("only schedules screenings at favourite cinemas", () => {
    const bundle = generateSchedules({
      movies: [movie("alpha", "Alpha")],
      watchlist: [item("alpha", { willingToTravelFurther: true })],
      screenings: [
        screening({ id: "favourite", movieSlug: "alpha", cinemaSlug: "pathe-a", date: "2026-12-23", start: "16:00", end: "18:00" }),
        screening({ id: "other", movieSlug: "alpha", cinemaSlug: "pathe-b", date: "2026-12-23", start: "19:00", end: "21:00" }),
      ],
      cinemas,
      cinemaPrefs: { ...DEFAULT_CINEMAS, selected: ["pathe-a"], allowOtherPathe: true },
      availability: DEFAULT_AVAILABILITY,
      lockedScreeningIds: [],
      excludedScreeningIds: [],
      now,
    });
    expect(bundle.suggestions[0].shows.map((show) => show.screening.id)).toEqual(["favourite"]);
  });

  it("returns three named suggestions", () => {
    const bundle = generateSchedules({
      movies: [movie("alpha", "Alpha")],
      watchlist: [item("alpha")],
      screenings: [
        screening({ id: "one", movieSlug: "alpha", cinemaSlug: "pathe-a", date: "2026-12-23", start: "14:00", end: "16:00" }),
      ],
      cinemas,
      cinemaPrefs: { ...DEFAULT_CINEMAS, selected: ["pathe-a"] },
      availability: DEFAULT_AVAILABILITY,
      lockedScreeningIds: [],
      excludedScreeningIds: [],
      now,
    });
    expect(bundle.suggestions.map((itemSuggestion) => itemSuggestion.kind)).toEqual(["best", "alternative", "priority"]);
  });
});
