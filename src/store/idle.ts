// FR-27: after 8 hours without a click, tap or key press the person is signed out. The time of the last
// one is kept in the browser, so every tab shares it and it still counts after the browser was closed.
// Screens refreshing by themselves do not count as activity.
export const idleLimit = 8 * 60 * 60 * 1000
export const lastActiveKey = 'credit-book.last-active'
const minute = 60_000

// Used alone when the browser blocks storage.
let memory = 0

function lastActive() {
  try { return Number(localStorage.getItem(lastActiveKey)) || memory } catch { return memory }
}

/** Starts the 8 hours again. Also called just before signing in. */
export function markActive() {
  memory = Date.now()
  try { localStorage.setItem(lastActiveKey, String(memory)) } catch { /* kept in memory */ }
}

export function isIdle() {
  const at = lastActive()
  return at > 0 && Date.now() - at >= idleLimit
}

/** Watches while someone is signed in, and calls onIdle once the limit is reached. Returns a function that stops it. */
export function watchIdle(onIdle: () => void) {
  if (!lastActive()) markActive()

  const check = () => { if (isIdle()) onIdle() }
  const onUse = (event: Event) => {
    // The first click after a night away must not count as activity, nor press the button under it.
    if (isIdle()) {
      event.preventDefault()
      event.stopImmediatePropagation()
      onIdle()
      return
    }
    // Saved at most once a minute. A time in the future means the clock was put back.
    const age = Date.now() - lastActive()
    if (age >= minute || age < 0) markActive()
  }

  // A sleeping computer runs no timer, so it also looks when the page is shown again.
  const timer = setInterval(check, minute)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('focus', check)
  window.addEventListener('pointerdown', onUse, true)
  window.addEventListener('keydown', onUse, true)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', check)
    window.removeEventListener('focus', check)
    window.removeEventListener('pointerdown', onUse, true)
    window.removeEventListener('keydown', onUse, true)
  }
}
