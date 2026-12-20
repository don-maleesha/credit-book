import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { formatDate } from '../domain/format'
import { en } from '../i18n/en'
import type { Bill, Customer } from '../domain/model'
import { pageSizes, setPageSize, usePage } from '../store/pageSize'

export type Status = 'Paid' | 'Partly paid' | 'Pending' | 'Overdue' | 'Cancelled' | 'In hand' | 'Deposited' | 'Cleared' | 'Bounced'
type Tone = 'ok' | 'info' | 'neutral' | 'warn' | 'bad'

// Design spec 3.3 (SRS UX-5): Pending and In hand are grey, Partly paid is blue.
const statusTones: Record<Status, Tone> = {
  Paid: 'ok', Cleared: 'ok',
  'Partly paid': 'info',
  Pending: 'neutral', 'In hand': 'neutral', Cancelled: 'neutral',
  Deposited: 'warn',
  Overdue: 'bad', Bounced: 'bad',
}

export function statusTone(status: Status): Tone {
  return statusTones[status]
}

// The prototype's pill class names.
const pillClass: Record<string, string> = {
  Paid: 'p-paid', 'Partly paid': 'p-partly', Pending: 'p-pending', Overdue: 'p-overdue', Cancelled: 'p-cancelled',
  Received: 'p-received', Deposited: 'p-deposited', Cleared: 'p-cleared', Bounced: 'p-bounced',
}

/** Status pill. Cheques stored as Received show "In hand". */
export function Pill({ status }: { status: string }) {
  return <span className={`pill ${pillClass[status]}`}>{en.status[status] ?? status}</span>
}

/** Marks a required field after its label, in words rather than an asterisk (design spec section 8, Input / select). */
export function Req() {
  return <span className="req">{en.forms.required}</span>
}

export function Co({ name }: { name: string }) {
  return <span className="co">{name}</span>
}

export function CoChips({ names }: { names: string[] }) {
  return <span className="cos-list">{names.map((name) => <Co key={name} name={name} />)}</span>
}

/** FR-32 reminder tag. It never blocks anything. */
export function Blacklisted({ customer, reason }: { customer: Customer; reason?: boolean }) {
  if (!customer.blacklist) return null
  const companies = customer.blacklist.companies?.length ? `: ${customer.blacklist.companies.join(', ')}` : ''
  return <span className="blacklisted">{en.common.blacklisted}{companies}{reason ? ` · ${customer.blacklist.reason}` : ''}</span>
}

/** The small note under a due date (prototype lateTag). */
export function LateTag({ bill }: { bill: Bill }) {
  if (bill.status === 'Cancelled') return null
  if (bill.balance <= 0) return bill.clearing > 0 ? <span className="tag warn">{en.common.chequeNotCleared}</span> : null
  if (bill.late > 0) return <span className="tag bad">{en.common.daysOverdue(bill.late)}</span>
  if (bill.late === 0) return <span className="tag warn">{en.common.dueToday}</span>
  return <span className="tag">{en.common.dueIn(-bill.late)}</span>
}

export const Dash = () => <span className="tag">{en.common.none}</span>

export function DateText({ value }: { value: string | null | undefined }) {
  return <>{value ? formatDate(value) : en.common.none}</>
}

/** Table row that opens a page on click or Enter, like the prototype's data-go rows. */
export function GoRow({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const navigate = useNavigate()
  return <tr className={className ? `go ${className}` : 'go'} tabIndex={0}
    onClick={(event) => { if (!(event.target as HTMLElement).closest('a,button,input,label')) navigate(to) }}
    onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) navigate(to) }}>
    {children}
  </tr>
}

