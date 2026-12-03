// All user-facing text lives here so Sinhala and Tamil files can be added later (NFR-10).
// Words follow design spec section 9: plain English, title case only for page titles and menu items.

export const en = {
  app: {
    name: 'Credit Book',
    mark: 'CB',
    demoNote: 'Sample data. Changes you make are kept only until you reload the page.',
    demoBadge: 'Sample data',
    demoDistributor: 'Sample Distributors, Kandy',
    loading: 'Loading…',
    loadFailed: 'Could not load the ledger. Check your connection and staff access, then try again.',
    retry: 'Try again',
    configMissing: 'Set both Supabase settings (VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY).',
    checkingSession: 'Checking your sign-in…',
  },
  nav: {
    dashboard: 'Dashboard',
    bills: 'Bills',
    cheques: 'Cheques',
    customers: 'Customers',
    ageing: 'Ageing report',
    ageingShort: 'Ageing',
    settings: 'Settings',
    menu: 'Main menu',
    needAttention: (count: number) => `${count} need attention`,
  },
  roles: {
    owner: 'Owner',
    clerk: 'Office clerk',
  },
  topbar: {
    company: 'Company',
    allCompanies: 'All companies',
    today: (date: string) => `Today, ${date}`,
    signOut: 'Sign out',
    signOutFailed: 'Could not sign out. Try again.',
  },
  signIn: {
    title: 'Staff sign-in',
    email: 'Email',
    password: 'Password',
    submit: 'Sign in',
    pending: 'Signing in…',
    failed: 'Sign-in failed. Check your email and password and try again.',
    offline: 'Could not reach the sign-in service. Check the internet connection and try again.',
  },
  common: {
    close: 'Close',
    cancel: 'Cancel',
    confirm: 'Confirm',
    save: 'Save',
    saving: 'Saving…',
    search: 'Search',
    viewAll: 'View all',
    none: '—',
    comingSoon: 'This page is being built.',
  },
  status: {
    paid: 'Paid',
    partlyPaid: 'Partly paid',
    pending: 'Pending',
    overdue: 'Overdue',
    cancelled: 'Cancelled',
    inHand: 'In hand',
    deposited: 'Deposited',
    cleared: 'Cleared',
    bounced: 'Bounced',
    blacklisted: 'Blacklisted',
  },
} as const

export type Labels = typeof en
