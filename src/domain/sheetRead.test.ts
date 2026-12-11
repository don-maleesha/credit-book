import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { workbookOf } from './sheet'
import { excelDate, readWorkbook } from './sheetRead'

describe('reading .xlsx files (FR-47)', () => {
  it('reads a compressed workbook saved by LibreOffice: shared text, numbers and dates', async () => {
    const bytes = new Uint8Array(readFileSync(new URL('./fixtures/libreoffice-bills.xlsx', import.meta.url)))
    const [sheet, ...others] = await readWorkbook(bytes)
    expect(others).toEqual([])
    expect(sheet.name).toBe('Bills')
    expect(sheet.rows).toEqual([
      ['Shop name', 'Town', 'Company', 'Bill number', 'Bill date', 'Credit days', 'Amount (Rs)', 'Already paid (Rs)'],
      // An empty cell inside a row is '' and a row ends at its last value.
      ['Lake Road Stores', 'Kandy', 'Raigam', 'RG-1043', 46314, '', 18500, 5000.5],
      // Excel and LibreOffice turn 0012 into the number 12 unless the column is text.
      ['Silva & Sons, "Main"', 'Galle', 'Raigam', 12, 46153, 45, 1250.75],
    ])
    expect(excelDate(46314)).toBe('2026-10-19')
  })

  it('reads back every sheet this app writes, in order', async () => {
    const bytes = workbookOf([
      { name: 'Shops', rows: [['Shop name', 'Credit limit (Rs)'], ['A & B <Stores>', { cents: 1_234_50 }]], text: [0] },
      { name: 'Bills', rows: [['Bill number'], [''], ['RG-1']] },
    ])
    expect(await readWorkbook(bytes)).toEqual([
      { name: 'Shops', rows: [['Shop name', 'Credit limit (Rs)'], ['A & B <Stores>', 1234.5]] },
      { name: 'Bills', rows: [['Bill number'], [''], ['RG-1']] },
    ])
  })

  it('refuses a file that is not a workbook', async () => {
    await expect(readWorkbook(new TextEncoder().encode('Shop name,Town\nA,B'))).rejects.toThrow()
  })

  it('turns Excel day numbers into dates', () => {
    expect([excelDate(1), excelDate(61), excelDate(46_000)]).toEqual(['1899-12-31', '1900-03-01', '2025-12-09'])
  })
})