/** Prototype modal: scrim, 620px card, header with ×, form body and footer. Esc and the scrim close it. */
export function Modal({ title, titleId, onClose, onSubmit, message, messageTone, submitLabel, busy, children, danger, focus }: {
  title: string
  titleId: string
  onClose: () => void
  onSubmit: () => void
  message?: string
  messageTone?: 'bad' | 'warn'
  submitLabel: string
  busy?: boolean
  danger?: boolean
  /** Id of the field that gets focus on open, as in the prototype; defaults to the first field. */
  focus?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  // A form with any required field says so at the top (fields can appear later, such as cheque details).
  const [hasRequired, setHasRequired] = useState(false)
  useLayoutEffect(() => { setHasRequired(Boolean(box.current?.querySelector('.modal-b .field .req'))) })
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    (focus ? document.getElementById(focus) : box.current?.querySelector<HTMLElement>('input:not([type=checkbox]):not([readonly]),select,textarea')
      // A question with nothing to fill in starts on Cancel, so Esc works and Enter does no harm.
      ?? box.current?.querySelector<HTMLElement>('.modal-f .btn'))?.focus()
    return () => opener?.focus()
  }, [focus])
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') onClose()
  }
  return <div className="scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }} onKeyDown={onKeyDown}>
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={box}>
      <div className="modal-h"><h2 id={titleId}>{title}</h2><button type="button" aria-label={en.common.close} onClick={onClose}>×</button></div>
      <form noValidate onSubmit={(event) => { event.preventDefault(); if (!busy) onSubmit() }}>
        <div className="modal-b">{hasRequired && <p className="req-note">{en.forms.requiredNote}</p>}{children}</div>
        <div className="modal-f">
          <span className={messageTone === 'warn' ? 'msg warn' : 'msg'} role="alert">{message}</span>
          <button type="button" className="btn" onClick={onClose}>{en.common.cancel}</button>
          {/* Not "disabled": that drops the keyboard focus, and Esc would stop working after a refused save. */}
          <button type="submit" className={danger ? 'btn danger' : 'btn primary'} aria-disabled={busy || undefined}>{busy ? en.forms.save : submitLabel}</button>
        </div>
      </form>
    </div>
  </div>
}

/** Amount typed in rupees ("48500" or "48,500.50") to cents. Returns 0 when empty or invalid. */
export function parseRupees(value: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.replace(/,/g, '').trim())
  if (!match) return 0
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

/** Cents to the value an amount input shows: "48500" or "48500.50". */
export function rupeesInput(cents: number) {
  if (!cents) return ''
  return cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100)
}

/**
 * The page numbers to show, 1-based; null is a gap shown as "…". The first and last pages, and
 * `around` pages either side of the current one, always show: 1 … 5 6 7 … 12. Near either end
 * the run is longer instead (1 2 3 4 5 … 12), so the count of buttons stays the same.
 */
export function pageNumbers(current: number, count: number, around = 1): (number | null)[] {
  const slots = around * 2 + 5
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
  if (count <= slots) return run(1, count)
  if (current <= around + 3) return [...run(1, slots - 2), null, count]
  if (current >= count - around - 2) return [1, null, ...run(count - slots + 3, count)]
  return [1, null, ...run(current - around, current + around), null, count]
}

/**
 * NFR-1: lists come a page at a time. Under every list with rows: "11–20 of 1,234", rows per page,
 * then ‹ Previous, the page numbers (the current one highlighted) and Next ›. On phones the
 * buttons are icons, 44px square, with fewer numbers. top: a compact copy above a long page.
 */
