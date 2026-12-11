import { useCallback, useEffect, useRef, useState } from 'react'
import { Modal, Req, TableWrap } from '../components/ui'
import { useToast } from '../components/Toast'
import { en } from '../i18n/en'
import { useStore, type BankRow, type CompanyRow } from '../store'
import { NotFound } from './NotFound'
import { SettingsTabs } from './SettingsTabs'

const t = en.settings
type Open = { kind: 'add' } | { kind: 'edit'; company: CompanyRow } | { kind: 'deactivate'; company: CompanyRow } | null

/** Settings, owner only: companies (FR-31) and banks (FR-19). Opening balances and the audit log are tabs beside it; users join later. */
export function Settings() {
  const store = useStore()
  const toast = useToast()
  const [rows, setRows] = useState<CompanyRow[] | null>(null)
  const [failed, setFailed] = useState('')
  const [open, setOpen] = useState<Open>(null)
  const [busy, setBusy] = useState(false)
  const admin = store.companyAdmin

  // Reloads whenever the data changes. Only the latest request may update the list, so an older,
  // slower answer cannot overwrite a newer one after a save.
  const latest = useRef(0)
  const load = useCallback(() => {
    if (!store.user.isOwner) return
    const request = ++latest.current
    admin.list().then(
      (list) => { if (request === latest.current) { setRows(list); setFailed('') } },
      (error: Error) => { if (request === latest.current) setFailed(error.message) },
    )
  }, [admin, store.user.isOwner])
  useEffect(load, [load, store])

  if (!store.user.isOwner) return <NotFound />

  async function move(index: number, step: -1 | 1) {
    if (!rows || busy) return
    const ids = rows.map((row) => row.id)
    ;[ids[index], ids[index + step]] = [ids[index + step], ids[index]]
    setBusy(true)
    try {
      await admin.reorder(ids)
    } catch (error) {
      toast(error instanceof Error ? error.message : en.forms.failed)
    } finally {
      setBusy(false)
    }
  }

  async function reactivate(company: CompanyRow) {
    setBusy(true)
    try {
      await admin.setActive(company.id, true)
      toast(t.reactivated(company.name))
    } catch (error) {
      toast(error instanceof Error ? error.message : en.forms.failed)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <SettingsTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle}</p></div>
      <button type="button" className="btn primary" onClick={() => setOpen({ kind: 'add' })}>{t.add}</button></div>
    <section className="panel" aria-labelledby="coHead">
      <div className="panel-h"><h2 id="coHead">{t.companies}</h2><span className="tag">{t.ownerOnly}</span></div>
      {failed ? <div className="empty" role="alert">{failed}</div>
        : !rows ? <div className="empty" role="status">{en.app.loading}</div>
        : rows.length === 0 ? <div className="empty">{t.none}</div>
        : <TableWrap><table>
          <thead><tr><th>{t.columns.order}</th><th>{t.columns.company}</th><th>{t.columns.prefix}</th>
            <th className="r">{t.columns.shops}</th><th className="r">{t.columns.openBills}</th><th>{t.columns.status}</th><th><span className="visually-hidden">{en.app.actions}</span></th></tr></thead>
          <tbody>{rows.map((row, index) => <tr key={row.id}>
            <td><span className="btn-row" style={{ gap: 4, flexWrap: 'nowrap' }}>
              <button type="button" className="btn sm" disabled={busy || index === 0} aria-label={t.moveUp(row.name)} onClick={() => move(index, -1)}>↑</button>
              <button type="button" className="btn sm" disabled={busy || index === rows.length - 1} aria-label={t.moveDown(row.name)} onClick={() => move(index, 1)}>↓</button>
            </span></td>
            <td><b style={{ fontWeight: 600 }}>{row.name}</b></td>
            <td className="mono">{row.prefix}</td>
            <td className="r mono">{row.shops}</td>
            <td className="r mono">{row.openBills}</td>
            <td>{row.active ? <span className="pill p-paid">{t.active}</span> : <span className="pill p-pending">{t.inactive}</span>}</td>
            <td className="r"><span className="btn-row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
              <button type="button" className="btn sm" onClick={() => setOpen({ kind: 'edit', company: row })}>{t.edit}</button>
              {row.active
                ? <button type="button" className="btn sm" onClick={() => setOpen({ kind: 'deactivate', company: row })}>{t.deactivate}</button>
                : <button type="button" className="btn sm" disabled={busy} onClick={() => reactivate(row)}>{t.reactivate}</button>}
            </span></td>
          </tr>)}</tbody>
        </table></TableWrap>}
    </section>
    <p className="tag" style={{ marginTop: 12 }}>{t.orderHelp}</p>
    <Banks />
    {open && open.kind !== 'deactivate' && <CompanyForm company={open.kind === 'edit' ? open.company : undefined} onClose={() => setOpen(null)} />}
    {open?.kind === 'deactivate' && <DeactivateForm company={open.company} onClose={() => setOpen(null)} />}
  </>
}

function CompanyForm({ company, onClose }: { company?: CompanyRow; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const [name, setName] = useState(company?.name ?? '')
  const [prefix, setPrefix] = useState(company?.prefix ?? '')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    const clean = name.trim()
    const code = prefix.trim().toUpperCase()
    if (!clean) return setMessage(t.noName)
    if (!/^[A-Z]{2,4}$/.test(code)) return setMessage(t.badPrefix)
    setBusy(true)
    try {
      if (company) await store.companyAdmin.update(company.id, clean, code)
      else await store.companyAdmin.add(clean, code)
      onClose()
      toast(company ? t.updated(clean) : t.added(clean))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={company ? t.editTitle : t.addTitle} titleId="coTitle" onClose={onClose} onSubmit={save} message={message}
    submitLabel={company ? t.saveChanges : t.addSubmit} busy={busy}>
    <div className="field"><label htmlFor="coName">{t.name} <Req /></label>
      <input id="coName" aria-required="true" autoComplete="off" placeholder={t.namePlaceholder} value={name} onChange={(event) => setName(event.target.value)} /></div>
    <div className="field"><label htmlFor="coPrefix">{t.prefix} <Req /></label>
      <input id="coPrefix" aria-required="true" autoComplete="off" maxLength={4} placeholder={t.prefixPlaceholder} value={prefix}
        style={{ textTransform: 'uppercase' }} onChange={(event) => setPrefix(event.target.value)} />
      <span className="tag">{t.prefixHelp}</span></div>
    {company && company.name !== name.trim() && name.trim() && <p className="tag" style={{ margin: 0 }}>{t.renameNote}</p>}
  </Modal>
}

/** UX-9: asks first, with a plain summary. FR-31: not while the company has open bills. */
function DeactivateForm({ company, onClose }: { company: CompanyRow; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const [message, setMessage] = useState(company.openBills ? t.hasOpenBills(company.openBills) : '')
  const [busy, setBusy] = useState(false)

  async function save() {
    if (company.openBills) return setMessage(t.hasOpenBills(company.openBills))
    setBusy(true)
    try {
      await store.companyAdmin.setActive(company.id, false)
      onClose()
      toast(t.deactivated(company.name))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.deactivateTitle} titleId="coOffTitle" onClose={onClose} onSubmit={save} message={message}
    submitLabel={t.deactivate} busy={busy} danger>
    <p style={{ margin: 0 }}>{t.deactivateSummary(company.name, company.shops)}</p>
  </Modal>
}

const b = en.banks

/** FR-19: the bank list for the cheque form. Banks are never deleted, only hidden. */
function Banks() {
  const store = useStore()
  const toast = useToast()
  const [rows, setRows] = useState<BankRow[] | null>(null)
  const [failed, setFailed] = useState('')
  const [open, setOpen] = useState<{ bank?: BankRow } | null>(null)
  const [busy, setBusy] = useState(false)
  const admin = store.bankAdmin

  const latest = useRef(0)
  const load = useCallback(() => {
    const request = ++latest.current
    admin.list().then(
      (list) => { if (request === latest.current) { setRows(list); setFailed('') } },
      (error: Error) => { if (request === latest.current) setFailed(error.message) },
    )
  }, [admin])
  useEffect(load, [load, store.banks])

  async function setActive(bank: BankRow, active: boolean) {
    setBusy(true)
    try {
      await admin.setActive(bank.id, active)
      toast(active ? b.reactivated(bank.name) : b.deactivated(bank.name))
    } catch (error) {
      toast(error instanceof Error ? error.message : en.forms.failed)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <section className="panel" aria-labelledby="bankHead" style={{ marginTop: 24 }}>
      <div className="panel-h"><h2 id="bankHead">{b.title}</h2>
        <button type="button" className="btn sm" onClick={() => setOpen({})}>{b.add}</button></div>
      {failed ? <div className="empty" role="alert">{failed}</div>
        : !rows ? <div className="empty" role="status">{en.app.loading}</div>
        : rows.length === 0 ? <div className="empty">{b.none}</div>
        : <TableWrap><table>
          <thead><tr><th>{b.columns.bank}</th><th className="r">{b.columns.cheques}</th><th>{b.columns.status}</th><th><span className="visually-hidden">{en.app.actions}</span></th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td><b style={{ fontWeight: 600 }}>{row.name}</b></td>
            <td className="r mono">{row.cheques}</td>
            <td>{row.active ? <span className="pill p-paid">{t.active}</span> : <span className="pill p-pending">{t.inactive}</span>}</td>
            <td className="r"><span className="btn-row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
              <button type="button" className="btn sm" onClick={() => setOpen({ bank: row })}>{t.edit}</button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => setActive(row, !row.active)}>{row.active ? t.deactivate : t.reactivate}</button>
            </span></td>
          </tr>)}</tbody>
        </table></TableWrap>}
    </section>
    <p className="tag" style={{ marginTop: 12 }}>{b.help}</p>
    {open && <BankForm bank={open.bank} onClose={() => setOpen(null)} />}
  </>
}

function BankForm({ bank, onClose }: { bank?: BankRow; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const [name, setName] = useState(bank?.name ?? '')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    const clean = name.trim()
    if (!clean) return setMessage(b.noName)
    setBusy(true)
    try {
      if (bank) await store.bankAdmin.update(bank.id, clean)
      else await store.bankAdmin.add(clean)
      onClose()
      toast(bank ? b.updated(clean) : b.added(clean))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={bank ? b.editTitle : b.addTitle} titleId="bankTitle" onClose={onClose} onSubmit={save} message={message}
    submitLabel={bank ? t.saveChanges : b.addSubmit} busy={busy}>
    <div className="field"><label htmlFor="bankName">{b.name} <Req /></label>
      <input id="bankName" aria-required="true" autoComplete="off" placeholder={b.namePlaceholder} value={name} onChange={(event) => setName(event.target.value)} /></div>
  </Modal>
}
