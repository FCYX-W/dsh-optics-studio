import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateReflectiveImport } from '../lib/reflective.mjs'
import { demoProject } from './reflective-test-fixture.mjs'

const BRIDGE = resolve(fileURLToPath(new URL('../lib/bridge.mjs', import.meta.url)))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2), 'utf8')

test('project picker: manual external folders, reflective shortcut, validation and persisted reopen', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'optics-picker-'))
  const work = join(root, 'DSH'), stateDir = join(root, 'state')
  mkdirSync(work, { recursive: true }); mkdirSync(stateDir, { recursive: true })

  // A canonical root project. Its stored paths are deliberately stale: open-project
  // must still use the descriptor's real directory rather than PROJECTS_ROOT/slug.
  const rootDir = join(work, 'root-refractor')
  mkdirSync(rootDir, { recursive: true })
  writeJson(join(rootDir, 'project.json'), {
    slug: 'root-refractor', title: '内置可见光折射工程', profile: 'refractive',
    dir: join(root, 'old-location'), projectFile: join(root, 'old-location', 'project.json'),
    spec: { band: 'visible' }, theory: { summary: 'stored theory' }, choice: { id: 'root-choice' },
  })

  // Folders the user chooses manually live outside the canonical root.
  const extBase = join(root, 'manually-chosen')
  const extRefrDir = join(extBase, '我的外部折射')
  mkdirSync(extRefrDir, { recursive: true })
  writeJson(join(extRefrDir, 'project.json'), {
    slug: 'ext-refractor', title: '外部长波红外折射工程', profile: 'refractive',
    dir: join(extBase, 'old'), projectFile: join(extBase, 'old', 'project.json'),
    spec: { eflMm: 80, fNumber: 1.4 }, measurements: { rmsSpotUm: 8.2, timestamp: '2026-12-26 12:10:00' },
    nested: { artifact: join(extBase, 'old', 'versions', 'round-1.opt.json') },
  })
  const extReflDir = join(extBase, '外部折反')
  mkdirSync(extReflDir, { recursive: true })
  const rp = validateReflectiveImport(demoProject('ext-reflector')).project
  rp.title = '外部折反长波工程'; rp.dir = join(extBase, 'before-move'); rp.projectFile = join(extBase, 'before-move', 'project.json')
  rp.updatedAt = '2026-12-26 12:20:00'
  writeJson(join(extReflDir, 'project.json'), rp)

  // Near misses must be rejected without loading or rewriting them.
  const noManifestDir = join(extBase, '只有版本目录'); mkdirSync(noManifestDir, { recursive: true })
  const badJsonDir = join(extBase, '坏清单'); mkdirSync(badJsonDir, { recursive: true })
  writeFileSync(join(badJsonDir, 'project.json'), '{ not valid json', 'utf8')
  const badSlugDir = join(extBase, '坏标识'); mkdirSync(badSlugDir, { recursive: true })
  writeJson(join(badSlugDir, 'project.json'), { slug: '../escape', title: 'bad', profile: 'refractive' })
  const badProfileDir = join(extBase, '未知类型'); mkdirSync(badProfileDir, { recursive: true })
  writeJson(join(badProfileDir, 'project.json'), { slug: 'unknown-kind', title: 'bad', profile: 'quantum' })

  const port = 40601 + Math.floor(Math.random() * 800)
  let child
  let stderr = ''
  const start = async () => {
    stderr = ''
    child = spawn(process.execPath, [BRIDGE], { env: { ...process.env, DSH_OPTICS_WORKDIR: work, DSH_OPTICS_STATE_DIR: stateDir, DSH_OPTICS_HTTP_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stderr.on('data', (d) => { stderr += d })
    for (let i = 0; i < 100; i++) {
      try { const r = await fetch(`http://127.0.0.1:${port}/health`); if (r.ok) return } catch {}
      await sleep(80)
    }
    throw new Error('bridge did not start: ' + stderr)
  }
  const stop = async () => {
    if (!child || child.exitCode != null) return
    const gone = new Promise((done) => child.once('exit', done))
    child.kill(); await Promise.race([gone, sleep(2500)])
  }
  t.after(async () => { await stop(); try { rmSync(root, { recursive: true, force: true }) } catch {} })
  const getState = async () => (await fetch(`http://127.0.0.1:${port}/state`)).json()
  const postRaw = async (body) => {
    const r = await fetch(`http://127.0.0.1:${port}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: r.status, json: await r.json() }
  }
  const okPost = async (body) => { const x = await postRaw(body); assert.equal(x.status, 200, JSON.stringify(x.json)); return x.json }

  await start()
  let s = await getState()
  assert.equal(s.projects.length, 1)
  assert.equal(s.projects[0].dir, rootDir)
  assert.equal(s.projects[0].profile, 'refractive')
  assert.deepEqual(s.externalProjects, [])

  // Opening from the canonical list must not go stale to old-location.
  let r = await okPost({ action: 'open-project', slug: 'root-refractor' })
  assert.equal(r.state.project.dir, rootDir)
  assert.equal(r.state.project.projectFile, join(rootDir, 'project.json'))

  // Invalid choices fail closed and leave the current project untouched.
  for (const [dir, rx] of [[noManifestDir, /project\.json/], [badJsonDir, /无法解析/], [badSlugDir, /无效|slug/i], [badProfileDir, /未知 profile/], [join(root, 'not-here'), /不存在|不可访问/], ['', /缺少/]]) {
    const bad = await postRaw({ action: 'open-folder', dir })
    assert.notEqual(bad.status, 200, 'must reject ' + dir)
    assert.match(String(bad.json.error), rx)
    const now = await getState()
    assert.equal(now.project.slug, 'root-refractor'); assert.equal(now.project.dir, rootDir)
  }

  // A valid external folder is opened directly by path, migrated in memory/disk,
  // remembered as external, and is visible to the UI through /state.
  r = await okPost({ action: 'open-folder', dir: extRefrDir })
  assert.equal(r.state.project.slug, 'ext-refractor')
  assert.equal(r.state.project.title, '外部长波红外折射工程')
  assert.equal(r.state.project.dir, extRefrDir)
  assert.equal(r.state.project.nested.artifact, join(extRefrDir, 'versions', 'round-1.opt.json'))
  assert.equal(r.state.project.measurements.rmsSpotUm, 8.2)
  assert.equal(r.state.externalProjects.length, 1)
  assert.equal(r.state.externalProjects[0].dir, extRefrDir)
  assert.equal(r.state.externalProjects[0].external, true)
  const migratedOnDisk = JSON.parse(readFileSync(join(extRefrDir, 'project.json'), 'utf8'))
  assert.equal(migratedOnDisk.dir, extRefrDir)
  assert.equal(migratedOnDisk.nested.artifact, join(extRefrDir, 'versions', 'round-1.opt.json'))

  // The user also selects their external reflective folder once; it is remembered
  // alongside its round-by-round optimization data and can be reopened by the button.
  r = await okPost({ action: 'open-folder', dir: extReflDir })
  assert.equal(r.state.project.slug, 'ext-reflector')
  assert.equal(r.state.project.profile, 'reflective')
  assert.equal(r.state.project.dir, extReflDir)
  assert.equal(r.state.project.reflective.surfaces.length, 6)
  assert.ok(Array.isArray(r.state.project.rounds) && r.state.project.rounds.length >= 3)
  assert.equal(r.state.externalProjects.length, 2)

  // Reflective shortcut finds the external reflective project without the caller
  // knowing its path or slug; it opens directly on the optimization review data.
  r = await okPost({ action: 'open-folder', dir: rootDir })
  assert.equal(r.state.project.profile, 'refractive')
  r = await okPost({ action: 'open-reflective' })
  assert.equal(r.state.project.slug, 'ext-reflector')
  assert.equal(r.state.project.profile, 'reflective')
  assert.equal(r.state.project.dir, extReflDir)
  assert.equal(r.state.project.reflective.surfaces.length, 6)
  assert.ok(Array.isArray(r.state.project.rounds) && r.state.project.rounds.length >= 3)
  assert.match(r.state.history.at(-1).action, /选择工程文件夹|打开/)

  // The folder survives bridge restart, and the active external project is reopened
  // from disk rather than silently falling back to a root project with another slug.
  await stop(); await start()
  s = await getState()
  assert.equal(s.project.slug, 'ext-reflector'); assert.equal(s.project.dir, extReflDir)
  assert.deepEqual(s.externalProjects.map((x) => x.dir).sort(), [extReflDir, extRefrDir].sort())
  r = await okPost({ action: 'open-folder', dir: extRefrDir })
  assert.equal(r.state.project.slug, 'ext-refractor')
  assert.equal(r.state.project.spec.eflMm, 80)
  r = await okPost({ action: 'open-project', slug: 'root-refractor' })
  assert.equal(r.state.project.dir, rootDir)
  r = await okPost({ action: 'open-reflective' })
  assert.equal(r.state.project.slug, 'ext-reflector')

  // Missing remembered folders are dropped after restart; active project falls back cleanly.
  await okPost({ action: 'open-project', slug: 'root-refractor' })
  rmSync(extRefrDir, { recursive: true, force: true }); await stop(); await start()
  s = await getState()
  assert.equal(s.project.slug, 'root-refractor')
  assert.deepEqual(s.externalProjects.map((x) => x.dir), [extReflDir])
})
