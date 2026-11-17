import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const DIR = dirname(fileURLToPath(import.meta.url))
const CASES = process.env.CASES_DIR ? process.env.CASES_DIR : join(DIR, 'cases')
const page1 = JSON.parse(readFileSync(join(DIR, 'out/row-page1.json'), 'utf8'))
const first = JSON.parse(readFileSync(join(CASES, 'row-page1.json'), 'utf8'))
if (typeof page1.continuation !== 'string') { console.log('page1 has no continuation'); process.exit(1) }
const next = JSON.parse(JSON.stringify(first))
next.requestId = 'cv-resume-' + Date.now()
next.request.args.continuation = page1.continuation
mkdirSync(join(DIR, 'generated'), { recursive: true })
writeFileSync(join(DIR, 'generated/resume.json'), JSON.stringify(next, null, 1))
console.log('resume envelope from page1 continuation len=' + page1.continuation.length)
