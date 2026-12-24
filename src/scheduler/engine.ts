import type {
  AvailabilityState,
  Cinema,
  CinemaPreferences,
  ExcludedMovie,
  Movie,
  Priority,
  ScheduleBundle,
  ScheduleKind,
  ScheduleSuggestion,
  Screening,
  ScheduledShow,
  WatchlistItem,
} from "../types";
import { screeningFitsAvailability } from "./availability";
import { travelMinutesBetween } from "./travel";

export interface ScheduleInput {
  movies: Movie[];
  watchlist: WatchlistItem[];
  screenings: Screening[];
  cinemas: Cinema[];
  cinemaPrefs: CinemaPreferences;
  availability: AvailabilityState;
  lockedScreeningIds: string[];
  excludedScreeningIds: string[];
  now?: Date;
}

interface Candidate {
  screening: Screening;
  item: WatchlistItem;
  movie: Movie;
  remaining: number;
}

interface PlanState {
  chosen: Candidate[];
  skipped: Map<string, string>;
  score: number;
}

const PRIORITY_WEIGHT: Record<Priority, number> = { high: 3, medium: 2, low: 1 };

function movieMap(movies: Movie[]): Map<string, Movie> {
  return new Map(movies.map((movie) => [movie.slug, movie]));
}

function cinemaMap(cinemas: Cinema[]): Map<string, Cinema> {
  return new Map(cinemas.map((cinema) => [cinema.slug, cinema]));
}

function cinemaAllowed(item: WatchlistItem, cinemaSlug: string, prefs: CinemaPreferences): boolean {
  if (!prefs.selected.includes(cinemaSlug)) return false;
  if (item.preferredCinema) return item.preferredCinema === cinemaSlug;
  return true;
}

function dateAllowed(item: WatchlistItem, date: string): string | null {
  if (item.wantedDates.length && !item.wantedDates.includes(date)) {
    return "This movie is limited to specific dates.";
  }
  if (item.blockedDates.includes(date)) return "This date is blocked for the movie.";
  if (item.seeBefore && date > item.seeBefore) return "This screening is after the see-before date.";
  return null;
}

function compatible(
  previous: Candidate | undefined,
  next: Candidate,
  cinemas: Map<string, Cinema>,
  prefs: CinemaPreferences,
): boolean {
  if (!previous) return true;
  if (previous.screening.date > next.screening.date) return false;
  if (previous.screening.date < next.screening.date) return true;
  const travel = travelMinutesBetween(
    previous.screening.cinemaSlug,
    next.screening.cinemaSlug,
    cinemas,
    prefs.sameCinemaBuffer,
    prefs.travelPadding,
  );
  return previous.screening.endMinutes + travel <= next.screening.startMinutes;
}

function sortChosen(chosen: Candidate[]): Candidate[] {
  return [...chosen].sort((a, b) => {
    if (a.screening.date !== b.screening.date) return a.screening.date.localeCompare(b.screening.date);
    return a.screening.startMinutes - b.screening.startMinutes;
  });
}

function canInsert(chosen: Candidate[], candidate: Candidate, cinemas: Map<string, Cinema>, prefs: CinemaPreferences): boolean {
  const next = sortChosen([...chosen, candidate]);
  for (let i = 1; i < next.length; i++) {
    if (!compatible(next[i - 1], next[i], cinemas, prefs)) return false;
  }
  return true;
}

function scarcityScore(remaining: number): number {
  if (remaining <= 1) return 50;
  if (remaining <= 3) return 32;
  if (remaining <= 6) return 18;
  if (remaining <= 12) return 8;
  return 2;
}

function scorePlan(
  chosen: Candidate[],
  prefs: CinemaPreferences,
  cinemas: Map<string, Cinema>,
  kind: ScheduleKind,
  baselineIds: Set<string>,
): number {
  let score = 0;
  const ordered = sortChosen(chosen);
  for (const item of ordered) {
    const priority = PRIORITY_WEIGHT[item.item.priority];
    score += 100 * priority;
    score += scarcityScore(item.remaining) * (kind === "priority" ? 2.2 : 1);
    if (item.item.priority === "high") score += kind === "priority" ? 40 : 10;
    if (item.item.preferredCinema && item.item.preferredCinema === item.screening.cinemaSlug) score += 18;
    const rank = prefs.selected.indexOf(item.screening.cinemaSlug);
    if (rank >= 0) score += Math.max(0, 12 - rank * 3);
    else score -= kind === "alternative" ? 4 : 10;
    if (kind === "alternative" && baselineIds.has(item.screening.id)) score -= 22;
    if (kind === "alternative") score += Math.min(12, Math.max(0, 20 - item.screening.startMinutes / 60));
  }
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i].screening.date !== ordered[i - 1].screening.date) continue;
    const travel = travelMinutesBetween(
      ordered[i - 1].screening.cinemaSlug,
      ordered[i].screening.cinemaSlug,
      cinemas,
      prefs.sameCinemaBuffer,
      prefs.travelPadding,
    );
    score -= travel / 4;
    if (ordered[i].screening.cinemaSlug !== ordered[i - 1].screening.cinemaSlug) score -= 8;
  }
  score += ordered.length * 6;
  return score;
}

