import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '../domain/catalog'
import type { Snapshot } from './'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

const owner = '40810000-0000-4000-8000-000000000001'
const clerk = '40810000-0000-4000-8000-000000000002'
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
type Row = { id: number; name: string; billPrefix: string; sortOrder: number | null; active: boolean; shops: number; openBills: number }
let db: PGlite

async function as(user: string) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('set role authenticated')
}
async function companies() {
  const { rows } = await db.query<{ list: Row[] }>('select public.credit_book_companies() as list')
  return rows[0].list
}
async function add(name: string, prefix: string) {
  const { rows } = await db.query<{ id: number }>('select public.add_company($1, $2) as id', [name, prefix])
  return rows[0].id
}

/** Runs as the database owner: for functions the API may not call, used here as a reference. */
async function asOwnerOfDatabase<T>(run: () => Promise<T>) {
  const { rows } = await db.query<{ role: string }>('select current_user as role')
  await db.exec('reset role')
  try { return await run() } finally { await db.exec(`set role ${rows[0].role}`) }
}

describe('Settings > Companies (FR-31)', () => {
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

  it('lets only the owner add companies, with unique names and 2 to 4 letter prefixes', async () => {
    await as(clerk)
    await expect(db.query('select public.add_company($1, $2)', ['Raigam', 'RG'])).rejects.toMatchObject({ code: '42501' })
    await expect(db.query('select public.credit_book_companies()')).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    await add('Raigam', 'rg')
    await add('Wijaya', 'WP')
    await expect(add('raigam ', 'RX')).rejects.toMatchObject({ code: '23505', message: expect.stringContaining('raigam') })
    await expect(add('Prima', 'RG')).rejects.toMatchObject({ code: '23505', message: expect.stringContaining('RG') })
    await expect(add('Prima', 'P')).rejects.toMatchObject({ code: '22023' })
    await expect(add('Prima', 'PRIMA')).rejects.toMatchObject({ code: '22023' })
    await expect(add(' ', 'PR')).rejects.toMatchObject({ code: '22023' })
    await add('Prima', 'PR')
    expect((await companies()).map((row) => [row.name, row.billPrefix, row.sortOrder])).toEqual([
      ['Raigam', 'RG', 1], ['Wijaya', 'WP', 2], ['Prima', 'PR', 3],
    ])
  })

  it('reorders companies and renames them, bills included', async () => {
    await as(owner)
    const [raigam, wijaya, prima] = (await companies()).map((row) => row.id)
    await expect(db.query('select public.set_company_order($1)', [[prima, raigam]])).rejects.toMatchObject({ code: '22023' })
    await db.query('select public.set_company_order($1)', [[prima, raigam, wijaya]])
    const { rows } = await db.query<{ catalog: Catalog }>('select public.credit_book_catalog() as catalog')
    expect(rows[0].catalog.companies.map((company) => company.name)).toEqual(['Prima', 'Raigam', 'Wijaya'])

    const shop = await db.query<{ id: number }>('select public.add_customer($1, $2, $3, $4, $5, $6, $7, $8) as id',
      ['Hill Mart', 'Kandy', '', '', 'Town', [wijaya], 0, 30])
    await db.query('select public.add_bill($1, $2, $3, $4, $5, $6)', [shop.rows[0].id, wijaya, 'WP-1', today, 1_000_00, 30])

    await expect(db.query('select public.update_company($1, $2, $3)', [wijaya, 'Prima', 'WP'])).rejects.toMatchObject({ code: '23505' })
    await expect(db.query('select public.update_company($1, $2, $3)', [wijaya, 'Wijaya Products', 'PR'])).rejects.toMatchObject({ code: '23505' })
    await db.query('select public.update_company($1, $2, $3)', [wijaya, 'Wijaya Products', 'wpl'])
    const snapshot = await asOwnerOfDatabase(() => db.query<{ snapshot: Snapshot }>('select public.credit_book_dashboard() as snapshot'))
    expect(snapshot.rows[0].snapshot.bills.map((bill) => bill.company)).toEqual(['Wijaya Products'])
    expect((await companies()).find((row) => row.id === wijaya)).toMatchObject({ name: 'Wijaya Products', billPrefix: 'WPL', shops: 1, openBills: 1 })

    await as(clerk)
    await expect(db.query('select public.update_company($1, $2, $3)', [wijaya, 'W', 'WP'])).rejects.toMatchObject({ code: '42501' })
    await expect(db.query('select public.set_company_order($1)', [[raigam, wijaya, prima]])).rejects.toMatchObject({ code: '42501' })
  })

  it('deactivates a company only when it has no open bills, and reactivates it', async () => {
    await as(owner)
    const list = await companies()
    const wijaya = list.find((row) => row.name === 'Wijaya Products')!.id
    const prima = list.find((row) => row.name === 'Prima')!.id

    await expect(db.query('select public.set_company_active($1, false)', [wijaya]))
      .rejects.toMatchObject({ code: '55000', message: expect.stringContaining('1 open bills') })

    await db.query('select public.set_company_active($1, false)', [prima])
    const { rows } = await db.query<{ catalog: Catalog }>('select public.credit_book_catalog() as catalog')
    expect(rows[0].catalog.companies.map((company) => company.name)).toEqual(['Raigam', 'Wijaya Products'])
    expect((await companies()).map((row) => [row.name, row.active])).toEqual([
      ['Raigam', true], ['Wijaya Products', true], ['Prima', false],
    ])

    await as(clerk)
    await expect(db.query('select public.set_company_active($1, true)', [prima])).rejects.toMatchObject({ code: '42501' })
    await as(owner)
    await db.query('select public.set_company_active($1, true)', [prima])
    expect((await companies()).every((row) => row.active)).toBe(true)
  })
})
