#!/usr/bin/env node
// Weekly creator credit query: READ-ONLY.
//
// For each buyer wallet attributed to a creator code, reads from public sources only:
//   - AntseedDeposits.getBuyerBalance(buyer)       (eth_call, Base mainnet)  -> escrow available / reserved now
//   - USDC.balanceOf(buyer)                         (eth_call)                -> USDC still in the wallet (not deposited)
//   - Deposited / WithdrawalExecuted logs           (eth_getLogs, AntseedDeposits, buyer = topic1) since --since
//   - ChannelSettled / Reserved logs                (eth_getLogs, AntseedChannels, buyer = topic2) since --since
//   - antseedstats.com /api/v1/buyers/{a}[/daily]   (third-party public JSON) -> all-time spend and deposits
// No keys, no signing, no transactions, no writes except the optional --json file.
//
// Usage:
//   node weekly-credit.mjs --db attribution.sqlite --code <code> [--since 2026-12-09] [--json out.json]
//   node weekly-credit.mjs --address 0x... [--address 0x...] --label "real address, not ours"
// Options:
//   --since <ISO date>   window start (default: 7 days ago)
//   --json <path|->      also write JSON (use - for stdout)
//   --rpc <url>          RPC to use (repeatable; default: public Base RPCs in fallback order)
//   --no-stats           skip antseedstats.com
//   --chain-all-time     also sum all-time deposits/settlements on chain since block 44469557 (very slow: publicnode
//                        refuses old logs without a token, tenderly allows 10,000 blocks per call, so thousands of calls)

// ─── Contracts (Base mainnet, chainId 8453) ──────────────────────────────────
// packages/node/src/payments/generated-contract-addresses.ts:6-9,31 and
// packages/contracts/deployments/base-mainnet/current.json:62,104,113.
const CHAIN_ID = 8453
const REGISTRY = '0xf33fC901BFa97326379A369401F4490E231B69B0'
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const DEPOSITS_DEFAULT = '0x0F7a3a8f4Da01637d1202bb5443fcF7F88F99fD2'
const CHANNELS_DEFAULT = '0xBA66d3b4fbCf472F6F11D6F9F96aaCE96516F09d'
const CHANNELS_DEPLOY_BLOCK = 44469557 // generated-contract-addresses.ts:31
// AntseedDeposits has no deploy block in the repo ("deploymentBlock": null); eth_getCode bisection on 16 Dec 2026 gives 44469557, same as Channels.
const DEPOSITS_DEPLOY_BLOCK = 44469557

// Public Base RPCs. Range limits seen 16 Dec 2026: publicnode 50,000 blocks; tenderly 10,000;
// mainnet.base.org answered "request limit reached"; drpc/nodies/1rpc allow 50-100 blocks only.
const DEFAULT_RPCS = ['https://base-rpc.publicnode.com', 'https://base.gateway.tenderly.co', 'https://mainnet.base.org']
const STATS_API = 'https://antseedstats.com/api/v1'

// ─── keccak256 (for selectors and event topics; no npm deps) ─────────────────
const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808An, 0x8000000080008000n, 0x000000000000808Bn,
  0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n, 0x000000000000008An, 0x0000000000000088n,
  0x0000000080008009n, 0x000000008000000An, 0x000000008000808Bn, 0x800000000000008Bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x000000000000800An, 0x800000008000000An,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
]
const ROT = [[0, 36, 3, 41, 18], [1, 44, 10, 45, 2], [62, 6, 43, 15, 61], [28, 55, 25, 21, 56], [27, 20, 39, 8, 14]]
const M64 = (1n << 64n) - 1n
const rotl = (v, n) => (n === 0 ? v : ((v << BigInt(n)) | (v >> BigInt(64 - n))) & M64)
function keccakF(A) {
  for (let round = 0; round < 24; round++) {
    const C = Array.from({ length: 5 }, (_, x) => A[x] ^ A[x + 5] ^ A[x + 10] ^ A[x + 15] ^ A[x + 20])
    for (let x = 0; x < 5; x++) {
      const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1)
      for (let y = 0; y < 5; y++) A[x + 5 * y] ^= D
    }
    const B = new Array(25)
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(A[x + 5 * y], ROT[x][y])
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) A[x + 5 * y] = B[x + 5 * y] ^ (~B[((x + 1) % 5) + 5 * y] & M64 & B[((x + 2) % 5) + 5 * y])
    A[0] ^= RC[round]
  }
}
function keccak256(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
  const rate = 136
  const padded = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate)
  padded.set(bytes)
  padded[bytes.length] ^= 0x01
  padded[padded.length - 1] ^= 0x80
  const A = new Array(25).fill(0n)
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n
      for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(padded[off + i * 8 + b])
      A[i] ^= lane
    }
    keccakF(A)
  }
  let hex = ''
  for (let i = 0; i < 4; i++) for (let b = 0; b < 8; b++) hex += Number((A[i] >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, '0')
  return '0x' + hex
}
if (keccak256('') !== '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470') throw new Error('keccak self-test failed')

