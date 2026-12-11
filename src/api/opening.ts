import type { OpeningPlan, OpeningResult } from '../domain/opening'
import { en } from '../i18n/en'
import { client } from './client'

/** FR-47, owner only: saves the whole file in one transaction (import_opening_balances). */
export async function importOpening(fileName: string, plan: OpeningPlan): Promise<OpeningResult> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('import_opening_balances', {
    file_name: fileName, shops: plan.shops, bills: plan.bills, cheques: plan.cheques,
  })
  if (error) {
    if (error.code === '42501') throw new Error(en.opening.ownerOnly)
    // Row problems name the sheet and row, written for people.
    if (error.code === '22023') throw new Error(/[.!?]$/.test(error.message) ? error.message : error.message + '.')
    throw new Error(en.opening.failed)
  }
  return data as OpeningResult
}
