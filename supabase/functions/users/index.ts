// Creates staff logins and resets passwords (FR-28, FR-29). It runs on Supabase, because both need the
// secret key, which must never reach a browser. Deploy: npx supabase functions deploy users
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { handleUsers, type Services } from './handler.ts'

// Supabase provides these by itself. Newer projects have named keys, older ones a single key.
function key(named: string, single: string) {
  const keys = JSON.parse(Deno.env.get(named) || '{}')
  return String(keys.default ?? Deno.env.get(single) ?? '')
}
const url = Deno.env.get('SUPABASE_URL')!
const publishable = key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
const secret = key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
const noSession = { persistSession: false, autoRefreshToken: false }

// Any site may call it, as with the database functions: what counts is the caller's sign-in, not the page.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: cors })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  const authorization = request.headers.get('Authorization')
  if (request.method !== 'POST') return reply(405, { problem: 'bad_request' })
  if (!authorization) return reply(403, { problem: 'not_allowed' })

  // The database checks the caller's sign-in token on every call made with it.
  const caller = createClient(url, publishable, { auth: noSession, global: { headers: { Authorization: authorization } } })
  const admin = createClient(url, secret, { auth: noSession }).auth.admin
  const services: Services = {
    asCaller: async (name, args) => await caller.rpc(name, args),
    createLogin: async (email, password) => {
      const { data, error } = await admin.createUser({ email, password, email_confirm: true })
      return { data: data.user, error }
    },
    deleteLogin: (id) => admin.deleteUser(id),
    setPassword: (id, password) => admin.updateUserById(id, { password }),
  }
  try {
    const result = await handleUsers(await request.json().catch(() => null), services)
    return reply(result.status, result.body)
  } catch (error) {
    // Shown in the function's log only. The request is never logged: it holds a password.
    console.error('users:', error instanceof Error ? error.message : 'unknown error')
    return reply(500, { problem: 'failed' })
  }
})