function explainSkip(item: WatchlistItem, movie: Movie, candidates: Candidate[], prefs: CinemaPreferences): string {
  if (item.watched) return "Already marked as watched.";
  if (item.planned) return "Already marked as planned.";
  if (!candidates.length) {
    if (movie.isComingSoon) return "No bookable screenings yet. Pathé has not published showtimes, or they fall outside your cinemas and availability.";
    return "No remaining screenings fit your availability, cinema selection, or movie restrictions.";
  }
  if (!prefs.selected.length) return "Select at least one Pathé cinema before generating a schedule.";
  return "Could not fit this movie without overlapping another screening or leaving too little travel time.";
}

function buildCandidates(input: ScheduleInput): { byMovie: Map<string, Candidate[]>; skipped: Map<string, string> } {
  const movies = movieMap(input.movies);
  const skipped = new Map<string, string>();
  const excluded = new Set(input.excludedScreeningIds);
  const locked = new Set(input.lockedScreeningIds);
  const now = input.now ?? new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const byMovie = new Map<string, Candidate[]>();

  for (const item of input.watchlist.filter((entry) => !entry.watched && !entry.planned)) {
    const movie = movies.get(item.slug);
    if (!movie) {
      skipped.set(item.slug, "Movie details are missing from the latest Pathé catalogue.");
      continue;
    }
    const pool = input.screenings.filter((screening) => screening.movieSlug === item.slug);
    const remaining = pool.length;
    const candidates = pool
      .filter((screening) => {
        if (excluded.has(screening.id) && !locked.has(screening.id)) return false;
        if (screening.date < today) return false;
        if (screening.date === today && screening.startMinutes <= nowMinutes + 10) return false;
        if (!cinemaAllowed(item, screening.cinemaSlug, input.cinemaPrefs)) return false;
        if (dateAllowed(item, screening.date)) return false;
        return screeningFitsAvailability(input.availability, screening.date, screening.startMinutes, screening.endMinutes);
      })
      .map((screening) => ({ screening, item, movie, remaining }));
    byMovie.set(item.slug, candidates);
    if (!candidates.length) skipped.set(item.slug, explainSkip(item, movie, candidates, input.cinemaPrefs));
  }
  return { byMovie, skipped };
}

function pickDiverse(candidates: Candidate[], limit: number, preferred: string[]): Candidate[] {
  if (candidates.length <= limit) return candidates;
  const picked: Candidate[] = [];
  const seen = new Set<string>();
  const byDay = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const list = byDay.get(candidate.screening.date) || [];
    list.push(candidate);
    byDay.set(candidate.screening.date, list);
  }
  for (const dayCandidates of byDay.values()) {
    const ranked = [...dayCandidates].sort((a, b) => {
      const aPref = preferred.includes(a.screening.cinemaSlug) ? 0 : 1;
      const bPref = preferred.includes(b.screening.cinemaSlug) ? 0 : 1;
      return aPref - bPref || a.screening.startMinutes - b.screening.startMinutes;
    });
    for (const candidate of [ranked[0], ranked[Math.floor(ranked.length / 2)], ranked[ranked.length - 1]]) {
      if (!candidate || seen.has(candidate.screening.id)) continue;
      seen.add(candidate.screening.id);
      picked.push(candidate);
      if (picked.length >= limit) return picked;
    }
  }
  for (const candidate of candidates) {
    if (seen.has(candidate.screening.id)) continue;
    picked.push(candidate);
    if (picked.length >= limit) break;
  }
  return picked;
}

function movieOrder(watchlist: WatchlistItem[], byMovie: Map<string, Candidate[]>, kind: ScheduleKind): WatchlistItem[] {
  return [...watchlist.filter((item) => !item.watched && !item.planned)].sort((a, b) => {
    const aCount = byMovie.get(a.slug)?.length ?? 0;
    const bCount = byMovie.get(b.slug)?.length ?? 0;
    if (kind === "priority") {
      const scarcity = aCount - bCount;
      if (scarcity !== 0) return scarcity;
      return PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
    }
    const priority = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
    if (kind === "best" && priority !== 0 && Math.abs(aCount - bCount) < 4) return priority;
    if (aCount !== bCount) return aCount - bCount;
    return priority;
  });
}

