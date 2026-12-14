import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

const owner = '41700000-0000-4000-8000-000000000001'
const clerk = '41700000-0000-4000-8000-000000000002'
const second = '41700000-0000-4000-8000-000000000003'
const stranger = '41700000-0000-4000-8000-000000000004'
let db: PGlite

async function as(user: string) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('set role authenticated')
}
async function value<T>(sql: string, params: unknown[] = []) {
  const { rows } = await db.query<{ v: T }>(sql, params)
  return rows[0].v
}
/** Reads tables directly, as the database owner; the caller's role is then restored. */
async function owned<T>(sql: string, params: unknown[] = []) {
  await db.exec('reset role')
  const { rows } = await db.query<T>(sql, params)
  await db.exec('set role authenticated')
  return rows
}
type User = { id: string; name: string; signIn: string; role: string; active: boolean; isYou: boolean }
const users = () => value<User[]>('select public.credit_book_users() as v')
const catalog = () => value<{ isOwner: boolean; userName: string }>('select public.credit_book_catalog() as v')
const addUser = (id: string, username: string, name: string, role: string) => db.query('select public.add_user($1, $2, $3, $4)', [id, username, name, role])
const updateUser = (id: string, name: string, role: string) => db.query('select public.update_user($1, $2, $3)', [id, name, role])
const setActive = (id: string, active: boolean) => db.query('select public.set_user_active($1, $2)', [id, active])
const passwordChanged = (id: string) => db.query('select public.record_password_change($1)', [id])
/** Stands in for the Edge Function, which creates the login before add_user is called. */
const login = (id: string, email: string) => owned('insert into auth.users values ($1, $2)', [id, email])

