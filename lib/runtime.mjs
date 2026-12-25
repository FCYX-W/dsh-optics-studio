import { existsSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { homedir } from 'node:os'

/** Spawn a real Node process even when the DSH host itself is Electron. */
export function resolveNode(probe = {}) {
  const env = probe.env ?? process.env
  const exists = probe.exists ?? existsSync
  const execPath = probe.execPath ?? process.execPath
  for (const key of ['DSH_OPTICS_NODE', 'DSH_NODE_EXECUTABLE', 'DSH_DESKTOP_NODE_EXECUTABLE']) {
    if (env[key] && exists(env[key])) return env[key]
  }
  if (!(probe.versions ?? process.versions).electron) return execPath
  const home = env.USERPROFILE || env.HOME || homedir()
  const candidates = [
    join(home, '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'node', 'bin', 'node.exe'),
    join(dirname(execPath), 'resources', 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node.exe'),
    join(dirname(execPath), 'resources', 'runtime', 'node', 'node.exe'),
  ]
  for (const p of candidates) if (exists(p)) return p
  for (const entry of String(env.PATH || env.Path || '').split(probe.pathDelimiter ?? delimiter)) {
    const p = join(entry.replace(/^"|"$/g, '').trim(), 'node.exe')
    if (entry.trim() && exists(p)) return p
  }
  return execPath
}
