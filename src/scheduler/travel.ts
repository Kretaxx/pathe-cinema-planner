import type { Cinema } from "../types";

function toRad(value: number): number {
  return (value * Math.PI) / 180;
}

export function distanceKm(a: Cinema, b: Cinema): number | null {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return null;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function travelMinutesBetween(
  fromSlug: string,
  toSlug: string,
  cinemas: Map<string, Cinema>,
  sameCinemaBuffer: number,
  travelPadding: number,
): number {
  if (fromSlug === toSlug) return sameCinemaBuffer;
  const from = cinemas.get(fromSlug);
  const to = cinemas.get(toSlug);
  if (!from || !to) return 45 + travelPadding;
  const km = distanceKm(from, to);
  if (km == null) {
    return from.citySlug && from.citySlug === to.citySlug ? 25 + travelPadding : 50 + travelPadding;
  }
  const driving = Math.ceil((km / 32) * 60);
  return Math.max(20, driving) + travelPadding;
}
