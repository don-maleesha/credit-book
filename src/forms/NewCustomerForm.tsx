import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Modal, parseRupees, Req, rupeesInput } from '../components/ui'
import { useToast } from '../components/Toast'
import { en } from '../i18n/en'
import type { Customer } from '../domain/model'
import { useCompany } from '../shell/company'
import { useStore } from '../store'
import { useQuery } from '../store/query'

const t = en.newCustomer
const blank = (value: string) => (value === '—' ? '' : value)

/** Prototype openNewCustomer(), also used to edit a shop (FR-3 to FR-5, FR-8). */
export function NewCustomerForm({ customer, onClose }: { customer?: Customer; onClose: () => void }) {
  const store = useStore()
  const { company: scope } = useCompany()
  const navigate = useNavigate()
  const toast = useToast()
  const [name, setName] = useState(customer?.name ?? '')
  const [town, setTown] = useState(customer?.town ?? '')
  const [owner, setOwner] = useState(blank(customer?.owner ?? ''))
  const [phone, setPhone] = useState(blank(customer?.phone ?? ''))
  const [route, setRoute] = useState(customer?.route ?? '')
  const [companies, setCompanies] = useState<string[]>(customer?.companies ?? (scope ? [scope] : []))
  // Only the owner sets credit terms (FR-8); a clerk's new shop gets no limit and 30 days, which the database also enforces.
  const canSetTerms = store.user.isOwner
  const [limit, setLimit] = useState(customer ? rupeesInput(customer.limit) : canSetTerms ? '250000' : '0')
  const [days, setDays] = useState(String(customer?.days ?? 30))
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  // FR-8: a company cannot be removed while the shop has open bills with it.
  const shopBills = useQuery(customer ? 'customer:' + customer.id : null, (queries) => queries.customer(customer!.id)).data?.bills ?? []
  const locked = new Set(shopBills.filter((bill) => bill.status !== 'Cancelled' && bill.balance > 0).map((bill) => bill.company))
  const options = [...store.companies, ...(customer?.companies ?? []).filter((item) => !store.companies.includes(item))]

  async function save() {
    const shop = name.trim()
    const place = town.trim()
    if (!shop) return setMessage(t.noName)
    if (!place) return setMessage(t.noTown)
    if (!companies.length) return setMessage(options.length ? t.noCompany : t.noCompaniesYet)
    if (store.customers.some((item) => item.id !== customer?.id
      && item.name.toLowerCase() === shop.toLowerCase() && item.town.toLowerCase() === place.toLowerCase())) {
      return setMessage(t.duplicate)
    }
    setBusy(true)
    try {
      const ordered = options.filter((item) => companies.includes(item))
      const input = {
        name: shop, town: place, owner: owner.trim() || '—', phone: phone.trim() || '—', route: route.trim(),
        limit: canSetTerms ? parseRupees(limit) : customer?.limit ?? 0,
        days: canSetTerms ? parseInt(days) || 0 : customer?.days ?? 30, companies: ordered,
      }
      if (customer) {
        await store.updateCustomer(customer.id, input)
        onClose()
        toast(t.updated(shop))
        return
      }
      const id = await store.addCustomer(input)
      onClose()
      navigate(`/customers/${encodeURIComponent(id)}`)
      toast(t.saved(shop, ordered))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={customer ? t.editTitle : t.title} titleId="ncTitle" onClose={onClose} onSubmit={save} message={message}
    submitLabel={customer ? t.editSubmit : t.submit} busy={busy}>
    <div className="frow">
      <div className="field"><label htmlFor="ncName">{t.name} <Req /></label>
        <input id="ncName" aria-required="true" autoComplete="off" placeholder={t.namePlaceholder} value={name} onChange={(event) => setName(event.target.value)} /></div>
      <div className="field"><label htmlFor="ncTown">{t.town} <Req /></label>
        <input id="ncTown" aria-required="true" autoComplete="off" placeholder={t.townPlaceholder} value={town} onChange={(event) => setTown(event.target.value)} /></div>
    </div>
    <div className="frow">
      <div className="field"><label htmlFor="ncOwner">{t.owner}</label>
        <input id="ncOwner" autoComplete="off" value={owner} onChange={(event) => setOwner(event.target.value)} /></div>
      <div className="field"><label htmlFor="ncPhone">{t.phone}</label>
        <input id="ncPhone" inputMode="tel" autoComplete="off" placeholder={t.phonePlaceholder} value={phone} onChange={(event) => setPhone(event.target.value)} /></div>
    </div>
    <div className="field"><label htmlFor="ncRoute">{t.route}</label>
      {/* Free text with the routes already in use as suggestions, so the first shop on a new route can be added. */}
      <input id="ncRoute" autoComplete="off" list="ncRoutes" placeholder={t.routePlaceholder} value={route} onChange={(event) => setRoute(event.target.value)} />
      <datalist id="ncRoutes">{store.routes.map((item) => <option key={item} value={item} />)}</datalist></div>
    <div className="field"><span className="label" id="ncCosLabel">{t.companies} <Req /></span>
      {options.length === 0 ? <span className="tag warn">{t.noCompaniesYet}</span>
        : <div className="chips" role="group" aria-labelledby="ncCosLabel">{options.map((item) => {
          const keep = locked.has(item) && companies.includes(item)
          return <label key={item} className="chip" title={keep ? t.companyLocked(item) : undefined}>
            <input type="checkbox" checked={companies.includes(item)} disabled={keep}
              onChange={(event) => setCompanies(event.target.checked ? [...companies, item] : companies.filter((other) => other !== item))} />{item}</label>
        })}</div>}
      <span className="tag">{locked.size ? t.companiesLockedHelp([...locked]) : t.companiesHelp}</span></div>
    {canSetTerms && <div className="frow">
      <div className="field"><label htmlFor="ncLimit">{t.limit}</label>
        <input id="ncLimit" type="number" min="0" step="1000" inputMode="decimal" value={limit} onChange={(event) => setLimit(event.target.value)} /></div>
      <div className="field"><label htmlFor="ncDays">{t.days} <Req /></label>
        <input id="ncDays" aria-required="true" type="number" min="0" step="1" inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} /></div>
    </div>}
  </Modal>
}