function seedLocked(input: ScheduleInput, byMovie: Map<string, Candidate[]>): Candidate[] {
  const locked: Candidate[] = [];
  for (const id of input.lockedScreeningIds) {
    for (const candidates of byMovie.values()) {
      const match = candidates.find((candidate) => candidate.screening.id === id);
      if (match) locked.push(match);
    }
    if (!locked.some((item) => item.screening.id === id)) {
      const screening = input.screenings.find((item) => item.id === id);
      const item = input.watchlist.find((entry) => entry.slug === screening?.movieSlug);
      const movie = input.movies.find((entry) => entry.slug === screening?.movieSlug);
      if (screening && item && movie) {
        locked.push({ screening, item, movie, remaining: 1 });
      }
    }
  }
  return sortChosen(locked);
}

function beamSearch(
  input: ScheduleInput,
  kind: ScheduleKind,
  baselineIds: Set<string>,
): PlanState {
  const { byMovie, skipped } = buildCandidates(input);
  const cinemas = cinemaMap(input.cinemas);
  const locked = seedLocked(input, byMovie);
  const lockedMovies = new Set(locked.map((item) => item.movie.slug));
  const order = movieOrder(input.watchlist, byMovie, kind).filter((item) => !lockedMovies.has(item.slug));
  let beam: PlanState[] = [{ chosen: locked, skipped: new Map(skipped), score: 0 }];
  const beamWidth = kind === "alternative" ? 28 : 36;

  for (const item of order) {
    const candidates = (byMovie.get(item.slug) || []).slice().sort((a, b) => {
      if (kind === "alternative") return b.screening.startMinutes - a.screening.startMinutes;
      return a.screening.date.localeCompare(b.screening.date) || a.screening.startMinutes - b.screening.startMinutes;
    });
    const nextBeam: PlanState[] = [];
    for (const state of beam) {
      nextBeam.push({
        chosen: state.chosen,
        skipped: new Map(state.skipped).set(item.slug, explainSkip(item, input.movies.find((movie) => movie.slug === item.slug)!, candidates, input.cinemaPrefs)),
        score: state.score,
      });
      const limit = kind === "priority" && item.priority !== "high" ? 10 : 18;
      for (const candidate of pickDiverse(candidates, limit, input.cinemaPrefs.selected)) {
        if (!canInsert(state.chosen, candidate, cinemas, input.cinemaPrefs)) continue;
        const chosen = sortChosen([...state.chosen, candidate]);
        const skippedNext = new Map(state.skipped);
        skippedNext.delete(item.slug);
        nextBeam.push({
          chosen,
          skipped: skippedNext,
          score: scorePlan(chosen, input.cinemaPrefs, cinemas, kind, baselineIds),
        });
      }
    }
    nextBeam.sort((a, b) => b.score - a.score);
    const unique: PlanState[] = [];
    const seen = new Set<string>();
    for (const state of nextBeam) {
      const key = state.chosen.map((itemChosen) => itemChosen.screening.id).join(">");
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(state);
      if (unique.length >= beamWidth) break;
    }
    beam = unique.length ? unique : beam;
  }

  beam.sort((a, b) => b.score - a.score);
  return beam[0] || { chosen: locked, skipped, score: 0 };
}

function toShows(chosen: Candidate[], input: ScheduleInput): ScheduledShow[] {
  const cinemas = cinemaMap(input.cinemas);
  const locked = new Set(input.lockedScreeningIds);
  const ordered = sortChosen(chosen);
  return ordered.map((item, index) => {
    const previous = ordered[index - 1];
    const travel =
      previous && previous.screening.date === item.screening.date
        ? travelMinutesBetween(
            previous.screening.cinemaSlug,
            item.screening.cinemaSlug,
            cinemas,
            input.cinemaPrefs.sameCinemaBuffer,
            input.cinemaPrefs.travelPadding,
          )
        : 0;
    return {
      screening: item.screening,
      movieTitle: item.movie.title,
      cinemaName: cinemas.get(item.screening.cinemaSlug)?.name || item.screening.cinemaSlug,
      locked: locked.has(item.screening.id),
      travelFromPrevious: travel,
    };
  });
}

