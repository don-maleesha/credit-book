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
