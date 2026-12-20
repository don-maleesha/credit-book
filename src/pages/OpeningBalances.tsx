import { useRef, useState, type ChangeEvent } from 'react'
import { Modal, TableWrap, usePagedRows } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatDate, formatMoney } from '../domain/format'
import { checkOpening, openingLookups, openingTemplate, type OpeningCheck, type Problem } from '../domain/opening'
import { downloadSheets } from '../domain/sheet'
import { maxFileBytes, readWorkbook, TooBigError } from '../domain/sheetRead'
import { en } from '../i18n/en'
import { useStore } from '../store'
import { NotFound } from './NotFound'
import { SettingsTabs } from './SettingsTabs'

const t = en.opening
const c = t.columns

/** FR-47, owner only: download the template, upload it filled in, check the preview, import. */
export function OpeningBalances() {
  const store = useStore()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; check?: OpeningCheck; error?: string } | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  if (!store.user.isOwner) return <NotFound />

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen) return
    setFile({ name: chosen.name })
    try {
      // Checked before reading, so a huge file is never loaded.
      if (chosen.size > maxFileBytes) throw new Error(t.tooBig)
      const sheets = await readWorkbook(new Uint8Array(await chosen.arrayBuffer()))
        .catch((error) => { throw new Error(error instanceof TooBigError ? t.tooBig : t.notWorkbook) })
      // The preview asks Credit Book which printed bill numbers it already has.
      const existing = await store.queries.billNumbers(openingLookups(sheets))
      const check = checkOpening(sheets, { companies: store.companies, banks: store.banks, customers: store.customers, chequeLength: store.chequeLength, today: store.today }, existing)
      setFile({ name: chosen.name, check })
    } catch (error) {
      setFile({ name: chosen.name, error: error instanceof Error ? error.message : en.forms.failed })
    }
  }

  async function save() {
    if (!file?.check) return
    setBusy(true)
    setMessage('')
    try {
      const result = await store.importOpening(file.name, file.check.plan)
      toast(t.done(result))
      setConfirm(false)
      setFile(null)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.failed)
    } finally {
      setBusy(false)
    }
  }

  const check = file?.check
  const totals = check?.totals
  const ready = Boolean(check && !check.problems.length && (check.plan.shops.length || check.plan.bills.length || check.plan.cheques.length))

  return <>
    <SettingsTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle}</p></div>
      <span className="btn-row">
        <button type="button" className="btn" onClick={() => downloadSheets(t.templateFile, openingTemplate())}>{t.template}</button>
        <button type="button" className="btn primary" onClick={() => input.current?.click()}>{file ? t.clear : t.choose}</button>
        <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={choose} />
      </span></div>
    {!file && <section className="panel"><div className="panel-b"><ol className="steps">{t.steps.map((step) => <li key={step}>{step}</li>)}</ol></div></section>}
    {file && <section className="panel" aria-label={t.preview}>
      <div className="panel-h"><h2>{t.preview}</h2><span className="tag">{t.file(file.name)}</span>
        {ready && <button type="button" className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => { setMessage(''); setConfirm(true) }}>{t.importButton}</button>}</div>
      {file.error ? <div className="empty" role="alert">{file.error}</div>
        : !check || !totals ? <div className="empty" role="status">{t.reading}</div>
        : <div className="panel-b">
          <ul className="import-totals">
            <li>{t.summary.shops(totals.newShops, totals.knownShops)}</li>
            <li>{t.summary.bills(totals.bills, formatMoney(totals.billAmount))}{totals.paid > 0 && <> · {t.summary.paid(formatMoney(totals.paid))}</>}</li>
            <li>{t.summary.cheques(totals.cheques, formatMoney(totals.chequeAmount))}</li>
          </ul>
          {check.problems.length
            ? <><p className="import-state bad" role="alert">{t.problems(check.problems.length)}</p><Problems list={check.problems} reset={file.name + '|problems'} name={t.problems(check.problems.length)} /></>
            : <p className="import-state ok" role="status">{t.noProblems}</p>}
          {check.notes.length > 0 && <><h3 className="import-h">{t.notesTitle}</h3><Problems list={check.notes} reset={file.name + '|notes'} name={t.notesTitle} /></>}
          {!check.problems.length && <Rows check={check} reset={file.name} />}
        </div>}
    </section>}
    {confirm && check && totals && <Modal title={t.confirmTitle} titleId="importTitle" onClose={() => setConfirm(false)} onSubmit={save}
      message={message} submitLabel={t.importButton} busy={busy}>
      <ul className="import-totals">
        <li>{t.summary.shops(totals.newShops, totals.knownShops)}</li>
        <li>{t.summary.bills(totals.bills, formatMoney(totals.billAmount))}{totals.paid > 0 && <> · {t.summary.paid(formatMoney(totals.paid))}</>}</li>
        <li>{t.summary.cheques(totals.cheques, formatMoney(totals.chequeAmount))}</li>
      </ul>
      <p>{t.confirm}</p>
    </Modal>}
  </>
}