function excludedMovies(input: ScheduleInput, state: PlanState): ExcludedMovie[] {
  const scheduled = new Set(state.chosen.map((item) => item.movie.slug));
  return input.watchlist
    .filter((item) => !item.watched && !item.planned && !scheduled.has(item.slug))
    .map((item) => ({
      slug: item.slug,
      title: input.movies.find((movie) => movie.slug === item.slug)?.title || item.slug,
      reason: state.skipped.get(item.slug) || "Left out to keep the schedule realistic.",
    }));
}

function suggestionFrom(
  kind: ScheduleKind,
  title: string,
  state: PlanState,
  input: ScheduleInput,
): ScheduleSuggestion {
  const shows = toShows(state.chosen, input);
  const hops = shows.filter((show, index) => index > 0 && show.screening.date === shows[index - 1].screening.date && show.screening.cinemaSlug !== shows[index - 1].screening.cinemaSlug).length;
  const travel = shows.reduce((sum, show) => sum + show.travelFromPrevious, 0);
  const excluded = excludedMovies(input, state);
  const scarce = shows.filter((show) => {
    const remaining = input.screenings.filter((screening) => screening.movieSlug === show.screening.movieSlug).length;
    return remaining <= 4;
  }).length;
  const explanation =
    kind === "best"
      ? `This combination fits ${shows.length} watchlist movie${shows.length === 1 ? "" : "s"} into your availability with ${hops} cinema change${hops === 1 ? "" : "s"} and about ${travel} minutes of transfer time.`
      : kind === "priority"
        ? `Limited and high-priority titles are placed first. ${scarce} scarce screening${scarce === 1 ? "" : "s"} ${scarce === 1 ? "is" : "are"} secured before wider releases.`
        : `This alternative uses a different mix of showtimes, leaving more flexibility if a preferred screening sells out or your evening changes.`;

  return {
    kind,
    title,
    explanation,
    shows,
    excluded,
    score: state.score,
    movieCount: shows.length,
    cinemaHops: hops,
    totalTravelMinutes: travel,
  };
}

export function generateSchedules(input: ScheduleInput): ScheduleBundle {
  if (!input.cinemaPrefs.selected.length) {
    const empty: ScheduleSuggestion = {
      kind: "best",
      title: "Best overall schedule",
      explanation: "Select at least one Pathé cinema, then generate a schedule.",
      shows: [],
      excluded: input.watchlist
        .filter((item) => !item.watched && !item.planned)
        .map((item) => ({
          slug: item.slug,
          title: input.movies.find((movie) => movie.slug === item.slug)?.title || item.slug,
          reason: "No preferred cinema selected.",
        })),
      score: 0,
      movieCount: 0,
      cinemaHops: 0,
      totalTravelMinutes: 0,
    };
    return {
      generatedAt: new Date().toISOString(),
      selectedKind: "best",
      suggestions: [
        empty,
        { ...empty, kind: "alternative", title: "Alternative schedule" },
        { ...empty, kind: "priority", title: "Priority schedule" },
      ],
    };
  }

  const bestState = beamSearch(input, "best", new Set());
  const best = suggestionFrom("best", "Best overall schedule", bestState, input);
  const baseline = new Set(best.shows.map((show) => show.screening.id));
  const alternative = suggestionFrom("alternative", "Alternative schedule", beamSearch(input, "alternative", baseline), input);
  const priority = suggestionFrom("priority", "Priority schedule", beamSearch(input, "priority", new Set()), input);

  return {
    generatedAt: new Date().toISOString(),
    selectedKind: "best",
    suggestions: [best, alternative, priority],
  };
}

export function replaceScreening(
  bundle: ScheduleBundle,
  kind: ScheduleKind,
  currentId: string,
  replacement: Screening,
  movies: Movie[],
  cinemas: Cinema[],
): ScheduleBundle {
  return {
    ...bundle,
    suggestions: bundle.suggestions.map((suggestion) => {
      if (suggestion.kind !== kind) return suggestion;
      const movie = movies.find((item) => item.slug === replacement.movieSlug);
      const cinema = cinemas.find((item) => item.slug === replacement.cinemaSlug);
      const shows = suggestion.shows
        .map((show) =>
          show.screening.id === currentId
            ? {
                ...show,
                screening: replacement,
                movieTitle: movie?.title || show.movieTitle,
                cinemaName: cinema?.name || replacement.cinemaSlug,
              }
            : show,
        )
        .sort((a, b) => a.screening.date.localeCompare(b.screening.date) || a.screening.startMinutes - b.screening.startMinutes);
      return { ...suggestion, shows, movieCount: shows.length };
    }),
  };
}
