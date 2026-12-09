import { useState, type KeyboardEvent } from 'react'
import { en } from '../i18n/en'
import type { Customer } from '../domain/model'

/** Most shops shown at once; typing narrows the list. */
const shown = 50

/**
 * FR-10: pick a shop by typing part of its name, town or route (WAI-ARIA combobox with a listbox).
 * Arrow keys move, Enter picks, Escape closes the list without closing the dialog.
 */
export function ShopPicker({ id, shops, value, onChange, company, allShops = shops }: {
  id: string; shops: Customer[]; value: string; onChange: (id: string) => void
  /** The company the list is limited to, if any; with allShops it explains a shop hidden by that filter. */
  company?: string; allShops?: Customer[]
}) {
  const t = en.shopPicker
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const selected = shops.find((shop) => shop.id === value)
  const q = query.trim().toLowerCase()
  const matching = (shop: Customer) => [shop.name, shop.town, shop.route].some((text) => text.toLowerCase().includes(q))
  const matches = shops.filter((shop) => !q || matching(shop))
  const visible = matches.slice(0, shown)
  const elsewhere = q && !matches.length && company ? allShops.filter(matching).slice(0, 3) : []
  const list = `${id}-list`

  function choose(shop: Customer) {
    onChange(shop.id)
    setQuery('')
    setOpen(false)
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) return setOpen(true)
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current) => Math.min(Math.max(current + step, 0), Math.max(visible.length - 1, 0)))
    } else if (event.key === 'Enter' && open) {
      // Picks the highlighted shop instead of submitting the form.
      event.preventDefault()
      if (visible[active]) choose(visible[active])
    } else if (event.key === 'Escape' && open) {
      event.stopPropagation()
      setOpen(false)
    }
  }

  return <div className="combo">
    <input id={id} role="combobox" aria-required="true" aria-expanded={open} aria-controls={list} aria-autocomplete="list"
      aria-activedescendant={open && visible[active] ? `${id}-${visible[active].id}` : undefined}
      autoComplete="off" placeholder={t.placeholder}
      value={open ? query : selected ? `${selected.name}, ${selected.town}` : query}
      onFocus={() => { setOpen(true); setActive(0) }}
      onClick={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={onKeyDown}
      onChange={(event) => {
        setQuery(event.target.value)
        setOpen(true)
        setActive(0)
        if (value) onChange('')
      }} />
    {open && <ul id={list} role="listbox" className="combo-list" aria-label={t.label}>
      {visible.map((shop, index) =>
        // onMouseDown keeps focus in the input, so the click lands before the list closes.
        <li key={shop.id} id={`${id}-${shop.id}`} role="option" aria-selected={index === active} className={index === active ? 'on' : undefined}
          onMouseDown={(event) => { event.preventDefault(); choose(shop) }} onMouseEnter={() => setActive(index)}>
          <b>{shop.name}</b><span className="tag">{[shop.town, shop.route].filter(Boolean).join(' · ')}</span>
        </li>)}
      {!visible.length && <li className="combo-none" role="presentation">
        {elsewhere.length ? t.otherCompany(elsewhere.map((shop) => `${shop.name} (${shop.companies.join(', ')})`), company!)
          : shops.length ? t.noMatch(query.trim()) : t.none}</li>}
      {matches.length > shown && <li className="combo-none" role="presentation">{t.more(matches.length - shown)}</li>}
    </ul>}
  </div>
}
