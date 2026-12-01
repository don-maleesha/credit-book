import { createClient } from '@supabase/supabase-js'
import type { Allocation, Bill } from './ledger'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const client = url && key ? createClient(url, key) : null
export const incompleteConfig = Boolean(url) !== Boolean(key)

export type Snapshot = { bills: Bill[]; allocations: Allocation[] }

export async function loadDashboard(): Promise<Snapshot> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('credit_book_dashboard')
  if (error) throw error
  return data
}