describe('users, roles and deactivation (FR-28, FR-29)', () => {
  beforeAll(async () => {
    db = await PGlite.create()
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create table auth.sessions (id integer generated always as identity, user_id uuid);
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `)
    for (const path of Object.keys(migrations).sort()) {
      // An owner from before this step must come through it with access and no username.
      if (path.includes('202612170001')) {
        await db.query("insert into auth.users values ($1, 'owner@example.com')", [owner])
        await db.query("insert into public.staff (user_id, role) values ($1, 'owner')", [owner])
      }
      await db.exec(migrations[path])
    }
  })

  afterAll(async () => { await db?.close() })

  it('keeps the existing owner, who still signs in with an email', async () => {
    await as(owner)
    expect(await users()).toEqual([{ id: owner, name: '', signIn: 'owner@example.com', role: 'owner', active: true, isYou: true }])
    expect(await catalog()).toMatchObject({ isOwner: true, userName: '' })
  })

  it('adds a clerk with a username, and the app knows their name', async () => {
    await login(clerk, 'nimal@users.creditbook.invalid')
    await as(owner)
    await addUser(clerk, ' Nimal ', ' Nimal Perera ', 'clerk')
    expect((await users()).find((user) => user.id === clerk))
      .toEqual({ id: clerk, name: 'Nimal Perera', signIn: 'nimal', role: 'clerk', active: true, isYou: false })
    await as(clerk)
    expect(await catalog()).toMatchObject({ isOwner: false, userName: 'Nimal Perera' })
  })

  it('refuses a bad, taken or mismatched username, a missing name and an unknown role', async () => {
    await login(second, 'kumari@users.creditbook.invalid')
    await as(owner)
    for (const bad of ['', 'ab', '1nimal', 'nimal perera', 'nimal@shop', 'nimal..p', 'nimal.', 'n'.repeat(31)])
      await expect(addUser(second, bad, 'Kumari', 'clerk'), bad).rejects.toMatchObject({ code: '22023' })
    await expect(addUser(second, 'NIMAL', 'Kumari', 'clerk')).rejects.toMatchObject({ code: '23505' })
    await expect(addUser(second, 'someone', 'Kumari', 'clerk')).rejects.toThrow('does not match')
    await expect(addUser(second, 'kumari', ' ', 'clerk')).rejects.toMatchObject({ code: '22023' })
    await expect(addUser(second, 'kumari', 'Kumari', 'admin')).rejects.toMatchObject({ code: '22023' })
    expect(await users()).toHaveLength(2)
  })

  it('lets only an owner manage users, and nobody read the tables directly', async () => {
    for (const user of [clerk, stranger]) {
      await as(user)
      await expect(users()).rejects.toMatchObject({ code: '42501' })
      await expect(addUser(second, 'kumari', 'Kumari', 'owner')).rejects.toMatchObject({ code: '42501' })
      await expect(updateUser(clerk, 'Nimal', 'owner')).rejects.toMatchObject({ code: '42501' })
      await expect(setActive(owner, false)).rejects.toMatchObject({ code: '42501' })
      await expect(passwordChanged(owner)).rejects.toMatchObject({ code: '42501' })
      await expect(db.query('select public.lock_users_as_owner()')).rejects.toMatchObject({ code: '42501' })
      for (const table of ['staff', 'staff_members']) {
        await expect(db.query(`select * from public.${table}`)).rejects.toMatchObject({ code: '42501' })
        await expect(db.query(`insert into public.${table} (user_id, role) values ($1, 'owner')`, [stranger])).rejects.toMatchObject({ code: '42501' })
      }
    }
    await db.exec('reset role; set role anon')
    await expect(users()).rejects.toMatchObject({ code: '42501' })
  })

  it('refuses a deactivated user at once, keeps their record, and lets them back', async () => {
    await as(clerk)
    const shop = await value<number>('select public.add_customer($1, $2, $3, $4, $5, $6) as v', ['Hill Top Mart', 'Matale', '', '', '',
      [(await owned<{ id: number }>("insert into public.companies (name, bill_prefix) values ('Raigam', 'RG') returning id"))[0].id]])
    await as(owner)
    await setActive(clerk, false)
    await as(clerk)
    await expect(catalog()).rejects.toMatchObject({ code: '42501' })
    await expect(passwordChanged(clerk)).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    expect((await users()).map((user) => [user.signIn, user.active])).toEqual([['owner@example.com', true], ['nimal', false]])
    // Their work still carries their name, and the filter still offers them.
    const log = await value<{ rows: { user: string; entityId: string }[]; users: { id: string; email: string }[] }>(
      "select public.credit_book_audit_log('customers', '', $1) as v", [clerk])
    expect(log.rows.map((row) => [row.user, row.entityId])).toEqual([['Nimal Perera', String(shop)]])
    expect(log.users.map((user) => user.email)).toEqual(['Nimal Perera', 'owner@example.com'])

    await setActive(clerk, true)
    await as(clerk)
    expect((await catalog()).userName).toBe('Nimal Perera')
  })

  it('never leaves the business without an owner', async () => {
    await as(owner)
    await expect(setActive(owner, false)).rejects.toThrow('You cannot deactivate yourself')
    await expect(updateUser(owner, 'Owner', 'clerk')).rejects.toThrow('You cannot remove your own owner role')
    await updateUser(owner, 'Saman Silva', 'owner')

    // Another owner may do it.
    await addUser(second, 'kumari', 'Kumari', 'owner')
    await as(second)
    await updateUser(owner, 'Saman Silva', 'clerk')
    await as(owner)
    await expect(users()).rejects.toMatchObject({ code: '42501' })
    await as(second)
    await updateUser(owner, 'Saman Silva', 'owner')
  })

  it('does not let a staff login be deleted', async () => {
    await as(owner)
    await expect(owned('delete from auth.users where id = $1', [clerk])).rejects.toMatchObject({ code: '23001' })
    await db.exec('reset role')
    expect(await value<number>('select count(*)::int as v from public.staff_members')).toBe(3)
  })

  it('records a password change without the password; a reset signs the person out', async () => {
    const sessions = async () => (await owned<{ user_id: string }>('select user_id from auth.sessions order by id')).map((row) => row.user_id)
    await as(clerk)
    await owned('insert into auth.sessions (user_id) values ($1), ($2)', [clerk, owner])
    await passwordChanged(clerk)
    expect(await sessions()).toEqual([clerk, owner])
    await expect(passwordChanged(owner)).rejects.toMatchObject({ code: '42501' })
    await as(owner)
    await passwordChanged(clerk)
    expect(await sessions()).toEqual([owner])
    await expect(passwordChanged(stranger)).rejects.toThrow('User not found')
  })

  it('logs every change to a user, and finds it by username or name', async () => {
    await as(owner)
    const log = (record: string) => value<{ rows: { user: string; action: string; after: Record<string, unknown> }[] }>(
      "select public.credit_book_audit_log('staff_members', $1) as v", [record])
    const { rows } = await log('nimal')
    expect(rows.map((row) => [row.user, row.action])).toEqual([
      ['Saman Silva', 'password reset'], ['Nimal Perera', 'password changed'],
      ['Saman Silva', 'reactivate'], ['Saman Silva', 'deactivate'], ['Saman Silva', 'insert'],
    ])
    expect(rows[0].after).toEqual({ username: 'nimal', name: 'Nimal Perera' })
    expect((await log('perera')).rows).toHaveLength(5)
  })
})
