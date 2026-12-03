// Display formats from SRS UX-11 and design spec section 2: "Rs 12,500.00", "01/12/2026", short "01/12".

const grouped = new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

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

/** Short form for notes such as "Deposited 26/11": DD/MM. */
export function formatShortDate(isoDate: string | null | undefined) {
  return formatDate(isoDate).slice(0, 5)
}
