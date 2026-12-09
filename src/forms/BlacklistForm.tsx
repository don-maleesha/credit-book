import { useState } from 'react'
import { Modal, Req } from '../components/ui'
import { useToast } from '../components/Toast'
import { en } from '../i18n/en'
import type { Customer } from '../domain/model'
import { useStore } from '../store'

const t = en.blacklist

/**
 * FR-32, owner only: blacklist a shop with a reason, for all its companies or only some, or remove it.
 * A reminder only; nothing is blocked. Removing asks first (UX-9).
 */
export function BlacklistForm({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [companies, setCompanies] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const current = customer.blacklist

  async function save() {
    if (!current && !reason.trim()) return setMessage(t.noReason)
    setBusy(true)
    try {
      await store.setBlacklist(customer.id, current ? null : { reason: reason.trim(), companies })
      onClose()
      toast(current ? t.removed(customer.name) : t.added(customer.name))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  if (current) {
    return <Modal title={t.removeTitle} titleId="blTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.removeSubmit} busy={busy}>
      <p style={{ margin: 0 }}>{t.removeSummary(customer.name, current.companies?.join(', ') ?? '', current.reason)}</p>
    </Modal>
  }

  return <Modal title={t.title} titleId="blTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.submit} busy={busy} danger>
    <p style={{ margin: 0 }}>{t.summary(customer.name)}</p>
    <div className="field"><label htmlFor="blReason">{t.reason} <Req /></label>
      <input id="blReason" aria-required="true" autoComplete="off" placeholder={t.reasonPlaceholder} value={reason} onChange={(event) => setReason(event.target.value)} /></div>
    {customer.companies.length > 1 && <div className="field"><span className="label" id="blCosLabel">{t.companies}</span>
      <div className="chips" role="group" aria-labelledby="blCosLabel">{customer.companies.map((item) =>
        <label key={item} className="chip"><input type="checkbox" checked={companies.includes(item)}
          onChange={(event) => setCompanies(event.target.checked ? [...companies, item] : companies.filter((other) => other !== item))} />{item}</label>)}</div>
      <span className="tag">{t.companiesHelp}</span></div>}
  </Modal>
}
