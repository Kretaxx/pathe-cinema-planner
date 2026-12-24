export function moviePageUrl(slug: string, cinemaSlug?: string, date?: string): string {
  const url = new URL(`https://www.pathe.nl/en/films/${slug}`);
  if (cinemaSlug) url.searchParams.set("cinema", cinemaSlug);
  if (date) url.searchParams.set("date", date);
  return url.toString();
}

export function bookingUrl(refCmd: string | null | undefined, slug: string, cinemaSlug: string, date: string): {
  bookingUrl: string;
  fallbackUrl: string;
} {
  const fallbackUrl = moviePageUrl(slug, cinemaSlug, date);
  if (refCmd && /^https:\/\/s\.pathe\.nl\//.test(refCmd)) {
    return { bookingUrl: refCmd, fallbackUrl };
  }
  return { bookingUrl: fallbackUrl, fallbackUrl };
}