const sel = (sig) => keccak256(sig).slice(0, 10)
const topic = (sig) => keccak256(sig)
// Signatures: packages/contracts/payments/AntseedDeposits.sol:54-55,146; AntseedChannels.sol:84-85.
const SIG = {
  getBuyerBalance: sel('getBuyerBalance(address)'),
  balanceOf: sel('balanceOf(address)'),
  registryDeposits: sel('deposits()'),
  registryChannels: sel('channels()'),
}
const T = {
  Deposited: topic('Deposited(address,uint256)'),
  WithdrawalExecuted: topic('WithdrawalExecuted(address,uint256)'),
  Reserved: topic('Reserved(bytes32,address,address,uint128)'),
  ChannelSettled: topic('ChannelSettled(bytes32,address,address,uint128,uint128,uint128,uint256,bytes)'),
}

// ─── Args ────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const out = { address: [], rpc: [], stats: true, chainAllTime: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i] }
    if (a === '--db') out.db = next()
    else if (a === '--code') out.code = next()
    else if (a === '--address') out.address.push(next())
    else if (a === '--label') out.label = next()
    else if (a === '--since') out.since = next()
    else if (a === '--json') out.json = next()
    else if (a === '--rpc') out.rpc.push(next())
    else if (a === '--no-stats') out.stats = false
    else if (a === '--chain-all-time') out.chainAllTime = true
    else if (a === '-h' || a === '--help') out.help = true
    else throw new Error(`unknown option ${a}`)
  }
  return out
}
const USAGE = `node weekly-credit.mjs --db <path.sqlite> [--code <code>] | --address 0x... [--address 0x...] [--label "..."]
  [--since <ISO date>] [--json <path|->] [--rpc <url>] [--no-stats] [--chain-all-time]`

const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(a)

// ─── RPC with fallback and range splitting ──────────────────────────────────
class Rpc {
  constructor(urls) { this.urls = urls; this.i = 0; this.maxRange = new Map(); this.calls = 0; this.used = new Set() }
  get url() { return this.urls[this.i % this.urls.length] }
  async raw(url, method, params) {
    this.calls++
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: this.calls, method, params }), signal: AbortSignal.timeout(30_000) })
    const text = await res.text()
    let body
    try { body = JSON.parse(text) } catch { throw Object.assign(new Error(`HTTP ${res.status} non-JSON`), { retry: true }) }
    if (body.error) {
      const msg = `${body.error.message ?? ''} ${typeof body.error.data === 'string' ? body.error.data : ''}`.trim()
      const err = new Error(msg)
      err.range = /range|too large|block range|limited to/i.test(msg)
      err.retry = !err.range && /limit|rate|timeout|busy|unavailable|capacity/i.test(msg)
      const m = /maximum(?: allowed is| block range:)?\s*(\d+)|maximum (\d+) blocks|limited to 0 - (\d+)/i.exec(msg)
      if (m) err.max = Number(m[1] ?? m[2] ?? m[3])
      throw err
    }
    this.used.add(url)
    return body.result
  }
  async call(method, params) {
    let lastErr
    for (let attempt = 0; attempt < this.urls.length * 3; attempt++) {
      const url = this.url
      try { return await this.raw(url, method, params) } catch (e) {
        lastErr = e
        if (e.range) throw e
        this.i++
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)))
      }
    }
    throw lastErr
  }
  async getLogs(filter, from, to) {
    const logs = []
    let start = from
    let attempts = 0
    while (start <= to) {
      const url = this.url
      const range = this.maxRange.get(url) ?? 50_000
      const end = Math.min(to, start + range - 1)
      try {
        const got = await this.raw(url, 'eth_getLogs', [{ ...filter, fromBlock: '0x' + start.toString(16), toBlock: '0x' + end.toString(16) }])
        logs.push(...got)
        start = end + 1
        attempts = 0
      } catch (e) {
        if (++attempts > 12) throw e
        if (e.range) { this.maxRange.set(url, e.max && e.max < range ? e.max : Math.max(1, Math.floor(range / 2))); if ((e.max ?? 1000) < 1000) this.i++ }
        else { this.i++; await new Promise((r) => setTimeout(r, 400 * attempts)) }
      }
    }
    return logs
  }
}

