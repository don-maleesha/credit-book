// What the "users" Edge Function does, without anything from Supabase or Deno, so that Vitest can test
// it (src/api/usersFunction.test.ts). index.ts connects it to the real services.

export type Result<T> = { data: T | null; error: { code?: string; message: string } | null }

export type Services = {
  /** Calls a database function as the person who asked, so the database checks their role and logs their name. */
  asCaller(name: string, args?: Record<string, unknown>): Promise<Result<unknown>>
  /** Supabase Auth with the secret key: only for what the database functions cannot do. */
  createLogin(email: string, password: string): Promise<Result<{ id: string }>>
  deleteLogin(id: string): Promise<Result<unknown>>
  setPassword(id: string, password: string): Promise<Result<unknown>>
}

/** The app turns these into words (src/api/users.ts). */
export type Problem = 'not_allowed' | 'bad_request' | 'weak_password' | 'invalid_user' | 'username_taken' | 'not_found' | 'not_recorded' | 'failed'
export type Reply = { status: number; body: { ok: true } | { problem: Problem } }

const usernameDomain = '@users.creditbook.invalid'
const status: Record<Problem, number> = {
  not_allowed: 403, bad_request: 400, weak_password: 422, invalid_user: 422, username_taken: 409, not_found: 404, not_recorded: 500, failed: 500,
}
const ok: Reply = { status: 200, body: { ok: true } }
const refuse = (problem: Problem): Reply => ({ status: status[problem], body: { problem } })

/** The same rule as src/domain/password.ts. */
export function goodPassword(password: string) {
  return password.length >= 10 && new TextEncoder().encode(password).length <= 72 && /\p{L}/u.test(password) && /\d/.test(password)
}

export async function handleUsers(body: unknown, services: Services): Promise<Reply> {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const text = (key: string) => (typeof input[key] === 'string' ? input[key] as string : '')

  // First of all: only an active owner gets a list back. Anyone else stops here, before the secret key is used.
  const list = await services.asCaller('credit_book_users')
  if (list.error) return refuse(list.error.code === '42501' || list.error.code?.startsWith('PGRST3') ? 'not_allowed' : 'failed')
  const users = list.data as { id: string; isYou: boolean }[]

  if (input.action !== 'create' && input.action !== 'reset_password') return refuse('bad_request')
  const password = text('password')
  if (!goodPassword(password)) return refuse('weak_password')

  if (input.action === 'reset_password') {
    const user = users.find((item) => item.id === input.userId)
    if (!user) return refuse('not_found')
    // Your own password needs your current one, so it is changed elsewhere.
    if (user.isYou) return refuse('bad_request')
    const changed = await services.setPassword(user.id, password)
    if (changed.error) return refuse(changed.error.code === 'weak_password' ? 'weak_password' : 'failed')
    const recorded = await services.asCaller('record_password_change', { user_id: user.id })
    return recorded.error ? refuse('not_recorded') : ok
  }

  // Two steps in two systems: the login (Supabase Auth), then the person (our table). If the second is
  // refused, the first is undone, so no login is left without a person.
  const username = text('username').trim().toLowerCase()
  const login = await services.createLogin(username + usernameDomain, password)
  if (login.error || !login.data) {
    const code = login.error?.code
    return refuse(code === 'email_exists' || code === 'user_already_exists' ? 'username_taken'
      : code === 'weak_password' ? 'weak_password' : code === 'validation_failed' ? 'invalid_user' : 'failed')
  }
  const added = await services.asCaller('add_user', { user_id: login.data.id, username, name: text('name'), role: text('role') })
  if (!added.error) return ok
  await services.deleteLogin(login.data.id)
  return refuse(added.error.code === '23505' ? 'username_taken' : added.error.code === '22023' ? 'invalid_user'
    : added.error.code === '42501' ? 'not_allowed' : 'failed')
}
