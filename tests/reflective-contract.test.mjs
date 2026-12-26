import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateReflectiveImport, validateReflectiveZmxText, isReflective, reflectivePhase, reflectiveAsphereTerms, reflectiveSagValue, reflectiveConicDomainMaxRadiusMm } from '../lib/reflective.mjs'
import { demoProject } from './reflective-test-fixture.mjs'

const BRIDGE = resolve(fileURLToPath(new URL('../lib/bridge.mjs', import.meta.url)))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

test('reflective contract: validate, fail closed on bad structure or fake proof', () => {
  const demo = demoProject('unit-reflective')
  const { project } = validateReflectiveImport(demo)
  assert.equal(project.profile, 'reflective')
  assert.equal(project.reflective.schemaVersion, 1)
  assert.equal(project.reflective.surfaces.length, 6)
  assert.equal(project.reflective.surfaces.filter((s) => s.isReflective).length, 2)
  assert.equal(project.reflective.surfaces.find((s) => s.index === 4).conic, -0.5)
  assert.equal(project.requirements.length, 7)
  assert.equal(project.requirements.find((r) => r.id === 'band').note.includes('SYNTHETIC'), true)
  assert.equal(project.measurements.spot.scatter.length, 2)
  assert.equal(project.measurements.spot.scatter[0].points.length, 48)
  assert.equal(project.rounds.length, 3)
  assert.equal(isReflective(project), true)
  assert.equal(reflectivePhase(project), 'reflective')
  const badCases = [
    ['unknown surface type', (x) => { x.reflective.surfaces[2].surfaceType = 'oddAsphere' }],
    ['conic surface exceeds real-radial domain', (x) => { x.reflective.surfaces[3].conic = 15; x.reflective.surfaces[3].aperture.outerDiameterMm = 90 }],
    ['asphere on non-even surface', (x) => { x.reflective.surfaces[2].asphere = [{ order: 4, coefficient: 1e-8 }] }],
    ['duplicate asphere order', (x) => { x.reflective.surfaces[1].asphere.push({ order: 4, coefficient: 2e-8 }) }],
    ['empty segment ray', (x) => { x.reflective.sampleRays = [{ label: 'empty segments', segments: [] }] }],
    ['non-finite spot scatter', (x) => { x.measurements.spot.scatter[0].points[2].xUm = NaN }],
    ['duplicate requirement id', (x) => { x.requirements[1].id = x.requirements[0].id }],
    ['empty asphere', (x) => { x.reflective.surfaces[1].asphere = [] }],
    ['no material on refractor', (x) => { delete x.reflective.surfaces[1].material }],
    ['missing aperture on real surface', (x) => { delete x.reflective.surfaces[2].aperture }],
    ['inner hole >= outer', (x) => { x.reflective.surfaces[3].aperture.innerDiameterMm = 79 }],
    ['empty sample ray', (x) => { x.reflective.sampleRays = [{ label: 'empty', points: [] }] }],
    ['ray references absent surface', (x) => { x.reflective.sampleRays[0].points[1].surfaceIndex = 99 }],
    ['no engine but metrics present', (x) => { delete x.reflective.engine; delete x.measurements.engine }],
    ['NaN metric', (x) => { x.measurements.rmsSpotUm = NaN }],
    ['path traversal slug', (x) => { x.slug = '../escape' }],
    ['duplicate surface', (x) => { x.reflective.surfaces[2].index = 1 }],
  ]
  for (const [name, mutate] of badCases) {
    const x = structuredClone(demo)
    mutate(x)
    assert.throws(() => validateReflectiveImport(x), Error, name)
  }
})

