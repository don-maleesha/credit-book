import { beforeEach, describe, expect, it } from 'vitest'
import { goodPassword as serverRule, handleUsers, type Services } from '../../supabase/functions/users/handler'
import { goodPassword } from '../domain/password'

const password = 'mango-tree-42'
let calls: string[]
let answers: Record<string, { data?: unknown; error?: { code?: string; message: string } }>

/** Stands in for the database and Supabase Auth, and writes down what was asked of them. */
const services: Services = {
  asCaller: async (name, args) => answer(name, args),
  createLogin: async (email, given) => answer('createLogin', { email, given }) as ReturnType<Services['createLogin']>,
  deleteLogin: async (id) => answer('deleteLogin', { id }),
  setPassword: async (id, given) => answer('setPassword', { id, given }),
}
async function answer(name: string, args?: unknown) {
  calls.push(args ? `${name} ${JSON.stringify(args)}` : name)
  return { data: null, error: null, ...answers[name] }
}
const names = () => calls.map((call) => call.split(' ')[0])
const create = (fields = {}) => handleUsers({ action: 'create', username: ' Nimal ', name: 'Nimal Perera', role: 'clerk', password, ...fields }, services)
const reset = (fields = {}) => handleUsers({ action: 'reset_password', userId: 'clerk-id', password, ...fields }, services)

describe('users Edge Function (FR-28, FR-29)', () => {
  beforeEach(() => {
    calls = []
    answers = {
      credit_book_users: { data: [{ id: 'owner-id', isYou: true }, { id: 'clerk-id', isYou: false }] },
      createLogin: { data: { id: 'new-id' } },
    }
  })

  it('creates the login, then the person, as the owner who asked', async () => {
    expect(await create()).toEqual({ status: 200, body: { ok: true } })
    expect(calls).toEqual(['credit_book_users',
      `createLogin {"email":"nimal@users.creditbook.invalid","given":"${password}"}`,
      'add_user {"user_id":"new-id","username":"nimal","name":"Nimal Perera","role":"clerk"}'])
  })

  it('stops anyone but an active owner before the secret key is used', async () => {
    for (const code of ['42501', 'PGRST301', 'PGRST303']) {
      answers.credit_book_users = { error: { code, message: 'no' } }
      calls = []
      expect(await create()).toEqual({ status: 403, body: { problem: 'not_allowed' } })
      expect(await reset()).toEqual({ status: 403, body: { problem: 'not_allowed' } })
      expect(new Set(names())).toEqual(new Set(['credit_book_users']))
    }
  })

  it('removes the login again when the person is refused', async () => {
    for (const [code, problem] of [['23505', 'username_taken'], ['22023', 'invalid_user'], ['42501', 'not_allowed'], ['57014', 'failed']]) {
      answers.add_user = { error: { code, message: 'no' } }
      calls = []
      expect((await create()).body).toEqual({ problem })
      expect(calls.at(-1)).toBe('deleteLogin {"id":"new-id"}')
    }
  })

  it('says why a login could not be made', async () => {
    for (const [code, problem] of [['email_exists', 'username_taken'], ['validation_failed', 'invalid_user'], ['weak_password', 'weak_password'], ['other', 'failed']]) {
      answers.createLogin = { error: { code, message: 'no' } }
      calls = []
      expect((await create()).body).toEqual({ problem })
      expect(names()).toEqual(['credit_book_users', 'createLogin'])
    }
  })

  it('resets a password and records it', async () => {
    expect((await reset()).status).toBe(200)
    expect(calls.slice(1)).toEqual([`setPassword {"id":"clerk-id","given":"${password}"}`, 'record_password_change {"user_id":"clerk-id"}'])
    answers.record_password_change = { error: { message: 'no' } }
    expect((await reset()).body).toEqual({ problem: 'not_recorded' })
  })

  it('does not reset your own password, a stranger\'s, or to a weak one', async () => {
    expect((await reset({ userId: 'owner-id' })).body).toEqual({ problem: 'bad_request' })
    expect((await reset({ userId: 'someone' })).body).toEqual({ problem: 'not_found' })
    expect((await reset({ password: 'short1' })).body).toEqual({ problem: 'weak_password' })
    expect((await create({ password: 12345678901 })).body).toEqual({ problem: 'weak_password' })
    expect((await handleUsers(null, services)).body).toEqual({ problem: 'bad_request' })
    expect(names()).not.toContain('setPassword')
    expect(names()).not.toContain('createLogin')
  })

  it('has the same password rule as the form', () => {
    for (const [text, good] of [['mango-tree-42', true], ['abcdefghi1', true], ['abcdefgh1', false], ['1234567890', false], ['abcdefghij', false],
      ['අම්මාගේ ගෙදර 1', true], ['a1'.repeat(36), true], ['a1'.repeat(37), false]] as const) {
      expect([text, goodPassword(text), serverRule(text)]).toEqual([text, good, good])
    }
  })
})
