#!/usr/bin/env node
/**
 * Thin JSON-lines relay between the bridge and the persistent Python Optiland
 * engine.  It deliberately adds no optical logic of its own.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..')
function resolvePython(probe = {}) {
  const env = probe.env ?? process.env
  const exists = probe.exists ?? existsSync
  const platform = probe.platform ?? process.platform
  if (env.DSH_OPTICS_PYTHON) return env.DSH_OPTICS_PYTHON
  const home = env.USERPROFILE || env.HOME || homedir()
  const candidates = platform === 'win32'
    ? [join(PKG, '.venv', 'Scripts', 'python.exe'), join(home, 'AppData', 'Local', 'Programs', 'Python', 'Python311', 'python.exe'), 'python']
    : [join(PKG, '.venv', 'bin', 'python'), 'python3', 'python']
  for (const candidate of candidates) {
    if (!candidate.includes('/') && !candidate.includes('\\')) return candidate
    if (exists(candidate)) return candidate
  }
  return platform === 'win32' ? 'python' : 'python3'
}
const PYTHON = resolvePython()
const SERVER = join(PKG, 'engine', 'optics_server.py')
const optDir = process.argv[2] || ''
if (!existsSync(SERVER)) {
  process.stderr.write(`missing engine: ${SERVER}\n`)
  process.exit(2)
}
const child = spawn(PYTHON, [SERVER], {
  cwd: PKG,
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
})
let alive = true
const forward = (line) => {
  let msg
  try { msg = JSON.parse(line) } catch { process.stdout.write(line + '\n'); return }
  if (msg && msg.event === 'progress') { process.stdout.write(JSON.stringify(msg) + '\n'); return }
  if (msg && msg.id != null) process.stdout.write(JSON.stringify(msg) + '\n')
}
createInterface({ input: child.stdout }).on('line', forward)
child.stderr.on('data', (d) => process.stderr.write(d))
child.on('exit', (code, signal) => {
  alive = false
  process.stderr.write(`optiland engine exited code=${code} signal=${signal || ''}\n`)
  process.exit(code ?? 1)
})
createInterface({ input: process.stdin })
  .on('line', (line) => {
    if (!line.trim() || !alive) return
    let msg
    try { msg = JSON.parse(line) } catch { return }
    // The legacy C# engine needed the install directory; Optiland does not.
    if (msg.cmd === 'ping') msg.opticsDir = optDir
    child.stdin.write(line + '\n')
  })
  .on('close', () => {
    if (alive) child.stdin.end()
    setTimeout(() => { if (alive) child.kill() }, 500)
  })
