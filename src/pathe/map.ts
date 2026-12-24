import { isDateOverTwoYearsOld, isYearOverTwoYearsOld, stripHtml, yearFromMovie } from "../lib/dates";
import type { Cinema, Movie, MovieKind } from "../types";

type Poster = { lg?: string; md?: string } | null | undefined;

interface RawShow {
  slug: string;
  title: string;
  tags?: string[];
  posterPath?: Poster;
  poster?: Poster;
  backgroundPath?: Poster;
  backdrop?: Poster;
  releaseAt?: { NL_NL?: string };
  originalReleaseAt?: string | null;
  duration?: number | null;
  genres?: string[];
  synopsis?: string | null;
  contentRating?: { description?: string; extendedDescription?: string } | string;
  directors?: string[] | string | null;
  actors?: string | null;
  hubbleCasting?: string | null;
  isNew?: boolean;
  isComingSoon?: boolean;
  specialEvent?: boolean;
  isEventSpecial?: boolean;
  type?: string | null;
  label?: string | null;
  next24ShowtimesCount?: number;
}

interface RawCinema {
  slug: string;
  name: string;
  citySlug?: string;
  tags?: string[];
  theaters?: Array<{
    addressLine1?: string;
    addressZip?: string;
    addressCity?: string;
    gpsPosition?: { x?: number; y?: number };
  }>;
}

function posterUrl(show: RawShow): string {
  return show.posterPath?.md || show.posterPath?.lg || show.poster?.md || show.poster?.lg || "";
}

function backdropUrl(show: RawShow): string {
  return show.backgroundPath?.lg || show.backdrop?.lg || show.backgroundPath?.md || "";
}

function ratingText(show: RawShow): { rating: string; ratingDescription: string } {
  if (!show.contentRating) return { rating: "", ratingDescription: "" };
  if (typeof show.contentRating === "string") {
    return { rating: show.contentRating, ratingDescription: show.contentRating };
  }
  return {
    rating: show.contentRating.description || "",
    ratingDescription: show.contentRating.extendedDescription || show.contentRating.description || "",
  };
}

function directorsText(value: RawShow["directors"]): string {
  if (!value) return "";
  return Array.isArray(value) ? value.join(", ") : value;
}

function isLiveEvent(show: RawShow): boolean {
  const type = (show.type || "").toLowerCase();
  if (["music", "ballet", "pathe docs", "opera"].includes(type)) return true;
  return /^(opera|ballet|met opera)\b/i.test(show.title) || /\b(audiotour|rondleiding|tribute show|summer concert)\b/i.test(show.title);
}

function originalYear(show: RawShow): number | null {
  const fromTitle = show.title.match(/\((19|20)\d{2}\)/);
  if (fromTitle) return Number(fromTitle[0].slice(1, 5));
  if (show.originalReleaseAt && /^\d{4}/.test(show.originalReleaseAt)) {
    return Number(show.originalReleaseAt.slice(0, 4));
  }
  const fromSlug = show.slug.match(/(?:^|-)((?:19|20)\d{2})(?:-|$)/);
  return fromSlug ? Number(fromSlug[1]) : null;
}

export function isClassicShow(show: RawShow, now = new Date()): boolean {
  if ((show.type || "").toLowerCase() === "classics") return true;
  if (isLiveEvent(show)) return false;
  if (show.originalReleaseAt && isDateOverTwoYearsOld(show.originalReleaseAt, now)) return true;
  const year = originalYear(show);
  if (year && isYearOverTwoYearsOld(year, now)) return true;
  const releaseDate = show.releaseAt?.NL_NL || null;
  return Boolean(releaseDate && isDateOverTwoYearsOld(releaseDate, now));
}

export function classifyMovie(show: RawShow, now = new Date()): MovieKind {
  const type = (show.type || "").toLowerCase();
  if (isClassicShow(show, now)) return "classic";
  if (show.specialEvent || show.isEventSpecial || ["music", "ballet", "pathe docs", "opera"].includes(type)) {
    return "special";
  }
  if (show.isComingSoon) return "upcoming";
  if (show.isNew) return "new";
  return "now";
}

