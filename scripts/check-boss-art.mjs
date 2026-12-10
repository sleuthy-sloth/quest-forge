// Verifies the per-week boss art manifest (migration 030) against the files
// actually present in public/images/bosses/. Run: npm run check:boss-art
// Exits 1 only when run with --strict; by default it reports progress so it
// can be run while art is still arriving.

import { readFileSync, existsSync } from 'node:fs'

const sql = readFileSync('supabase/migrations/030_per_week_boss_art.sql', 'utf8')
const wanted = [...sql.matchAll(/\((\d+), '(\/images\/bosses\/[^']+\.webp)'/g)]
  .map(([, week, file]) => ({ week: Number(week), file }))

let have = 0
const missing = []
for (const { week, file } of wanted) {
  if (existsSync(`public/${file}`)) have++
  else missing.push(`week ${String(week).padStart(2)}: ${file}`)
}

console.log(`boss art: ${have}/${wanted.length} present`)
if (missing.length) {
  console.log('missing:')
  for (const m of missing) console.log('  ' + m)
}
if (process.argv.includes('--strict')) {
  if (missing.length) {
    console.error(`\nSTRICT FAIL: ${missing.length} file(s) missing`)
    process.exit(1)
  }
  console.log('STRICT PASS: all per-week boss art present')
}
