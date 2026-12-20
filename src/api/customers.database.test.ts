import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '../domain/catalog'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

const owner = '40800000-0000-4000-8000-000000000001'
const clerk = '40800000-0000-4000-8000-000000000002'
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
const addShop = 'select public.add_customer($1, $2, $3, $4, $5, $6, $7, $8) as id'
const editShop = 'select public.update_customer($1, $2, $3, $4, $5, $6, $7, $8, $9)'
const addBill = 'select public.add_bill($1, $2, $3, $4, $5, $6) as reference'
let db: PGlite

async function as(user: string) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('set role authenticated')
}
async function catalog() {
  const { rows } = await db.query<{ catalog: Catalog }>('select public.credit_book_catalog() as catalog')
  return rows[0].catalog
}

/** Runs as the database owner: for functions the API may not call, used here as a reference. */
async function asOwnerOfDatabase<T>(run: () => Promise<T>) {
  const { rows } = await db.query<{ role: string }>('select current_user as role')
  await db.exec('reset role')
  try { return await run() } finally { await db.exec(`set role ${rows[0].role}`) }
}

describe('companies and customers (step 4)', () => {
  beforeAll(async () => {
    db = await PGlite.create()
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `)
    for (const path of Object.keys(migrations).sort()) await db.exec(migrations[path])
    await db.query('insert into auth.users values ($1), ($2)', [owner, clerk])
    await db.query("insert into public.staff values ($1, 'owner'), ($2, 'clerk')", [owner, clerk])
  })

  afterAll(async () => { await db?.close() })

  it('starts with no companies, checks prefixes and lists companies in their set order', async () => {
    await as(owner)
    expect((await catalog()).companies).toEqual([])

    await db.exec('reset role')
    await expect(db.exec("insert into public.companies (name, bill_prefix) values ('Lower', 'ab')")).rejects.toThrow(/company_bill_prefix/)
    await expect(db.exec("insert into public.companies (name, bill_prefix) values ('Long', 'ABCDE')")).rejects.toThrow(/company_bill_prefix/)
    await db.exec(`insert into public.companies (id, name, bill_prefix, sort_order) overriding system value values
      (1, 'Zeta Foods', 'ZF', 1), (2, 'Alpha Mills', 'AM', 2), (3, 'Beta Oils', 'BO', null)`)
    await as(clerk)
    expect((await catalog()).companies.map((company) => company.name)).toEqual(['Zeta Foods', 'Alpha Mills', 'Beta Oils'])
  })

  it('lets a clerk edit shop details but not credit terms, and blocks duplicates', async () => {
    await as(owner)
    const { rows } = await db.query<{ id: number }>(addShop, ['Hill Mart', 'Kandy', 'Nimal', '0771234567', 'Town', [1, 2], 100_000_00, 30])
    const id = rows[0].id
    await db.query(addShop, ['Lake Mart', 'Kandy', '', '', 'Town', [1], 0, 30])

    await as(clerk)
    await db.query(editShop, [id, 'Hill Mart', 'Kandy', 'Nimal Perera', '0777654321', 'Hill', [1, 2], 100_000_00, 30])
    await expect(db.query(editShop, [id, 'Hill Mart', 'Kandy', '', '', 'Hill', [1, 2], 200_000_00, 30])).rejects.toMatchObject({ code: '42501' })
    await expect(db.query(editShop, [id, 'Hill Mart', 'Kandy', '', '', 'Hill', [1, 2], 100_000_00, 45])).rejects.toMatchObject({ code: '42501' })
    await expect(db.query(editShop, [id, 'lake mart', 'KANDY', '', '', 'Hill', [1, 2], 100_000_00, 30])).rejects.toMatchObject({ code: '23505' })
    await expect(db.query(editShop, [id, 'Hill Mart', 'Kandy', '', '', 'Hill', [], 100_000_00, 30])).rejects.toMatchObject({ code: '22023' })

    await as(owner)
    await db.query(editShop, [id, 'Hill Mart', 'Kandy', 'Nimal Perera', '0777654321', 'Hill', [1, 2], 200_000_00, 45])
    const shop = (await catalog()).customers.find((customer) => customer.id === id)
    expect(shop).toMatchObject({ ownerName: 'Nimal Perera', route: 'Hill', creditLimit: 200_000_00, creditPeriod: 45, companyIds: [1, 2] })
  })

  it('keeps a company on a shop while it has open bills, then switches the link off', async () => {
    await as(owner)
    const { rows } = await db.query<{ id: number }>(addShop, ['River Stores', 'Matale', '', '', 'North', [1, 2], 0, 30])
    const id = rows[0].id
    const bill = await db.query<{ reference: string }>(addBill, [id, 2, 'AM-77', today, 5_000_00, 30])
    const reference = bill.rows[0].reference

    await expect(db.query(editShop, [id, 'River Stores', 'Matale', '', '', 'North', [1], 0, 30]))
      .rejects.toMatchObject({ code: '55000', message: expect.stringContaining('Alpha Mills') })

    await asOwnerOfDatabase(() => db.query('select public.record_cash_payment($1, $2, $3, $4, $5, $6)',
      ['40800000-0000-4000-8000-0000000000aa', 'River Stores', 'Alpha Mills', [reference], 5_000_00, today]))
    await db.query(editShop, [id, 'River Stores', 'Matale', '', '', 'North', [1], 0, 30])
    expect((await catalog()).customers.find((customer) => customer.id === id)?.companyIds).toEqual([1])
    await expect(db.query(addBill, [id, 2, 'AM-78', today, 1_000_00, 30])).rejects.toMatchObject({ code: '22023' })

    await db.exec('reset role')
    const links = await db.query('select company_id, active from public.customer_companies where customer_id = $1 order by company_id', [id])
    expect(links.rows).toEqual([{ company_id: 1, active: true }, { company_id: 2, active: false }])

    await as(owner)
    await db.query(editShop, [id, 'River Stores', 'Matale', '', '', 'North', [1, 2], 0, 30])
    expect((await catalog()).customers.find((customer) => customer.id === id)?.companyIds).toEqual([1, 2])
    await expect(db.query(addBill, [id, 2, 'AM-78', today, 1_000_00, 30])).resolves.toBeDefined()
  })

  it('lets only the owner blacklist a shop, with a reason, and remove it again', async () => {
    await as(owner)
    const { rows } = await db.query<{ id: number }>(addShop, ['Corner Shop', 'Peradeniya', '', '', 'West', [1, 3], 0, 30])
    const id = rows[0].id

    await as(clerk)
    await expect(db.query('select public.set_customer_blacklist($1, $2, $3)', [id, 'Cheques bounced twice', []])).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    await expect(db.query('select public.set_customer_blacklist($1, $2, $3)', [id, '  ', []])).rejects.toMatchObject({ code: '22023' })
    await expect(db.query('select public.set_customer_blacklist($1, $2, $3)', [id, 'Late', [2]])).rejects.toMatchObject({ code: '22023' })
    await db.query('select public.set_customer_blacklist($1, $2, $3)', [id, 'Cheques bounced twice', [3]])
    expect((await catalog()).customers.find((customer) => customer.id === id)?.blacklist)
      .toEqual({ reason: 'Cheques bounced twice', on: today, companyIds: [3] })

    // A reminder only: bills can still be added.
    await expect(db.query(addBill, [id, 3, 'BO-1', today, 1_000_00, 30])).resolves.toBeDefined()

    await as(clerk)
    await expect(db.query('select public.clear_customer_blacklist($1)', [id])).rejects.toMatchObject({ code: '42501' })
    await as(owner)
    await db.query('select public.clear_customer_blacklist($1)', [id])
    expect((await catalog()).customers.find((customer) => customer.id === id)?.blacklist).toBeNull()
  })
})