test('reflective contract: signed conic sag, extended negative conic domain and even-asphere terms', () => {
  // Signed R must keep the sign of sag; standard conic formula at y.
  const y = 10, R = -160, K = -0.92
  const expected = (y * y / R) / (1 + Math.sqrt(1 - (1 + K) * (y / R) ** 2))
  assert.ok(Math.abs(reflectiveSagValue(R, y, K) - expected) < 1e-12)
  assert.ok(reflectiveSagValue(R, y, K) < 0)
  // K=-1 (paraboloid/parabolic Cassegrain mirror) has a finite sag at every radius.
  const parabolic = (y * y / R) / (1 + Math.sqrt(1 - (1 + (-1)) * (y / R) ** 2))
  assert.ok(Math.abs(reflectiveSagValue(R, y, -1) - parabolic) < 1e-12)
  assert.equal(reflectiveConicDomainMaxRadiusMm(R, -1), Infinity)
  // Hyperboloids (1+K<0) have a real sag for every finite height.
  assert.equal(reflectiveConicDomainMaxRadiusMm(R, -7.111), Infinity)
  assert.ok(Number.isFinite(reflectiveSagValue(R, 1000, -7.111)))
  // Oblate ellipsoid K>0 has a finite real-radial domain R/sqrt(1+K).
  const kOblate = 3
  const maxR = reflectiveConicDomainMaxRadiusMm(R, kOblate)
  assert.ok(Math.abs(maxR - Math.abs(R) / Math.sqrt(1 + kOblate)) < 1e-10)
  assert.ok(Number.isFinite(reflectiveSagValue(R, maxR - 0.01, kOblate)))
  assert.equal(reflectiveSagValue(R, maxR + 0.01, kOblate), null)
  assert.throws(() => validateReflectiveImport((() => { const x = demoProject('unit-oblate-domain'); x.reflective.surfaces[3].conic = kOblate; x.reflective.surfaces[3].aperture.outerDiameterMm = 2 * maxR + 2; return x })()), /定义域|根号/)
  // Prolate ellipse K=-0.5 is valid and has the same signed convention.
  assert.ok(Number.isFinite(reflectiveSagValue(45, 10, -0.5)))
  // Even asphere terms: numeric list maps to A4,A6,...; object list preserves all orders.
  assert.deepEqual(reflectiveAsphereTerms([1e-8, -2e-12]).map((a) => [a.order, a.coefficient]), [[4, 1e-8], [6, -2e-12]])
  const sagTerms = reflectiveSagValue(-160, 10, -0.92, [{ order: 4, coefficient: 1e-8 }, { order: 8, coefficient: -3e-18 }, { order: 10, coefficient: 2e-22 }])
  assert.ok(sagTerms !== expected, 'aspheric terms must change the sag')
  assert.ok(Math.abs(reflectiveSagValue(null, 10, 0, [{ order: 8, coefficient: -3e-18 }, { order: 10, coefficient: 2e-22 }]) - (-3e-18 * 10 ** 8 + 2e-22 * 10 ** 10)) < 1e-12)
  // Existing fixture validates a K=-1 surface without error.
  const kMinusOne = demoProject('unit-kminus1')
  kMinusOne.reflective.surfaces[3].conic = -1
  const { project } = validateReflectiveImport(kMinusOne)
  assert.equal(project.reflective.surfaces[3].conic, -1)
})

