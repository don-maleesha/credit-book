// Display formats from SRS UX-11: "Rs 12,500.00" and "01/12/2026".

const grouped = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Formats integer cents as rupees, e.g. 1250000 -> "Rs 12,500.00". */
export function formatMoney(minorUnits: number) {
  const sign = minorUnits < 0 ? '-' : ''
  return `${sign}Rs ${grouped.format(Math.abs(minorUnits) / 100)}`
}

/** Formats an ISO date (YYYY-MM-DD) as DD/MM/YYYY. Returns '' for empty input. */
export function formatDate(isoDate: string | null | undefined) {
  if (!isoDate) return ''
  const [year, month, day] = isoDate.slice(0, 10).split('-')
  return `${day}/${month}/${year}`
}