const pad32 = (addr) => '0x' + addr.toLowerCase().replace(/^0x/, '').padStart(64, '0')
const word = (data, n) => BigInt('0x' + (data.slice(2 + 64 * n, 2 + 64 * (n + 1)) || '0'))
const topicAddr = (t) => '0x' + t.slice(26).toLowerCase()
const usdc = (micro) => {
  if (micro === null || micro === undefined) return 'n/a'
  const v = BigInt(micro); const neg = v < 0n; const a = neg ? -v : v
  return `${neg ? '-' : ''}${a / 1_000_000n}.${(a % 1_000_000n).toString().padStart(6, '0')}`
}

async function blockAtOrAfter(rpc, ts, latest) {
  // Base block times have changed over time (2 s, then sub-second), so search on real block timestamps:
  // interpolation steps alternating with bisection. Invariant: ts(lo) < target <= ts(hi).
  const blockTs = async (n) => parseInt((await rpc.call('eth_getBlockByNumber', ['0x' + n.toString(16), false])).timestamp, 16)
  if (ts > latest.timestamp) return latest.number
  let lo = CHANNELS_DEPLOY_BLOCK, loTs = await blockTs(lo)
  if (ts <= loTs) return lo
  let hi = latest.number, hiTs = latest.timestamp
  for (let iter = 0; hi - lo > 1 && iter < 80; iter++) {
    let guess = iter % 2 === 0 ? lo + Math.floor(((ts - loTs) * (hi - lo)) / Math.max(1, hiTs - loTs)) : Math.floor((lo + hi) / 2)
    guess = Math.min(hi - 1, Math.max(lo + 1, guess))
    const t = await blockTs(guess)
    if (t >= ts) { hi = guess; hiTs = t } else { lo = guess; loTs = t }
  }
  return hi
}

// ─── antseedstats.com (third party, 60 req/min) ─────────────────────────────
let lastStats = 0
async function stats(path) {
  const wait = lastStats + 1100 - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastStats = Date.now()
  const url = `${STATS_API}${path}`
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } })
    const body = await res.json().catch(() => null)
    if (!res.ok) return { url, error: body?.error?.message ?? `HTTP ${res.status}` }
    return { url, data: body?.data ?? null, meta: body?.meta ?? null }
  } catch (e) { return { url, error: String(e.message ?? e) } }
}

