import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { DateText, Pill, TableWrap, Waiting } from '../components/ui'
import { CancelCreditNoteForm, CorrectBillForm, CreditNoteForm, describeChanges } from '../forms/BillForms'
import { CancelBillForm, RestoreBillForm, ReversePaymentForm } from '../forms/ConfirmForms'
import { formatDate, formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { useWorkspace } from '../shell/workspace'
import { daysBetween, type CreditNote, type Payment } from '../domain/model'
import { useStore } from '../store'
import { useQuery } from '../store/query'
import { ChequeActions } from './ChequeActions'
import { NotFound } from './NotFound'

const t = en.bill

/** Prototype vBill(). The title uses the printed number, with the system reference beside it (SRS). */
export function BillPage() {
  const { ref = '' } = useParams()
  const store = useStore()
  const workspace = useWorkspace()
  const [cancelling, setCancelling] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [reversing, setReversing] = useState<Payment | null>(null)
  const [open, setOpen] = useState<'correct' | 'note' | CreditNote | null>(null)
  // NFR-1: just this bill, with every payment and credit note on it.
  const result = useQuery('bill:' + ref, (queries) => queries.bill(ref))
  if (result.data === undefined) return <section className="panel"><Waiting error={result.error} retry={result.retry} /></section>
  const bill = result.data?.bills.find((item) => item.ref === ref)
  const customer = bill && result.data?.customers.find((item) => item.id === bill.customer)
  if (!bill || !customer) return <NotFound />

  type Event = { d: string | null; text: string; note: string; tone: string }
  // The bill's own credit period (FR-13); the history shows the bill as first issued, before any correction.
  const days = daysBetween(bill.due, bill.date)
  const issued = bill.corrections?.[0]?.before ?? { no: bill.no, date: bill.date, amount: bill.amount, days }
  const events: Event[] = [{ d: issued.date, text: t.issued(formatMoney(issued.amount)), note: t.issuedNote(bill.company, issued.days), tone: 'acc' }]
  for (const { p, amount } of bill.pays) {
    if (!p.cheque) { events.push({ d: p.date, text: t.cashReceived(formatMoney(amount)), note: t.receipt(p.id), tone: 'ok' }); continue }
    const cheque = p.cheque
    events.push({ d: p.date, text: t.chequeReceived(formatMoney(amount)), note: t.chequeNote(cheque.bank, cheque.no, formatDate(cheque.date)), tone: 'warn' })
    if (cheque.deposited) events.push({ d: cheque.deposited, text: t.chequeDeposited, note: t.chequeNo(cheque.no), tone: 'warn' })
    if (cheque.cleared) events.push({ d: cheque.cleared, text: t.chequeCleared, note: t.chequeNo(cheque.no), tone: 'ok' })
    if (cheque.status === 'Bounced') events.push({ d: cheque.bounced ?? null, text: t.chequeBounced(formatMoney(amount)), note: cheque.reason ?? '', tone: 'bad' })
  }
  for (const { p, amount } of bill.pays) {
    if (p.reversed) events.push({ d: p.reversed.on, text: t.paymentReversed(formatMoney(amount)), note: t.reversedNote(p.id, p.reversed.reason), tone: 'bad' })
  }
  for (const item of bill.corrections ?? []) {
    events.push({ d: item.on, text: t.corrected, note: t.correctedNote(describeChanges(item.before, item.after), item.reason), tone: 'acc' })
  }
  for (const note of bill.notes) {
    events.push({ d: note.date, text: t.creditNoteLine(formatMoney(note.amount)), note: t.creditNoteNote(note.id, note.reason), tone: 'ok' })
    if (note.cancelled) events.push({ d: note.cancelled.on, text: t.creditNoteCancelled(note.id), note: note.cancelled.reason, tone: 'bad' })
  }
  if (bill.balance > 0 && bill.late > 0) events.push({ d: bill.due, text: t.duePassed, note: t.daysAgo(bill.late), tone: 'bad' })
  // A cancel the owner undid stays in the history, followed by the restore.
  for (const item of bill.restored ?? []) {
    events.push({ d: item.cancelledOn, text: t.cancelled, note: item.cancelReason, tone: 'bad' })
    events.push({ d: item.on, text: t.restored, note: item.reason, tone: 'acc' })
  }
  if (bill.cancelled) events.push({ d: bill.cancelled.on, text: t.cancelled, note: bill.cancelled.reason, tone: 'bad' })
  events.sort((a, b) => ((a.d ?? '') < (b.d ?? '') ? -1 : (a.d ?? '') > (b.d ?? '') ? 1 : 0))

  return <>
    <div className="crumb"><Link to="/bills">{en.nav.bills}</Link> / {bill.no}</div>
    <div className="page-head">
      <div><h1 style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>{t.title(bill.no)} <Pill status={bill.status} />
        <span className="tag" style={{ fontFamily: 'var(--font-body)', fontWeight: 500, letterSpacing: 0 }}>{bill.ref}</span></h1>
        <p><Link to={`/customers/${encodeURIComponent(customer.id)}`}>{customer.name}</Link>, {customer.town} · {bill.company}</p></div>
      <span className="btn-row">
        {store.can.cancelBill && store.user.isOwner && bill.status !== 'Cancelled' && <>
          <button type="button" className="btn danger" onClick={() => setCancelling(true)}>{t.cancel}</button>
          <button type="button" className="btn" onClick={() => setOpen('correct')}>{t.correct}</button>
        </>}
        {store.can.cancelBill && store.user.isOwner && bill.status === 'Cancelled' &&
          <button type="button" className="btn" onClick={() => setRestoring(true)}>{t.restore}</button>}
        {bill.balance > 0 && <button type="button" className="btn" onClick={() => setOpen('note')}>{t.addCreditNote}</button>}
        {bill.balance > 0 && <button type="button" className="btn primary" onClick={() => workspace.openPayment({ bill: bill.ref })}>{en.common.recordPayment}</button>}
      </span>
    </div>
    <div className="grid2">
      <section className="panel"><div className="panel-h"><h2>{t.amounts}</h2></div><div className="panel-b">
        <div className="sum">
          <div><div className="k">{t.billAmount}</div><div className="v">{formatMoney(bill.amount)}</div></div>
          <div><div className="k">{t.received}</div><div className="v" style={{ color: 'var(--ok)' }}>{formatMoney(bill.paid)}</div></div>
          {bill.credited > 0 && <div><div className="k">{t.credited}</div><div className="v">{formatMoney(bill.credited)}</div></div>}
          <div><div className="k">{t.balance}</div><div className="v" style={{ color: bill.balance ? 'var(--bad)' : 'var(--fg)' }}>{formatMoney(bill.balance)}</div></div>
        </div>
        <div className="prog" role="img" aria-label={t.progress}>
          <i className="c" style={{ width: `${bill.cleared / bill.amount * 100}%` }} />
          <i className="q" style={{ width: `${bill.clearing / bill.amount * 100}%` }} />
        </div>
        <div className="legend" style={{ marginTop: 8 }}>
          <span><i style={{ background: 'var(--ok-fill)' }} />{t.cashCleared} {formatMoney(bill.cleared)}</span>
          <span><i style={{ background: 'var(--warn)' }} />{t.notCleared} {formatMoney(bill.clearing)}</span>
        </div>
        <dl className="meta" style={{ margin: '20px 0 0' }}>
          <div><dt>{t.billDate}</dt><dd>{formatDate(bill.date)}</dd></div><div><dt>{t.dueDate}</dt><dd>{formatDate(bill.due)}</dd></div>
          <div><dt>{t.creditPeriod}</dt><dd>{t.days(days)}</dd></div><div><dt>{t.route}</dt><dd>{customer.route}</dd></div>
          <div><dt>{t.owner}</dt><dd>{customer.owner}</dd></div><div><dt>{t.phone}</dt><dd>{customer.phone}</dd></div>
        </dl>
      </div></section>
      <section className="panel"><div className="panel-h"><h2>{t.history}</h2></div><div className="panel-b">
        <ul className="timeline">{events.map((event, index) =>
          <li key={index}><span className={`dot ${event.tone}`} /><div>{event.text}<small><DateText value={event.d} /> · {event.note}</small></div></li>)}</ul>
      </div></section>
    </div>
    <section className="panel"><div className="panel-h"><h2>{t.payments}</h2></div>
      {bill.pays.length ? <TableWrap><table>
        <thead><tr><th>{t.columns.on}</th><th>{t.columns.method}</th><th>{t.columns.reference}</th><th className="r">{t.columns.amount}</th><th>{t.columns.status}</th><th /></tr></thead>
        <tbody>{bill.pays.map(({ p, amount }, index) => <tr key={p.id + index} className={p.reversed ? 'struck' : undefined}>
          <td>{p.opening ? <span className="tag">{en.payment.openingNote}</span> : <DateText value={p.date} />}</td>
          <td>{p.opening ? en.payment.opening : p.method === 'Cash' ? en.payment.cash : en.payment.cheque}</td>
          <td>{p.cheque ? <>{p.cheque.bank} · {t.chequeNo(p.cheque.no)}<span className="sub">{t.chequeDate(formatDate(p.cheque.date))} · {t.receipt(p.id)}</span></> : t.receipt(p.id)}</td>
          <td className="r mono">{formatMoney(amount)}</td>
          <td>{p.reversed ? <span className="tag bad" title={p.reversed.reason}>{en.reverse.tag(p.reversed.reason)}</span>
            : p.cheque ? <Pill status={p.cheque.status} /> : <span className="tag">{t.cash}</span>}</td>
          <td className="r"><span className="btn-row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
            <ChequeActions payment={p} />
            {store.user.isOwner && !p.reversed && p.cheque?.status !== 'Bounced' &&
              <button type="button" className="btn sm danger" aria-label={en.reverse.label(p.id)} onClick={() => setReversing(p)}>{en.reverse.action}</button>}
          </span></td>
        </tr>)}</tbody>
      </table></TableWrap> : <div className="empty">{t.nothingYet}</div>}
    </section>
    {bill.notes.length > 0 && <section className="panel" style={{ marginTop: 16 }}><div className="panel-h"><h2>{t.creditNotes}</h2></div>
      <TableWrap><table>
        <thead><tr><th>{t.noteColumns.date}</th><th>{t.noteColumns.reference}</th><th>{t.noteColumns.reason}</th><th className="r">{t.noteColumns.amount}</th><th>{t.noteColumns.status}</th><th /></tr></thead>
        <tbody>{bill.notes.map((note) => <tr key={note.id} className={note.cancelled ? 'struck' : undefined}>
          <td><DateText value={note.date} /></td>
          <td className="mono">{note.id}</td>
          <td className="wrap">{note.reason}</td>
          <td className="r mono">{formatMoney(note.amount)}</td>
          <td>{note.cancelled ? <span className="tag bad">{t.noteCancelledTag(note.cancelled.reason)}</span> : <span className="tag ok">{t.noteActive}</span>}</td>
          <td className="r">{store.user.isOwner && !note.cancelled &&
            <button type="button" className="btn sm danger" aria-label={t.cancelNoteLabel(note.id)} onClick={() => setOpen(note)}>{t.cancelNote}</button>}</td>
        </tr>)}</tbody>
      </table></TableWrap>
    </section>}
    {open === 'correct' && <CorrectBillForm bill={bill} onClose={() => setOpen(null)} />}
    {open === 'note' && <CreditNoteForm bill={bill} onClose={() => setOpen(null)} />}
    {open && typeof open === 'object' && <CancelCreditNoteForm note={open} bill={bill} onClose={() => setOpen(null)} />}
    {reversing && <ReversePaymentForm payment={reversing} onClose={() => setReversing(null)} />}
    {cancelling && <CancelBillForm bill={bill} shop={customer.name} onClose={() => setCancelling(false)} />}
    {restoring && <RestoreBillForm bill={bill} shop={customer.name} onClose={() => setRestoring(false)} />}
  </>
}
