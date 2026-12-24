import { formatLongDate, toDateKey } from "./dates";
import type { Cinema, CinemaDayMatrix } from "../types";

export interface HomeCinemaNotice {
  kind: "coming" | "waiting";
  text: string;
}

function upcomingDays(matrix: CinemaDayMatrix | undefined, movieSlug: string, today: string): string[] {
  return (matrix?.shows[movieSlug]?.days || []).filter((day) => day >= today).sort();
}

export function homeCinemaNotice(options: {
  movieSlug: string;
  homeCinemaSlug: string | null;
  homeCinemaName: string;
  matrices: CinemaDayMatrix[];
  favouriteSlugs: string[];
  cinemaBySlug: Map<string, Cinema>;
  newlyPlanned?: boolean;
  today?: string;
}): HomeCinemaNotice | null {
  if (!options.homeCinemaSlug) return null;
  const today = options.today || toDateKey(new Date());
  const homeMatrix = options.matrices.find((matrix) => matrix.cinemaSlug === options.homeCinemaSlug);
  const homeDays = upcomingDays(homeMatrix, options.movieSlug, today);
  if (homeDays.length) {
    if (homeDays[0] <= today) return null;
    const when = formatLongDate(homeDays[0]);
    return {
      kind: "coming",
      text: options.newlyPlanned
        ? `Now listed at ${options.homeCinemaName} from ${when}`
        : `Coming to ${options.homeCinemaName} from ${when}`,
    };
  }

  const playingElsewhere = options.favouriteSlugs
    .filter((slug) => slug !== options.homeCinemaSlug)
    .filter((slug) => upcomingDays(options.matrices.find((matrix) => matrix.cinemaSlug === slug), options.movieSlug, today).length)
    .map((slug) => options.cinemaBySlug.get(slug)?.name || slug);

  if (!playingElsewhere.length) return null;
  const where = playingElsewhere.length === 1 ? playingElsewhere[0] : `${playingElsewhere.slice(0, -1).join(", ")} and ${playingElsewhere.at(-1)}`;
  return {
    kind: "waiting",
    text: `Currently only at ${where}. Not listed at ${options.homeCinemaName} yet.`,
  };
}

export function reconcileHomeCinemaMovies(previous: string[], current: string[]): { snapshot: string[]; newlyPlanned: string[] } {
  const snapshot = [...new Set(current)].sort();
  if (!previous.length) return { snapshot, newlyPlanned: [] };
  const previousSet = new Set(previous);
  return {
    snapshot,
    newlyPlanned: snapshot.filter((slug) => !previousSet.has(slug)),
  };
}
