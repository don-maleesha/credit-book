// Sample data for the demo mode: a faithful port of seedData() in docs/credit-book-prototype.html,
// so the demo shows the same shops, bills, payments and cheques as the agreed prototype.
// Amounts are converted to cents. Each bill also gets a system reference (FR-11).
import { addDays, daysBetween, type BillRecord, type Customer, type Payment } from '../domain/model'

export const demoToday = '2026-11-28'
export const demoCompanies = ['Raigam', 'Wijaya Products', 'Prima', 'Samahan']
export const demoBanks = ['Bank of Ceylon', "People's Bank", 'Commercial Bank', 'Sampath Bank', 'HNB', 'Seylan Bank', 'NSB']
export const demoRoutes = ['Route 1 · Kurunegala town', 'Route 2 · Wariyapola', 'Route 3 · Kuliyapitiya', 'Route 4 · Polgahawela', 'Route 5 · Puttalam']
const prefix: Record<string, string> = { Raigam: 'RG', 'Wijaya Products': 'WP', Prima: 'PR', Samahan: 'SM' }

const all = demoCompanies
export function demoCustomers(): Customer[] {
  const rows: [string, string, string, string, string, string, number, number, string[]][] = [
    ['C01', 'Sampath Stores', 'Kurunegala', 'K. Sampath', '077 412 3388', demoRoutes[0], 450000, 30, all],
    ['C02', 'New Rasika Stores', 'Kuliyapitiya', 'R. Perera', '071 228 9045', demoRoutes[2], 300000, 30, ['Raigam', 'Prima', 'Samahan']],
    ['C03', 'Fathima Grocery', 'Puttalam', 'M. Rizwan', '075 663 1207', demoRoutes[4], 250000, 45, ['Raigam', 'Wijaya Products']],
    ['C04', 'Jayasinghe Trade Centre', 'Wariyapola', 'S. Jayasinghe', '077 905 4412', demoRoutes[1], 600000, 45, all],
    ['C05', 'Lak Sevana Mini Mart', 'Mawathagama', 'D. Wickramasinghe', '070 331 8826', demoRoutes[0], 200000, 30, ['Wijaya Products', 'Prima', 'Samahan']],
    ['C06', 'Sri Murugan Stores', 'Chilaw', 'P. Selvaraj', '076 554 2190', demoRoutes[4], 350000, 30, ['Raigam', 'Wijaya Products', 'Prima']],
    ['C07', 'Ruwan Food City', 'Polgahawela', 'Ruwan Bandara', '072 418 7730', demoRoutes[3], 500000, 60, all],
    ['C08', 'Dilini Super', 'Narammala', 'Dilini Herath', '071 902 5561', demoRoutes[2], 220000, 30, ['Wijaya Products', 'Prima']],
    ['C09', 'Ananda Wholesale', 'Kurunegala', 'A. Gunaratne', '077 640 1185', demoRoutes[0], 800000, 45, all],
    ['C10', 'Nuwan Grocery', 'Ibbagamuwa', 'Nuwan Silva', '078 213 6604', demoRoutes[1], 180000, 30, ['Raigam', 'Samahan']],
    ['C11', 'Gamini Stores', 'Melsiripura', 'G. Rathnayake', '075 772 0934', demoRoutes[1], 260000, 30, ['Raigam', 'Prima']],
    ['C12', 'Al-Ameen Traders', 'Alawwa', 'A. Nazeer', '077 318 4479', demoRoutes[3], 400000, 45, ['Wijaya Products', 'Prima', 'Samahan']],
  ]
  const customers: Customer[] = rows.map(([id, name, town, owner, phone, route, limit, days, companies]) =>
    ({ id, name, town, owner, phone, route, limit: limit * 100, days, companies: [...companies] }))
  // FR-32 sample: one blacklisted shop, so the red tag can be seen in the demo.
  customers[10] = { ...customers[10], blacklist: { reason: 'Cheques returned twice' } }
  return customers
}

