import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAirportConditionsFromServer } from '@/services/aviationWeatherApi'

describe('aviationWeatherApi', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('fetches airport conditions from the unified backend route', async () => {
    const response = {
      metar: { icaoId: 'KJFK' },
      airport: { icaoId: 'KJFK', magdec: '13W' },
      runways: [],
    }
    const fetchMock = vi.fn().mockResolvedValueOnce(response)
    vi.stubGlobal('$fetch', fetchMock)

    const result = await fetchAirportConditionsFromServer('kjfk')

    expect(result).toEqual(response)
    expect(fetchMock).toHaveBeenCalledWith('/api/airport-conditions/KJFK', {
      cache: 'no-store',
      timeout: 10_000,
      retry: 0,
    })
  })
})

it('keeps the original network failure as the cause and leaves HTTP errors intact', async () => {
  const network = Object.assign(new Error('connection reset'), { name: 'FetchError' })
  const gateway = Object.assign(new Error('Bad Gateway'), {
    name: 'FetchError',
    response: { status: 502 },
  })
  vi.stubGlobal('$fetch', vi.fn().mockRejectedValueOnce(network).mockRejectedValueOnce(gateway))
  try {
    await expect(fetchAirportConditionsFromServer('KDCA')).rejects.toMatchObject({
      message: expect.stringContaining('No response'),
      cause: network,
    })
    await expect(fetchAirportConditionsFromServer('KDCA')).rejects.toBe(gateway)
  } finally {
    vi.unstubAllGlobals()
  }
})
