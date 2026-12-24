import { describe, expect, it } from "vitest";
import { homeCinemaNotice, reconcileHomeCinemaMovies } from "./cinemas";
import type { Cinema, CinemaDayMatrix } from "../types";

const cinemaBySlug = new Map<string, Cinema>([
  ["pathe-schouwburgplein", { slug: "pathe-schouwburgplein", name: "Pathé Schouwburgplein", city: "Rotterdam", citySlug: "rotterdam", address: "", lat: null, lon: null, tags: [] }],
  ["pathe-spuimarkt", { slug: "pathe-spuimarkt", name: "Pathé Spuimarkt", city: "Den Haag", citySlug: "den-haag", address: "", lat: null, lon: null, tags: [] }],
]);

function matrix(cinemaSlug: string, shows: CinemaDayMatrix["shows"]): CinemaDayMatrix {
  return { cinemaSlug, shows };
}

describe("homeCinemaNotice", () => {
  it("flags a title that is listed at the home cinema later", () => {
    const notice = homeCinemaNotice({
      movieSlug: "odyssey",
      homeCinemaSlug: "pathe-schouwburgplein",
      homeCinemaName: "Pathé Schouwburgplein",
      favouriteSlugs: ["pathe-spuimarkt", "pathe-schouwburgplein"],
      cinemaBySlug,
      today: "2026-12-24",
      matrices: [
        matrix("pathe-spuimarkt", { odyssey: { days: ["2026-12-24"], isComingSoon: false, specialEvent: false, next24ShowtimesCount: 1 } }),
        matrix("pathe-schouwburgplein", { odyssey: { days: ["2027-01-12"], isComingSoon: true, specialEvent: false, next24ShowtimesCount: 0 } }),
      ],
    });
    expect(notice?.kind).toBe("coming");
    expect(notice?.text).toContain("Coming to Pathé Schouwburgplein from");
  });

  it("warns when a favourite far cinema is the only current listing", () => {
    const notice = homeCinemaNotice({
      movieSlug: "odyssey",
      homeCinemaSlug: "pathe-schouwburgplein",
      homeCinemaName: "Pathé Schouwburgplein",
      favouriteSlugs: ["pathe-spuimarkt", "pathe-schouwburgplein"],
      cinemaBySlug,
      today: "2026-12-24",
      matrices: [
        matrix("pathe-spuimarkt", { odyssey: { days: ["2026-12-24"], isComingSoon: false, specialEvent: false, next24ShowtimesCount: 1 } }),
        matrix("pathe-schouwburgplein", {}),
      ],
    });
    expect(notice).toEqual({
      kind: "waiting",
      text: "Currently only at Pathé Spuimarkt. Not listed at Pathé Schouwburgplein yet.",
    });
  });
});

describe("reconcileHomeCinemaMovies", () => {
  it("does not treat the first snapshot as newly planned", () => {
    expect(reconcileHomeCinemaMovies([], ["a", "b"]).newlyPlanned).toEqual([]);
  });

  it("returns titles that appeared at the home cinema since the last check", () => {
    expect(reconcileHomeCinemaMovies(["a"], ["a", "b"]).newlyPlanned).toEqual(["b"]);
  });
});
