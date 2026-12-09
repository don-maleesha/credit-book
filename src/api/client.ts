import { createClient } from '@supabase/supabase-js'

// The app talks to Supabase only through database functions (supabase/migrations), called with client.rpc().
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const client = url && key ? createClient(url, key) : null
export const incompleteConfig = Boolean(url) !== Boolean(key)

/** Turns a database error into a message for the form. Messages for 22023, 23505 and 55000 are written for people. */
export function friendly(error: { code?: string; message: string }, ownerOnly: string, fallback: string): Error {
  if (error.code === '42501') return new Error(ownerOnly)
  if (error.code === 'P0001') return new Error('The bills changed since this form opened. Close it and try again.')
  if (error.code === '22023' || error.code === '23505' || error.code === '55000') return new Error(error.message + '.')
  return new Error(fallback)
}
