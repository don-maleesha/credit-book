import type { BillInput } from '../domain/catalog'
import { client, friendly } from './client'

export async function addBill(bill: BillInput): Promise<string> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('add_bill', {
    shop_id: bill.customerId, supplier_id: bill.companyId, printed_number: bill.billNo,
    issued_on: bill.billDate, amount_minor: bill.amount, credit_period: bill.creditPeriod,
  })
  if (error) throw new Error(error.code === '23505' && error.message.startsWith('Printed bill number')
    ? error.message : 'Could not add the bill. Check the bill details and your staff access.')
  return data
}

/** Owner only: undoes a cancel, with a reason. The cancel stays in the bill's history (migration 202612160001). */
export async function restoreBill(reference: string, reason: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('restore_bill', { bill_reference: reference, reason })
  if (error) throw friendly(error, 'Only the owner can restore a bill.', 'Could not restore the bill. Check your connection and try again.')
}

/** FR-17, owner only. */
export async function correctBill(reference: string, bill: { billNo: string; billDate: string; amount: number; creditPeriod: number }, reason: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('correct_bill', {
    bill_reference: reference, bill_no: bill.billNo, bill_date: bill.billDate, amount_minor: bill.amount, credit_period: bill.creditPeriod, reason,
  })
  if (error) throw friendly(error, 'Only the owner can correct a bill.', 'Could not save the correction. Check your connection and try again.')
}

/** FR-17, owner only: once the bill's payments are reversed and its credit notes cancelled. */
export async function cancelBill(reference: string, reason: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('cancel_bill', { bill_reference: reference, reason })
  if (error) throw friendly(error, 'Only the owner can cancel a bill.', 'Could not cancel the bill. Check your connection and try again.')
}

/** FR-33: owner or clerk, up to the bill's balance. Returns the CN- reference. */
export async function addCreditNote(reference: string, amount: number, reason: string, issuedOn: string): Promise<string> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('add_credit_note', { bill_reference: reference, amount_minor: amount, reason, issued_on: issuedOn })
  if (error) throw friendly(error, 'Your account cannot add credit notes.', 'Could not save the credit note. Check your connection and try again.')
  return data
}

/** BR-6, owner only. */
export async function cancelCreditNote(reference: string, reason: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('cancel_credit_note', { credit_note: reference, reason })
  if (error) throw friendly(error, 'Only the owner can cancel a credit note.', 'Could not cancel the credit note. Check your connection and try again.')
}
