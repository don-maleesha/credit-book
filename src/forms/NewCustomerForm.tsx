import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Modal, parseRupees } from '../components/ui'
import { useToast } from '../components/Toast'
import { en } from '../i18n/en'
import { useCompany } from '../shell/company'
import { useStore } from '../store'

const t = en.newCustomer

/** Prototype openNewCustomer(). */
export function NewCustomerForm({ onClose }: { onClose: () => void }) {
  const store = useStore()
  const { company: scope } = useCompany()
  const navigate = useNavigate()
  const toast = useToast()
  const [name, setName] = useState('')
  const [town, setTown] = useState('')
  const [owner, setOwner] = useState('')
  const [phone, setPhone] = useState('')
  const [route, setRoute] = useState(store.routes[0] ?? '')
  const [companies, setCompanies] = useState<string[]>(scope ? [scope] : [])
  // Only the owner sets credit terms (FR-8); a clerk's shop gets no limit and 30 days, which the database also enforces.
  const canSetTerms = store.user.isOwner
  const [limit, setLimit] = useState(canSetTerms ? '250000' : '0')
  const [days, setDays] = useState('30')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    const shop = name.trim()
    const place = town.trim()
    if (!shop) return setMessage(t.noName)
    if (!place) return setMessage(t.noTown)
    if (!companies.length) return setMessage(t.noCompany)
    if (store.ledger.customers.some((item) => item.name.toLowerCase() === shop.toLowerCase() && item.town.toLowerCase() === place.toLowerCase())) {
      return setMessage(t.duplicate)
    }
    setBusy(true)
    try {
      const ordered = store.companies.filter((item) => companies.includes(item))
      const id = await store.addCustomer({
        name: shop, town: place, owner: owner.trim() || '—', phone: phone.trim() || '—', route,
        limit: parseRupees(limit), days: parseInt(days) || 0, companies: ordered,
      })
      onClose()
      navigate(`/customers/${encodeURIComponent(id)}`)
      toast(t.saved(shop, ordered))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.title} titleId="ncTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.submit} busy={busy}>
    <div className="frow">
      <div className="field"><label htmlFor="ncName">{t.name}</label>
        <input id="ncName" autoComplete="off" placeholder={t.namePlaceholder} value={name} onChange={(event) => setName(event.target.value)} /></div>
      <div className="field"><label htmlFor="ncTown">{t.town}</label>
        <input id="ncTown" autoComplete="off" placeholder={t.townPlaceholder} value={town} onChange={(event) => setTown(event.target.value)} /></div>
    </div>
    <div className="frow">
      <div className="field"><label htmlFor="ncOwner">{t.owner}</label>
        <input id="ncOwner" autoComplete="off" value={owner} onChange={(event) => setOwner(event.target.value)} /></div>
      <div className="field"><label htmlFor="ncPhone">{t.phone}</label>
        <input id="ncPhone" inputMode="tel" autoComplete="off" placeholder={t.phonePlaceholder} value={phone} onChange={(event) => setPhone(event.target.value)} /></div>
    </div>
    <div className="field"><label htmlFor="ncRoute">{t.route}</label>
      <select id="ncRoute" value={route} onChange={(event) => setRoute(event.target.value)}>{store.routes.map((item) => <option key={item}>{item}</option>)}</select></div>
    <div className="field"><span className="label" id="ncCosLabel">{t.companies}</span>
      <div className="chips" role="group" aria-labelledby="ncCosLabel">{store.companies.map((item) =>
        <label key={item} className="chip"><input type="checkbox" checked={companies.includes(item)}
          onChange={(event) => setCompanies(event.target.checked ? [...companies, item] : companies.filter((other) => other !== item))} />{item}</label>)}</div>
      <span className="tag">{t.companiesHelp}</span></div>
    {canSetTerms && <div className="frow">
      <div className="field"><label htmlFor="ncLimit">{t.limit}</label>
        <input id="ncLimit" type="number" min="0" step="1000" inputMode="decimal" value={limit} onChange={(event) => setLimit(event.target.value)} /></div>
      <div className="field"><label htmlFor="ncDays">{t.days}</label>
        <input id="ncDays" type="number" min="0" step="1" inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} /></div>
    </div>}
  </Modal>
}
