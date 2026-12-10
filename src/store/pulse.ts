import { useSyncExternalStore } from 'react'

// FR-38, FR-39: the dashboard and menu badges show what other staff did too, and move on to a new
// day at midnight. A beat every 5 minutes while the app is on screen, and one when the user comes
// back to it after half a minute or more away.
const every = 5 * 60_000
const away = 30_000

let beat = 0
let last = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

function bump() {
  beat += 1
  last = Date.now()
  for (const listener of listeners) listener()
}
const visible = () => document.visibilityState === 'visible'
function onReturn() {
  if (visible() && Date.now() - last >= away) bump()
}

/** Exported for the tests; screens use usePulse. */
export function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    timer = setInterval(() => { if (visible()) bump() }, every)
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onReturn)
    window.removeEventListener('focus', onReturn)
  }
}

export const currentBeat = () => beat

/** A number that goes up on each beat. Reading it re-renders the component on every beat. */
export function usePulse() {
  return useSyncExternalStore(subscribe, currentBeat)
}
