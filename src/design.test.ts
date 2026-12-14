/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { statusTone } from './components/ui'
import { formatDate, formatMoney, formatShortDate } from './domain/format'
import { companyStorageKey, readStoredCompany, writeStoredCompany } from './shell/company'

describe('display formats (UX-11)', () => {
  it('shows amounts as Rs with grouping and two decimals', () => {
    expect(formatMoney(1_250_000)).toBe('Rs 12,500.00')
    expect(formatMoney(5)).toBe('Rs 0.05')
    expect(formatMoney(0)).toBe('Rs 0.00')
    expect(formatMoney(-150_050)).toBe('-Rs 1,500.50')
    expect(formatMoney(12_345_678_901)).toBe('Rs 123,456,789.01')
  })

  it('shows dates as DD/MM/YYYY', () => {
    expect(formatDate('2026-12-01')).toBe('01/12/2026')
    expect(formatDate('2026-12-01T10:00:00+05:30')).toBe('01/12/2026')
    expect(formatDate('')).toBe('')
    expect(formatDate(null)).toBe('')
    expect(formatShortDate('2026-11-26')).toBe('26/11')
  })
})

describe('status pills (UX-5, design spec 3.3)', () => {
  it('maps every status to the agreed colour', () => {
    expect(statusTone('Paid')).toBe('ok')
    expect(statusTone('Cleared')).toBe('ok')
    expect(statusTone('Partly paid')).toBe('info')
    expect(statusTone('Pending')).toBe('neutral')
    expect(statusTone('In hand')).toBe('neutral')
    expect(statusTone('Deposited')).toBe('warn')
    expect(statusTone('Overdue')).toBe('bad')
    expect(statusTone('Bounced')).toBe('bad')
    expect(statusTone('Cancelled')).toBe('neutral')
  })
})

describe('company switcher session storage (FR-2)', () => {
  function memoryStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial))
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value) },
      removeItem: (key: string) => { data.delete(key) },
      data,
    }
  }

  it('restores a saved company only while it is still active', () => {
    expect(readStoredCompany(memoryStorage({ [companyStorageKey]: 'Prima' }), ['Raigam', 'Prima'])).toBe('Prima')
    expect(readStoredCompany(memoryStorage({ [companyStorageKey]: 'Prima' }), ['Raigam'])).toBe('')
    expect(readStoredCompany(memoryStorage(), ['Raigam'])).toBe('')
    expect(readStoredCompany(null, ['Raigam'])).toBe('')
  })

  it('saves a company and clears the key for All companies', () => {
    const storage = memoryStorage()
    writeStoredCompany(storage, 'Raigam')
    expect(storage.data.get(companyStorageKey)).toBe('Raigam')
    writeStoredCompany(storage, '')
    expect(storage.data.has(companyStorageKey)).toBe(false)
  })

  it('keeps working when storage is blocked', () => {
    const blocked = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
      removeItem: () => { throw new Error('blocked') },
    }
    expect(readStoredCompany(blocked, ['Raigam'])).toBe('')
    expect(() => writeStoredCompany(blocked, 'Raigam')).not.toThrow()
  })
})

describe('colour tokens meet WCAG AA contrast (UX-1)', () => {
  const css = readFileSync(new URL('./styles/tokens.css', import.meta.url), 'utf8')

  function tokens(block: string) {
    return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(([, name, value]) => [name, value]))
  }
  const light = tokens(css.slice(0, css.indexOf('@media')))
  const dark = { ...light, ...tokens(css.slice(css.indexOf(':root[data-theme="dark"]'))) }

  function luminance(hex: string) {
    const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
      .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }
  function contrast(first: string, second: string) {
    const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a)
    return (high + 0.05) / (low + 0.05)
  }

  // [text, background] pairs used for normal-size text.
  const pairs: [string, string][] = [
    ['fg', 'bg'], ['fg', 'surface'], ['fg', 'surface-2'],
    ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface-2'],
    ['accent', 'surface'], ['accent', 'bg'], ['accent-strong', 'surface'], ['accent-fg', 'accent'], ['accent-fg', 'accent-strong'], ['accent', 'accent-soft'],
    ['ok', 'ok-soft'], ['info', 'info-soft'], ['warn', 'warn-soft'], ['bad', 'bad-soft'], ['neutral', 'neutral-soft'],
    ['warn', 'surface'], ['bad', 'surface'], ['ok', 'surface'],
    ['surface', 'bad'], ['bg', 'fg'],
  ]

  for (const [theme, palette] of [['light', light], ['dark', dark]] as const) {
    it(`${theme} theme`, () => {
      const failures = pairs
        .map(([text, background]) => ({ pair: `${text} on ${background}`, ratio: contrast(palette[text], palette[background]) }))
        .filter(({ ratio }) => ratio < 4.5)
        .map(({ pair, ratio }) => `${pair}: ${ratio.toFixed(2)}`)
      expect(failures).toEqual([])
    })
  }
})
