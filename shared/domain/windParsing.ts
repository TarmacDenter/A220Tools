import type { MetarData, ParsedWind } from './wind'

export type ManualWindSource = 'atis_mag' | 'metar_true' | 'aerodata_true'

export interface ManualWindInput {
  direction: string
  /** The single manual wind speed: the gust value when gusts are reported. */
  speed: string
  source: ManualWindSource
  declinationMagnitude: string
  declinationDir: 'E' | 'W'
}

function createParsedWind(
  directionTrue: ParsedWind['directionTrue'],
  speed: number,
  gust: number | null,
  isVariable: boolean,
  isCalm: boolean,
  source: ParsedWind['source'],
): ParsedWind {
  return {
    directionTrue,
    speed,
    gust,
    // The greater of sustained and gust is the sole wind used downstream.
    effectiveSpeed: Math.max(speed, gust ?? 0),
    isVariable,
    isCalm,
    source,
  }
}

export function parseManualWind(input: ManualWindInput): ParsedWind | null {
  const dirStr = input.direction.trim().toUpperCase()
  const speedStr = input.speed.trim()
  const speed = parseFloat(speedStr)

  if (isNaN(speed) || speed < 0) return null

  let directionTrue: ParsedWind['directionTrue']
  let isVariable = false
  let isCalm = false

  if (dirStr === 'VRB' || dirStr === 'V') {
    directionTrue = 'VRB'
    isVariable = true
  } else if (dirStr === 'CALM' || dirStr === 'C' || (dirStr === '0' && speed === 0)) {
    directionTrue = 'CALM'
    isCalm = true
  } else {
    const dir = parseFloat(dirStr)
    if (isNaN(dir) || dir < 0 || dir > 360) return null
    directionTrue = dir % 360
  }

  return createParsedWind(directionTrue, speed, null, isVariable, isCalm, 'manual')
}

export function parseMetarWind(metar: MetarData): ParsedWind {
  const isCalm = metar.wdir === 0 && metar.wspd === 0
  const isVariable = metar.wdir === 'VRB'

  return createParsedWind(
    isCalm ? 'CALM' : isVariable ? 'VRB' : (metar.wdir as number),
    metar.wspd,
    metar.wgst,
    isVariable,
    isCalm,
    'metar',
  )
}
