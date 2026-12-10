import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentBeat, subscribe } from './pulse'

// FR-38, FR-39: the dashboard and badges are asked again every 5 minutes on screen, and on coming back.
describe('pulse', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const show = (state: 'visible' | 'hidden') => { page.visibilityState = state; page.dispatchEvent(new Event('visibilitychange')) }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('document', page)
    vi.stubGlobal('window', new EventTarget())
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('beats every 5 minutes on screen, not while hidden, and when the user comes back', () => {
    const heard = vi.fn()
    const stop = subscribe(heard)
    const start = currentBeat()
    vi.advanceTimersByTime(5 * 60_000)
    expect(currentBeat()).toBe(start + 1)
    show('hidden')
    vi.advanceTimersByTime(5 * 60_000)
    expect(currentBeat()).toBe(start + 1)
    show('visible')
    expect(currentBeat()).toBe(start + 2)
    // Back again within half a minute: no extra request.
    show('hidden')
    show('visible')
    expect(currentBeat()).toBe(start + 2)
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    vi.advanceTimersByTime(10 * 60_000)
    expect(currentBeat()).toBe(start + 2)
  })
})
