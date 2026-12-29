import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeSpec, generateCandidates, wavelengths, metricsFromSpec,
  buildRequest, renderReport, toleranceDefaults, isVisibleBand, MATERIALS,
} from '../lib/theory.mjs'

const VIS_F4 = { waveMinUm: 0.4861, waveMaxUm: 0.6563, eflMm: 50, fNumber: 4, halfFieldDeg: 5, pixelsX: 1024, pixelsY: 768 }

test('visible theory: detects 0.38–0.78 μm and keeps band boundaries explicit', () => {
  assert.equal(isVisibleBand({ waveMinUm: 0.38, waveMaxUm: 0.78 }), true)
  assert.equal(isVisibleBand({ waveMinUm: 8, waveMaxUm: 12 }), false)
  const s = normalizeSpec({ waveMinUm: 0.4861, waveMaxUm: 0.6563 })
  assert.equal(s.band, 'VIS')
  assert.equal(s.eflMm, 50)
  assert.equal(s.pitchUm, 5.5)
  assert.equal(s.minEdgeMm, 1.5)
  assert.equal(normalizeSpec({ waveMinUm: 8, waveMaxUm: 12 }).band, 'LWIR')
  assert.throws(() => normalizeSpec({ waveMinUm: 0.3, waveMaxUm: 0.7 }), /0\.38–0\.78|UV/)
  assert.throws(() => normalizeSpec({ waveMinUm: 0.6, waveMaxUm: 1.0 }), /混合|0\.78–2\.5/)
  assert.throws(() => normalizeSpec({ waveMinUm: 1.0, waveMaxUm: 1.7 }), /0\.78–2\.5|混合/)
  assert.throws(() => normalizeSpec({ waveMinUm: 0.7, waveMaxUm: 0.6 }), /必须大于|应/)
})

test('visible theory: F/d/C sampling weights stay inside narrower passbands', () => {
  const s = normalizeSpec(VIS_F4)
  assert.deepEqual(wavelengths(s), [{ um: 0.4861, weight: 1 }, { um: 0.5876, weight: 2 }, { um: 0.6563, weight: 1 }])
  const narrow = wavelengths({ ...s, waveMinUm: 0.5, waveMaxUm: 0.6 })
  assert.deepEqual(narrow, [{ um: 0.5, weight: 1 }, { um: 0.55, weight: 2 }, { um: 0.6, weight: 1 }])
  const m = metricsFromSpec(VIS_F4)
  assert.equal(m.bandLabel, '可见光')
  assert.ok(Math.abs(m.nyquistCyclesMm - 90.909) < 0.01)
  assert.ok(Math.abs(m.diffractionCutoffCyclesMm - 425.5) < 0.2)
  assert.ok(Math.abs(m.airyRadiusUm - 2.87) < 0.05)
})

test('visible theory: three SCHOTT glass candidates and recommendation rule stay aligned', () => {
  const r = generateCandidates(VIS_F4)
  assert.deepEqual(r.candidates.map((c) => c.id), ['singlet-nbk7', 'doublet-nbk7-nsf11', 'triplet-cooke-nsk16-nf2'])
  assert.equal(r.recommendation.id, 'triplet-cooke-nsk16-nf2')
  assert.match(r.recommendation.reasons.join(' '), /F\/4.*相对孔径|半视场 5\.00°/)
  assert.doesNotMatch(r.recommendation.reasons.join(' '), /单片低成本/)
  assert.ok(r.candidates.every((c) => c.seed && c.seed.surfaces.every((s) => s.catalog === 'SCHOTT' || s.material === '')))
  assert.equal(r.candidates[0].seed.surfaces[0].material, 'N-BK7')
  assert.equal(r.candidates[1].seed.surfaces[0].material, 'N-BK7')
  assert.equal(r.candidates[1].seed.surfaces[2].material, 'N-SF11')
  assert.equal(generateCandidates({ ...VIS_F4, fNumber: 10, halfFieldDeg: 1 }).recommendation.id, 'singlet-nbk7')
  assert.equal(generateCandidates({ ...VIS_F4, fNumber: 6, halfFieldDeg: 3 }).recommendation.id, 'doublet-nbk7-nsf11')
  for (const key of ['N-BK7', 'N-SF11', 'N-SK16', 'N-F2']) assert.equal(MATERIALS[key].catalog, 'SCHOTT')
})

test('visible theory: Cooke triplet seed is scaled, stopped at surface 4, and stays near target EFL', () => {
  const r = generateCandidates({ ...VIS_F4, eflMm: 100 })
  const c = r.candidates.find((x) => x.id === 'triplet-cooke-nsk16-nf2')
  assert.equal(c.classicCooke, true)
  assert.equal(c.stopSurface, 4)
  assert.equal(c.seed.surfaces.length, 6)
  assert.ok(Math.abs(c.seed.paraxialEflMm / 100 - 1) < 0.01)
  assert.ok(Math.abs(c.seed.surfaces[0].radius - 44.02718) < 1e-4)
  assert.ok(Math.abs(c.seed.surfaces[2].thickness - 4.4) < 1e-6)
  assert.deepEqual(c.seed.surfaces.map((s) => s.material), ['N-SK16', '', 'N-F2', '', 'N-SK16', ''])
  const req = buildRequest(c, r.spec)
  assert.equal(req.stop, 4)
  assert.equal(req.waves.length, 3)
  assert.equal(req.fields.at(-1).y, r.spec.halfFieldDeg)
  const ir = generateCandidates({ waveMinUm: 8, waveMaxUm: 12, eflMm: 50, fNumber: 1, halfFieldDeg: 7.7 })
  assert.equal(ir.spec.band, 'LWIR')
  assert.ok(ir.candidates.some((x) => x.id === 'triplet-ge-znse-ge'))
  assert.ok(ir.candidates.every((x) => !['N-BK7', 'N-F2'].includes(x.seed?.surfaces[0].material)))
})

