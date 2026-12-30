import type { AirportConditionsResponse } from '#shared/types/api'
export async function fetchAirportConditionsFromServer(
  icao: string,
): Promise<AirportConditionsResponse> {
  const path = `/api/airport-conditions/${encodeURIComponent(icao.toUpperCase())}`
  try {
    return await $fetch<AirportConditionsResponse>(path, {
      cache: 'no-store',
      timeout: 10_000,
      retry: 0,
    })
  } catch (cause) {
    if (
      cause instanceof Error &&
      cause.name === 'FetchError' &&
      !('response' in cause && cause.response)
    ) {
      throw new Error(
        'No response from the weather service. Check your connection and try again.',
        { cause },
      )
    }
    throw cause
  }
}
