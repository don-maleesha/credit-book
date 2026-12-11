// FR-47: the opening-balance template, and the check of a filled-in file before anything is saved.
// Three sheets: Shops, Bills (open bills, with what was already paid on them) and Cheques (not yet
// cleared). Columns are found by their heading, so their order does not matter. Every problem is
// listed with its sheet and row, and nothing can be saved while any is left.

import { en } from '../i18n/en'
import type { Customer } from './model'
import type { Sheet } from './sheet'
import { excelDate, type ReadSheet, type Value } from './sheetRead'

const t = en.opening
const c = t.columns

export type OpeningShop = { row: number; name: string; town: string; owner: string; phone: string; route: string; companies: string[]; limit: number; days: number }
export type OpeningBill = { row: number; shop: string; town: string; company: string; no: string; date: string; days: number | null; amount: number; paid: number }
export type OpeningCheque = {
  row: number; shop: string; town: string; company: string; no: string; bank: string; branch: string; date: string
  received: string | null; amount: number; status: 'in_hand' | 'deposited'; deposited: string | null; bills: string[]
}
export type OpeningPlan = { shops: OpeningShop[]; bills: OpeningBill[]; cheques: OpeningCheque[] }
export type OpeningResult = { shops: number; bills: number; payments: number; cheques: number }
export type Problem = { sheet: string; row: number; message: string }
/** A printed bill number already in Credit Book. customer is the shop's id. */
export type ExistingBill = { company: string; no: string; reference: string; customer: string; balance: number }
export type OpeningContext = { companies: string[]; banks: string[]; customers: Customer[]; chequeLength: number; today: string }
export type OpeningCheck = {
  plan: OpeningPlan
  problems: Problem[]
  /** Not problems: shops already in Credit Book, cheques worth more than their bills. */
  notes: Problem[]
  totals: { newShops: number; knownShops: number; bills: number; billAmount: number; paid: number; cheques: number; chequeAmount: number }
}

/** The headings of each sheet, in template order. */
const shopColumns = [c.shop, c.town, c.owner, c.phone, c.route, c.companies, c.limit, c.days]
const billColumns = [c.shop, c.town, c.company, c.billNo, c.billDate, c.days, c.amount, c.paid]
const chequeColumns = [c.shop, c.town, c.company, c.chequeNo, c.bank, c.branch, c.chequeDate, c.received, c.amount, c.status, c.deposited, c.forBills]
const required = new Set<string>([c.shop, c.town, c.companies, c.company, c.billNo, c.billDate, c.amount, c.chequeNo, c.bank, c.chequeDate, c.status, c.forBills])

/** The empty template to download: a sheet of notes, then the three sheets with their headings. */
export function openingTemplate(): Sheet[] {
  return [
    { name: t.sheets.notes, rows: [[t.notesHeading], ...t.notes.map((line) => [line])], widths: [120] },
    { name: t.sheets.shops, rows: [shopColumns], text: [3], widths: [28, 16, 18, 14, 14, 30, 16, 12] },
    { name: t.sheets.bills, rows: [billColumns], text: [3], widths: [28, 16, 18, 16, 14, 12, 14, 16] },
    { name: t.sheets.cheques, rows: [chequeColumns], text: [3, 11], widths: [28, 16, 18, 16, 20, 16, 14, 16, 14, 12, 16, 22] },
  ]
}

const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
const shopKey = (name: string, town: string) => key(name) + '|' + key(town)
const text = (value: Value | undefined) => (value === undefined ? '' : typeof value === 'number' ? String(value) : value.trim())
const list = (value: Value | undefined) => text(value).split(/[,;\n]/).map((item) => item.trim()).filter(Boolean)

/** Rupees as typed (1250, 1,250.50, Rs 1250) to cents; NaN if not a number. */
function cents(value: Value | undefined) {
  if (typeof value === 'number') return Math.round(value * 100)
  const clean = text(value).replace(/^rs\.?/i, '').replace(/[,\s]/g, '')
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : NaN
}

