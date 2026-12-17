#!/usr/bin/env node
// Local stand-in for the antseed.com edge (a Worker) in the creator-code test.
// It never touches the live site. Run: node server.mjs [--port 3400] [--state <dir>]
//
//   GET  /skill.md?ref=<code>     the patched join-buyer skill, install links pointed here
//   GET  /k/<code>/skill.md       the same, with ANTSEED_REF=<code> already in the Step 1 command
//   GET  /install.sh              the patched installer
//   POST /attribution             {code, address, cli_version} -> attribution table
//   POST /lead                    {email, ref, source}         -> leads table (ad page email capture)
//   GET  /ad/ , /call/            the ad landing page and the book-a-call page (pages/*.html); they read ?ref= or #code
//   POST /event                   {event, ref, page, t, ...}   -> events table (page view, copy, lead, booking)
//   POST /booking                 {name, email, company, team_size, preferred_time, notes, ref, source} -> bookings table
//
// A ref that is not a creator code (^[a-z0-9][a-z0-9_-]{0,31}$ after lower-casing) is stored as null.
//   GET  /attribution?code=<c>    wallets credited to a code (for the weekly query)
//
// Every skill.md / install.sh hit is logged to <state>/hits.jsonl with path, ref,
// user agent and time. No IP is stored.
import { createServer } from 'node:http'
import { readFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..', '..', '..')
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt }
const PORT = Number(arg('--port', process.env.PORT || 3400))
const STATE = resolve(arg('--state', process.env.STUB_STATE || join(here, 'state')))
const ORIGIN = `http://localhost:${PORT}`
mkdirSync(STATE, { recursive: true })

const CODE_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i
const codesFile = join(STATE, 'codes.json')
const codes = () => new Set(existsSync(codesFile) ? JSON.parse(readFileSync(codesFile, 'utf8')) : [])

const db = new DatabaseSync(join(STATE, 'attribution.sqlite'))
db.exec(`CREATE TABLE IF NOT EXISTS attribution (
  code TEXT NOT NULL, address TEXT NOT NULL UNIQUE, cli_version TEXT, first_seen TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS leads (
  email TEXT NOT NULL UNIQUE, ref TEXT, source TEXT, first_seen TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  event TEXT NOT NULL, ref TEXT, page TEXT, client_time TEXT, extra TEXT, received_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bookings (
  name TEXT NOT NULL, email TEXT NOT NULL, company TEXT, team_size TEXT, preferred_time TEXT, notes TEXT,
  ref TEXT, source TEXT, received_at TEXT NOT NULL);`)
const cleanRef = (r) => { const c = r == null ? '' : String(r).trim().toLowerCase(); return CODE_RE.test(c) ? c : null }
const str = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n))
const pages = { '/ad/': 'ad.html', '/call/': 'call.html' }

// The site serves skills/join-buyer/SKILL.md verbatim as /skill.md (apps/website/plugins/integrations-pages.ts).
const skill = () => readFileSync(join(repo, 'skills', 'join-buyer', 'SKILL.md'), 'utf8')
  .replaceAll('https://antseed.com/install.sh', `${ORIGIN}/install.sh`)
  .replaceAll('antseed.com/skill.md?ref=', `localhost:${PORT}/skill.md?ref=`)
const installer = () => readFileSync(join(repo, 'apps', 'website', 'static', 'install.sh'), 'utf8')

function logHit(req, url, ref) {
  const line = { time: new Date().toISOString(), path: url.pathname, ref: ref ?? null, ua: req.headers['user-agent'] ?? null }
  appendFileSync(join(STATE, 'hits.jsonl'), JSON.stringify(line) + '\n')
}
function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(typeof body === 'string' ? body : JSON.stringify(body) + '\n')
}
async function json(req) {
  let raw = ''
  for await (const chunk of req) { raw += chunk; if (raw.length > 4096) throw new Error('too large') }
  return JSON.parse(raw || '{}')
}

createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN)
  try {
    if (req.method === 'GET' && url.pathname === '/skill.md') {
      const ref = url.searchParams.get('ref')
      logHit(req, url, ref)
      return send(res, 200, skill(), 'text/markdown; charset=utf-8')
    }
    const k = url.pathname.match(/^\/k\/([^/]+)\/skill\.md$/)
    if (req.method === 'GET' && k) {
      const code = decodeURIComponent(k[1]).toLowerCase()
      logHit(req, url, code)
      if (!CODE_RE.test(code)) return send(res, 404, { error: 'not a creator code' })
      // The creator's own copy: Step 1 already carries the code, so an agent that
      // ignores the Creator code section still passes it.
      const body = skill().replaceAll(`curl -fsSL ${ORIGIN}/install.sh | bash\n`, `curl -fsSL ${ORIGIN}/install.sh | ANTSEED_REF=${code} bash\n`)
      return send(res, 200, body, 'text/markdown; charset=utf-8')
    }
    if (req.method === 'GET' && url.pathname === '/install.sh') {
      logHit(req, url, url.searchParams.get('ref'))
      return send(res, 200, installer(), 'text/x-shellscript; charset=utf-8')
    }
    if (req.method === 'POST' && url.pathname === '/attribution') {
      const b = await json(req)
      const code = String(b.code ?? '').toLowerCase(), address = String(b.address ?? '').toLowerCase()
      if (!CODE_RE.test(code) || !codes().has(code)) return send(res, 400, { error: 'unknown_code' })
      if (!ADDR_RE.test(address)) return send(res, 400, { error: 'bad_address' })
      if (db.prepare('SELECT 1 FROM attribution WHERE address = ?').get(address)) return send(res, 409, { error: 'address_already_attributed' })
      db.prepare('INSERT INTO attribution (code, address, cli_version, first_seen) VALUES (?, ?, ?, ?)')
        .run(code, address, String(b.cli_version ?? '').slice(0, 32) || null, new Date().toISOString())
      return send(res, 201, { ok: true, code, address })
    }
    if (req.method === 'GET' && url.pathname === '/attribution') {
      const code = (url.searchParams.get('code') ?? '').toLowerCase()
      return send(res, 200, db.prepare('SELECT code, address, cli_version, first_seen FROM attribution WHERE code = ? ORDER BY first_seen').all(code))
    }
    if (req.method === 'GET' && (url.pathname === '/ad' || url.pathname === '/call')) {
      res.writeHead(301, { location: url.pathname + '/' + url.search }); return res.end()
    }
    if (req.method === 'GET' && pages[url.pathname]) {
      return send(res, 200, readFileSync(join(here, '..', 'pages', pages[url.pathname]), 'utf8'), 'text/html; charset=utf-8')
    }
    if (req.method === 'POST' && url.pathname === '/event') {
      const b = await json(req)
      const event = str(b.event, 64)
      if (!event || !/^[a-z0-9_]+$/.test(event)) return send(res, 400, { error: 'bad_event' })
      const { event: _e, ref: _r, page: _p, t: _t, ...rest } = b
      db.prepare('INSERT INTO events (event, ref, page, client_time, extra, received_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(event, cleanRef(b.ref), str(b.page, 32), str(b.t, 40), Object.keys(rest).length ? JSON.stringify(rest).slice(0, 500) : null, new Date().toISOString())
      return send(res, 201, { ok: true })
    }
    if (req.method === 'POST' && url.pathname === '/booking') {
      const b = await json(req)
      const email = String(b.email ?? '').trim().toLowerCase()
      if (!EMAIL_RE.test(email) || !str(b.name, 120)) return send(res, 400, { error: 'bad_booking' })
      db.prepare('INSERT INTO bookings (name, email, company, team_size, preferred_time, notes, ref, source, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(str(b.name, 120), email, str(b.company, 120), str(b.team_size, 20), str(b.preferred_time, 40), str(b.notes, 1000), cleanRef(b.ref), str(b.source, 32), new Date().toISOString())
      return send(res, 201, { ok: true })
    }
    if (req.method === 'POST' && url.pathname === '/lead') {
      const b = await json(req)
      const email = String(b.email ?? '').trim().toLowerCase(), ref = cleanRef(b.ref)
      if (!EMAIL_RE.test(email)) return send(res, 400, { error: 'bad_email' })
      if (db.prepare('SELECT 1 FROM leads WHERE email = ?').get(email)) return send(res, 409, { error: 'email_already_saved' })
      db.prepare('INSERT INTO leads (email, ref, source, first_seen) VALUES (?, ?, ?, ?)')
        .run(email, ref, String(b.source ?? '').slice(0, 64) || null, new Date().toISOString())
      return send(res, 201, { ok: true })
    }
    send(res, 404, { error: 'not_found' })
  } catch (err) {
    send(res, 400, { error: 'bad_request', detail: String(err.message).slice(0, 100) })
  }
}).listen(PORT, '127.0.0.1', () => console.log(`stub worker on ${ORIGIN}, state in ${STATE}`))