test('visible theory: report carries visible glass and wavelength content without thermal-IR template leakage', () => {
  const r = generateCandidates(VIS_F4)
  const c = r.candidates.find((x) => x.recommended)
  const md = renderReport({
    phase: 'theory',
    project: { title: '可见光 50 mm F/4 测试镜头', spec: r.spec, theory: r, choice: { id: c.id, name: c.name } },
  })
  assert.match(md, /可见光 0\.4861–0\.6563 µm/)
  assert.match(md, /SCHOTT 冕牌\/火石玻璃/)
  assert.match(md, /经典 Cooke 三片/)
  assert.match(md, /不是 Zemax ZOS-API/)
  assert.doesNotMatch(md, /冷反射/)
  assert.doesNotMatch(md, /长波红外/)
  assert.doesNotMatch(md, /Ge\/ZnSe/)
})

test('visible theory: report trusts Optiland ok geometry status and keeps history project-scoped', () => {
  const r = generateCandidates(VIS_F4)
  const c = r.candidates.find((x) => x.recommended)
  const p = { slug: 'vis-accept', title: '可见光验收', spec: r.spec, theory: r, choice: { id: c.id, name: c.name }, modelPath: 'design.opt.json', feasibility: {
    config: { eflTargetMm: 50, eflShiftPct: 1, rmsLimitUm: 5.5, mtfNyquistMin: 0.2, nyquistCyclesMm: 90.9091, radiusMm: 0.01, centerThicknessMm: 0.02, airGapMm: 0.01, indexNd: 0.0002, decenterMm: 0.01, tiltDeg: 0.01, trials: 20, seed: 1, sigmaLevel: 3, rmsDegradationPct: 20, mtfDropMax: 0.05 },
    nominal: { ok: true, eflMm: 50, meanRmsUm: 2.72, minMtfNyquist: 0.23 },
    monteCarlo: { summary: { robustYieldPct: 25, robustPassCount: 5, completed: 20, specYieldPct: 50, traceFailures: 0, robustYieldCi95Pct: [11.2, 46.9] } },
    linear: {}, sensitivity: [], toleranceCount: 27, timestamp: '2026-12-29 21:17:44',
    physicalValidity: { status: 'ok', isPhysicallyRealizable: true, blockingIssues: [] },
    geometry: { isPhysicallyRealizable: true, blockingIssues: [] }, manufacturability: { concerns: [], note: '光学预筛' }, limitations: [],
  } }
  const md = renderReport({ phase: 'evaluated', project: p, history: [
    { time: 't1', action: '新建项目', detail: 'vis-accept 可见光', project: 'vis-accept' },
    { time: 't2', action: '新建项目', detail: 'lwir-old 红外', project: 'lwir-old' },
    { time: 't3', action: '旧历史', detail: 'lwir-old 红外', project: null },
    { time: 't4', action: '连接 Optiland', detail: '已连接 Optiland 数值引擎', project: 'vis-accept' },
  ] })
  assert.match(md, /实体几何硬门（一票否决）：通过/)
  assert.match(md, /稳健良率 \*\*25\.0%\*\*/)
  assert.doesNotMatch(md, /几何硬门未通过/)
  assert.match(md, /vis-accept 可见光/)
  assert.doesNotMatch(md, /lwir-old|旧历史/)
  assert.doesNotMatch(md, /已连接 Optiland 数值引擎/)
})

test('visible theory: tolerance presets are band-aware and infrared defaults stay frozen', () => {
  const vis = toleranceDefaults(VIS_F4)
  assert.equal(vis.preset, 'visible-prototype-tight')
  assert.equal(vis.rmsLimitUm, 5.5)
  assert.equal(vis.mtfNyquistMin, 0.2)
  assert.equal(vis.rmsDegradationPct, 20)
  assert.equal(vis.mtfDropMax, 0.05)
  for (const k of ['radiusMm', 'airGapMm', 'indexNd', 'decenterMm', 'tiltDeg']) assert.equal(vis[k], k === 'indexNd' ? 0.0002 : 0.01)
  assert.equal(vis.centerThicknessMm, 0.02)
  const visCustom = toleranceDefaults({ ...VIS_F4, pitchUm: 4.0 })
  assert.equal(visCustom.rmsLimitUm, 4.0)
  const ir = toleranceDefaults({ waveMinUm: 8, waveMaxUm: 12, pitchUm: 17 })
  assert.equal(ir.preset, 'infrared-default')
  assert.equal(ir.mtfNyquistMin, 0.3)
  assert.equal(ir.rmsLimitUm, 17)
  for (const k of ['radiusMm', 'centerThicknessMm', 'airGapMm', 'decenterMm', 'tiltDeg']) assert.equal(ir[k], 0.05)
  assert.equal(ir.indexNd, 0.0005)
  assert.equal(ir.sigmaLevel, 3)
  assert.equal(toleranceDefaults({ waveMinUm: 8, waveMaxUm: 12 }).rmsLimitUm, 17)
})