export function mapMovie(show: RawShow, now = new Date()): Movie {
  const releaseDate = show.releaseAt?.NL_NL || null;
  const { rating, ratingDescription } = ratingText(show);
  const kind = classifyMovie(show, now);
  return {
    slug: show.slug,
    title: show.title,
    poster: posterUrl(show),
    backdrop: backdropUrl(show),
    year: yearFromMovie(show.title, releaseDate, show.originalReleaseAt || null),
    releaseDate,
    runtime: show.duration ?? null,
    genres: show.genres || [],
    synopsis: stripHtml(show.synopsis),
    rating,
    ratingDescription,
    directors: directorsText(show.directors),
    actors: show.actors || show.hubbleCasting || "",
    isNew: Boolean(show.isNew),
    isComingSoon: Boolean(show.isComingSoon),
    isClassic: kind === "classic",
    isSpecial: kind === "special" || Boolean(show.specialEvent),
    kind,
    label: show.label || null,
    type: show.type || null,
    next24ShowtimesCount: show.next24ShowtimesCount || 0,
    pageUrl: `https://www.pathe.nl/en/films/${show.slug}`,
  };
}

export function mapCinema(raw: RawCinema): Cinema {
  const theater = raw.theaters?.[0];
  const gps = theater?.gpsPosition;
  return {
    slug: raw.slug,
    name: raw.name,
    city: theater?.addressCity || raw.citySlug || "",
    citySlug: raw.citySlug || "",
    address: [theater?.addressLine1, theater?.addressZip, theater?.addressCity].filter(Boolean).join(", "),
    lat: typeof gps?.x === "number" ? gps.x : null,
    lon: typeof gps?.y === "number" ? gps.y : null,
    tags: raw.tags || [],
  };
}

export function mergeMovie(base: Movie, detail: RawShow): Movie {
  const mapped = mapMovie({
    ...detail,
    slug: base.slug,
    title: detail.title || base.title,
    posterPath: detail.posterPath || (base.poster ? { md: base.poster, lg: base.poster } : undefined),
    backgroundPath: detail.backgroundPath || (base.backdrop ? { lg: base.backdrop } : undefined),
    duration: detail.duration ?? base.runtime,
    genres: detail.genres?.length ? detail.genres : base.genres,
    isNew: detail.isNew ?? base.isNew,
    isComingSoon: detail.isComingSoon ?? base.isComingSoon,
    specialEvent: detail.specialEvent ?? base.isSpecial,
    type: detail.type ?? base.type,
    label: detail.label ?? base.label,
    next24ShowtimesCount: detail.next24ShowtimesCount ?? base.next24ShowtimesCount,
    releaseAt: detail.releaseAt || (base.releaseDate ? { NL_NL: base.releaseDate } : undefined),
    originalReleaseAt: detail.originalReleaseAt || null,
  });
  const taggedClassic = (detail.tags || []).some((tag) => tag.toLowerCase() === "classics");
  const merged = {
    ...base,
    ...mapped,
    poster: mapped.poster || base.poster,
    backdrop: mapped.backdrop || base.backdrop,
    synopsis: mapped.synopsis || base.synopsis,
    runtime: mapped.runtime ?? base.runtime,
    genres: mapped.genres.length ? mapped.genres : base.genres,
  };
  return base.isClassic || mapped.isClassic || taggedClassic ? markClassic(merged) : merged;
}

export function markClassic(movie: Movie): Movie {
  return {
    ...movie,
    isClassic: true,
    kind: "classic",
  };
}

export function parseClassicSlugs(html: string): string[] {
  const slugs = new Set<string>();
  const pattern = /<a\b[^>]*class="[^"]*tw:h-28 tw:w-20[^"]*"[^>]*href="\/(?:nl|en)\/films\/([a-z0-9-]+)"/gi;
  for (const match of html.matchAll(pattern)) {
    if (match[1]) slugs.add(match[1]);
  }
  return [...slugs];
}
