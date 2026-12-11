import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import type { Customer } from './model'
import { checkOpening, openingLookups, openingTemplate, type ExistingBill, type OpeningContext } from './opening'
import { workbookOf } from './sheet'
import { readWorkbook, type ReadSheet, type Value } from './sheetRead'

const c = en.opening.columns
const today = '2026-12-10'
const lake: Customer = { id: '7', name: 'Lake Road Stores', town: 'Kandy', owner: '', phone: '', route: '', limit: 0, days: 30, companies: ['Raigam'] }
const context: OpeningContext = { companies: ['Raigam', 'Wijaya Products'], banks: ['Bank of Ceylon', 'Sampath Bank'], customers: [lake], chequeLength: 6, today }
const shopsHead = [c.shop, c.town, c.owner, c.phone, c.route, c.companies, c.limit, c.days]
const billsHead = [c.shop, c.town, c.company, c.billNo, c.billDate, c.days, c.amount, c.paid]
const chequesHead = [c.shop, c.town, c.company, c.chequeNo, c.bank, c.branch, c.chequeDate, c.received, c.amount, c.status, c.deposited, c.forBills]
const file = (shops: Value[][], bills: Value[][], cheques: Value[][]): ReadSheet[] => [
  { name: 'How to fill', rows: [['notes']] },
  { name: 'Shops', rows: [shopsHead, ...shops] },
  { name: 'Bills', rows: [billsHead, ...bills] },
  { name: 'Cheques', rows: [chequesHead, ...cheques] },
]

