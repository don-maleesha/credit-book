import { createClient } from '@supabase/supabase-js'
import type { Allocation, Bill } from './ledger'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const client = url && key ? createClient(url, key) : null
export const incompleteConfig = Boolean(url) !== Boolean(key)

/** One payment as the dashboard sends it (migration 202612090001). */
export type ServerPayment = {
  reference: string
  customerId: number | null
  company: string | null
  method: 'cash' | 'cheque'
  amount: number
  receivedOn: string | null
  state: Allocation['state']
  reversed: { on: string; reason: string } | null
  cheque: {
    no: string; bank: string; branch: string | null; date: string
    depositedOn: string | null; clearedOn: string | null; bouncedOn: string | null; bounceReason: string | null; redepositOf: string | null
  } | null
  allocations: { bill: string; amount: number }[]
}

/** Bill fields as the audit log records them (migration 202612100001). */
type BillFieldsServer = { billNo: string | null; billDate: string | null; amount: number; creditPeriod: number | null }
export type ServerCreditNote = { reference: string; bill: string; amount: number; reason: string; issuedOn: string; cancelled: { on: string; reason: string } | null }
export type ServerCorrection = { bill: string; on: string; reason: string | null; before: BillFieldsServer; after: BillFieldsServer }

export type Snapshot = {
  bills: (Bill & { cancelled?: { on: string; reason: string } | null })[]
  allocations: Allocation[]
  payments?: ServerPayment[]
  creditNotes?: ServerCreditNote[]
  corrections?: ServerCorrection[]
}

export async function loadDashboard(): Promise<Snapshot> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('credit_book_dashboard')
  if (error) throw error
  return data
}

export async function loadCatalog(): Promise<import('./catalog').Catalog> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('credit_book_catalog')
  if (error) throw error
  return data
}

export async function addCustomer(customer: import('./catalog').CustomerInput): Promise<number> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('add_customer', {
    shop_name: customer.shop, town: customer.town, owner_name: customer.ownerName,
    phone: customer.phone, route: customer.route, company_ids: customer.companyIds,
    credit_limit: customer.creditLimit, credit_period: customer.creditPeriod,
  })
  if (error) throw new Error(error.code === '23505' ? 'A shop with this name and town already exists.' : 'Could not add the shop. Check the shop details and your staff access.')
  return data
}

export async function updateCustomer(id: number, customer: import('./catalog').CustomerInput) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('update_customer', {
    customer_id: id, shop_name: customer.shop, town: customer.town, owner_name: customer.ownerName,
    phone: customer.phone, route: customer.route, company_ids: customer.companyIds,
    credit_limit: customer.creditLimit, credit_period: customer.creditPeriod,
  })
  if (!error) return
  if (error.code === '23505') throw new Error('A shop with this name and town already exists.')
  if (error.code === '55000') throw new Error(error.message + '. Collect or cancel those bills first.')
  if (error.code === '42501') throw new Error('Only the owner can change the credit limit or credit period.')
  throw new Error('Could not save the shop. Check the shop details and your staff access.')
}

/** FR-32, owner only. Pass null to remove the blacklist. An empty companyIds list means all companies. */
export async function setBlacklist(id: number, blacklist: { reason: string; companyIds: number[] } | null) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = blacklist
    ? await client.rpc('set_customer_blacklist', { customer_id: id, reason: blacklist.reason, company_ids: blacklist.companyIds })
    : await client.rpc('clear_customer_blacklist', { customer_id: id })
  if (!error) return
  if (error.code === '42501') throw new Error('Only the owner can blacklist a shop or remove a blacklist.')
  throw new Error('Could not save the blacklist. Check the reason and companies.')
}

export async function addBill(bill: import('./catalog').BillInput): Promise<string> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('add_bill', {
    shop_id: bill.customerId, supplier_id: bill.companyId, printed_number: bill.billNo,
    issued_on: bill.billDate, amount_minor: bill.amount, credit_period: bill.creditPeriod,
  })
  if (error) throw new Error(error.code === '23505' && error.message.startsWith('Printed bill number')
    ? error.message : 'Could not add the bill. Check the bill details and your staff access.')
  return data
}

/** Settings > Companies (FR-31), owner only. */
export type CompanySetting = { id: number; name: string; billPrefix: string; sortOrder: number | null; active: boolean; shops: number; openBills: number }

function companyError(error: { code?: string; message: string }): Error {
  if (error.code === '42501') return new Error('Only the owner can manage companies.')
  if (error.code === '23505' || error.code === '55000') return new Error(error.message + '.')
  if (error.code === '22023') return new Error('Enter the company name and a bill prefix of 2 to 4 letters.')
  return new Error('Could not save the company. Check your connection and try again.')
}

export async function loadCompanies(): Promise<CompanySetting[]> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('credit_book_companies')
  if (error) throw companyError(error)
  return data
}

export async function addCompany(name: string, billPrefix: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('add_company', { name, bill_prefix: billPrefix })
  if (error) throw companyError(error)
}

export async function updateCompany(id: number, name: string, billPrefix: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('update_company', { company_id: id, name, bill_prefix: billPrefix })
  if (error) throw companyError(error)
}

export async function setCompanyOrder(ids: number[]) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('set_company_order', { company_ids: ids })
  if (error) throw companyError(error)
}

export async function setCompanyActive(id: number, active: boolean) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('set_company_active', { company_id: id, active })
  if (error) throw companyError(error)
}

/** Turns a database error into a message for the form. Messages for 22023, 23505 and 55000 are written for people. */
function friendly(error: { code?: string; message: string }, ownerOnly: string, fallback: string): Error {
  if (error.code === '42501') return new Error(ownerOnly)
  if (error.code === 'P0001') return new Error('The bills changed since this form opened. Close it and try again.')
  if (error.code === '22023' || error.code === '23505' || error.code === '55000') return new Error(error.message + '.')
  return new Error(fallback)
}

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

/** Settings > Banks, owner only. */
export type BankSetting = { id: number; name: string; active: boolean; cheques: number }
const bankOwnerOnly = 'Only the owner can manage banks.'
const bankFailed = 'Could not save the bank. Check your connection and try again.'

export async function loadBanks(): Promise<BankSetting[]> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('credit_book_banks')
  if (error) throw friendly(error, bankOwnerOnly, 'Could not load the banks.')
  return data
}

export async function addBank(name: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('add_bank', { name })
  if (error) throw friendly(error, bankOwnerOnly, bankFailed)
}

export async function updateBank(id: number, name: string) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('update_bank', { bank_id: id, name })
  if (error) throw friendly(error, bankOwnerOnly, bankFailed)
}

export async function setBankActive(id: number, active: boolean) {
  if (!client) throw new Error('Supabase is not configured.')
  const { error } = await client.rpc('set_bank_active', { bank_id: id, active })
  if (error) throw friendly(error, bankOwnerOnly, bankFailed)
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
