import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { workbookOf } from './sheet'
import { excelDate, maxFileBytes, maxUnzippedBytes, readWorkbook, TooBigError } from './sheetRead'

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

  it('refuses a file over 10 MB without unzipping it', async () => {
    await expect(readWorkbook(new Uint8Array(maxFileBytes + 1))).rejects.toBeInstanceOf(TooBigError)
  })

  it('stops a small file that unzips to too much (a zip bomb), even when the zip lies about the size', async () => {
    // 51 MB of zeros packs into about 50 KB.
    const zeros = new Uint8Array(maxUnzippedBytes + 1024 * 1024)
    const packed = new Uint8Array(await new Response(new Blob([zeros]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
    expect(packed.length).toBeLessThan(maxFileBytes)
    await expect(readWorkbook(zipOf('xl/worksheets/sheet1.xml', packed, 1000))).rejects.toBeInstanceOf(TooBigError)
  })

  it('turns Excel day numbers into dates', () => {
    expect([excelDate(1), excelDate(61), excelDate(46_000)]).toEqual(['1899-12-31', '1900-03-01', '2025-12-09'])
  })
})

/** A one-file zip of already-deflated data, claiming whatever unpacked size it is given. */
function zipOf(name: string, deflated: Uint8Array, claimedSize: number) {
  const path = new TextEncoder().encode(name)
  const local = new DataView(new ArrayBuffer(30))
  local.setUint32(0, 0x04034b50, true); local.setUint16(8, 8, true); local.setUint32(18, deflated.length, true)
  local.setUint32(22, claimedSize, true); local.setUint16(26, path.length, true)
  const central = new DataView(new ArrayBuffer(46))
  central.setUint32(0, 0x02014b50, true); central.setUint16(10, 8, true); central.setUint32(20, deflated.length, true)
  central.setUint32(24, claimedSize, true); central.setUint16(28, path.length, true)
  const centralAt = 30 + path.length + deflated.length
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true)
  end.setUint32(12, 46 + path.length, true); end.setUint32(16, centralAt, true)
  const parts = [new Uint8Array(local.buffer), path, deflated, new Uint8Array(central.buffer), path, new Uint8Array(end.buffer)]
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}
