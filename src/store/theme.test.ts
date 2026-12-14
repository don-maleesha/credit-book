/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

// System follows the device (no data-theme); Light and Dark are set on <html> and kept in the browser.
function page(saved: Record<string, string> = {}) {
  const dataset: Record<string, string> = {}
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved[key] ?? null, setItem: (key: string, value: string) => { saved[key] = value } })
  vi.stubGlobal('document', { documentElement: { dataset } })
  return { saved, dataset }
}
async function load() {
  vi.resetModules()
  return import('./theme')
}

describe('theme', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('follows the device until one is chosen, and goes back to it', async () => {
    const { saved, dataset } = page()
    const { currentTheme, setTheme, themeKey } = await load()
    expect([currentTheme(), dataset.theme]).toEqual(['system', undefined])
    setTheme('dark')
    expect([currentTheme(), dataset.theme, saved[themeKey]]).toEqual(['dark', 'dark', 'dark'])
    setTheme('light')
    expect([currentTheme(), dataset.theme]).toEqual(['light', 'light'])
    setTheme('system')
    expect([currentTheme(), 'theme' in dataset, saved[themeKey]]).toEqual(['system', false, 'system'])
  })

  it('remembers the choice; anything else saved means System', async () => {
    page({ 'credit-book.theme': 'dark' })
    expect((await load()).currentTheme()).toBe('dark')
    page({ 'credit-book.theme': 'purple' })
    expect((await load()).currentTheme()).toBe('system')
  })

  it('public/theme.js sets the saved choice before the page is drawn', async () => {
    const script = readFileSync(new URL('../../public/theme.js', import.meta.url), 'utf8')
    const { themeKey } = await load()
    for (const [saved, shown] of [['dark', 'dark'], ['light', 'light'], ['system', undefined], ['purple', undefined]]) {
      const { dataset } = page({ [themeKey]: saved! })
      new Function(script)()
      expect(dataset.theme).toBe(shown)
    }
  })
})
