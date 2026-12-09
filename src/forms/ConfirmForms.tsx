import { useState } from 'react'
import { Modal, Req } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatMoney } from '../format'
import { en } from '../i18n/en'
import type { Bill, Payment } from '../model'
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
  const numbers = payment.alloc.map((item) => store.ledger.bills.find((bill) => bill.ref === item.bill)?.no ?? item.bill)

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
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function save() {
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
