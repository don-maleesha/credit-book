/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// public/_headers: Cloudflare Pages sends these with every page. A change that loosens them should be
// on purpose, so the important parts are pinned here.
describe('security headers (public/_headers)', () => {
  const file = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
  const header = (name: string) => file.match(new RegExp(`^\\s+${name}:\\s*(.+)$`, 'm'))?.[1] ?? ''
  const policy = Object.fromEntries(header('Content-Security-Policy').split(';').map((part) => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]))

  it('applies to every page', () => {
    expect(file).toMatch(/^\/\*$/m)
  })

  it('lets no other site show Credit Book inside its page', () => {
    expect(policy['frame-ancestors']).toEqual(["'none'"])
    expect(header('X-Frame-Options')).toBe('DENY')
  })

  it('runs only the app\'s own scripts, and talks only to Supabase', () => {
    expect(policy['script-src']).toEqual(["'self'"])
    expect(policy['default-src']).toEqual(["'self'"])
    expect(policy['connect-src']).toEqual(["'self'", 'https://*.supabase.co'])
    expect(policy['object-src']).toEqual(["'none'"])
    expect(header('Content-Security-Policy')).not.toMatch(/unsafe-(inline|eval)/)
  })

  it('keeps the other protections', () => {
    expect(header('X-Content-Type-Options')).toBe('nosniff')
    expect(header('Strict-Transport-Security')).toMatch(/max-age=\d{7,}/)
  })
})
