// npm run setup: everything a new developer needs, in one command.
//
//   1. checks Node and Docker
//   2. installs the packages (npm ci) if they are missing
//   3. starts the local database and applies any new migrations (never resets: your data stays)
//   4. asks for an email and password, creates that account and makes it the owner
//   5. writes .env.local so npm run dev signs in with it
//
// Safe to run again: a running database, an existing account or an existing .env.local are left as they are.
// It adds no shops, bills or other data; the tables start empty.
// Uses only what comes with Node, so it works before npm ci.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const supabase = ['-y', 'supabase@latest']
const container = 'supabase_db_credit-book'
const step = (text) => console.log(`\n▸ ${text}`)
const fail = (text) => { console.error(`\n✗ ${text}`); process.exit(1) }

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32', ...options })
  if (result.status !== 0) fail(`${command} ${args.join(' ')} failed.`)
}

function ask(question, hidden = false) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  if (hidden) prompt._writeToOutput = (text) => { if (text.startsWith(question)) process.stdout.write(question) }
  return new Promise((resolve) => prompt.question(question, (answer) => {
    if (hidden) process.stdout.write('\n')
    prompt.close()
    resolve(answer.trim())
  }))
}

// 1. Node and Docker
step('Checking Node and Docker')
const [major, minor] = process.versions.node.split('.').map(Number)
if (major !== 22 || minor < 12) fail(`Node 22.12 or newer in the 22 line is needed (you have ${process.versions.node}). Run: nvm use`)
if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) fail('Docker is not running. Start Docker Desktop (or the docker service) and run this again.')
console.log(`  Node ${process.versions.node}, Docker running`)

// 2. Packages
if (!existsSync('node_modules')) {
  step('Installing packages (npm ci)')
  run('npm', ['ci'])
}

// 3. Database. start applies every migration on the first run; migration up applies only new ones.
step('Starting the local database (the first run downloads about 2 GB)')
run('npx', [...supabase, 'start'])
step('Applying new migrations (keeps your data)')
run('npx', [...supabase, 'migration', 'up'])

const status = Object.fromEntries(execFileSync('npx', [...supabase, 'status', '-o', 'env'], { encoding: 'utf8', shell: process.platform === 'win32' })
  .split('\n').map((line) => line.match(/^([A-Z_]+)="?([^"]*)"?$/)).filter(Boolean).map(([, key, value]) => [key, value]))
const url = status.API_URL
const publishable = status.PUBLISHABLE_KEY || status.ANON_KEY
const secret = status.SECRET_KEY || status.SERVICE_ROLE_KEY
if (!url || !publishable || !secret) fail('Could not read the database keys from `npx supabase status`.')

// 4 and 5. The owner account and .env.local
if (existsSync('.env.local')) {
  step('.env.local already exists, so your account is already set up. Left unchanged.')
} else {
  step('Create your owner account (stays on this computer, in the local database only)')
  const name = await ask('  Your name (shown in the app): ')
  const email = await ask('  Email: ')
  const password = await ask('  Password (at least 10 characters, with letters and digits): ', true)
  // The same rule as src/domain/password.ts.
  if (!name || !email.includes('@') || password.length < 10 || !/[a-z]/i.test(password) || !/\d/.test(password)) fail('That name, email or password will not do. Run npm run setup again.')

  const headers = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' }
  const created = await fetch(`${url}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })
  if (!created.ok && created.status !== 422) fail(`Could not create the account: ${created.status} ${await created.text()}`)
  if (created.status === 422) console.log('  That account already exists; keeping it (and its password).')

  // The role goes straight into the database: the staff_members table is not open to the API.
  const sql = `insert into public.staff_members (user_id, role, name) select id, 'owner', :'name' from auth.users where email = :'email' on conflict (user_id) do nothing`
  const role = spawnSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', `email=${email}`, '-v', `name=${name}`],
    { input: sql + ';\n', encoding: 'utf8' })
  if (role.status !== 0) fail(`Could not make the account the owner: ${role.stderr}`)

  writeFileSync('.env.local', [
    `VITE_SUPABASE_URL=${url}`,
    `VITE_SUPABASE_PUBLISHABLE_KEY=${publishable}`,
    '# Development only (npm run dev): sign in automatically with this staff account.',
    `VITE_DEV_EMAIL=${email}`,
    `VITE_DEV_PASSWORD=${password}`,
    '',
  ].join('\n'))
  console.log('  Owner account ready; .env.local written (it is not committed to git).')
}

console.log('\n✓ Done. Start the app with: npm run dev   (then open http://localhost:5173)\n')
