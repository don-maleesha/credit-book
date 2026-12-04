import { afterEach, describe, expect, it, vi } from 'vitest'

const { createClient, signInWithOAuth } = vi.hoisted(() => ({
  createClient: vi.fn(),
  signInWithOAuth: vi.fn(),
}))
vi.mock('@supabase/supabase-js', () => ({ createClient }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
  vi.clearAllMocks()
})

describe('staff Google sign-in', () => {
  it('uses PKCE and returns to the local app after Google authentication', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'demo-publishable-key')
    createClient.mockReturnValue({ auth: { signInWithOAuth } })

    const { signInWithGoogle } = await import('./supabase')
    await signInWithGoogle('http://127.0.0.1:5174')
    expect(createClient).toHaveBeenCalledWith('https://demo.supabase.co', 'demo-publishable-key', { auth: { flowType: 'pkce' } })
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: 'http://127.0.0.1:5174/',
        queryParams: { prompt: 'select_account' },
      },
    })
  })

  it('leaves demo mode independent of Supabase Auth', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')
    const { client, incompleteConfig } = await import('./supabase')

    expect(client).toBeNull()
    expect(incompleteConfig).toBe(false)
    expect(createClient).not.toHaveBeenCalled()
  })
})
