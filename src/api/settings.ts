import { client, friendly } from './client'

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
