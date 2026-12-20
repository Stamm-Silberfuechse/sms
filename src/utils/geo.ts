// Places on OpenStreetMap: search (through sms-api) and links to maps and directions.
import { api } from './api'

export interface Place {
  label: string
  name: string
  street: string
  zip: string
  city: string
  country: string
  lat: number
  lon: number
}

export interface Point { lat: number, lon: number }

/** suggestions for a typed address or place name, near `near` when given */
export async function searchPlaces (q: string, near?: Point | null): Promise<Place[]> {
  const params = new URLSearchParams({ q })
  if (near) {
    params.set('lat', String(near.lat))
    params.set('lon', String(near.lon))
  }
  return api<Place[]>(`/geo/search?${params}`)
}

export function osmLink ({ lat, lon }: Point, zoom = 17): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${zoom}/${lat}/${lon}`
}

/** route planning to a point (OpenStreetMap; the start is filled in by the user or the device) */
export function directionsLink ({ lat, lon }: Point): string {
  return `https://www.openstreetmap.org/directions?to=${lat}%2C${lon}`
}

export interface RouteApp { key: string, title: string, icon: string, href: string }

/** the navigation apps offered for "Route": each opens its own app (or its website) with the destination filled in */
export function routeApps ({ lat, lon }: Point, label = ''): RouteApp[] {
  const name = encodeURIComponent(label)
  return [
    { key: 'apple', title: 'Apple Karten', icon: 'mdi-apple', href: `https://maps.apple.com/?daddr=${lat},${lon}${label ? `&q=${name}` : ''}&dirflg=d` },
    { key: 'google', title: 'Google Maps', icon: 'mdi-google-maps', href: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving` },
    { key: 'waze', title: 'Waze', icon: 'mdi-navigation-variant-outline', href: `https://waze.com/ul?ll=${lat},${lon}&navigate=yes` },
    { key: 'osm', title: 'OpenStreetMap', icon: 'mdi-map-outline', href: directionsLink({ lat, lon }) },
  ]
}

export function hasPoint<T extends { lat?: number | null, lon?: number | null }> (p: T | null | undefined): p is T & Point {
  return typeof p?.lat === 'number' && typeof p?.lon === 'number'
}
