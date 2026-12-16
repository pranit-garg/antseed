#!/usr/bin/env node
// After setup: if the installer saved a creator code (referral.json in the data
// directory), ask the user once, then tell the site which wallet came from which
// creator. Sends the code, the buyer wallet address and the CLI version, nothing else.
//
//   node report-referral.mjs [--data-dir <dir>] [--endpoint <url>] [--yes]
//
// A standalone script, not a CLI command: the released @antseed/cli (installed by
// install.sh from npm) is what the test runs, and it already prints the buyer
// address with `antseed buyer status --json`.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline/promises'

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt }
const dataDir = resolve(arg('--data-dir', process.env.ANTSEED_DATA_DIR || join(homedir(), '.antseed')))
const endpoint = arg('--endpoint', process.env.ANTSEED_ATTRIBUTION_URL || 'https://antseed.com/attribution')
const antseed = arg('--antseed', process.env.ANTSEED_BIN || 'antseed')
const assumeYes = process.argv.includes('--yes')
const refFile = join(dataDir, 'referral.json')

if (!existsSync(refFile)) { console.log('No creator code saved; nothing to report.'); process.exit(0) }
const ref = JSON.parse(readFileSync(refFile, 'utf8'))
if (ref.status === 'sent' || ref.status === 'already_recorded') { console.log(`Creator code ${ref.code} was already reported (${ref.status}).`); process.exit(0) }
if (ref.status === 'declined') { console.log(`You chose not to report creator code ${ref.code}.`); process.exit(0) }

const run = (...a) => execFileSync(antseed, ['--data-dir', dataDir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const cliVersion = run('--version').trim().split(/\s+/).pop()
let address
try { address = JSON.parse(run('buyer', 'status', '--json')).walletAddress } catch {}
if (!/^0x[0-9a-fA-F]{40}$/.test(address ?? '')) { console.error('Could not read the buyer wallet address; is the gateway set up?'); process.exit(1) }

const question = `You came from creator ${ref.code}. Tell Antseed, so the creator is credited? ` +
  `This sends the code and your buyer wallet address (${address}), nothing else. [y/N] `
let yes = assumeYes
if (assumeYes) console.log(question + 'y (--yes)')
else { const rl = createInterface({ input: process.stdin, output: process.stdout }); yes = /^y(es)?$/i.test((await rl.question(question)).trim()); rl.close() }
const save = (extra) => writeFileSync(refFile, JSON.stringify({ ...ref, ...extra }) + '\n')
if (!yes) { save({ status: 'declined', decidedAt: new Date().toISOString() }); console.log('Not sent.'); process.exit(0) }

const res = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ code: ref.code, address, cli_version: cliVersion }) })
const body = await res.text()
if (res.status === 201) { save({ status: 'sent', sentAt: new Date().toISOString(), address }); console.log(`Sent: ${ref.code} -> ${address}`) }
else if (res.status === 409) { save({ status: 'already_recorded', sentAt: new Date().toISOString(), address }); console.log('This wallet was already credited to a creator.') }
else { console.error(`Not sent (${res.status}): ${body.trim()}`); process.exit(1) }
