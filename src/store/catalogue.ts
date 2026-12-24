import type { PlannerState } from "../types";

export function reconcileCatalogueStatuses(state: PlannerState, currentSlugs: string[]): PlannerState {
  const nextSlugs = [...new Set(currentSlugs)].sort();
  if (!nextSlugs.length) return state;

  const previous = state.catalogueSlugs || [];
  if (!previous.length) {
    return { ...state, catalogueSlugs: nextSlugs };
  }

  const previousSet = new Set(previous);
  const reappeared = new Set(nextSlugs.filter((slug) => !previousSet.has(slug)));
  if (!reappeared.size) {
    return { ...state, catalogueSlugs: nextSlugs };
  }

  return {
    ...state,
    catalogueSlugs: nextSlugs,
    notInterested: state.notInterested.filter((slug) => !reappeared.has(slug)),
    watchlist: state.watchlist.filter((item) => !(reappeared.has(item.slug) && item.watched)),
  };
}