describe('opening-balance template (FR-47)', () => {
  it('downloads as a workbook whose headings read back as the template', async () => {
    const sheets = await readWorkbook(workbookOf(openingTemplate()))
    expect(sheets.map((sheet) => sheet.name)).toEqual(['How to fill', 'Shops', 'Bills', 'Cheques'])
    expect(sheets.slice(1).map((sheet) => sheet.rows)).toEqual([[shopsHead], [billsHead], [chequesHead]])
    expect(checkOpening(sheets, context, []).problems).toEqual([{ sheet: '', row: 0, message: en.opening.empty }])
  })

  it('turns a filled template into a plan, whatever the column order, case or date style', () => {
    const shops = [
      ['Central Grocers', 'Matale', 'Nimal', '0771234567', 'North', 'raigam, Wijaya Products', '50,000', 45],
      [],
      ['lake road stores', 'KANDY', '', '', '', 'Wijaya Products', '', ''],
    ]
    const bills = [
      ['Central Grocers', 'Matale', 'Raigam', 'RG-1043', 46314, '', 'Rs 1,000', 400],
      ['Lake Road Stores', 'Kandy', 'Wijaya Products', 'WP-78', '05/11/2026', 7, 300, ''],
    ]
    const cheques = [
      // 12345 lost its leading zero in Excel.
      ['Central Grocers', 'Matale', 'Raigam', 12345, 'bank of ceylon', 'Matale', '2026-12-08', '07/12/2026', 650.5, 'Deposited', '09.12.2026', 'RG-1043'],
      ['Lake Road Stores', 'Kandy', 'Wijaya Products', '000777', 'Sampath Bank', '', '2027-01-05', '', 100, 'in hand', '', 'WP-78'],
    ]
    const sheets = file(shops, bills, cheques)
    // Headings in a different order still work.
    sheets[2] = { name: 'bills', rows: [[c.amount, ...billsHead.filter((name) => name !== c.amount)],
      ...bills.map((row) => [row[6], ...row.filter((_, index) => index !== 6)])] }
    const check = checkOpening(sheets, context, [])
    expect(check.problems).toEqual([])
    expect(check.notes).toEqual([
      { sheet: 'Shops', row: 4, message: en.opening.shopKnown('Lake Road Stores', 'Kandy') },
      { sheet: 'Cheques', row: 2, message: en.opening.leavesCredit },
    ])
    expect(check.plan).toEqual({
      shops: [
        { row: 2, name: 'Central Grocers', town: 'Matale', owner: 'Nimal', phone: '0771234567', route: 'North', companies: ['Raigam', 'Wijaya Products'], limit: 5_000_000, days: 45 },
        { row: 4, name: 'lake road stores', town: 'KANDY', owner: '', phone: '', route: '', companies: ['Wijaya Products'], limit: 0, days: 30 },
      ],
      bills: [
        { row: 2, shop: 'Central Grocers', town: 'Matale', company: 'Raigam', no: 'RG-1043', date: '2026-10-19', days: null, amount: 100_000, paid: 40_000 },
        { row: 3, shop: 'Lake Road Stores', town: 'Kandy', company: 'Wijaya Products', no: 'WP-78', date: '2026-11-05', days: 7, amount: 30_000, paid: 0 },
      ],
      cheques: [
        { row: 2, shop: 'Central Grocers', town: 'Matale', company: 'Raigam', no: '012345', bank: 'Bank of Ceylon', branch: 'Matale', date: '2026-12-08',
          received: '2026-12-07', amount: 65_050, status: 'deposited', deposited: '2026-12-09', bills: ['RG-1043'] },
        { row: 3, shop: 'Lake Road Stores', town: 'Kandy', company: 'Wijaya Products', no: '000777', bank: 'Sampath Bank', branch: '', date: '2027-01-05',
          received: null, amount: 10_000, status: 'in_hand', deposited: null, bills: ['WP-78'] },
      ],
    })
    expect(check.totals).toEqual({ newShops: 1, knownShops: 1, bills: 2, billAmount: 130_000, paid: 40_000, cheques: 2, chequeAmount: 75_050 })
  })

  it('lists every problem with its sheet and row', () => {
    const existing: ExistingBill[] = [{ company: 'Raigam', no: 'RG-1', reference: 'BL-000009', customer: '7', balance: 0 }]
    const check = checkOpening(file(
      [
        ['Hill Top', '', '', '', '', 'Prima', '-5', 'ten'],
        ['Central Grocers', 'Matale', '', '', '', 'Raigam', '', ''],
        ['central grocers', 'matale', '', '', '', 'Raigam', '', ''],
      ],
      [
        ['Lake Road Stores', 'Kandy', 'Raigam', 'RG-1', '01/12/2026', '', 100, ''],
        ['Lake Road Stores', 'Kandy', 'Wijaya Products', 'WP-1', '31/02/2026', '', 'abc', ''],
        ['Central Grocers', 'Matale', 'Raigam', 'RG-2', '2027-01-01', '', 100, 100],
        ['Central Grocers', 'Matale', 'Raigam', 'RG-2', '2026-12-01', '', 100, ''],
        ['Nowhere', 'Galle', 'Raigam', 'RG-3', '2026-12-01', '', 100, ''],
      ],
      [
        ['Central Grocers', 'Matale', 'Raigam', '1234567', 'HSBC', '', 'x', '2026-12-20', 0, 'Cleared', '', ''],
        ['Central Grocers', 'Matale', 'Raigam', '111111', 'Sampath Bank', '', '2026-12-12', '', 50, 'Deposited', '', 'RG-2, RG-404'],
        ['Lake Road Stores', 'Kandy', 'Raigam', '222222', 'Sampath Bank', '', '2026-12-01', '', 50, 'In hand', '2026-12-02', 'RG-1'],
      ],
    ), context, existing)
    const o = en.opening
    expect(check.problems).toEqual([
      { sheet: 'Shops', row: 2, message: o.shopNameTown },
      { sheet: 'Shops', row: 2, message: o.unknownCompanies(['Prima'], context.companies) },
      { sheet: 'Shops', row: 2, message: o.badMoney(c.limit) },
      { sheet: 'Shops', row: 2, message: o.badDays },
      { sheet: 'Shops', row: 4, message: o.shopTwice },
      { sheet: 'Bills', row: 2, message: o.billExists('RG-1', 'Raigam', 'BL-000009') },
      { sheet: 'Bills', row: 3, message: o.notDealing('Lake Road Stores', 'Wijaya Products') },
      { sheet: 'Bills', row: 3, message: o.badDate(c.billDate) },
      { sheet: 'Bills', row: 3, message: o.badMoney(c.amount) },
      { sheet: 'Bills', row: 4, message: o.future(c.billDate) },
      { sheet: 'Bills', row: 4, message: o.paidTooMuch },
      { sheet: 'Bills', row: 5, message: o.billTwice('RG-2', 'Raigam') },
      { sheet: 'Bills', row: 6, message: o.unknownShop('Nowhere', 'Galle') },
      { sheet: 'Cheques', row: 2, message: o.badChequeNo(6) },
      { sheet: 'Cheques', row: 2, message: o.unknownBank('HSBC') },
      { sheet: 'Cheques', row: 2, message: o.badDate(c.chequeDate) },
      { sheet: 'Cheques', row: 2, message: o.future(c.received) },
      { sheet: 'Cheques', row: 2, message: o.badMoney(c.amount) },
      { sheet: 'Cheques', row: 2, message: o.badStatus },
      { sheet: 'Cheques', row: 2, message: o.required(c.forBills) },
      { sheet: 'Cheques', row: 3, message: o.badDeposit },
      { sheet: 'Cheques', row: 3, message: o.unknownBill('RG-404', 'Central Grocers', 'Raigam') },
      { sheet: 'Cheques', row: 4, message: o.depositedInHand },
      { sheet: 'Cheques', row: 4, message: o.nothingLeft },
    ])
  })

  it('names a missing heading, and a file that is not the template', () => {
    expect(checkOpening([{ name: 'Bills', rows: [[c.shop, c.town, c.company, c.billDate, c.amount]] }], context, []).problems)
      .toEqual([{ sheet: 'Bills', row: 1, message: en.opening.missingColumns([c.billNo]) }])
    expect(checkOpening([{ name: 'Sheet1', rows: [['a']] }], context, []).problems)
      .toEqual([{ sheet: '', row: 0, message: en.opening.notTemplate }])
  })

  it('asks Credit Book about each printed bill number once', () => {
    expect(openingLookups(file([], [['A', 'B', 'Raigam', 'RG-1', '', '', '', '']],
      [['A', 'B', 'Raigam', '1', 'X', '', '', '', '', '', '', 'RG-1, RG-2']]))).toEqual([{ company: 'Raigam', no: 'RG-1' }, { company: 'Raigam', no: 'RG-2' }])
  })
})