/** A date as Excel keeps it (a number) or as typed: 2026-11-05, 05/11/2026, 5-11-2026 or 5.11.2026 (day first). */
function date(value: Value | undefined): string | null {
  if (typeof value === 'number') return value > 0 && value < 2_958_466 ? excelDate(value) : null
  const typed = text(value)
  let match = typed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const [year, month, day] = match ? [match[1], match[2], match[3]]
    : (match = typed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)) ? [match[3], match[2], match[1]] : ['', '', '']
  if (!year) return null
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  const check = new Date(iso + 'T00:00:00Z')
  return !Number.isNaN(check.getTime()) && check.toISOString().slice(0, 10) === iso ? iso : null
}

function wholeNumber(value: Value | undefined) {
  const typed = text(value)
  return /^\d+$/.test(typed) ? Number(typed) : NaN
}

/** The rows of a sheet as objects keyed by heading; blank rows are left out. Row numbers are as in Excel. */
function records(sheet: ReadSheet | undefined, columns: string[], problems: Problem[]) {
  if (!sheet) return []
  const header = (sheet.rows[0] ?? []).map((cell) => key(text(cell)))
  const at = new Map(columns.map((name) => [name, header.indexOf(key(name))]))
  const missing = columns.filter((name) => required.has(name) && at.get(name)! < 0)
  if (missing.length) {
    problems.push({ sheet: sheet.name, row: 1, message: t.missingColumns(missing) })
    return []
  }
  return sheet.rows.slice(1).flatMap((cells, index) => {
    if (!cells.some((cell) => text(cell) !== '')) return []
    const get = (name: string) => { const column = at.get(name)!; return column < 0 ? undefined : cells[column] }
    return [{ row: index + 2, get }]
  })
}

/** Printed bill numbers the file names, to ask Credit Book which already exist. */
export function openingLookups(sheets: ReadSheet[]) {
  const find = (name: string) => sheets.find((sheet) => key(sheet.name) === key(name))
  const ignored: Problem[] = []
  const pairs = [
    ...records(find(t.sheets.bills), billColumns, ignored).map(({ get }) => [text(get(c.company)), text(get(c.billNo))]),
    ...records(find(t.sheets.cheques), chequeColumns, ignored).flatMap(({ get }) => list(get(c.forBills)).map((no) => [text(get(c.company)), no])),
  ]
  const seen = new Set<string>()
  return pairs.filter(([company, no]) => company && no && !seen.has(company + '|' + no) && seen.add(company + '|' + no))
    .map(([company, no]) => ({ company, no }))
}

