// FR-47: reads the sheets of an .xlsx file saved by Excel, LibreOffice or Google Sheets, so the
// app needs no spreadsheet library. An .xlsx file is a zip of XML files: the workbook lists the
// sheets, each sheet lists its cells, and most text sits in one shared list (sharedStrings.xml).
// Only values are read: formulas give their last saved result; formatting is ignored.

/** A cell value: text as typed, or a number (Excel keeps dates as numbers: days since 30/12/1899). */
export type Value = string | number
export type ReadSheet = { name: string; rows: Value[][] }

const decoder = new TextDecoder()

// Limits, so a huge file or a "zip bomb" (a small file that unzips to gigabytes) cannot freeze the
// browser. A filled template with thousands of shops is well under 1 MB.
export const maxFileBytes = 10 * 1024 * 1024
export const maxUnzippedBytes = 50 * 1024 * 1024
/** Thrown when a file is over the limits, so the screen can say so instead of "could not be read". */
export class TooBigError extends Error {
  constructor() { super('too big') }
}

/** The files in a zip, by path. Compressed entries are inflated with the browser's DecompressionStream. */
async function unzip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // The end-of-directory record is in the last 22 bytes plus up to 64 KB of comment.
  let end = -1
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at--) {
    if (view.getUint32(at, true) === 0x06054b50) { end = at; break }
  }
  if (end < 0) throw new Error('not a zip')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const files = new Map<string, Uint8Array>()
  // The sizes in the zip can lie, so inflate counts what really comes out.
  let room = maxUnzippedBytes
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('broken zip')
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + extraLength + commentLength
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = bytes.subarray(start, start + size)
    const content = method === 0 ? data : method === 8 ? await inflate(data, room) : null
    if (!content) throw new Error('unsupported zip')
    room -= content.length
    if (room < 0) throw new TooBigError()
    files.set(name, content)
  }
  return files
}

/** Unpacks one file, stopping as soon as it passes the room left. */
async function inflate(data: Uint8Array, room: number) {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length
    if (size > room) {
      await reader.cancel()
      throw new TooBigError()
    }
    parts.push(part.value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
function unescape(text: string) {
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, code: string) => code[0] === '#'
      ? String.fromCodePoint(code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
      : entities[code] ?? all)
    // Excel writes some characters as _x000D_.
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

/** The text of a <si> or <is> element: every <t>, leaving out phonetic hints (<rPh>). */
const textOf = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)]
  .map((match) => unescape(match[1] ?? '')).join('')

const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]

function columnIndex(ref: string) {
  let index = 0
  for (const letter of ref.replace(/\d+$/, '').toUpperCase()) index = index * 26 + letter.charCodeAt(0) - 64
  return index - 1
}

function readSheet(xml: string, shared: string[]): Value[][] {
  const rows: Value[][] = []
  let rowAt = -1
  for (const row of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const number = Number(attribute(row[1], 'r'))
    rowAt = number > 0 ? number - 1 : rowAt + 1
    const cells: Value[] = []
    let columnAt = -1
    for (const cell of (row[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attribute(cell[1], 'r')
      columnAt = ref ? columnIndex(ref) : columnAt + 1
      const type = attribute(cell[1], 't') ?? 'n'
      const body = cell[2] ?? ''
      const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      let value: Value = ''
      if (type === 'inlineStr') value = textOf(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? '')
      else if (raw === undefined) value = ''
      else if (type === 's') value = shared[Number(raw)] ?? ''
      else if (type === 'str' || type === 'e') value = unescape(raw)
      else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE'
      else value = raw.trim() === '' ? '' : Number(raw)
      cells[columnAt] = value
    }
    rows[rowAt] = Array.from(cells, (value) => value ?? '')
  }
  return Array.from(rows, (row) => row ?? [])
}

/** Every sheet in the workbook, in order, with its rows of cell values. Throws if the file is not an .xlsx workbook, or TooBigError past the limits. */
export async function readWorkbook(bytes: Uint8Array): Promise<ReadSheet[]> {
  if (bytes.length > maxFileBytes) throw new TooBigError()
  const files = await unzip(bytes)
  const text = (path: string) => { const data = files.get(path); return data ? decoder.decode(data) : '' }
  const workbook = text('xl/workbook.xml')
  if (!workbook) throw new Error('not a workbook')
  const targets = new Map([...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)]
    .map((match) => [attribute(match[0], 'Id') ?? '', attribute(match[0], 'Target') ?? '']))
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((match) => textOf(match[1] ?? ''))
  return [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((match) => {
    const target = targets.get(attribute(match[0], 'r:id') ?? '') ?? ''
    const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target
    return { name: unescape(attribute(match[0], 'name') ?? ''), rows: readSheet(text(path), shared) }
  })
}

/** An Excel date number as YYYY-MM-DD. Right from 1 March 1900 on (Excel counts a 29/02/1900 that never was). */
export function excelDate(serial: number) {
  const date = new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000)
  return date.toISOString().slice(0, 10)
}
