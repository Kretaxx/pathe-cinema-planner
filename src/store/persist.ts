import type { PlannerState } from "../types";
import { DEFAULT_STATE } from "./defaults";

const KEY = "pathe-cinema-planner-v1";

export function loadState(): PlannerState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw) as PlannerState;
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      availability: {
        ...DEFAULT_STATE.availability,
        ...parsed.availability,
        weekly: { ...DEFAULT_STATE.availability.weekly, ...parsed.availability?.weekly },
      },
      cinemas: {
        ...DEFAULT_STATE.cinemas,
        ...parsed.cinemas,
        homeCinema: parsed.cinemas?.homeCinema === undefined ? DEFAULT_STATE.cinemas.homeCinema : parsed.cinemas.homeCinema,
      },
      notInterested: parsed.notInterested || [],
      catalogueSlugs: parsed.catalogueSlugs || [],
      homeCinemaMovies: parsed.homeCinemaMovies || [],
      excludedScreeningIds: parsed.excludedScreeningIds || [],
      watchlist: (parsed.watchlist || []).map((item) => ({
        ...item,
        planned: Boolean(item.planned),
        plannedTicket: item.plannedTicket || null,
        ticketsBought: Boolean(item.ticketsBought),
      })),
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state: PlannerState): void {
  localStorage.setItem(KEY, JSON.stringify(state));
}