export function checkOpening(sheets: ReadSheet[], context: OpeningContext, existing: ExistingBill[]): OpeningCheck {
  const problems: Problem[] = []
  const notes: Problem[] = []
  const plan: OpeningPlan = { shops: [], bills: [], cheques: [] }
  const find = (name: string) => sheets.find((sheet) => key(sheet.name) === key(name))
  const sheetsFound = [t.sheets.shops, t.sheets.bills, t.sheets.cheques].filter((name) => find(name))
  if (!sheetsFound.length) problems.push({ sheet: '', row: 0, message: t.notTemplate })

  const company = (typed: string) => context.companies.find((name) => key(name) === key(typed))
  // Shops in Credit Book and in this file, by name and town, with the companies each deals with.
  const known = new Map(context.customers.map((customer) => [shopKey(customer.name, customer.town), customer]))
  const shops = new Map<string, { name: string; companies: Set<string>; days: number; id?: string }>()
  for (const customer of context.customers) shops.set(shopKey(customer.name, customer.town), { name: customer.name, companies: new Set(customer.companies), days: customer.days, id: customer.id })
  let newShops = 0
  let knownShops = 0

  const shopSheet = t.sheets.shops
  const seenShops = new Set<string>()
  for (const { row, get } of records(find(shopSheet), shopColumns, problems)) {
    const say = (message: string) => problems.push({ sheet: shopSheet, row, message })
    const name = text(get(c.shop))
    const town = text(get(c.town))
    const typedCompanies = list(get(c.companies))
    const companies = typedCompanies.map(company)
    const limit = text(get(c.limit)) ? cents(get(c.limit)) : 0
    const days = text(get(c.days)) ? wholeNumber(get(c.days)) : 30
    if (!name || !town) say(t.shopNameTown)
    const unknown = typedCompanies.filter((_, index) => !companies[index])
    if (!typedCompanies.length) say(t.noCompanies)
    if (unknown.length) say(t.unknownCompanies(unknown, context.companies))
    if (Number.isNaN(limit) || limit < 0) say(t.badMoney(c.limit))
    if (Number.isNaN(days) || days > 3650) say(t.badDays)
    const id = shopKey(name, town)
    if (name && town && seenShops.has(id)) say(t.shopTwice)
    seenShops.add(id)
    if (!name || !town) continue
    const existingShop = known.get(id)
    if (existingShop) {
      knownShops++
      notes.push({ sheet: shopSheet, row, message: t.shopKnown(existingShop.name, existingShop.town) })
    } else newShops++
    const entry = shops.get(id) ?? { name, companies: new Set<string>(), days: Number.isNaN(days) ? 30 : days }
    for (const name of companies) if (name) entry.companies.add(name)
    shops.set(id, entry)
    plan.shops.push({ row, name, town, owner: text(get(c.owner)), phone: text(get(c.phone)), route: text(get(c.route)),
      companies: companies.filter((name): name is string => Boolean(name)), limit, days })
  }

  const before = new Map(existing.map((bill) => [key(bill.company) + '|' + bill.no, bill]))
  // Bills in this file, with what is left on each after what was already paid and the cheques above it.
  const fileBills = new Map<string, { shop: string; left: number }>()
  /** Finds the shop and company of a row; says what is wrong if either is not known. */
  function party(sheet: string, row: number, get: (name: string) => Value | undefined) {
    const name = text(get(c.shop))
    const town = text(get(c.town))
    const typed = text(get(c.company))
    const shop = shops.get(shopKey(name, town))
    const supplier = company(typed)
    if (!name || !town) problems.push({ sheet, row, message: t.shopNameTown })
    else if (!shop) problems.push({ sheet, row, message: t.unknownShop(name, town) })
    if (!typed) problems.push({ sheet, row, message: t.required(c.company) })
    else if (!supplier) problems.push({ sheet, row, message: t.unknownCompanies([typed], context.companies) })
    else if (shop && !shop.companies.has(supplier)) problems.push({ sheet, row, message: t.notDealing(shop.name, supplier) })
    return { name, town, shop, supplier, id: shopKey(name, town) }
  }

  const billSheet = t.sheets.bills
  let billAmount = 0
  let paidTotal = 0
  for (const { row, get } of records(find(billSheet), billColumns, problems)) {
    const say = (message: string) => problems.push({ sheet: billSheet, row, message })
    const { name, town, shop, supplier, id } = party(billSheet, row, get)
    const no = text(get(c.billNo))
    const issued = date(get(c.billDate))
    const days = text(get(c.days)) ? wholeNumber(get(c.days)) : null
    const amount = cents(get(c.amount))
    const paid = text(get(c.paid)) ? cents(get(c.paid)) : 0
    if (!no) say(t.required(c.billNo))
    if (!text(get(c.billDate))) say(t.required(c.billDate))
    else if (!issued) say(t.badDate(c.billDate))
    else if (issued > context.today) say(t.future(c.billDate))
    if (days !== null && (Number.isNaN(days) || days > 3650)) say(t.badDays)
    if (Number.isNaN(amount) || amount <= 0) say(t.badMoney(c.amount))
    if (Number.isNaN(paid) || paid < 0) say(t.badMoney(c.paid))
    else if (amount > 0 && paid >= amount) say(t.paidTooMuch)
    if (supplier && no) {
      const billKey = key(supplier) + '|' + no
      const earlier = before.get(billKey)
      if (earlier) say(t.billExists(no, supplier, earlier.reference))
      else if (fileBills.has(billKey)) say(t.billTwice(no, supplier))
      else fileBills.set(billKey, { shop: id, left: Math.max(0, amount - paid) })
    }
    if (!shop || !supplier || !no || !issued || Number.isNaN(amount) || Number.isNaN(paid)) continue
    billAmount += amount
    paidTotal += paid
    plan.bills.push({ row, shop: name, town, company: supplier, no, date: issued, days, amount, paid })
  }

  const chequeSheet = t.sheets.cheques
  let chequeAmount = 0
  const seenCheques = new Set<string>()
  for (const { row, get } of records(find(chequeSheet), chequeColumns, problems)) {
    const say = (message: string) => problems.push({ sheet: chequeSheet, row, message })
    const { name, town, shop, supplier, id } = party(chequeSheet, row, get)
    // Excel drops leading zeros from a number, so a short number is padded back.
    const typedNo = text(get(c.chequeNo)).replace(/\s+/g, '')
    const no = /^\d+$/.test(typedNo) && typedNo.length <= context.chequeLength ? typedNo.padStart(context.chequeLength, '0') : ''
    const bank = context.banks.find((item) => key(item) === key(text(get(c.bank))))
    const dated = date(get(c.chequeDate))
    const received = text(get(c.received)) ? date(get(c.received)) : null
    const amount = cents(get(c.amount))
    const typedStatus = key(text(get(c.status)))
    const status = typedStatus === 'inhand' || typedStatus === 'received' ? 'in_hand' : typedStatus === 'deposited' ? 'deposited' : null
    const deposited = text(get(c.deposited)) ? date(get(c.deposited)) : null
    const numbers = [...new Set(list(get(c.forBills)))]
    if (!no) say(t.badChequeNo(context.chequeLength))
    if (!text(get(c.bank))) say(t.required(c.bank))
    else if (!bank) say(t.unknownBank(text(get(c.bank))))
    if (!text(get(c.chequeDate))) say(t.required(c.chequeDate))
    else if (!dated) say(t.badDate(c.chequeDate))
    if (text(get(c.received)) && !received) say(t.badDate(c.received))
    else if (received && received > context.today) say(t.future(c.received))
    if (Number.isNaN(amount) || amount <= 0) say(t.badMoney(c.amount))
    if (!status) say(t.badStatus)
    if (text(get(c.deposited)) && !deposited) say(t.badDate(c.deposited))
    else if (status === 'deposited' && dated) {
      const on = deposited ?? context.today
      if (on > context.today || on < dated) say(t.badDeposit)
    } else if (status === 'in_hand' && deposited) say(t.depositedInHand)
    if (no && bank) {
      const chequeKey = no + '|' + key(bank)
      if (seenCheques.has(chequeKey)) say(t.chequeTwice(no, bank))
      seenCheques.add(chequeKey)
    }
    if (!numbers.length) say(t.required(c.forBills))
    // The cheque is put on its bills oldest first, as in Record payment; it needs some balance to go on.
    let room = 0
    const targets: { left: number }[] = []
    for (const number of numbers) {
      if (!supplier) break
      const inFile = fileBills.get(key(supplier) + '|' + number)
      const earlier = before.get(key(supplier) + '|' + number)
      if (inFile && inFile.shop === id) { targets.push(inFile); room += inFile.left }
      else if (earlier && shop?.id === earlier.customer) { const target = { left: earlier.balance }; targets.push(target); room += target.left }
      else say(t.unknownBill(number, name, supplier))
    }
    if (targets.length === numbers.length && numbers.length && !Number.isNaN(amount) && amount > 0) {
      if (room <= 0) say(t.nothingLeft)
      else if (amount > room) notes.push({ sheet: chequeSheet, row, message: t.leavesCredit })
      let rest = amount
      for (const target of targets) { const used = Math.min(rest, target.left); target.left -= used; rest -= used }
    }
    if (!shop || !supplier || !no || !bank || !dated || !status || Number.isNaN(amount)) continue
    chequeAmount += amount
    plan.cheques.push({ row, shop: name, town, company: supplier, no, bank, branch: text(get(c.branch)), date: dated, received,
      amount, status, deposited: status === 'deposited' ? deposited : null, bills: numbers })
  }

  if (sheetsFound.length && !plan.shops.length && !plan.bills.length && !plan.cheques.length && !problems.length) {
    problems.push({ sheet: '', row: 0, message: t.empty })
  }
  return {
    plan, problems, notes,
    totals: { newShops, knownShops, bills: plan.bills.length, billAmount, paid: paidTotal, cheques: plan.cheques.length, chequeAmount },
  }
}
