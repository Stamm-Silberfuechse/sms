import { describe, expect, it } from 'vitest'
import { directionsLink, routeApps } from './geo'

describe('routeApps', () => {
  const apps = routeApps({ lat: 47.6, lon: 10.1 }, 'Haus & Hof')

  it('offers the four navigation apps with the destination', () => {
    expect(apps.map(a => a.key)).toEqual(['apple', 'google', 'waze', 'osm'])
    for (const a of apps) {
      expect(a.href).toMatch(/^https:\/\//)
      expect(a.href).toContain('47.6')
      expect(a.href).toContain('10.1')
    }
  })

  it('names the place for Apple Karten, encoded', () => {
    expect(apps[0]!.href).toContain('q=Haus%20%26%20Hof')
    expect(routeApps({ lat: 1, lon: 2 })[0]!.href).not.toContain('q=')
  })

  it('keeps OpenStreetMap on the old directions link', () => {
    expect(apps[3]!.href).toBe(directionsLink({ lat: 47.6, lon: 10.1 }))
  })
})
