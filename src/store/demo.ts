import type { Allocation, Bill } from '../domain/ledger'

export const demoDate = '2026-11-28'

export const demoBills: Bill[] = [
  { reference: 'RG-1043', shop: 'Lake Road Stores', company: 'Raigam', billDate: '2026-10-19', dueDate: '2026-11-18', amount: 1_850_000 },
  { reference: 'RG-1048', shop: 'Lake Road Stores', company: 'Raigam', billDate: '2026-11-17', dueDate: '2026-12-17', amount: 350_000 },
  { reference: 'WP-2131', shop: 'Lake Road Stores', company: 'Wijaya Products', billDate: '2026-11-08', dueDate: '2026-12-08', amount: 900_000 },
  { reference: 'PR-1288', shop: 'Central Grocers', company: 'Prima', billDate: '2026-10-29', dueDate: '2026-11-28', amount: 680_000 },
  { reference: 'SM-3071', shop: 'Market Corner', company: 'Samahan', billDate: '2026-10-17', dueDate: '2026-11-16', amount: 420_000 },
]

export const demoAllocations: Allocation[] = [
  { billReference: 'RG-1043', amount: 500_000, state: 'cash' },
  { billReference: 'RG-1043', amount: 300_000, state: 'deposited' },
  { billReference: 'WP-2131', amount: 200_000, state: 'in_hand' },
  { billReference: 'PR-1288', amount: 680_000, state: 'bounced' },
  { billReference: 'SM-3071', amount: 420_000, state: 'cleared' },
]