function Problems({ list, reset, name }: { list: Problem[]; reset: string; name: string }) {
  const p = t.columnsProblem
  const paged = usePagedRows(list.length, reset, name)
  return <>{paged.pagerTop}<TableWrap><table>
    <thead><tr><th>{p.sheet}</th><th className="r">{p.row}</th><th>{p.problem}</th></tr></thead>
    <tbody>{list.map((item, index) => <tr key={index} className={paged.rowClass(index)}><td>{item.sheet || en.common.none}</td><td className="r mono">{item.row || en.common.none}</td><td className="wrap">{item.message}</td></tr>)}</tbody>
  </table></TableWrap>{paged.pager}</>
}

/** What will be saved, sheet by sheet. */
function Rows({ check, reset }: { check: OpeningCheck; reset: string }) {
  const { shops, bills, cheques } = check.plan
  const shopPage = usePagedRows(shops.length, reset, t.sheets.shops)
  const billPage = usePagedRows(bills.length, reset, t.sheets.bills)
  const chequePage = usePagedRows(cheques.length, reset, t.sheets.cheques)
  return <>
    {shops.length > 0 && <><h3 className="import-h">{t.sheets.shops}</h3>{shopPage.pagerTop}<TableWrap><table>
      <thead><tr><th>{c.shop}</th><th>{c.town}</th><th>{c.companies}</th><th className="r">{c.limit}</th><th className="r">{c.days}</th></tr></thead>
      <tbody>{shops.map((row, index) => <tr key={row.row} className={shopPage.rowClass(index)}><td>{row.name}</td><td>{row.town}</td><td>{row.companies.join(', ')}</td>
        <td className="r mono">{row.limit ? formatMoney(row.limit) : en.common.none}</td><td className="r mono">{row.days}</td></tr>)}</tbody>
    </table></TableWrap>{shopPage.pager}</>}
    {bills.length > 0 && <><h3 className="import-h">{t.sheets.bills}</h3>{billPage.pagerTop}<TableWrap><table>
      <thead><tr><th>{c.billNo}</th><th>{c.shop}</th><th>{c.company}</th><th>{c.billDate}</th><th className="r">{c.amount}</th><th className="r">{c.paid}</th></tr></thead>
      <tbody>{bills.map((row, index) => <tr key={row.row} className={billPage.rowClass(index)}><td className="mono">{row.no}</td><td>{row.shop}<span className="sub">{row.town}</span></td><td>{row.company}</td>
        <td>{formatDate(row.date)}</td><td className="r mono">{formatMoney(row.amount)}</td><td className="r mono">{row.paid ? formatMoney(row.paid) : en.common.none}</td></tr>)}</tbody>
    </table></TableWrap>{billPage.pager}</>}
    {cheques.length > 0 && <><h3 className="import-h">{t.sheets.cheques}</h3>{chequePage.pagerTop}<TableWrap><table>
      <thead><tr><th>{c.chequeNo}</th><th>{c.bank}</th><th>{c.shop}</th><th>{c.chequeDate}</th><th>{c.status}</th><th>{c.forBills}</th><th className="r">{c.amount}</th></tr></thead>
      <tbody>{cheques.map((row, index) => <tr key={row.row} className={chequePage.rowClass(index)}><td className="mono">{row.no}</td><td>{row.bank}</td><td>{row.shop}<span className="sub">{row.town}</span></td>
        <td>{formatDate(row.date)}</td><td>{row.status === 'deposited' ? en.cheques.tabs.Deposited : en.cheques.tabs.Received}</td>
        <td>{row.bills.join(', ')}</td><td className="r mono">{formatMoney(row.amount)}</td></tr>)}</tbody>
    </table></TableWrap>{chequePage.pager}</>}
  </>
}
