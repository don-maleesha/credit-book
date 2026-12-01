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

export async function saveCashPayment(payment: import('./cash').CashPayment): Promise<string> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('record_cash_payment', {
    request_key: payment.requestKey,
    shop_name: payment.shop,
    company_name: payment.company,
    bill_references: payment.billReferences,
    amount_minor: payment.amount,
    payment_date: payment.receivedOn,
  })
  if (error?.code === 'P0001') throw new Error('The selected balances changed. Close this form and reload the ledger.')
  if (error?.code === '22023' || error?.code === '42501') throw new Error('Payment was rejected. Check the selected bills, date and staff access.')
  if (error || typeof data !== 'string') throw new Error('Could not confirm the payment. Retry with the same details to avoid a duplicate.')
  return data
}
