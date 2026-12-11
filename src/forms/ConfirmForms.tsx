import { useState } from 'react'
import { Modal, Req } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import type { Bill, ChequeStatus, Payment } from '../domain/model'
import { useStore } from '../store'

/** UX-9: mark bounced asks first, with a plain summary and a reason (design spec 7.6). */
export function BounceForm({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const t = en.cheques
  const [reason, setReason] = useState<string>(t.reasons[0])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const cheque = payment.cheque!
  const numbers = payment.alloc.map((item) => item.no ?? item.bill)

  async function save() {
    setBusy(true)
    try {
      await store.setCheque(payment.id, 'Bounced', reason)
      onClose()
      toast(t.markedBounced(cheque.no, numbers))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.bounceTitle} titleId="bounceTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.markBounced} busy={busy} danger>
    <p style={{ margin: 0 }}>{t.bounceSummary(cheque.no, formatMoney(payment.amount), cheque.bank, numbers)}</p>
    <div className="field"><label htmlFor="bounceReason">{t.bounceReason}</label>
      <select id="bounceReason" value={reason} onChange={(event) => setReason(event.target.value)}>{t.reasons.map((item) => <option key={item}>{item}</option>)}</select></div>
  </Modal>
}

/** UX-9 and BR-6: cancelling a bill asks for a reason. The bill stays visible, struck through. */
export function CancelBillForm({ bill, shop, onClose }: { bill: Bill; shop: string; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const t = en.bill
  // FR-17: payments must be reversed and credit notes cancelled first.
  const blocked = bill.paid ? t.reverseFirst : bill.credited ? t.cancelNotesFirst : ''
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(blocked)

  async function save() {
    if (blocked) return setMessage(blocked)
    if (!reason.trim()) return setMessage(t.cancelReasonMissing)
    setBusy(true)
    try {
      await store.cancelBill(bill.ref, reason.trim())
      onClose()
      toast(t.cancelDone(bill.no))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.cancelTitle(bill.no)} titleId="cancelTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.cancel} busy={busy} danger>
    <p style={{ margin: 0 }}>{t.cancelSummary(shop, bill.company, formatMoney(bill.amount))}</p>
    <div className="field"><label htmlFor="cancelReason">{t.cancelReason} <Req /></label>
      <input id="cancelReason" aria-required="true" autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} /></div>
  </Modal>
}

/** The owner restores a bill cancelled by mistake, with a reason. The cancel stays in the bill's history. */
export function RestoreBillForm({ bill, shop, onClose }: { bill: Bill; shop: string; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const t = en.bill
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function save() {
    if (!reason.trim()) return setMessage(t.restoreReasonMissing)
    setBusy(true)
    try {
      await store.restoreBill(bill.ref, reason.trim())
      onClose()
      toast(t.restoreDone(bill.no))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.restoreTitle(bill.no)} titleId="restoreTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.restore} busy={busy}>
    <p style={{ margin: 0 }}>{t.restoreSummary(shop, bill.company, formatMoney(bill.amount))}</p>
    <div className="field"><label htmlFor="restoreReason">{t.restoreReason} <Req /></label>
      <input id="restoreReason" aria-required="true" autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} /></div>
  </Modal>
}

/** FR-37: the owner undoes the last cheque status change, with a reason. */
export function UndoChequeForm({ payment, to, onClose }: { payment: Payment; to: ChequeStatus; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const t = en.cheques
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const cheque = payment.cheque!

  async function save() {
    if (!reason.trim()) return setMessage(t.noUndoReason)
    setBusy(true)
    try {
      await store.undoCheque(payment.id, reason.trim())
      onClose()
      toast(t.undone(cheque.no, t.tabs[to]))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.undoTitle} titleId="undoTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.undoSubmit} busy={busy}>
    <p style={{ margin: 0 }}>{t.undoSummary(cheque.no, t.tabs[cheque.status], t.tabs[to])}{cheque.status === 'Bounced' ? t.undoBounce : ''}</p>
    <div className="field"><label htmlFor="undoReason">{t.undoReason} <Req /></label>
      <input id="undoReason" aria-required="true" autoComplete="off" placeholder={t.undoReasonPlaceholder} value={reason} onChange={(event) => setReason(event.target.value)} /></div>
  </Modal>
}

/** FR-35, BR-6: the owner reverses a payment with a reason. It stays visible, struck through. */
export function ReversePaymentForm({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const t = en.reverse
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const shop = store.customers.find((customer) => customer.id === payment.customer)?.name ?? ''
  const numbers = payment.alloc.map((item) => item.no ?? item.bill)

  async function save() {
    if (!reason.trim()) return setMessage(t.noReason)
    setBusy(true)
    try {
      await store.reversePayment(payment.id, reason.trim())
      onClose()
      toast(t.done(payment.id))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.title(payment.id)} titleId="reverseTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.submit} busy={busy} danger>
    <p style={{ margin: 0 }}>{t.summary(formatMoney(payment.amount), shop, payment.cheque?.status === 'Bounced' ? [] : numbers)}</p>
    <div className="field"><label htmlFor="reverseReason">{t.reason} <Req /></label>
      <input id="reverseReason" aria-required="true" autoComplete="off" placeholder={t.reasonPlaceholder} value={reason} onChange={(event) => setReason(event.target.value)} /></div>
  </Modal>
}
