import type { Movie, MovieKind, Priority } from "../types";

export function kindLabel(movie: Movie): string {
  if (movie.isClassic || movie.kind === "classic") return "Classic";
  if (movie.isSpecial || movie.kind === "special") return movie.type || "Special";
  if (movie.isComingSoon || movie.kind === "upcoming") return "Upcoming";
  if (movie.isNew || movie.kind === "new") return "New";
  return "Now showing";
}

export function kindClass(movie: Movie): MovieKind {
  if (movie.isClassic) return "classic";
  if (movie.isSpecial) return "special";
  if (movie.isComingSoon) return "upcoming";
  if (movie.isNew) return "new";
  return "now";
}

export function priorityLabel(priority: Priority): string {
  return priority[0].toUpperCase() + priority.slice(1);
}

export function versionLabel(version: string): string {
  const value = version.toLowerCase();
  if (value === "ov") return "OV";
  if (value === "nl" || value === "nlnl") return "NL";
  return version ? version.toUpperCase() : "";
}

export function ageRatingLabel(rating: string): string | null {
  const value = rating.trim().toLowerCase();
  if (!value) return null;
  if (value === "al" || value.includes("everyone") || value.includes("alle leeftijden") || value.includes("all ages")) {
    return "AL";
  }
  const match = value.match(/(\d{1,2})/);
  return match ? match[1] : null;
}

export function formatTags(tags: string[]): string[] {
  const labels: Record<string, string> = {
    imax: "IMAX",
    "4dx": "4DX",
    atmos: "Dolby Atmos",
    "dolby-cinema": "Dolby Cinema",
    dolby: "Dolby Cinema",
    screenx: "ScreenX",
    "3d": "3D",
    classics: "Classics",
  };
  return [...new Set(tags.map((tag) => labels[tag.toLowerCase()]).filter(Boolean))];
}