test('reflective contract: real bridge isolation, durable report, pristine ZMX export and restart', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'optics-reflective-'))
  const work = join(root, 'work'), stateDir = join(root, 'state')
  mkdirSync(work, { recursive: true }); mkdirSync(stateDir, { recursive: true })
  const port = 39761 + Math.floor(Math.random() * 1000)
  let child
  const start = async () => {
    child = spawn(process.execPath, [BRIDGE], { env: { ...process.env, DSH_OPTICS_WORKDIR: work, DSH_OPTICS_STATE_DIR: stateDir, DSH_OPTICS_HTTP_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (d) => { stderr += d })
    for (let i = 0; i < 80; i++) {
      try { const r = await fetch(`http://127.0.0.1:${port}/health`); if (r.ok) return } catch {}
      await sleep(100)
    }
    throw new Error('bridge did not start: ' + stderr)
  }
  const stop = async () => {
    if (!child || child.exitCode != null) return
    const done = new Promise((resolveExit) => child.once('exit', resolveExit))
    child.kill(); await Promise.race([done, sleep(2000)])
  }
  t.after(async () => { await stop(); try { rmSync(root, { recursive: true, force: true }) } catch {} })
  const postRaw = async (body) => {
    const r = await fetch(`http://127.0.0.1:${port}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json(); return { status: r.status, json: j }
  }
  const post = async (body) => { const { status, json } = await postRaw(body); return { ok: status === 200 && json.ok !== false, text: JSON.stringify(json), json } }
  await start()

  // Reflective import/report/export must not require the legacy Python engine.
  let h = await (await fetch(`http://127.0.0.1:${port}/health`)).json()
  assert.equal(h.ok, true); assert.equal(h.version, '0.6.0')

  // A pre-existing refractive project with the same directory/slug must not be overwritten.
  mkdirSync(join(work, 'legacy-demo'), { recursive: true })
  const legacyFile = join(work, 'legacy-demo', 'project.json')
  writeFileSync(legacyFile, JSON.stringify({ slug: 'legacy-demo', title: 'Legacy refractor', profile: 'refractive', marker: 'DO NOT OVERWRITE' }))
  const legacyBefore = readFileSync(legacyFile, 'utf8')
  const collision = await postRaw({ action: 'import-reflective', project: demoProject('legacy-demo') })
  assert.equal(collision.status, 500); assert.match(collision.json.error, /已被折射项目占用/)
  assert.equal(readFileSync(legacyFile, 'utf8'), legacyBefore)

  // Import the synthetic catadioptric fixture, including a report supplement.
  const demo = demoProject('demo-catadioptric')
  demo.reportMarkdown = 'EXT-ONLY-SUPPLEMENT 42\n## 外部补充\n不参与旧模板替换。'
  const imported = await post({ action: 'import-reflective', project: demo })
  assert.equal(imported.ok, true, imported.text)
  const dir = join(work, 'demo-catadioptric')
  assert.equal(existsSync(join(dir, 'project.json')), true)
  assert.equal(existsSync(join(dir, 'report.md')), true)
  assert.equal(readdirSync(dir).filter((x) => x.startsWith('【最新版】')).length, 0)
  const report = readFileSync(join(dir, 'report.md'), 'utf8')
  assert.match(report, /反射\/折反光学设计报告/)
  assert.match(report, /EXT-ONLY-SUPPLEMENT 42/)
  assert.match(report, /规格对照|目标与实际/)
  assert.match(report, /未收敛|被约束否决/)
  assert.match(report, /公差假设|敏感公差|未覆盖/)
  assert.doesNotMatch(report, /1\. 设计需求与整理后的规格/)
  assert.match(imported.json.state.project.reportMarkdown, /EXT-ONLY-SUPPLEMENT 42/)
  assert.equal(imported.json.project.reportPath, join(dir, 'report.md'))

  // Legacy engine endpoints are hard-blocked for reflective projects.
  for (const action of ['theory', 'choose', 'build', 'evaluate', 'optimize', 'feasibility']) {
    const guard = await postRaw({ action, args: {} })
    assert.equal(guard.status, 500, action)
    assert.match(guard.json.error, /旧折射引擎.*隔离/)
  }

  // Old-style ZMX or missing aspheric representation must never be written.
  const noAsphere = demo.zmxText.replace(/TYPE EVENASPH/g, 'TYPE STANDARD')
  let res = await postRaw({ action: 'export-zmx', zmxText: noAsphere })
  assert.equal(res.status, 500); assert.match(res.json.error, /偶次非球面|EVENASPH/)
  const noMirror = demo.zmxText.replace(/GLAS MIRROR/g, 'GLAS AIR')
  res = await postRaw({ action: 'export-zmx', zmxText: noMirror })
  assert.equal(res.status, 500); assert.match(res.json.error, /GLAS MIRROR|退化/)
  assert.equal(readdirSync(dir).filter((x) => x.startsWith('【最新版】')).length, 0)

  // The validated fixture ZMX is written as UTF-16LE with BOM, and a subsequent
  // export archives the previous latest file rather than leaving two "latest".
  const exported = await post({ action: 'export-zmx', zmxText: demo.zmxText })
  assert.equal(exported.ok, true, exported.text)
  // The sync carries three rounds of history; latest round wins the hand-off name.
  const latest = join(dir, '【最新版】demo-catadioptric_第3轮.zmx')
  assert.equal(exported.json.filename, '【最新版】demo-catadioptric_第3轮.zmx')
  assert.equal(exported.json.path, latest)
  assert.equal(existsSync(latest), true)
  let bytes = readFileSync(latest)
  assert.equal(bytes[0], 0xff); assert.equal(bytes[1], 0xfe)
  assert.equal(bytes.subarray(2).toString('utf16le'), demo.zmxText)
  const again = await post({ action: 'export-zmx', zmxText: demo.zmxText })
  assert.equal(again.ok, true)
  assert.equal(readdirSync(dir).filter((x) => x.startsWith('【最新版】')).length, 1)
  assert.equal(readdirSync(join(dir, '_obsolete')).filter((x) => x.endsWith('.zmx')).length, 1)
  // Re-export from the durable source does not require sending the ZMX again.
  const reportAfter = await post({ action: 'report' })
  assert.equal(reportAfter.ok, true, reportAfter.text)
  assert.match(reportAfter.json.markdown, /GLAS MIRROR|外部脚本提供正文/)

  // Simulate a process restart on the same durable directories.
  await stop()
  await start()
  const state = await (await fetch(`http://127.0.0.1:${port}/state`)).json()
  assert.equal(state.project.slug, 'demo-catadioptric')
  assert.equal(state.project.profile, 'reflective')
  assert.equal(state.project.reflective.layoutMode, 'coaxial')
  assert.equal(state.phase, 'reflective')
  assert.match(state.project.reportMarkdown, /EXT-ONLY-SUPPLEMENT 42/)
  assert.equal(state.project.zmxPath, latest)
  // Export still works after restart because the source text was stored, not just
  // a volatile in-memory object.
  const afterRestart = await post({ action: 'export-zmx' })
  assert.equal(afterRestart.ok, true, afterRestart.text)
  assert.equal(readdirSync(dir).filter((x) => x.startsWith('【最新版】')).length, 1)
})
