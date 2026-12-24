import { parsePatheDateTime } from "../lib/dates";
import type { Cinema, CinemaDayMatrix, Movie, Screening } from "../types";
import { mapCinema, mapMovie, markClassic, mergeMovie, parseClassicSlugs } from "./map";
import { bookingUrl } from "./urls";

const BASE = "/pathe-api";
const CACHE_PREFIX = "pathe-cache:";
const memory = new Map<string, { expires: number; data: unknown }>();

export class PatheError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function cacheGet<T>(key: string): T | null {
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return hit.data as T;
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expires: number; data: T };
    if (parsed.expires < Date.now()) return null;
    memory.set(key, parsed);
    return parsed.data;
  } catch {
    return null;
  }
}

function cacheSet(key: string, data: unknown, ttlMs: number): void {
  const entry = { expires: Date.now() + ttlMs, data };
  memory.set(key, entry);
  try {
    sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // Session storage can fill up with showtime payloads; memory cache still works.
  }
}

async function request<T>(path: string, ttlMs: number, attempt = 0): Promise<T> {
  const cached = cacheGet<T>(path);
  if (cached) return cached;
  const response = await fetch(`${BASE}${path}`, { headers: { Accept: "application/json" } });
  if (response.status === 429 || response.status >= 500) {
    if (attempt < 3) {
      await sleep(400 * (attempt + 1));
      return request<T>(path, ttlMs, attempt + 1);
    }
  }
  if (!response.ok) {
    throw new PatheError(`Pathé request failed (${response.status}) for ${path}`, response.status);
  }
  const data = (await response.json()) as T;
  cacheSet(path, data, ttlMs);
  return data;
}

async function mapPool<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

async function fetchClassicSlugs(): Promise<string[]> {
  const cached = cacheGet<string[]>("classic-slugs");
  if (cached) return cached;
  const response = await fetch("/pathe-web/nl/info/classics", {
    headers: { Accept: "text/html,application/xhtml+xml" },
  });
  if (!response.ok) return [];
  const slugs = parseClassicSlugs(await response.text());
  cacheSet("classic-slugs", slugs, 15 * 60 * 1000);
  return slugs;
}

export async function fetchCatalogue(): Promise<Movie[]> {
  const [payload, classicSlugs] = await Promise.all([
    request<{ shows: unknown[] }>("/shows?language=en", 15 * 60 * 1000),
    fetchClassicSlugs().catch(() => [] as string[]),
  ]);
  const classics = new Set(classicSlugs);
  return (payload.shows || []).map((show) => {
    const movie = mapMovie(show as Parameters<typeof mapMovie>[0]);
    return classics.has(movie.slug) ? markClassic(movie) : movie;
  });
}

export async function fetchCinemas(): Promise<Cinema[]> {
  const payload = await request<unknown[]>("/cinemas?language=en", 60 * 60 * 1000);
  return (payload || []).map((cinema) => mapCinema(cinema as Parameters<typeof mapCinema>[0]));
}

export async function fetchMovieDetail(slug: string): Promise<Movie> {
  const payload = await request<Parameters<typeof mapMovie>[0]>(`/show/${slug}?language=en`, 30 * 60 * 1000);
  return mapMovie(payload);
}

export async function enrichMovies(movies: Movie[], slugs: string[]): Promise<Movie[]> {
  const bySlug = new Map(movies.map((movie) => [movie.slug, movie]));
  await mapPool(slugs, 3, async (slug) => {
    try {
      const detail = await request<Parameters<typeof mergeMovie>[1]>(`/show/${slug}?language=en`, 30 * 60 * 1000);
      const current = bySlug.get(slug);
      if (current) bySlug.set(slug, mergeMovie(current, detail));
      else bySlug.set(slug, mapMovie(detail as Parameters<typeof mapMovie>[0]));
    } catch {
      // Keep catalogue data if a detail page is missing.
    }
  });
  return [...bySlug.values()];
}