/** Prototype seedData(), step for step, so the random sequence gives the same records. */
export function demoLedger(customers: Customer[]) {
  let seed = 20261128
  const rnd = () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1))
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const today = demoToday
  const byId = (id: string) => customers.find((customer) => customer.id === id)!

  type Seed = { no: string; company: string; customer: string; date: string; due: string; amount: number }
  const bills: Seed[] = []
  const payments: Payment[] = []
  for (let index = 0; index < 64; index++) {
    const customer = pick(customers.slice(0, 12))
    const company = pick(customer.companies)
    const date = addDays(today, -(1 + Math.round(Math.pow(rnd(), 1.5) * 112)))
    const amount = Math.round((rnd() * rnd() * 190000 + 9000) / 10) * 10
    bills.push({ no: '', company, customer: customer.id, date, due: addDays(date, customer.days), amount })
  }
  bills.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const counters: Record<string, number> = { RG: 24310, WP: 11820, PR: 30455, SM: 6702 }
  bills.forEach((bill) => { const p = prefix[bill.company]; counters[p] += ri(1, 4); bill.no = p + '-' + counters[p] })

  let pid = 1
  let chequeBase = 402100
  const nextId = () => 'P' + String(pid++).padStart(3, '0')
  for (const bill of bills) {
    const customer = byId(bill.customer)
    const age = daysBetween(today, bill.date)
    const p = rnd()
    let share = 0
    if (age > customer.days + 10) share = p < .8 ? 1 : p < .93 ? ri(30, 75) / 100 : 0
    else if (age > customer.days - 12) share = p < .5 ? 1 : p < .7 ? ri(25, 70) / 100 : 0
    else share = p < .14 ? 1 : p < .32 ? ri(20, 60) / 100 : 0
    if (!share) continue
    const amount = share === 1 ? bill.amount : Math.round(bill.amount * share / 100) * 100
    const paidOn = addDays(bill.date, Math.min(age - 1 < 3 ? Math.max(age - 1, 0) : ri(3, Math.min(age - 1, customer.days + 15)), age))
    const isCheque = rnd() < .46
    const payment: Payment = {
      id: nextId(), date: paidOn, customer: bill.customer, company: bill.company,
      method: isCheque ? 'Cheque' : 'Cash', amount, alloc: [{ bill: bill.no, amount }],
    }
    if (isCheque) {
      const postDated = rnd() < .4 ? ri(5, 32) : 0
      const chequeDate = addDays(paidOn, postDated)
      const no = String(chequeBase += ri(7, 90)).padStart(6, '0')
      const cheque: Payment['cheque'] = { no, bank: pick(demoBanks), date: chequeDate, status: 'Received' }
      const since = daysBetween(today, chequeDate)
      if (since >= 4) { cheque.status = 'Cleared'; cheque.deposited = addDays(chequeDate, ri(0, 2)); cheque.cleared = addDays(cheque.deposited, 2) }
      else if (since >= 1 && rnd() < .6) { cheque.status = 'Deposited'; cheque.deposited = chequeDate }
      payment.cheque = cheque
    }
    payments.push(payment)
  }
  // Two bounced cheques, as happens in real life.
  const cleared = payments.filter((p) => p.cheque?.status === 'Cleared' && daysBetween(today, p.cheque.cleared!) < 40)
  ;[cleared[1], cleared[Math.floor(cleared.length / 2)]].filter(Boolean).forEach((p, index) => {
    const cheque = p.cheque!
    cheque.status = 'Bounced'; cheque.bounced = cheque.cleared; delete cheque.cleared
    cheque.reason = index ? 'Payment stopped' : 'Refer to drawer'
  })
  // Recent cheques still in hand or at the bank, including post-dated ones.
  const paidNos = new Set(payments.map((p) => p.alloc[0].bill))
  const fresh = bills.filter((bill) => !paidNos.has(bill.no) && daysBetween(today, bill.date) <= 50).reverse()
  const recent: [number, 'Received' | 'Deposited'][] = [[-2, 'Received'], [0, 'Received'], [1, 'Received'], [3, 'Received'], [6, 'Received'], [14, 'Received'], [24, 'Received'], [-1, 'Deposited'], [-2, 'Deposited']]
  recent.forEach(([offset, status], index) => {
    const bill = fresh[index]
    if (!bill) return
    const amount = index % 3 === 0 ? Math.round(bill.amount * .5 / 100) * 100 : bill.amount
    const cheque: Payment['cheque'] = { no: String(chequeBase += ri(7, 90)).padStart(6, '0'), bank: pick(demoBanks), date: addDays(today, offset), status }
    if (status === 'Deposited') cheque.deposited = addDays(today, offset)
    const received = addDays(today, Math.min(offset, 0) - ri(1, 6))
    payments.push({
      id: nextId(), date: bill.date > received ? bill.date : received, customer: bill.customer, company: bill.company,
      method: 'Cheque', amount, alloc: [{ bill: bill.no, amount }], cheque,
    })
  })

  // System references in date order, and printed numbers kept as typed.
  const refByNo = new Map<string, string>()
  const records: BillRecord[] = bills.map((bill, index) => {
    const ref = 'BL-' + String(index + 1).padStart(6, '0')
    refByNo.set(bill.no, ref)
    return { ...bill, ref, amount: bill.amount * 100 }
  })
  for (const payment of payments) {
    payment.amount *= 100
    payment.alloc = payment.alloc.map((a) => ({ bill: refByNo.get(a.bill)!, amount: a.amount * 100 }))
  }
  return { bills: records, payments, nextPayment: pid }
}
