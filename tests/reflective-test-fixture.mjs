// Synthetic contract fixture only. It is NOT a calculated optical design.
// Used to test import validation, rendering, report isolation and ZMX handling.
export function demoProject(slug = 'demo-catadioptric') {
  const mtf = (label, peak, nyq, fieldDeg) => {
    const x = [0, 0.25, 0.5, 0.75, 1]
    const y = x.map((t) => Number((peak * Math.exp(-0.7 * t) * (nyq ? 1 : 1)).toFixed(4)))
    return { label, x, y, atNyquist: y.at(-1), fieldDeg }
  }
  const scatter = [
    { label: '示例 轴上 · λ 4 µm', fieldDeg: 0, wavelengthUm: 4, rmsUm: 3.1, points: Array.from({ length: 48 }, (_, i) => ({ xUm: Number((3.1 * Math.cos(i * 0.43)).toFixed(3)), yUm: Number((2.6 * Math.sin(i * 0.43)).toFixed(3)) })) },
    { label: '示例 轴外 · λ 4 µm', fieldDeg: 0.8, wavelengthUm: 4, rmsUm: 3.7, points: Array.from({ length: 48 }, (_, i) => ({ xUm: Number((3.7 * Math.cos(i * 0.37 + 0.4)).toFixed(3)), yUm: Number((2.9 * Math.sin(i * 0.37 + 0.4)).toFixed(3)) })) },
  ]
  return {
    slug, title: '折反式红外物镜（契约测试示例，非真实设计）', profile: 'reflective', subtype: 'catadioptric',
    description: 'SYNTHETIC TEST FIXTURE：仅用于验证反射/折反面板、报告和接口契约，所有指标与光线均为演示数据，不构成光学设计或制造依据。',
    spec: { 工作波段: '3–5 µm（示例）', 有效焦距: '100 mm（示例）', 相对孔径: 'F/2（示例）', 视场: '±0.8°（示例）', 备注: 'SYNTHETIC FIXTURE' },
    requirements: [
      { id: 'efl', label: '有效焦距 EFL（示例）', key: 'eflMm', unit: 'mm', target: 100, operator: 'withinPct', tolerancePct: 1, note: 'SYNTHETIC，仅界面测试' },
      { id: 'fno', label: '相对孔径 F/#（示例）', key: 'fNumber', target: 2, operator: '==', toleranceAbs: 0.05, note: 'SYNTHETIC' },
      { id: 'rms', label: '几何 RMS 点列（示例目标 3.0）', key: 'rmsSpotUm', unit: 'µm', target: 3.0, operator: '<=', note: 'SYNTHETIC，故意设为未达标以测试红标' },
      { id: 'mtf-axis', label: 'MTF@Nyquist 轴上（示例）', key: 'mtfOnAxisNyquist', target: 0.4, operator: '>=', note: 'SYNTHETIC' },
      { id: 'mtf-full', label: 'MTF@Nyquist 全视场（示例）', key: 'mtfFullFieldNyquist', target: 0.25, operator: '>=', note: 'SYNTHETIC' },
      { id: 'band', label: '工作波段（外部示例）', target: '3–5 µm（示例）', operator: 'match', note: 'SYNTHETIC; 外部未提供结构化实际值，应未判定' },
      { id: 'missing', label: '未提供的外部项目（示例）', key: 'notImplementedMetric', target: 1, operator: '<=', note: 'SYNTHETIC; 不应显示通过' },
    ],
    capabilities: { reflectiveLayout: true, nativeReflectiveCalculation: false, toleranceRecompute: false, zmx: true },
    topology: { layoutMode: 'coaxial', folds: 2, obscurationRatio: 0.32 },
    reflective: {
      schemaVersion: 1, subtype: 'catadioptric', layoutMode: 'coaxial', status: 'received', round: 1,
      engine: { name: 'SYNTHETIC CONTRACT FIXTURE — not a real calculation', version: 'test-only', isZemaxMeasured: false },
      surfaces: [
        { index: 0, label: 'OBJ', kind: 'object', surfaceType: 'plane', zMm: -60, thicknessMm: 60 },
        { index: 1, label: '矫正镜前表面', kind: 'refractor', surfaceType: 'evenAsphere', zMm: 0, radiusMm: -120, conic: 0, asphere: [{ order: 4, coefficient: 1.2e-8 }, { order: 6, coefficient: -2e-12 }], thicknessMm: 6, aperture: { outerDiameterMm: 86 }, material: 'ZNSE', isReflective: false },
        { index: 2, label: '矫正镜后表面', kind: 'refractor', surfaceType: 'sphere', zMm: 6, radiusMm: -110, thicknessMm: 65, aperture: { outerDiameterMm: 82 }, material: 'ZNSE', isReflective: false },
        { index: 3, label: '主镜（带中心孔）', kind: 'reflector', surfaceType: 'conic', zMm: 71, radiusMm: -160, conic: -0.92, thicknessMm: 28, aperture: { outerDiameterMm: 78, innerDiameterMm: 22 }, material: 'MIRROR', isReflective: true, role: 'primary', isStop: true },
        { index: 4, label: '次镜', kind: 'reflector', surfaceType: 'conic', zMm: 45, radiusMm: -45, conic: -0.5, thicknessMm: 35, aperture: { outerDiameterMm: 22 }, material: 'MIRROR', isReflective: true, role: 'secondary' },
        { index: 5, label: 'IMA', kind: 'image', surfaceType: 'plane', zMm: 80 },
      ],
      elements: [
        { id: 'corrector', kind: 'lens', label: '矫正镜（示例）', surfaces: [1, 2], material: 'ZNSE', substrateThicknessMm: 6 },
        { id: 'primary', kind: 'mirror', label: '主镜', surfaces: [3], material: 'MIRROR', substrateThicknessMm: 12, mountClearanceMm: 8 },
        { id: 'secondary', kind: 'mirror', label: '次镜', surfaces: [4], material: 'MIRROR', substrateThicknessMm: 8, mountClearanceMm: 5 },
        { id: 'baffle', kind: 'baffle', label: '中心遮拦/挡光筒（仅拓扑示例）', surfaces: [] },
      ],
      sampleRays: [
        { label: '上边缘示例光线', kind: 'marginal', points: [{ zMm: -60, yMm: 22 }, { zMm: 0, yMm: 21, surfaceIndex: 1 }, { zMm: 6, yMm: 21, surfaceIndex: 2 }, { zMm: 71, yMm: 12, surfaceIndex: 3 }, { zMm: 45, yMm: 5, surfaceIndex: 4 }, { zMm: 80, yMm: -0.8, surfaceIndex: 5 }] },
        { label: '下边缘示例光线', kind: 'marginal', points: [{ zMm: -60, yMm: -22 }, { zMm: 0, yMm: -21, surfaceIndex: 1 }, { zMm: 6, yMm: -21, surfaceIndex: 2 }, { zMm: 71, yMm: -12, surfaceIndex: 3 }, { zMm: 45, yMm: -5, surfaceIndex: 4 }, { zMm: 80, yMm: 0.8, surfaceIndex: 5 }] },
        { label: '轴外示例光线', kind: 'chief', points: [{ zMm: -60, yMm: 15 }, { zMm: 0, yMm: 12, surfaceIndex: 1 }, { zMm: 6, yMm: 12, surfaceIndex: 2 }, { zMm: 71, yMm: 18, surfaceIndex: 3 }, { zMm: 45, yMm: 10, surfaceIndex: 4 }, { zMm: 80, yMm: 6, surfaceIndex: 5 }] },
      ],
      checks: [{ id: 'demo-evidence', label: '数据性质', status: 'synthetic-fixture', detail: '不是实算结果' }],
    },
    measurements: {
      engine: 'SYNTHETIC FIXTURE（非真实追迹）',
      firstOrder: { eflMm: 100, realFNum: 2, paraxialFNum: 2, entrancePupilDiameterMm: 50, halfFieldDeg: 0.8, halfImageHeightMm: 0.7, totalLengthMm: 140, bflMm: 9, obscurationRatio: 0.32 },
      rmsSpotUm: 3.42, isSynthetic: true, notes: '演示数字，不是光线追迹或 Zemax 实测；不得用于设计判断。',
      mtf: { nyquistCyclesMm: 1, series: [mtf('示例 轴上', 0.95, true, 0), mtf('示例 轴外', 0.90, true, 0.8)] },
      spot: { rows: [{ field: 0, rmsSpotUm: 3.1, label: '示例轴上' }, { field: 0.8, rmsSpotUm: 3.7, label: '示例轴外' }], scatter },
    },
    rounds: [
      { n: 1, status: 'passed', conclusion: '示例：该轮在假设目标内（非实算）', variableSummary: '示例变量：中心厚度 +0.10 mm', before: { rmsSpotUm: 4.20, mtfOnAxisNyquist: 0.42 }, after: { rmsSpotUm: 3.80, mtfOnAxisNyquist: 0.46 } },
      { n: 2, status: 'failed', converged: false, conclusion: '示例：未收敛 / 未达标（非实算）', variableSummary: { '第 3 面半径': '×1.01', '空气间隔': '+0.20 mm' }, before: { rmsSpotUm: 3.80, mtfOnAxisNyquist: 0.46 }, after: { rmsSpotUm: 4.10, mtfOnAxisNyquist: 0.40 } },
      { n: 3, status: 'failed', converged: true, constraintRejected: true, conclusion: '示例：几何约束否决（非实算）', variableSummary: '示例变量：镜间距 +1.50 mm', before: { rmsSpotUm: 3.80, mtfOnAxisNyquist: 0.46 }, after: { rmsSpotUm: 3.10, mtfOnAxisNyquist: 0.50 } },
    ],
    feasibility: {
      status: 'demo-only', verdict: 'SYNTHETIC FIXTURE / 非实算',
      assumptions: ['示例公差仅用于界面测试，不是供应商承诺。'],
      physicalValidity: { status: 'demo-only', note: '示例不执行真实几何检查。', checks: [{ id: 'example', label: '演示检查', status: 'demo-only' }] },
      limitations: ['SYNTHETIC FIXTURE：真实公差、镀膜、热分析与样机验证均未执行。'],
    },
    zmxText: [
      'VERS 2001', 'AUTH 20261226', 'TEST SYNTHETIC CONTRACT FIXTURE — NOT A DESIGN', 'UNIT MM X WAV O,', 'WAVM 1 4.0000 1',
      'SURF 0', 'COMM OBJ', 'TYPE STANDARD', 'CURV 0', 'DISZ 60', 'DIAM 0',
      'SURF 1', 'COMM DEMO CORRECTOR FRONT', 'TYPE EVENASPH', 'CURV -0.008333333', 'DISZ 6', 'GLAS ZNSE', 'DIAM 43', 'PARM 1 1.2e-8', 'PARM 2 -2e-12',
      'SURF 2', 'COMM DEMO CORRECTOR BACK', 'TYPE STANDARD', 'CURV -0.009090909', 'DISZ 65', 'GLAS ZNSE', 'DIAM 41',
      'SURF 3', 'COMM DEMO PRIMARY MIRROR', 'TYPE COORDBRK', 'PARM 1 0', 'SURF 4', 'COMM DEMO PRIMARY MIRROR', 'TYPE EVENASPH', 'STOP', 'CURV -0.00625', 'DISZ 28', 'GLAS MIRROR', 'DIAM 39', 'CONI -0.92',
      'SURF 5', 'COMM DEMO SECONDARY MIRROR', 'TYPE COORDBRK', 'SURF 6', 'COMM DEMO SECONDARY MIRROR', 'TYPE STANDARD', 'CURV -0.022222222', 'DISZ 35', 'GLAS MIRROR', 'DIAM 11', 'CONI -0.5',
      'SURF 7', 'COMM DEMO IMAGE', 'TYPE STANDARD', 'CURV 0', 'DISZ 0', 'DIAM 12',
    ].join('\r\n'),
  }
}

export function reflectiveZmxText(overrides = {}) {
  const p = demoProject()
  return (overrides.zmxText ?? p.zmxText)
}