export function Pager({ offset, limit, total, onChange, top, list }: { offset: number; limit: number; total: number; onChange: (offset: number) => void; top?: boolean; list?: string }) {
  if (total === 0) return null
  if (top && Math.min(limit, total - offset) <= 25) return null
  const last = Math.min(offset + limit, total)
  const current = Math.floor(offset / limit) + 1
  const count = Math.max(1, Math.ceil(total / limit))
  const go = (page: number) => onChange((page - 1) * limit)
  const numbers = (around: number, className: string) => <span className={`pager-pages ${className}`}>
    {pageNumbers(current, count, around).map((page, index) => page === null
      ? <span key={'gap' + index} className="pager-gap" aria-hidden="true">…</span>
      : <button key={page} type="button" className={page === current ? 'btn sm pager-page on' : 'btn sm pager-page'}
        aria-label={en.pager.page(page)} aria-current={page === current ? 'page' : undefined} onClick={() => go(page)}>{page}</button>)}
  </span>
  return <nav className={top ? 'pager pager-top' : 'pager'} aria-label={list ? (top ? en.pager.labelTopOf(list) : en.pager.labelOf(list)) : top ? en.pager.labelTop : en.pager.label}>
    <span className="pager-count" role={top ? undefined : 'status'}>{en.pager.range(offset + 1, last, total)}</span>
    {!top && <label className="pager-size">{en.pager.perPage}
      <select value={limit} onChange={(event) => setPageSize(Number(event.target.value))}>
        {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
      </select></label>}
    <span className="pager-nav">
      <button type="button" className="btn sm" disabled={current === 1} aria-label={en.pager.previousPage} onClick={() => go(current - 1)}>
        <span aria-hidden="true">‹</span><span className="pager-word">{en.pager.previous}</span></button>
      {numbers(1, 'pages-wide')}
      {numbers(0, 'pages-narrow')}
      <button type="button" className="btn sm" disabled={current === count} aria-label={en.pager.nextPage} onClick={() => go(current + 1)}>
        <span className="pager-word">{en.pager.next}</span><span aria-hidden="true">›</span></button>
    </span>
  </nav>
}

/**
 * A list that is all on screen already (a report, a statement, a preview), shown a page at a time.
 * Every row stays in the table, so printing prints them all: rows off the page are only hidden
 * on screen (class off-page).
 */
export function usePagedRows(total: number, reset: string, list?: string) {
  return pageOf(usePage(reset), total, list)
}

/** usePagedRows in two halves, for a screen that returns early: usePage first, pageOf once the rows are known. */
export function pageOf({ offset, limit, setOffset }: ReturnType<typeof usePage>, total: number, list?: string) {
  const start = offset < total ? offset : 0
  return {
    /** The class for the row at this index: off-page when it is not on the page in view. */
    rowClass: (index: number, other?: string) => [other, index >= start && index < start + limit ? '' : 'off-page'].filter(Boolean).join(' ') || undefined,
    first: start === 0,
    pager: <Pager offset={start} limit={limit} total={total} onChange={setOffset} list={list} />,
    /** A compact copy for above the table, shown only when the page is long. */
    pagerTop: <Pager offset={start} limit={limit} total={total} onChange={setOffset} top list={list} />,
  }
}

/**
 * The box round a table, which scrolls sideways when the table is wider than the screen. While it
 * scrolls it can be reached with Tab, so the arrow keys scroll it too (WCAG 2.1.1, keyboard).
 */
export function TableWrap({ children, ...rest }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = useState(false)
  const [name, setName] = useState('')
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const check = () => {
      setScrolls(element.scrollWidth > element.clientWidth + 1)
      setName(headingFor(element))
    }
    const observer = new ResizeObserver(check)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    return () => observer.disconnect()
  }, [])
  const label = name ? en.app.scrollTableOf(name) : en.app.scrollTable
  return <div ref={ref} className="tbl-wrap" {...(scrolls ? { tabIndex: 0, role: 'region', 'aria-label': label } : {})} {...rest}>{children}</div>
}

/** The heading a table sits under: the nearest one before it, else its panel's, so each table gets its own name. */
function headingFor(element: HTMLElement) {
  for (let node = element.previousElementSibling; node; node = node.previousElementSibling) {
    if (/^H[1-6]$/.test(node.tagName)) return node.textContent?.trim() ?? ''
  }
  return element.closest('section')?.querySelector('h1, h2, h3')?.textContent?.trim() ?? ''
}

/** Shown in place of a list or page until its data arrives, or when it could not be loaded. */
export function Waiting({ error, retry }: { error?: string; retry?: () => void }) {
  if (error) return <div className="empty"><p role="alert" style={{ margin: '0 0 10px' }}>{error}</p>
    {retry && <button type="button" className="btn" onClick={retry}>{en.app.retry}</button>}</div>
  return <div className="empty" role="status">{en.app.loading}</div>
}
