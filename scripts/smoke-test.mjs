#!/usr/bin/env node
/**
 * Isolated smoke test: starts the release bridge in a temporary work/state
 * directory, loads the real Optiland Python engine through it, connects, and
 * shuts everything down. It never touches an existing optical project.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BRIDGE = join(PKG, 'lib', 'bridge.mjs')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function freePort() {
  return await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolvePort(port))
    })
  })
}

function waitFor(predicate, timeoutMs, label) {
  const start = Date.now()
  return new Promise((resolveWait, reject) => {
    const tick = async () => {
      try {
        const value = await predicate()
        if (value) return resolveWait(value)
      } catch {}
      if (Date.now() - start > timeoutMs) return reject(new Error(`smoke-test timeout waiting for ${label}`))
      setTimeout(tick, 250)
    }
    tick()
  })
}

async function main() {
  for (const rel of ['lib/index.js', 'lib/client.js', 'lib/bridge.mjs', 'engine/optics_server.py', 'skills/optics-studio-design/SKILL.md']) {
    if (!existsSync(join(PKG, rel))) throw new Error(`release file missing: ${rel}`)
  }
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-optics-smoke-'))
  const port = await freePort()
  const env = {
    ...process.env,
    DSH_OPTICS_HTTP_PORT: String(port),
    DSH_OPTICS_WORKDIR: join(scratch, 'work'),
    DSH_OPTICS_STATE_DIR: join(scratch, 'state'),
    DSH_OPTICS_NODE: process.execPath,
  }
  let bridge
  let bridgeLog = ''
  let exitInfo = null
  try {
    bridge = spawn(process.execPath, [BRIDGE], { cwd: PKG, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    bridge.stdout.on('data', (chunk) => { bridgeLog += chunk.toString() })
    bridge.stderr.on('data', (chunk) => { bridgeLog += chunk.toString() })
    bridge.on('exit', (code, signal) => { exitInfo = { code, signal } })
    const base = `http://127.0.0.1:${port}`
    const health = await waitFor(async () => {
      if (exitInfo) throw new Error(`bridge exited early: ${bridgeLog}`)
      const res = await fetch(`${base}/health`)
      return res.ok ? await res.json() : null
    }, 15000, 'bridge /health')
    if (!health.ok || health.version !== '0.4.0') throw new Error(`unexpected bridge health: ${JSON.stringify(health)}`)
    const initial = await (await fetch(`${base}/state`)).json()
    if (initial.phase !== 'idle' || initial.connected !== false) throw new Error('isolated state was not clean')
    const response = await fetch(`${base}/action`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'connect' }), signal: AbortSignal.timeout(90000),
    })
    const connected = await response.json()
    if (!response.ok || !connected.ok || !connected.connected) {
      throw new Error(`engine connect failed: ${connected.error || JSON.stringify(connected)}`)
    }
    if (!/Optiland/i.test(String(connected.mode || ''))) throw new Error(`unexpected engine mode: ${connected.mode}`)
    const mode = String(connected.mode)
    try { await fetch(`${base}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'disconnect' }) }) } catch {}
    await sleep(800)
    console.log(JSON.stringify({ ok: true, engine: 'Optiland 0.7', mode, bridgeVersion: health.version, connected: true, isolated: true }, null, 2))
  } finally {
    if (bridge && exitInfo === null) {
      try { bridge.kill() } catch {}
      await waitFor(() => exitInfo !== null, 5000, 'bridge shutdown').catch(() => {})
    }
    await sleep(600)
    try { rmSync(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }) } catch {}
  }
}

main().catch((err) => {
  process.stderr.write(`smoke-test failed: ${err.stack || err.message || err}\n`)
  process.exitCode = 1
})