export async function fetchCinemaMatrix(cinemaSlug: string): Promise<CinemaDayMatrix> {
  const payload = await request<{
    shows?: Record<
      string,
      {
        days?: Record<string, unknown>;
        isComingSoon?: boolean;
        specialEvent?: boolean;
        next24ShowtimesCount?: number;
      }
    >;
  }>(`/cinema/${cinemaSlug}/shows?language=en`, 10 * 60 * 1000);

  const shows: CinemaDayMatrix["shows"] = {};
  for (const [slug, show] of Object.entries(payload.shows || {})) {
    shows[slug] = {
      days: Object.keys(show.days || {}).sort(),
      isComingSoon: Boolean(show.isComingSoon),
      specialEvent: Boolean(show.specialEvent),
      next24ShowtimesCount: show.next24ShowtimesCount || 0,
    };
  }
  return { cinemaSlug, shows };
}

interface RawShowtime {
  time?: string;
  endTime?: string;
  version?: string;
  tags?: string[];
  status?: string;
  refCmd?: string;
  auditoriumName?: string;
}

export async function fetchShowtimes(movieSlug: string, cinemaSlug: string, date: string): Promise<Screening[]> {
  const payload = await request<RawShowtime[]>(
    `/show/${movieSlug}/showtimes/${cinemaSlug}/${date}?language=en`,
    5 * 60 * 1000,
  );
  return (payload || [])
    .filter((item) => item.time && item.status !== "cancelled")
    .map((item) => {
      const start = parsePatheDateTime(item.time!);
      const end = item.endTime ? parsePatheDateTime(item.endTime) : { ...start, minutes: start.minutes + 120, time: start.time };
      const links = bookingUrl(item.refCmd, movieSlug, cinemaSlug, date);
      return {
        id: `${movieSlug}|${cinemaSlug}|${start.date}|${start.time}`,
        movieSlug,
        cinemaSlug,
        date: start.date,
        start: start.time,
        end: end.time,
        startMinutes: start.minutes,
        endMinutes: end.minutes < start.minutes ? end.minutes + 24 * 60 : end.minutes,
        version: item.version || "",
        tags: item.tags || [],
        status: item.status || "available",
        auditorium: item.auditoriumName || "",
        bookingUrl: links.bookingUrl,
        fallbackUrl: links.fallbackUrl,
      } satisfies Screening;
    });
}

export interface ShowtimeFetchProgress {
  done: number;
  total: number;
  label: string;
}

export async function fetchWatchlistShowtimes(options: {
  movieSlugs: string[];
  cinemaSlugs: string[];
  extraCinemaSlugs?: string[];
  onProgress?: (progress: ShowtimeFetchProgress) => void;
}): Promise<{ screenings: Screening[]; matrices: CinemaDayMatrix[]; missingMovies: string[] }> {
  const cinemaSlugs = [...new Set([...options.cinemaSlugs, ...(options.extraCinemaSlugs || [])])];
  const matrices = await mapPool(cinemaSlugs, 3, (slug) => fetchCinemaMatrix(slug));
  const jobs: Array<{ movieSlug: string; cinemaSlug: string; date: string }> = [];
  const found = new Set<string>();

  for (const matrix of matrices) {
    for (const movieSlug of options.movieSlugs) {
      const entry = matrix.shows[movieSlug];
      if (!entry) continue;
      found.add(movieSlug);
      for (const date of entry.days) {
        jobs.push({ movieSlug, cinemaSlug: matrix.cinemaSlug, date });
      }
    }
  }

  let done = 0;
  const batches = await mapPool(jobs, 4, async (job) => {
    try {
      const screenings = await fetchShowtimes(job.movieSlug, job.cinemaSlug, job.date);
      done += 1;
      options.onProgress?.({
        done,
        total: jobs.length,
        label: `${job.movieSlug} · ${job.cinemaSlug} · ${job.date}`,
      });
      return screenings;
    } catch {
      done += 1;
      options.onProgress?.({
        done,
        total: jobs.length,
        label: `Could not load ${job.movieSlug} at ${job.cinemaSlug}`,
      });
      return [] as Screening[];
    }
  });

  return {
    screenings: batches.flat().filter((screening) => screening.status !== "soldout" && screening.status !== "full"),
    matrices,
    missingMovies: options.movieSlugs.filter((slug) => !found.has(slug)),
  };
}

export function screeningCountForMovie(matrices: CinemaDayMatrix[], movieSlug: string, cinemaSlugs: string[]): number {
  return matrices
    .filter((matrix) => cinemaSlugs.includes(matrix.cinemaSlug))
    .reduce((sum, matrix) => sum + (matrix.shows[movieSlug]?.days.length || 0), 0);
}
