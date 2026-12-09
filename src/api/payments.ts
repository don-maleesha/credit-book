import { client, friendly } from './client'

export type PaymentInput = {
  requestKey: string; customerId: number; companyId: number; billReferences: string[]; amount: number; receivedOn: string
  cheque?: { no: string; bankId: number; branch: string; date: string; redepositOf?: string }
}

/** FR-18 to FR-22, FR-34: cash or cheque. Anything not applied to the ticked bills is kept as shop credit. */
export async function recordPayment(payment: PaymentInput): Promise<string> {
  if (!client) throw new Error('Supabase is not configured.')
  const cheque = payment.cheque
  const { data, error } = await client.rpc('record_payment', {
    request_key: payment.requestKey, customer_id: payment.customerId, company_id: payment.companyId,
    bill_references: payment.billReferences, amount_minor: payment.amount, payment_date: payment.receivedOn,
    method: cheque ? 'cheque' : 'cash', cheque_no: cheque?.no ?? null, bank_id: cheque?.bankId ?? null,
    branch: cheque?.branch || null, cheque_date: cheque?.date ?? null, redeposit_of: cheque?.redepositOf ?? null,
  })
  if (error) throw friendly(error, 'Your account cannot record payments.', 'Could not confirm the payment. Retry with the same details to avoid a duplicate.')
  return data
}

/** FR-34. Returns the amount applied. */
export async function applyShopCredit(customerId: number, companyId: number): Promise<number> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('apply_shop_credit', { customer_id: customerId, company_id: companyId })
  if (error) throw friendly(error, 'Your account cannot apply shop credit.', 'Could not apply the credit. Check your connection and try again.')
  return data
}

/** FR-35, owner only. */
export async function reversePayment(reference: string, reason: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('reverse_payment', { payment_reference: reference, reason })
  if (error) throw friendly(error, 'Only the owner can reverse a payment.', 'Could not reverse the payment. Check your connection and try again.')
}
