import { useState } from 'react'
import { Modal, parseRupees, Req, rupeesInput } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatDate, formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { addDays, daysBetween, type Bill, type BillFields, type CreditNote } from '../domain/model'
import { useStore } from '../store'

/** Describes what a correction changed, for the bill history (FR-16). */
export function describeChanges(before: BillFields, after: BillFields) {
  const c = en.correct.changes
  const parts: string[] = []
  if (before.no !== after.no) parts.push(c.no(before.no, after.no))
  if (before.date !== after.date) parts.push(c.date(formatDate(before.date), formatDate(after.date)))
  if (before.amount !== after.amount) parts.push(c.amount(formatMoney(before.amount), formatMoney(after.amount)))
  if (before.days !== after.days) parts.push(c.days(before.days, after.days))
  return parts.join(', ')
}

/** FR-17, BR-5, BR-6: the owner corrects a bill with a reason. */
export function CorrectBillForm({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const t = en.correct
  const n = en.newBill
  const before: BillFields = { no: bill.no, date: bill.date, amount: bill.amount, days: daysBetween(bill.due, bill.date) }
  const [no, setNo] = useState(bill.no)
  const [date, setDate] = useState(bill.date)
  const [amount, setAmount] = useState(rupeesInput(bill.amount))
  const [days, setDays] = useState(String(before.days))
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const covered = bill.paid + bill.credited

  async function save() {
    const after: BillFields = { no: no.trim(), date, amount: parseRupees(amount), days: Math.max(0, parseInt(days) || 0) }
    if (!after.no) return setMessage(n.noNumber)
    if (after.amount <= 0) return setMessage(n.noAmount)
    if (!date || date > store.today) return setMessage(n.futureDate)
    if (after.amount < covered) return setMessage(t.belowPaid(formatMoney(covered)))
    if (!describeChanges(before, after)) return setMessage(t.noChange)
    if (!reason.trim()) return setMessage(t.noReason)
    setBusy(true)
    try {
      await store.correctBill(bill.ref, after, reason.trim())
      onClose()
      toast(t.done(after.no))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.title(bill.no)} titleId="correctTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.submit} busy={busy} focus="cbNo">
    <p style={{ margin: 0 }}>{t.help}</p>
    <div className="frow">
      <div className="field"><label htmlFor="cbNo">{n.printedNo} <Req /></label>
        <input id="cbNo" aria-required="true" autoComplete="off" value={no} onChange={(event) => setNo(event.target.value)} /></div>
      <div className="field"><label htmlFor="cbAmt">{n.amount} <Req /></label>
        <input id="cbAmt" aria-required="true" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
    </div>
    <div className="frow">
      <div className="field"><label htmlFor="cbDate">{n.date} <Req /></label>
        <input id="cbDate" aria-required="true" type="date" max={store.today} value={date} onChange={(event) => setDate(event.target.value)} /></div>
      <div className="field"><label htmlFor="cbDays">{n.days} <Req /></label>
        <input id="cbDays" aria-required="true" type="number" min="0" max="3650" inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} />
        <span className="tag">{n.due}: {formatDate(addDays(date || bill.date, Math.max(0, parseInt(days) || 0)))}</span></div>
    </div>
    <div className="field"><label htmlFor="cbReason">{t.reason} <Req /></label>
      <input id="cbReason" aria-required="true" autoComplete="off" placeholder={t.reasonPlaceholder} value={reason} onChange={(event) => setReason(event.target.value)} /></div>
  </Modal>
}

/** FR-33: owner or clerk reduces a bill for returns or discounts, up to its balance. */
export function CreditNoteForm({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const t = en.creditNote
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [date, setDate] = useState(store.today)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    const cents = parseRupees(amount)
    if (cents <= 0) return setMessage(t.noAmount)
    if (cents > bill.balance) return setMessage(t.tooMuch(formatMoney(bill.balance)))
    if (!reason.trim()) return setMessage(t.noReason)
    if ((date || store.today) > store.today) return setMessage(t.futureDate)
    if ((date || store.today) < bill.date) return setMessage(t.beforeBill)
    setBusy(true)
    try {
      const id = await store.addCreditNote(bill.ref, cents, reason.trim(), date || store.today)
      onClose()
      toast(t.done(id, bill.no))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.title(bill.no)} titleId="noteTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.submit} busy={busy} focus="cnAmt">
    <p style={{ margin: 0 }}>{t.summary(formatMoney(bill.balance))}</p>
    <div className="frow">
      <div className="field"><label htmlFor="cnAmt">{t.amount} <Req /></label>
        <input id="cnAmt" aria-required="true" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
      <div className="field"><label htmlFor="cnDate">{t.date} <Req /></label>
        <input id="cnDate" aria-required="true" type="date" min={bill.date} max={store.today} value={date} onChange={(event) => setDate(event.target.value)} /></div>
    </div>
    <div className="field"><label htmlFor="cnReason">{t.reason} <Req /></label>
      <input id="cnReason" aria-required="true" autoComplete="off" placeholder={t.reasonPlaceholder} value={reason} onChange={(event) => setReason(event.target.value)} /></div>
  </Modal>
}

/** BR-6: the owner cancels a credit note with a reason; it stays visible, struck through. */
export function CancelCreditNoteForm({ note, bill, onClose }: { note: CreditNote; bill: Bill; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const t = en.creditNote
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!reason.trim()) return setMessage(t.noCancelReason)
    setBusy(true)
    try {
      await store.cancelCreditNote(note.id, reason.trim())
      onClose()
      toast(t.cancelled(note.id))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.cancelTitle(note.id)} titleId="noteCancelTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.cancelSubmit} busy={busy} danger>
    <p style={{ margin: 0 }}>{t.cancelSummary(formatMoney(note.amount), bill.no)}</p>
    <div className="field"><label htmlFor="cnCancelReason">{t.cancelReason} <Req /></label>
      <input id="cnCancelReason" aria-required="true" autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} /></div>
  </Modal>
}
