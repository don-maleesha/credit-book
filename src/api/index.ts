// Every call the app makes to the database, grouped by area. Each one runs a database function
// defined in supabase/migrations (for example record_payment), through Supabase's /rest/v1/rpc endpoint.
export * from './client'
export * from './dashboard'
export * from './customers'
export * from './bills'
export * from './payments'
export * from './cheques'
export * from './settings'
export * from './users'
export * from './mapping'
export * from './queries'
export * from './opening'
