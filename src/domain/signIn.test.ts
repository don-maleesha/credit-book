/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loginEmail, signInName, usernameDomain } from './signIn'

describe('username or email sign-in (FR-27)', () => {
  it('turns a username into its hidden email, whatever the capitals and spaces', () => {
    expect(loginEmail('nimal')).toBe('nimal@users.creditbook.invalid')
    expect(loginEmail('  Nimal.P ')).toBe('nimal.p@users.creditbook.invalid')
  })

  it('uses a real email as it is', () => {
    expect(loginEmail(' owner@example.com ')).toBe('owner@example.com')
  })

  it('never shows the hidden part', () => {
    expect(signInName(loginEmail('nimal'))).toBe('nimal')
    expect(signInName('owner@example.com')).toBe('owner@example.com')
  })

  it('uses the same domain as the database', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/202612170001_users.sql', import.meta.url), 'utf8')
    expect(sql).toContain(`clean_username || '${usernameDomain}'`)
  })
})
