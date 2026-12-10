import { crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { workbook } from './sheet'

/** Reads the stored (uncompressed) files back out of the zip, checking each one's CRC. */
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const files: Record<string, string> = {}
  for (let at = 0; view.getUint32(at, true) === 0x04034b50;) {
    const size = view.getUint32(at + 18, true)
    const nameLength = view.getUint16(at + 26, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength))
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size)
    expect(crc32(data)).toBe(view.getUint32(at + 14, true))
    files[name] = new TextDecoder().decode(data)
    at += 30 + nameLength + size
  }
  return files
}

describe('Excel export (FR-41, FR-43)', () => {
  it('writes a workbook with a bold header, text and money cells', () => {
    const files = unzip(workbook('Ageing report', [['Shop', 'Total'], ['Silva & Sons <Kandy>', { cents: 1_250_050 }]]))
    expect(Object.keys(files)).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml'])
    expect(files['xl/workbook.xml']).toContain('<sheet name="Ageing report"')
    const sheet = files['xl/worksheets/sheet1.xml']
    expect(sheet).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Shop</t>')
    expect(sheet).toContain('Silva &amp; Sons &lt;Kandy&gt;')
    expect(sheet).toContain('<c r="B2" s="2"><v>12500.5</v></c>')
  })
})
