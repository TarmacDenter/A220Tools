import { describe, expect, it } from 'vitest'
import { parseManualWind, parseMetarWind } from '#shared/domain/windParsing'

const input = (overrides: Record<string, string> = {}) => ({
  direction: '270',
  speed: '10',
  source: 'metar_true' as const,
  declinationMagnitude: '',
  declinationDir: 'W' as const,
  ...overrides,
})
describe('wind parsing', () => {
  it('accepts whitespace and case-insensitive variable', () => {
    expect(parseManualWind(input({ direction: ' vrb ', speed: '12' }))).toMatchObject({
      directionTrue: 'VRB',
      effectiveSpeed: 12,
      source: 'manual',
    })
  })
  it('uses the single manual speed as the sole wind', () => {
    expect(parseManualWind(input({ speed: '30' }))).toMatchObject({
      speed: 30,
      gust: null,
      effectiveSpeed: 30,
    })
  })
  it('uses the greater of METAR sustained and gust', () => {
    expect(parseMetarWind({ wdir: 270, wspd: 20, wgst: 30 } as never).effectiveSpeed).toBe(30)
    expect(parseMetarWind({ wdir: 270, wspd: 20, wgst: null } as never).effectiveSpeed).toBe(20)
    // Malformed report where gust < sustained must not lower the wind used.
    expect(parseMetarWind({ wdir: 270, wspd: 20, wgst: 15 } as never).effectiveSpeed).toBe(20)
  })
  it('classifies zero-degree zero-speed wind as calm', () =>
    expect(parseManualWind(input({ direction: '0', speed: '0' }))).toMatchObject({
      directionTrue: 'CALM',
      isCalm: true,
    }))
  it('rejects invalid speed and direction', () => {
    expect(parseManualWind(input({ speed: '-1' }))).toBeNull()
    expect(parseManualWind(input({ direction: '361' }))).toBeNull()
  })
  it('preserves METAR source, gust, variable, and calm classifications', () => {
    expect(parseMetarWind({ wdir: 'VRB', wspd: 10, wgst: 20 } as never)).toMatchObject({
      directionTrue: 'VRB',
      effectiveSpeed: 20,
      source: 'metar',
    })
    expect(parseMetarWind({ wdir: 0, wspd: 0, wgst: null } as never)).toMatchObject({
      directionTrue: 'CALM',
      isCalm: true,
    })
  })
})
