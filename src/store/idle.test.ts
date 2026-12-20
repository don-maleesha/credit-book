import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const hour = 60 * 60 * 1000
let saved: Record<string, string>

async function load() {
  vi.resetModules()
  return import('./idle')
}
/** A click or key press, as the browser would send it. */
function press() {
  const event = new Event('keydown', { cancelable: true })
  window.dispatchEvent(event)
  return event
}

describe('signed out after 8 hours without activity (FR-27)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-14T09:00:00+05:30') })
    saved = {}
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved[key] ?? null, setItem: (key: string, value: string) => { saved[key] = value } })
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('document', new EventTarget())
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('signs out at 8 hours, not before', async () => {
    const { watchIdle } = await load()
    const onIdle = vi.fn()
    const stop = watchIdle(onIdle)
    vi.advanceTimersByTime(8 * hour - 60_000)
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    expect(onIdle).toHaveBeenCalledTimes(1)
    stop()
    vi.advanceTimersByTime(hour)
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('starts the 8 hours again on every use', async () => {
    const { watchIdle } = await load()
    const onIdle = vi.fn()
    watchIdle(onIdle)
    for (let count = 0; count < 4; count++) {
      vi.advanceTimersByTime(7 * hour)
      expect(press().defaultPrevented).toBe(false)
    }
    expect(onIdle).not.toHaveBeenCalled()
  })

  it('counts the hours while the browser was closed', async () => {
    (await load()).markActive()
    vi.setSystemTime(Date.now() + 15 * hour)
    expect((await load()).isIdle()).toBe(true)
  })

  it('after a night asleep, the first key press signs out instead of doing anything', async () => {
    const { watchIdle, isIdle } = await load()
    const onIdle = vi.fn()
    watchIdle(onIdle)
    vi.setSystemTime(Date.now() + 15 * hour)
    expect(press().defaultPrevented).toBe(true)
    expect(onIdle).toHaveBeenCalledTimes(1)
    expect(isIdle()).toBe(true)
  })

  it('looks at once when the computer wakes up', async () => {
    const { watchIdle } = await load()
    const onIdle = vi.fn()
    watchIdle(onIdle)
    vi.setSystemTime(Date.now() + 15 * hour)
    window.dispatchEvent(new Event('focus'))
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('use in another tab keeps this one signed in', async () => {
    const { watchIdle, lastActiveKey } = await load()
    const onIdle = vi.fn()
    watchIdle(onIdle)
    vi.advanceTimersByTime(7 * hour)
    saved[lastActiveKey] = String(Date.now())
    vi.advanceTimersByTime(7 * hour)
    expect(onIdle).not.toHaveBeenCalled()
  })

  it('still works when the browser blocks storage', async () => {
    const blocked = () => { throw new Error('blocked') }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    const { watchIdle } = await load()
    const onIdle = vi.fn()
    watchIdle(onIdle)
    vi.advanceTimersByTime(8 * hour)
    expect(onIdle).toHaveBeenCalled()
  })
})
