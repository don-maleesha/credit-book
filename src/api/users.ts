import { FunctionsHttpError } from '@supabase/supabase-js'
import { en } from '../i18n/en'
import { client, friendly } from './client'
import type { Problem } from '../../supabase/functions/users/handler'

/** Settings > Users (FR-28, FR-29), owner only. signIn is the username, or the email of an account without one. */
export type UserSetting = { id: string; name: string; signIn: string; role: 'owner' | 'clerk'; active: boolean; isYou: boolean }
const t = en.users
const own = en.changePassword

async function change(name: string, args: Record<string, unknown>) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc(name, args)
  if (error) throw friendly(error, t.ownerOnly, t.failed)
}

/** Passwords need the secret key, so these go to the Edge Function instead of the database. */
async function ask(body: Record<string, unknown>) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.functions.invoke('users', { body })
  if (!error) return
  const answer = error instanceof FunctionsHttpError ? await (error.context as Response).json().catch(() => null) as { problem?: Problem } | null : null
  throw new Error(answer?.problem ? t.problems[answer.problem] : t.serviceDown)
}

export async function loadUsers(): Promise<UserSetting[]> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('credit_book_users')
  if (error) throw friendly(error, t.ownerOnly, t.loadFailed)
  return data
}

export const addUser = (user: { username: string; name: string; role: string; password: string }) => ask({ action: 'create', ...user })
export const resetPassword = (id: string, password: string) => ask({ action: 'reset_password', userId: id, password })
export const updateUser = (id: string, name: string, role: string) => change('update_user', { user_id: id, name, role })
export const setUserActive = (id: string, active: boolean) => change('set_user_active', { user_id: id, active })

/** Your own password. Supabase Auth checks the current one itself ("require_current_password"), and signs you out elsewhere. */
export async function changePassword(current: string, next: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.auth.updateUser({ password: next, current_password: current })
  if (error) {
    throw new Error(error.code === 'current_password_invalid' ? own.wrong : error.code === 'weak_password' ? own.weak
      : error.code === 'same_password' ? own.same : error.status === 429 ? own.tooMany : own.failed)
  }
  const { error: notRecorded } = await client.rpc('record_password_change', { user_id: data.user.id })
  if (notRecorded) throw new Error(own.notRecorded)
}
