import { client, friendly } from './client'

/** FR-25, FR-26: deposited, cleared or bounced (with a reason). */
export async function setChequeStatus(reference: string, to: 'deposited' | 'cleared' | 'bounced', reason?: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('set_cheque_status', { payment_reference: reference, to_state: to, reason: reason ?? null })
  if (error) throw friendly(error, 'Your account cannot change cheques.', 'Could not save the cheque status. Check your connection and try again.')
}

/** FR-37, owner only. */
export async function undoChequeStatus(reference: string, reason: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('undo_cheque_status', { payment_reference: reference, reason })
  if (error) throw friendly(error, 'Only the owner can undo a cheque status.', 'Could not undo the cheque status. Check your connection and try again.')
}
