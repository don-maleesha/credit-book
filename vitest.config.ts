import { defineConfig } from 'vitest/config'

// Each database test file starts its own in-memory Postgres and runs every migration.
// When several start at once on a slower machine, setup can pass the default 10 seconds.
export default defineConfig({ test: { hookTimeout: 60_000 } })
