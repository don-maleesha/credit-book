import { useState } from 'react'
import { Link } from 'react-router'
import { Pager, TableWrap, Waiting } from '../components/ui'
import { formatDate, formatMoney } from '../domain/format'
import type { AuditEntry } from '../domain/queries'
import { usePage } from '../store/pageSize'
import { en } from '../i18n/en'
import { useStore } from '../store'
import { useQuery, useSettled } from '../store/query'
import { NotFound } from './NotFound'
import { SettingsTabs } from './SettingsTabs'

const t = en.audit

// Bookkeeping columns every table has; the log shows what the change was about instead.
const hidden = new Set(['created_at', 'created_by', 'updated_at', 'updated_by', 'recorded_at', 'recorded_by', 'request_id', 'request_payload', 'import_batch_id', 'user_id'])
const money = new Set(['amount', 'credit_limit'])

function show(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return en.common.none
  if (money.has(field) && typeof value === 'number') return formatMoney(value)
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (Array.isArray(value)) return value.length ? value.map((item) => show('', item)).join(', ') : en.common.none
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return formatDate(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}
const label = (field: string) => field.replace(/_/g, ' ')

/** What changed: before → after for an edit; the values for something added or removed. */
function changes(entry: AuditEntry): string[] {
  const { before, after } = entry
  if (before && after) {
    return Object.keys({ ...before, ...after }).filter((field) => !hidden.has(field) && JSON.stringify(before[field]) !== JSON.stringify(after[field]))
      .map((field) => `${label(field)}: ${show(field, before[field])} → ${show(field, after[field])}`)
  }
  const row = after ?? before ?? {}
  return Object.entries(row).filter(([field, value]) => !hidden.has(field) && value !== null && value !== '' && !(Array.isArray(value) && !value.length))
    .map(([field, value]) => `${label(field)}: ${show(field, value)}`)
}

function when(at: string) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date(at))
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
  return { day: `${part('day')}/${part('month')}/${part('year')}`, time: `${part('hour')}:${part('minute')}` }
}

function Record({ entry }: { entry: AuditEntry }) {
  const name = t.entities[entry.entity] ?? label(entry.entity)
  const row = entry.after ?? entry.before ?? {}
  const shop = typeof row.shop_name === 'string' ? row.shop_name : ''
  const id = entry.entityId
  if (entry.entity === 'bills') return <>{name} <Link to={`/bills/${encodeURIComponent(id)}`}>{typeof row.bill_no === 'string' ? row.bill_no : id}</Link><span className="sub">{id}</span></>
  if (entry.entity === 'customers' || entry.entity === 'customer_companies') return <>{name} <Link to={`/customers/${encodeURIComponent(id)}`}>{shop || id}</Link></>
  if (entry.entity === 'allocations' && typeof row.bill_reference === 'string') return <>{name} <span className="mono">{id}</span>
    <span className="sub"><Link to={`/bills/${encodeURIComponent(row.bill_reference)}`}>{row.bill_reference}</Link></span></>
  // A user's id means nothing to the reader; their name does.
  if (entry.entity === 'staff_members') return <>{name} {[row.name, row.username].find((text) => typeof text === 'string' && text) ?? <span className="mono">{id}</span>}</>
  return <>{name} <span className="mono">{id}</span></>
}

/** FR-46, owner only: the audit log by record, user and date, newest first. */
export function AuditLog() {
  const store = useStore()
  const [entity, setEntity] = useState('')
  const [typed, setTyped] = useState('')
  const record = useSettled(typed)
  const [user, setUser] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const filters = { entity, record: record.trim(), user, from, to }
  const signature = JSON.stringify(filters)
  const { offset, limit, setOffset } = usePage(signature)
  const query = { ...filters, offset, limit }
  const result = useQuery(store.user.isOwner ? 'audit:' + JSON.stringify(query) : null, (queries) => queries.auditLog(query), true)
  const data = result.data
  const c = t.columns

  if (!store.user.isOwner) return <NotFound />
  const filtered = Boolean(entity || typed || user || from || to)

  return <>
    <SettingsTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle}</p></div></div>
    <section className="panel" aria-label={t.title}>
      <div className="toolbar">
        <input className="search" type="search" value={typed} placeholder={t.recordPlaceholder} aria-label={t.record} onChange={(event) => setTyped(event.target.value)} />
        <select value={entity} aria-label={t.kind} onChange={(event) => setEntity(event.target.value)}>
          <option value="">{t.allKinds}</option>
          {Object.entries(t.entities).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
        <select value={user} aria-label={t.user} onChange={(event) => setUser(event.target.value)}>
          <option value="">{t.allUsers}</option>
          {(data?.users ?? []).map((item) => <option key={item.id} value={item.id}>{item.email}</option>)}
        </select>
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{t.from}
          <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{t.to}
          <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
        {filtered && <button type="button" className="btn sm" onClick={() => { setEntity(''); setTyped(''); setUser(''); setFrom(''); setTo('') }}>{t.clear}</button>}
        {data && <span className="tag" style={{ marginLeft: 'auto' }}>{t.count(data.count)}</span>}
      </div>
      {result.data === null ? <div className="empty">{t.demo}</div>
        : !data ? <Waiting error={result.error} retry={result.retry} />
        : !data.rows.length ? <div className="empty">{t.empty}</div>
        : <><Pager offset={offset} limit={limit} total={data.count} onChange={setOffset} top /><TableWrap><table className="audit">
          <thead><tr><th>{c.when}</th><th>{c.user}</th><th>{c.record}</th><th>{c.action}</th><th>{c.changes}</th></tr></thead>
          <tbody>{data.rows.map((entry) => {
            const at = when(entry.at)
            const lines = changes(entry)
            return <tr key={entry.id}>
              <td>{at.day}<span className="sub">{at.time}</span></td>
              <td className="wrap">{entry.user ?? t.system}</td>
              <td className="wrap"><Record entry={entry} /></td>
              <td>{t.actions[entry.action] ?? entry.action}</td>
              <td className="wrap changes">{lines.map((line, index) => <span key={index}>{line}</span>)}
                {entry.reason && <span className="reason">{t.reason(entry.reason)}</span>}</td>
            </tr>
          })}</tbody>
        </table></TableWrap>
        <Pager offset={offset} limit={limit} total={data.count} onChange={setOffset} /></>}
    </section>
  </>
}
