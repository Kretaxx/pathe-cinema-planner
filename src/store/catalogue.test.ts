import { describe, expect, it } from "vitest";
import { DEFAULT_STATE } from "./defaults";
import { reconcileCatalogueStatuses } from "./catalogue";
import type { PlannerState, WatchlistItem } from "../types";

function item(slug: string, patch: Partial<WatchlistItem> = {}): WatchlistItem {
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
    ...patch,
  };
}

function state(patch: Partial<PlannerState> = {}): PlannerState {
  return { ...structuredClone(DEFAULT_STATE), ...patch };
}

describe("reconcileCatalogueStatuses", () => {
  it("stores the first catalogue snapshot without clearing statuses", () => {
    const next = reconcileCatalogueStatuses(
      state({
        notInterested: ["hidden"],
        watchlist: [item("seen", { watched: true })],
      }),
      ["seen", "hidden", "fresh"],
    );
    expect(next.catalogueSlugs).toEqual(["fresh", "hidden", "seen"]);
    expect(next.notInterested).toEqual(["hidden"]);
    expect(next.watchlist).toHaveLength(1);
  });

  it("keeps already seen and not interested while the movie stays in the catalogue", () => {
    const next = reconcileCatalogueStatuses(
      state({
        catalogueSlugs: ["seen", "hidden", "keep"],
        notInterested: ["hidden"],
        watchlist: [item("seen", { watched: true })],
      }),
      ["seen", "hidden", "keep"],
    );
    expect(next.notInterested).toEqual(["hidden"]);
    expect(next.watchlist[0]?.watched).toBe(true);
  });

  it("moves reappearing already seen and not interested movies back to not decided yet", () => {
    const next = reconcileCatalogueStatuses(
      state({
        catalogueSlugs: ["still-here"],
        notInterested: ["oscar-return", "still-hidden"],
        watchlist: [
          item("oscar-seen", { watched: true }),
          item("still-seen", { watched: true }),
          item("want-to-see"),
        ],
      }),
      ["still-here", "oscar-return", "oscar-seen", "want-to-see"],
    );
    expect(next.notInterested).toEqual(["still-hidden"]);
    expect(next.watchlist.map((entry) => entry.slug)).toEqual(["still-seen", "want-to-see"]);
  });
});