// ─── Main ────────────────────────────────────────────────────────────────────
async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || (!args.db && args.address.length === 0)) { console.log(USAGE); process.exit(args.help ? 0 : 2) }

  // Who to look up.
  const rows = []
  if (args.db) {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(args.db, { readOnly: true })
    const q = args.code
      ? db.prepare('SELECT code, address, cli_version, first_seen FROM attribution WHERE code = ? ORDER BY first_seen').all(args.code)
      : db.prepare('SELECT code, address, cli_version, first_seen FROM attribution ORDER BY code, first_seen').all()
    db.close()
    for (const r of q) rows.push({ code: String(r.code), address: String(r.address ?? ''), cli_version: r.cli_version ?? null, first_seen: r.first_seen ?? null })
  }
  for (const a of args.address) rows.push({ code: args.label ?? args.code ?? '(address)', address: a, cli_version: null, first_seen: null })
  const seen = new Set()
  const entries = []
  const invalid = []
  for (const r of rows) {
    if (!isAddr(r.address)) { invalid.push(r); continue }
    const key = `${r.code}|${r.address.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    entries.push({ ...r, address: r.address.toLowerCase() })
  }
  if (entries.length === 0) { console.error(`No valid addresses${args.code ? ` for code ${args.code}` : ''}. Invalid rows: ${invalid.length}`); process.exit(1) }

  const sinceMs = args.since ? Date.parse(args.since) : Date.now() - 7 * 86_400_000
  if (!Number.isFinite(sinceMs)) throw new Error(`bad --since ${args.since}`)
  const sinceTs = Math.floor(sinceMs / 1000)

  const rpc = new Rpc(args.rpc.length ? args.rpc : DEFAULT_RPCS)
  const chainId = parseInt(await rpc.call('eth_chainId', []), 16)
  if (chainId !== CHAIN_ID) throw new Error(`RPC is chain ${chainId}, expected ${CHAIN_ID}`)
  const latestRaw = await rpc.call('eth_getBlockByNumber', ['latest', false])
  const latest = { number: parseInt(latestRaw.number, 16), timestamp: parseInt(latestRaw.timestamp, 16) }
  const sinceBlock = await blockAtOrAfter(rpc, sinceTs, latest)
  const sinceBlockTs = parseInt((await rpc.call('eth_getBlockByNumber', ['0x' + sinceBlock.toString(16), false])).timestamp, 16)

  // Live registry read, so a swapped Deposits/Channels contract is noticed.
  const regDeposits = '0x' + (await rpc.call('eth_call', [{ to: REGISTRY, data: SIG.registryDeposits }, 'latest'])).slice(26)
  const regChannels = '0x' + (await rpc.call('eth_call', [{ to: REGISTRY, data: SIG.registryChannels }, 'latest'])).slice(26)
  const DEPOSITS = regDeposits.toLowerCase()
  const CHANNELS = regChannels.toLowerCase()
  const warnings = []
  if (DEPOSITS !== DEPOSITS_DEFAULT.toLowerCase()) warnings.push(`registry.deposits() is ${DEPOSITS}, repo says ${DEPOSITS_DEFAULT}; using the registry value`)
  if (CHANNELS !== CHANNELS_DEFAULT.toLowerCase()) warnings.push(`registry.channels() is ${CHANNELS}, repo says ${CHANNELS_DEFAULT}; using the registry value`)

  const uniq = [...new Set(entries.map((e) => e.address))]
  const per = new Map(uniq.map((a) => [a, {
    address: a, escrow_available_micro: null, escrow_reserved_micro: null, escrow_total_micro: null, escrow_last_activity: null,
    wallet_usdc_micro: null,
    since: { deposited_micro: 0n, deposits: 0, withdrawn_micro: 0n, withdrawals: 0, paid_micro: 0n, platform_fee_micro: 0n, settles: 0, channels_opened: 0, sellers: new Set() },
    all_time_chain: null, all_time_stats: null, since_stats: null, errors: [],
  }]))

  // 1. Balances now (eth_call).
  for (const a of uniq) {
    const p = per.get(a)
    try {
      const r = await rpc.call('eth_call', [{ to: DEPOSITS, data: SIG.getBuyerBalance + pad32(a).slice(2) }, 'latest'])
      p.escrow_available_micro = word(r, 0); p.escrow_reserved_micro = word(r, 1)
      p.escrow_total_micro = p.escrow_available_micro + p.escrow_reserved_micro
      const la = Number(word(r, 2)); p.escrow_last_activity = la ? new Date(la * 1000).toISOString() : null
    } catch (e) { p.errors.push(`getBuyerBalance: ${e.message}`) }
    try {
      const r = await rpc.call('eth_call', [{ to: USDC, data: SIG.balanceOf + pad32(a).slice(2) }, 'latest'])
      p.wallet_usdc_micro = word(r, 0)
    } catch (e) { p.errors.push(`USDC.balanceOf: ${e.message}`) }
  }

  // 2. Logs (eth_getLogs), buyers OR'ed in the topic, 50 at a time.
  async function scan(from, to, sink) {
    for (let i = 0; i < uniq.length; i += 50) {
      const group = uniq.slice(i, i + 50).map(pad32)
      const dep = await rpc.getLogs({ address: DEPOSITS, topics: [[T.Deposited, T.WithdrawalExecuted], group] }, from, to)
      for (const l of dep) {
        const s = sink(topicAddr(l.topics[1])); const amt = word(l.data, 0)
        if (l.topics[0] === T.Deposited) { s.deposited_micro += amt; s.deposits++ } else { s.withdrawn_micro += amt; s.withdrawals++ }
      }
      const ch = await rpc.getLogs({ address: CHANNELS, topics: [[T.ChannelSettled, T.Reserved], null, group] }, Math.max(from, CHANNELS_DEPLOY_BLOCK), to)
      for (const l of ch) {
        const s = sink(topicAddr(l.topics[2]))
        if (l.topics[0] === T.ChannelSettled) { s.paid_micro += word(l.data, 1); s.platform_fee_micro += word(l.data, 3); s.settles++; s.sellers.add(topicAddr(l.topics[3])) }
        else s.channels_opened++
      }
    }
  }
  await scan(sinceBlock, latest.number, (a) => per.get(a).since)
  if (args.chainAllTime) {
    for (const a of uniq) per.get(a).all_time_chain = { deposited_micro: 0n, deposits: 0, withdrawn_micro: 0n, withdrawals: 0, paid_micro: 0n, platform_fee_micro: 0n, settles: 0, channels_opened: 0, sellers: new Set() }
    await scan(DEPOSITS_DEPLOY_BLOCK, latest.number, (a) => per.get(a).all_time_chain)
  }

  // 3. antseedstats.com: all-time and a per-day cross-check of the window.
  let statsMeta = null
  if (args.stats) {
    const day = new Date(sinceTs * 1000).toISOString().slice(0, 10)
    for (const a of uniq) {
      const p = per.get(a)
      const d = await stats(`/buyers/${a}`)
      if (d.error && /not found/i.test(d.error)) {
        // Not found: antseedstats has no settlement or free usage for it (whether deposit-only wallets are found is unchecked).
        p.all_time_stats = { url: d.url, spent_micro: 0, deposited_micro: 0, settles: 0, channels: 0, first_settle: null, last_settle: null, as_of_block: null, note: 'buyer not found on antseedstats' }
        p.since_stats = { url: d.url, from_day_utc: day, spent_micro: 0, as_of_block: null, note: 'buyer not found on antseedstats' }
        continue
      }
      if (d.error) p.errors.push(`antseedstats ${d.url}: ${d.error}`)
      else {
        statsMeta = d.meta ?? statsMeta
        p.all_time_stats = { url: d.url, spent_micro: d.data?.spent_micro ?? null, deposited_micro: d.data?.deposited_micro ?? null,
          settles: d.data?.settles ?? null, channels: d.data?.channels ?? null,
          first_settle: d.data?.first_settle_ts ? new Date(d.data.first_settle_ts * 1000).toISOString() : null,
          last_settle: d.data?.last_settle_ts ? new Date(d.data.last_settle_ts * 1000).toISOString() : null,
          as_of_block: d.meta?.as_of_block ?? null }
      }
      const dd = await stats(`/buyers/${a}/daily?from=${day}`)
      if (dd.error) p.errors.push(`antseedstats ${dd.url}: ${dd.error}`)
      else p.since_stats = { url: dd.url, from_day_utc: day, spent_micro: (dd.data?.days ?? []).reduce((s, x) => s + Number(x.spent_micro ?? 0), 0), as_of_block: dd.meta?.as_of_block ?? null }
    }
  }

  // ─── Output ────────────────────────────────────────────────────────────────
  const fmtSet = (o) => o && ({ ...o, sellers: o.sellers.size, deposited_micro: String(o.deposited_micro), withdrawn_micro: String(o.withdrawn_micro), paid_micro: String(o.paid_micro), platform_fee_micro: String(o.platform_fee_micro) })
  const out = {
    generated_at: new Date().toISOString(),
    read_only: true,
    chain_id: CHAIN_ID,
    as_of_block: latest.number,
    as_of_time: new Date(latest.timestamp * 1000).toISOString(),
    since: { time: new Date(sinceTs * 1000).toISOString(), block: sinceBlock, block_time: new Date(sinceBlockTs * 1000).toISOString() },
    rpc_used: [...rpc.used], rpc_calls: rpc.calls,
    contracts: { registry: REGISTRY, deposits: DEPOSITS, channels: CHANNELS, usdc: USDC },
    sources: {
      escrow_available_reserved: `eth_call ${DEPOSITS} getBuyerBalance(address) -> (available, reserved, lastActivityAt)`,
      wallet_usdc: `eth_call ${USDC} balanceOf(address)`,
      deposited_since: `eth_getLogs ${DEPOSITS} Deposited(address indexed buyer, uint256 amount), blocks ${sinceBlock}-${latest.number}`,
      withdrawn_since: `eth_getLogs ${DEPOSITS} WithdrawalExecuted(address indexed buyer, uint256 amount)`,
      paid_since: `eth_getLogs ${CHANNELS} ChannelSettled(..., address indexed buyer, address indexed seller, ..., uint128 delta, ..., uint256 platformFee, ...) sum(delta)`,
      channels_opened_since: `eth_getLogs ${CHANNELS} Reserved(bytes32 indexed channelId, address indexed buyer, ...) count`,
      all_time: args.stats ? `${STATS_API}/buyers/{address} spent_micro, deposited_micro (third party, indexer as_of_block ${statsMeta?.as_of_block ?? 'n/a'})` : 'skipped (--no-stats)',
      since_cross_check: args.stats ? `${STATS_API}/buyers/{address}/daily?from=<UTC day of --since> (whole UTC days)` : 'skipped',
      all_time_chain: args.chainAllTime ? `eth_getLogs from block ${DEPOSITS_DEPLOY_BLOCK} (deposits) / ${CHANNELS_DEPLOY_BLOCK} (channels)` : 'not run (pass --chain-all-time)',
    },
    warnings,
    invalid_rows: invalid,
    addresses: entries.map((e) => {
      const p = per.get(e.address)
      return { code: e.code, address: e.address, cli_version: e.cli_version, first_seen: e.first_seen,
        escrow_available_micro: p.escrow_available_micro === null ? null : String(p.escrow_available_micro),
        escrow_reserved_micro: p.escrow_reserved_micro === null ? null : String(p.escrow_reserved_micro),
        escrow_total_micro: p.escrow_total_micro === null ? null : String(p.escrow_total_micro),
        escrow_last_activity: p.escrow_last_activity,
        wallet_usdc_micro: p.wallet_usdc_micro === null ? null : String(p.wallet_usdc_micro),
        since_chain: fmtSet(p.since), since_stats: p.since_stats, all_time_stats: p.all_time_stats, all_time_chain: fmtSet(p.all_time_chain), errors: p.errors }
    }),
    totals: {},
  }
  for (const r of out.addresses) {
    const t = (out.totals[r.code] ??= { addresses: 0, funded_now: 0, deposited_since: 0, paying_since: 0, escrow_total_micro: 0n, deposited_since_micro: 0n, withdrawn_since_micro: 0n, paid_since_micro: 0n, all_time_spent_micro_stats: 0n, all_time_deposited_micro_stats: 0n })
    t.addresses++
    if (BigInt(r.escrow_total_micro ?? 0) > 0n) t.funded_now++
    if (r.since_chain.deposits > 0) t.deposited_since++
    if (r.since_chain.settles > 0) t.paying_since++
    t.escrow_total_micro += BigInt(r.escrow_total_micro ?? 0)
    t.deposited_since_micro += BigInt(r.since_chain.deposited_micro)
    t.withdrawn_since_micro += BigInt(r.since_chain.withdrawn_micro)
    t.paid_since_micro += BigInt(r.since_chain.paid_micro)
    t.all_time_spent_micro_stats += BigInt(r.all_time_stats?.spent_micro ?? 0)
    t.all_time_deposited_micro_stats += BigInt(r.all_time_stats?.deposited_micro ?? 0)
  }
  for (const t of Object.values(out.totals)) for (const k of Object.keys(t)) if (typeof t[k] === 'bigint') t[k] = String(t[k])

  if (args.json) {
    const text = JSON.stringify(out, null, 2)
    if (args.json === '-') { console.log(text); return }
    const { writeFileSync } = await import('node:fs')
    writeFileSync(args.json, text + '\n')
  }

  const L = []
  L.push(`Weekly creator credit (read-only)  generated ${out.generated_at}`)
  L.push(`Base mainnet, block ${out.as_of_block} (${out.as_of_time}); window since ${out.since.time} = block ${out.since.block} (block time ${out.since.block_time})`)
  L.push(`RPC: ${out.rpc_used.join(', ')} (${out.rpc_calls} calls)  Deposits ${DEPOSITS}  Channels ${CHANNELS}`)
  for (const w of warnings) L.push(`WARNING: ${w}`)
  if (invalid.length) L.push(`Skipped ${invalid.length} rows with an invalid address`)
  L.push('')
  const cols = ['code', 'address', 'escrow_now', 'available', 'reserved', 'wallet_usdc', 'deposited_7d', 'withdrawn_7d', 'paid_7d', 'settles_7d', 'paid_7d_stats', 'spent_all_stats', 'deposited_all_stats']
  const table = out.addresses.map((r) => [r.code, r.address, usdc(r.escrow_total_micro), usdc(r.escrow_available_micro), usdc(r.escrow_reserved_micro), usdc(r.wallet_usdc_micro),
    usdc(r.since_chain.deposited_micro), usdc(r.since_chain.withdrawn_micro), usdc(r.since_chain.paid_micro), String(r.since_chain.settles),
    r.since_stats ? usdc(r.since_stats.spent_micro) : 'n/a', r.all_time_stats ? usdc(r.all_time_stats.spent_micro) : 'n/a', r.all_time_stats ? usdc(r.all_time_stats.deposited_micro) : 'n/a'])
  const widths = cols.map((c, i) => Math.max(c.length, ...table.map((row) => row[i].length)))
  const line = (row) => row.map((v, i) => (i < 2 ? v.padEnd(widths[i]) : v.padStart(widths[i]))).join('  ')
  L.push(line(cols)); L.push(widths.map((w) => '-'.repeat(w)).join('  '))
  for (const row of table) L.push(line(row))
  if (args.chainAllTime) {
    L.push(''); L.push('All-time on chain (deposits since block ' + DEPOSITS_DEPLOY_BLOCK + ', settlements on current Channels since ' + CHANNELS_DEPLOY_BLOCK + '):')
    for (const r of out.addresses) L.push(`  ${r.address}  deposited ${usdc(r.all_time_chain.deposited_micro)} (${r.all_time_chain.deposits})  withdrawn ${usdc(r.all_time_chain.withdrawn_micro)}  paid ${usdc(r.all_time_chain.paid_micro)} (${r.all_time_chain.settles} settles, ${r.all_time_chain.sellers} sellers)`)
  }
  L.push('')
  L.push('Per-code totals (USDC):')
  for (const [code, t] of Object.entries(out.totals)) {
    L.push(`  ${code}: ${t.addresses} addresses, ${t.funded_now} with escrow now, ${t.deposited_since} deposited in window, ${t.paying_since} paid in window | escrow now ${usdc(t.escrow_total_micro)} | deposited ${usdc(t.deposited_since_micro)} | withdrawn ${usdc(t.withdrawn_since_micro)} | paid ${usdc(t.paid_since_micro)} | all-time spent (antseedstats) ${usdc(t.all_time_spent_micro_stats)} | all-time deposited (antseedstats) ${usdc(t.all_time_deposited_micro_stats)}`)
  }
  const errs = out.addresses.filter((r) => r.errors.length)
  if (errs.length) { L.push(''); L.push('Errors:'); for (const r of errs) for (const e of r.errors) L.push(`  ${r.address}: ${e}`) }
  L.push('')
  L.push('Sources:')
  for (const [k, v] of Object.entries(out.sources)) L.push(`  ${k}: ${v}`)
  L.push('Columns: escrow_now = available + reserved in AntseedDeposits; *_7d = on-chain logs in the window (paid = sum of ChannelSettled.delta, gross, 4% platform fee included);')
  L.push('  paid_7d_stats = antseedstats daily spend over whole UTC days from the window start (cross-check; it lags the chain); *_all_stats = antseedstats lifetime.')
  console.log(L.join('\n'))
}

main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1) })
