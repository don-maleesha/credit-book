import type { CustomerInput } from '../domain/catalog'
import { client } from './client'

export async function addCustomer(customer: CustomerInput): Promise<number> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('add_customer', {
    shop_name: customer.shop, town: customer.town, owner_name: customer.ownerName,
    phone: customer.phone, route: customer.route, company_ids: customer.companyIds,
    credit_limit: customer.creditLimit, credit_period: customer.creditPeriod,
  })
  if (error) throw new Error(error.code === '23505' ? 'A shop with this name and town already exists.' : 'Could not add the shop. Check the shop details and your staff access.')
  return data
}

export async function updateCustomer(id: number, customer: CustomerInput) {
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
