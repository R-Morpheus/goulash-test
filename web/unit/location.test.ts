import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useDeliveryLocation } from '../src/location/location'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.useFakeTimers()
  vi.stubGlobal('isSecureContext', true)
})
afterEach(() => vi.useRealTimers())

function start() {
  const locate = vi.fn<Geolocation['getCurrentPosition']>()
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: locate } })
  const { result } = renderHook(useDeliveryLocation)
  act(() => vi.runOnlyPendingTimers())
  return { locate, result }
}

it('waits for the guide to close and preserves an in-flight lookup when it reopens', () => {
  const locate = vi.fn<Geolocation['getCurrentPosition']>()
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: locate } })
  const { result, rerender } = renderHook(({ enabled }) => useDeliveryLocation(enabled), {
    initialProps: { enabled: false },
  })
  act(() => vi.runOnlyPendingTimers())
  expect(locate).not.toHaveBeenCalled()
  rerender({ enabled: true })
  act(() => vi.runOnlyPendingTimers())
  expect(locate).toHaveBeenCalledTimes(1)
  rerender({ enabled: false })
  const coords = { latitude: 55.752, longitude: 37.618, accuracy: 10 } as GeolocationCoordinates
  act(() => locate.mock.calls[0][0]({ coords } as GeolocationPosition))
  expect(result.current.city).toBe('moscow')
  rerender({ enabled: true })
  act(() => vi.runOnlyPendingTimers())
  expect(locate).toHaveBeenCalledTimes(1)
})

it('uses a city saved in another tab before the automatic response arrives', () => {
  const { locate, result } = start()
  expect(result.current.status).toBe('detecting')
  localStorage.setItem('goulash.delivery-city', 'kazan')
  const coords = { latitude: 55.752, longitude: 37.618, accuracy: 10 } as GeolocationCoordinates
  act(() => locate.mock.calls[0][0]({ coords } as GeolocationPosition))
  expect(result.current.selection).toMatchObject({ city: 'kazan', source: 'storage' })
  expect(localStorage.getItem('goulash.delivery-city')).toBe('kazan')
})

it('recovers from a permission prompt interrupted by a reload and ignores stale errors', () => {
  sessionStorage.setItem('goulash.location-attempt', 'detecting')
  const { locate, result } = start()
  expect(locate).not.toHaveBeenCalled()
  expect(result.current.status).toBe('unavailable')
  act(() => result.current.retry())
  expect(locate).toHaveBeenCalledTimes(1)
  act(() => result.current.choose('kazan'))
  act(() => locate.mock.calls[0][1]?.({ code: 3 } as GeolocationPositionError))
  expect([result.current.city, result.current.status]).toEqual(['kazan', 'idle'])
})

it.each([[1, 'denied'], [2, 'unavailable'], [3, 'timeout']] as const)('reports geolocation error %i and records the last attempt', (code, status) => {
  const { locate, result } = start()
  act(() => locate.mock.calls[0][1]?.({ code } as GeolocationPositionError))
  expect(result.current.status).toBe(status)
  expect(result.current.city).toBe('')
  expect(sessionStorage.getItem('goulash.location-attempt')).toBe(status)
})

it('allows a manual in-memory selection on an insecure origin with blocked storage', () => {
  vi.stubGlobal('isSecureContext', false)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Denied') })
  const { locate, result } = start()
  expect(result.current.status).toBe('insecure')
  expect(locate).not.toHaveBeenCalled()
  act(() => result.current.choose('moscow'))
  expect(result.current.selection).toMatchObject({ city: 'moscow', source: 'manual' })
})
