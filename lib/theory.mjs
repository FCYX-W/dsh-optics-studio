/**
 * First-order refractive lens theory for LWIR and visible designs.
 * Pure functions, no Optiland dependency. Numbers here are DESIGN ESTIMATES;
 * only the engine's real ray trace is a measured score.
 */
const D2R = Math.PI / 180
export const MATERIALS = {
  Ge:  { glass: 'GERMANIUM', n: 4.003, range: [8, 12], density: 5.33, price: '高', note: 'LWIR 常用高折射率材料；吸收低、色散小，密度大且对温度敏感。' },
  Si:  { glass: 'SILICON',   n: 3.418, range: [8, 12], density: 2.33, price: '中', note: '比 Ge 轻、热导好；长波吸收上升，需限制厚度并核对用途。' },
  ZnSe:{ glass: 'ZNSE',      n: 2.406, range: [8, 12], density: 5.27, price: '很高', note: '透射范围宽、色散低，适合做负片/校正片；材料贵且较软。' },
  // Visible glasses use the bundled Optiland refractiveindex.info SCHOTT
  // catalog. nd is the helium d-line index and abbe is Vd. The design band
  // is restricted to the visible spectrum; do not extrapolate these glasses
  // into the thermal infrared.
  'N-BK7':  { glass: 'N-BK7',  n: 1.51680, abbe: 64.17, range: [0.38, 0.78], catalog: 'SCHOTT', density: 2.52, price: '低', note: '硼硅冕牌玻璃；可见光透过好、成本低，常作正透镜。' },
  'N-SF11': { glass: 'N-SF11', n: 1.78472, abbe: 25.68, range: [0.38, 0.78], catalog: 'SCHOTT', density: 4.74, price: '中', note: '高折射率高色散重火石玻璃；常作负透镜提供色差校正，含铅配方需核对环保合规。' },
  'N-SK16': { glass: 'N-SK16', n: 1.62041, abbe: 60.32, range: [0.38, 0.78], catalog: 'SCHOTT', density: 3.50, price: '中', note: '较重冕牌玻璃；折射率高于 N-BK7、色散仍较低，可用于正透镜。' },
  'N-F2':   { glass: 'N-F2',   n: 1.62005, abbe: 36.37, range: [0.38, 0.78], catalog: 'SCHOTT', density: 3.62, price: '中', note: '锑火石玻璃；中等折射率与较高色散，是经典 Cooke 三片中片负透镜的现代对应牌号。' },
  'N-SF2':  { glass: 'N-SF2',  n: 1.64769, abbe: 33.80, range: [0.38, 0.78], catalog: 'SCHOTT', density: 4.27, price: '中', note: '重火石玻璃；色散高于 N-F2，可用于需要更强色差校正的双片或三片负片。' },
}
export function isVisibleBand(spec) {
  const s = typeof spec === 'string' ? JSON.parse(spec) : spec
  const lo = Number(s.waveMinUm ?? 8), hi = Number(s.waveMaxUm ?? 12)
  return Number.isFinite(lo) && Number.isFinite(hi) && lo >= 0.38 && hi <= 0.78
}
function finite(v, name, min, max) {
  const x = Number(v)
  if (!Number.isFinite(x) || x < min || x > max) throw new Error(`${name} 应在 ${min}–${max} 范围内`)
  return x
}
export function normalizeSpec(input = {}) {
  const s = typeof input === 'string' ? JSON.parse(input) : input
  const waveMinUm = finite(s.waveMinUm ?? 8, 'waveMinUm', 0.2, 20)
  const waveMaxUm = finite(s.waveMaxUm ?? 12, 'waveMaxUm', 0.2, 20)
  if (waveMaxUm <= waveMinUm) throw new Error('waveMaxUm 必须大于 waveMinUm')
  if (waveMinUm < 0.38) throw new Error('当前材料库只支持完整位于 0.38–0.78 µm 内的可见光设计或热红外设计；不支持 UV、跨 UV/可见混合波段。')
  if (waveMaxUm > 0.78 && waveMinUm < 2.5) throw new Error('当前版本支持完整位于 0.38–0.78 µm 内的可见光设计或 2.5–20 µm 的红外设计；不支持跨可见/红外混合波段或 0.78–2.5 µm 近红外/短波红外波段（材料色散与增透膜体系不同）。')
  const eflMm = finite(s.eflMm ?? 50, 'eflMm', 1, 2000)
  const fNumber = finite(s.fNumber ?? 1.0, 'fNumber', 0.6, 16)
  const pitchMm = finite(s.pitchUm ?? (isVisibleBand({ waveMinUm, waveMaxUm }) ? 5.5 : 17), 'pitchUm', 3, 200) / 1000
  const pixelsX = Math.round(finite(s.pixelsX ?? 640, 'pixelsX', 16, 8192))
  const pixelsY = Math.round(finite(s.pixelsY ?? 480, 'pixelsY', 16, 8192))
  const diagHalf = Math.hypot(pixelsX * pitchMm / 2, pixelsY * pitchMm / 2)
  const halfFieldDeg = finite(s.halfFieldDeg ?? Math.atan(diagHalf / eflMm) / D2R, 'halfFieldDeg', 0.01, 30)
  const waveCount = Math.round(finite(s.waveCount ?? 3, 'waveCount', 1, 7))
  const visible = isVisibleBand({ waveMinUm, waveMaxUm })
  return {
    mode: 'coaxial-fixed-focus',
    band: visible ? 'VIS' : String(s.band || (waveMaxUm > 7 ? 'LWIR' : waveMaxUm > 2.5 ? 'MWIR' : 'SWIR')),
    waveMinUm, waveMaxUm, waveCount, eflMm, fNumber,
    apertureMm: eflMm / fNumber, pitchUm: pitchMm * 1000, pixelsX, pixelsY,
    halfFieldDeg: Number(halfFieldDeg.toFixed(4)), cooling: s.cooling === 'cooled' ? 'cooled' : 'uncooled',
    maxLengthMm: finite(s.maxLengthMm ?? 120, 'maxLengthMm', 5, 2000),
    minAirMm: finite(s.minAirMm ?? 0.4, 'minAirMm', 0.05, 20),
    minCenterMm: finite(s.minCenterMm ?? 2.0, 'minCenterMm', 0.3, 30),
    minEdgeMm: finite(s.minEdgeMm ?? (visible ? 1.5 : 2.5), 'minEdgeMm', 0.2, 30),
    maxCenterMm: finite(s.maxCenterMm ?? 15, 'maxCenterMm', 1, 60),
  }
}
export function wavelengths(spec) {
  const s = normalizeSpec(spec)
  if (s.waveCount === 1) return [{ um: (s.waveMinUm + s.waveMaxUm) / 2, weight: 1 }]
  // Visible designs use conventional F/d/C sampling when the requested
  // passband covers all three lines; narrower passbands stay inside the band.
  if (s.band === 'VIS' && s.waveCount === 3 &&
      s.waveMinUm <= 0.4861 && s.waveMaxUm >= 0.6563) {
    return [{ um: 0.4861, weight: 1 }, { um: 0.5876, weight: 2 }, { um: 0.6563, weight: 1 }]
  }
  return Array.from({ length: s.waveCount }, (_, i) => ({
    um: s.waveMinUm + (s.waveMaxUm - s.waveMinUm) * i / (s.waveCount - 1),
    weight: (i === 0 || i === s.waveCount - 1) ? 1 : 2,
  }))
}
export function metricsFromSpec(spec) {
  const s = normalizeSpec(spec)
  const ws = wavelengths(s)
  const lambdaUm = ws[Math.floor(ws.length / 2)].um
  const imageHeightMm = s.eflMm * Math.tan(s.halfFieldDeg * D2R)
  return {
    lambdaUm, airyRadiusUm: 1.22 * lambdaUm * s.fNumber,
    diffractionCutoffCyclesMm: 1000 / (lambdaUm * s.fNumber),
    nyquistCyclesMm: 1000 / (2 * s.pitchUm),
    imageHeightMm, fullFieldDeg: 2 * s.halfFieldDeg,
    detectorDiagonalMm: Math.hypot(s.pixelsX, s.pixelsY) * s.pitchUm / 1000,
    fovNote: '半视场按探测器有效像面半对角线 / 焦距计算；若规格给出半视场则优先采用。',
    bandLabel: s.band === 'VIS' ? '可见光' : s.band === 'LWIR' ? '长波红外' : s.band === 'MWIR' ? '中波红外' : s.band === 'SWIR' ? '短波红外' : s.band,
  }
}
// Band-aware tolerance presets. Long-wave infrared defaults are frozen so
// existing IR studies remain reproducible. Visible glasses use a tighter
// prototype-tolerance starting point; every value remains caller-overridable.
export function toleranceDefaults(spec) {
  const s = normalizeSpec(spec)
  if (s.band === 'VIS') {
    return {
      preset: 'visible-prototype-tight',
      note: '可见光样机预筛默认：半径±0.01 mm、中心厚±0.02 mm、空气间隔/后截距±0.01 mm、Δn_d±0.0002、偏心±0.01 mm、倾斜±0.01°；相对 RMS 劣化≤20%、MTF 下降≤0.05；绝对 RMS 限=像元尺寸、Nyquist 最低 MTF≥0.2。均为可覆盖的预筛假设，不是供应商承诺。',
      rmsLimitUm: Number(s.pitchUm), mtfNyquistMin: 0.2, eflShiftPct: 1,
      rmsDegradationPct: 20, mtfDropMax: 0.05,
      radiusMm: 0.01, centerThicknessMm: 0.02, airGapMm: 0.01, indexNd: 0.0002, decenterMm: 0.01, tiltDeg: 0.01, sigmaLevel: 3,
    }
  }
  return {
    preset: 'infrared-default',
    note: '红外默认预筛假设：半径/中心厚/间隔±0.05 mm、Δn_d±0.0005、偏心±0.05 mm、倾斜±0.05°；RMS 劣化≤20%、MTF 下降≤0.05；绝对 RMS 限=像元尺寸、Nyquist 最低 MTF≥0.3。',
    rmsLimitUm: Number(s.pitchUm ?? 17), mtfNyquistMin: 0.3, eflShiftPct: 1,
    rmsDegradationPct: 20, mtfDropMax: 0.05,
    radiusMm: 0.05, centerThicknessMm: 0.05, airGapMm: 0.05, indexNd: 0.0005, decenterMm: 0.05, tiltDeg: 0.05, sigmaLevel: 3,
  }
}
const mul = (a, b) => [a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3], a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3]]
function systemMatrix(radii, centers, gaps, bfl, mats) {
  // [y, theta] in air at first surface -> last vertex in air.
  let m = [1, 0, 0, 1]
  for (let i = 0; i < mats.length; i++) {
    const n = mats[i].n
    const p1 = (n - 1) / radii[2*i]
    const p2 = (1 - n) / radii[2*i+1]
    m = mul([1, 0, -p1, 1], m)
    m = mul([1, centers[i] / n, 0, 1], m)
    m = mul([1, 0, -p2, 1], m)
    if (i < mats.length - 1) m = mul([1, gaps[i], 0, 1], m)
  }
  return { matrix: m, efl: -1 / m[2], bflCalc: -m[0] / m[2] }
}
/** Build an exact paraxial seed of equal-bend thin-lens power shares, then rescale curvatures to hit EFL. */
export function seedSurfaces(spec, candidate) {
  const s = normalizeSpec(spec)
  const mats = candidate.elements.map((e) => MATERIALS[e.material])
  const target = 1 / s.eflMm
  // Classical Cooke triplet (N-SK16 / N-F2 / N-SK16), scaled from the public
  // 50 mm prescription to the requested EFL. The middle flint centre is
  // opened from 1.0 to 2.2 mm to stay away from the edge-thickness boundary.
  // Curvatures, glass assignment and the stop at surface 4 stay classical.
  // It is only a starting point; Optiland traces and optimizes the live model.
  if (candidate.classicCooke) {
    const k = s.eflMm / 50
    const fixed = [
      { radius: 22.01359, thickness: 3.25896, material: 'N-SK16' },
      { radius: -435.76044, thickness: 6.00755, material: '' },
      { radius: -22.21328, thickness: 2.2, material: 'N-F2' },
      { radius: 20.29192, thickness: 4.75041, material: '' },
      { radius: 79.68360, thickness: 2.95208, material: 'N-SK16' },
      { radius: -18.39533, thickness: 42.20778, material: '' },
    ]
    const radii = fixed.map((r) => r.radius * k)
    const centers = [fixed[0].thickness * k, fixed[2].thickness * k, fixed[4].thickness * k]
    const gaps = [fixed[1].thickness * k, fixed[3].thickness * k]
    const sd0 = s.apertureMm / 2
    const surfaces = fixed.map((r, i) => ({
      radius: r.radius * k, thickness: r.thickness * k, material: r.material, catalog: r.material ? 'SCHOTT' : '',
      comment: r.material ? `${r.material} ${i < 2 ? 'L1' : i < 4 ? 'L2' : 'L3'} ${i % 2 === 0 ? '前表面' : '后表面'}${i === 3 ? '（光阑所在面）' : ''}` : (i === 1 ? 'L1 后表面 / 空气间隔' : i === 3 ? 'L2 后表面 / 空气间隔' : 'L3 后表面 / 到像面'),
      semiDiameter: sd0 * (1.58 - i * 0.08), conic: 0,
    }))
    const check = systemMatrix(radii, centers, gaps, 0, mats)
    return { surfaces, paraxialEflMm: check.efl, lambdaUm: 0, seedBflMm: surfaces.at(-1).thickness, variableSurfaces: surfaces.map((_, i) => i) }
  }
  const bend = candidate.elements.map((e) => e.bend)
  let shape = 1
  let radii = [], centers = candidate.elements.map((e) => e.centerMm), gaps = candidate.elements.slice(0, -1).map((e) => e.airAfterMm)
  let paraxial
  for (let iter = 0; iter < 40; iter++) {
    radii = []
    candidate.elements.forEach((e, i) => {
      const phi = shape * e.powerShare * target
      const n = mats[i].n
      radii.push(2 * (n - 1) / ((1 + bend[i]) * phi), 2 * (n - 1) / ((bend[i] - 1) * phi))
    })
    paraxial = systemMatrix(radii, centers, gaps, 10, mats)
    // Curvatures scale with `shape`; a lens that is too weak (EFL too large) needs MORE curvature.
    const ratio = paraxial.efl / s.eflMm
    if (Math.abs(ratio - 1) < 1e-8) break
    shape *= ratio
  }
  const bfl = Math.min(s.maxLengthMm - centers.reduce((a,b)=>a+b,0) - gaps.reduce((a,b)=>a+b,0), Math.max(5, paraxial.bflCalc))
  const sd0 = s.apertureMm / 2
  const surfaces = []
  candidate.elements.forEach((e, i) => {
    surfaces.push({
      radius: radii[2*i], thickness: centers[i], material: mats[i].glass, catalog: mats[i].catalog || 'INFRARED',
      comment: `${mats[i].glass} L${i+1} 前表面`, semiDiameter: sd0 * (1.12 - i * 0.06), conic: i === 0 && candidate.id === 'singlet-ge-conic' ? -0.4 : 0,
    })
    surfaces.push({
      radius: radii[2*i+1], thickness: i === candidate.elements.length - 1 ? bfl : gaps[i], material: '', catalog: '',
      comment: `${mats[i].glass} L${i+1} 后表面${i < candidate.elements.length - 1 ? ' / 空气间隔' : ' / 到像面'}`, semiDiameter: sd0 * (1.05 - i * 0.07), conic: 0,
    })
  })
  const check = systemMatrix(radii, centers, gaps, 0, mats)
  return { surfaces, paraxialEflMm: check.efl, lambdaUm: 0, seedBflMm: surfaces.at(-1).thickness, variableSurfaces: surfaces.map((_, i) => i) }
}
export function generateCandidates(input) {
  const s = normalizeSpec(input), m = metricsFromSpec(s)
  const visible = s.band === 'VIS'
  const irDefs = [
    {
      id: 'singlet-ge-conic', name: 'A · 单片锗弯月（前表面圆锥）', tag: '最低成本 / 能力最窄',
      elements: [{ material: 'Ge', powerShare: 1, bend: 0.65, centerMm: 6, airAfterMm: 0 }],
      summary: '一片 Ge，前表面预置固定圆锥系数 -0.4（本版优化器不改圆锥系数），2 个折射面。靠透镜弯曲和预置非球面形状平衡球差，对色差与轴外像差几乎没有自由度。',
      pros: ['零件数最少、成本最低、装调最简单', '红外透射材料只有 Ge，吸收路径短'], cons: ['F/# 小或视场稍大时球差/彗差迅速恶化', '无法有效校正宽波段色差和像散', '优化后很可能达不到成像指标'],
      cost: '低', risk: '高（取决于指标）', recommendedFor: 'F/2 以上、半视场 ≤1.5° 的低成本窄视场场景',
      theory: '单薄透镜焦度 Φ=1/f，Ge 在 8–12 µm 的 n≈4.00；所需 f/1.0、D=50 mm 时表面曲率陡、边缘厚度成为约束。应把“种子是否可行”与“经 Optiland 优化后是否达标”分开判断。',
    },
    {
      id: 'doublet-ge-si', name: 'B · Ge/Si 空气间隔双片', tag: '折中的性能与成本',
      elements: [{ material: 'Ge', powerShare: 1.35, bend: 0.4, centerMm: 6, airAfterMm: 3 }, { material: 'Si', powerShare: -0.35, bend: 0.25, centerMm: 4, airAfterMm: 0 }],
      summary: 'Ge 正片 + Si 负片，空气间隔构成 4 个折射面。正负分离提供比单片更多的球差/色差/场曲校正自由度。',
      pros: ['比三片少一个零件和一次装调', '两材料折射率不同，可产生用于校正的色散差', '成本与体积适中'], cons: ['长波端 Si 吸收须核对厚度和工作波段', '负片边缘减薄与表面陡峭需在优化中约束', '大视场上像散/场曲余量有限'],
      cost: '中', risk: '中', recommendedFor: 'F/1.3–1.8、中等视场的通用成像场景',
      theory: '近轴总焦度 Φ≈ΣΦi（间隔项为高阶修正）。分配 powers [1.35,-0.35]×Φ 后按（n−1）关系生成曲率，再用 ABCD 矩阵校正总焦距；实际高阶像差必须由 Optiland 数值优化验证。',
    },
    {
      id: 'triplet-ge-znse-ge', name: 'C · Ge/ZnSe/Ge 三分离式', tag: '像差余量最大 / 成本最高',
      elements: [{ material: 'Ge', powerShare: 1.7, bend: 0.45, centerMm: 6, airAfterMm: 2.5 }, { material: 'ZnSe', powerShare: -1.15, bend: 0, centerMm: 4.5, airAfterMm: 4 }, { material: 'Ge', powerShare: 0.45, bend: 0.45, centerMm: 6, airAfterMm: 0 }],
      summary: 'Ge 正 / ZnSe 负 / Ge 正，两个空气间隔，6 个球面折射面；正-负-正的焦度分配是经典 Cooke 型三片思想的红外版本。本版三片候选不设非球面。',
      pros: ['更多曲率/间隔自由度，适合压球差、彗差和场曲', 'ZnSe 折射率较低、适合承担负焦度而不引入更陡曲率', '对 F/1.0 左右的大相对孔径更有希望'], cons: ['三片、两种材料，成本与装调难度最高', 'ZnSe 昂贵且较软，镀膜/加工需好供应商', '红外热离焦与装配灵敏度需后续公差/热分析'],
      cost: '高', risk: '中', recommendedFor: '低 F/#、较大视场或对 MTF 要求高的场景',
      theory: '三片功率分配比例 [1.7,-1.15,0.45] 为初始猜测，不是全局最优。红外宽波段残余色差小但不为零；Ge/ZnSe 的 dn/dT 不同，温度变化会改变屈光度，本版先优化标称温度。',
    },
  ]
  const visDefs = [
    {
      id: 'singlet-nbk7', name: 'A · N-BK7 单片弯月镜（可见光）', tag: '最低成本 / 宽波段色差风险最高',
      elements: [{ material: 'N-BK7', powerShare: 1, bend: 0.8, centerMm: 5, airAfterMm: 0 }],
      summary: '一片 SCHOTT N-BK7 球面弯月镜，2 个折射面，只用一种低色散冕牌玻璃。通过弯曲透镜平衡球差，靠缩小相对孔径和可用波段来换取成像质量，但单片的可见光位置色差与倍率色差都很明显。',
      pros: ['零件数最少、成本最低、装调最简单', 'N-BK7 可见光透过好，供应商广泛', '短焦距或小相对孔径时加工相对成熟'],
      cons: ['可见光宽波段色差无法靠单片平衡', 'F/# 小或视场增大时球差、彗差迅速恶化', '通常只适合单色照明或很温和的指标'],
      cost: '低', risk: '高（宽波段像质）', recommendedFor: '近单色照明、F/8 以上且窄视场的低成本场景',
      theory: '薄透镜近轴焦距 f≈1/[ (n_d−1)(1/R1−1/R2) ]。N-BK7 在 d 线 n_d=1.5168、Abbe 数 V_d=64.17，可见光带宽内的负色散只能靠宽容差或缩小孔径缓解，单片不能消色差。',
    },
    {
      id: 'doublet-nbk7-nsf11', name: 'B · N-BK7 / N-SF11 空气间隔消色差双片', tag: '性能与成本折中 / 可见光消色差主力',
      elements: [{ material: 'N-BK7', powerShare: 1.65, bend: 0.35, centerMm: 5, airAfterMm: 1.5 }, { material: 'N-SF11', powerShare: -0.65, bend: 0.25, centerMm: 3.5, airAfterMm: 0 }],
      summary: 'N-BK7 正弯月片 + N-SF11 负片，两片之间保留空气间隔，共 4 个球面折射面。低色散冕牌正片提供焦度，高色散重火石负片抵消色散；空气间隔和两片曲率同时参与球差、色差与场曲的折中。',
      pros: ['两种真实玻璃搭配，可见光色差校正能力显著优于单片', '比三片少一个零件和一个空气间隔，成本与装调更容易', 'F/4 左右、中小视场的常规可见光成像较合适'],
      cons: ['两片球面仍有较多球差/高级色差，F/# 小或大视场时受限', 'N-SF11 含铅、密度较高，需核对环保合规与镀膜', '两片消色差只针对设计波段，无法像复消色差那样同时压二级光谱'],
      cost: '中', risk: '中', recommendedFor: 'F/3.5–6、半视场不超过 8° 的常规可见光定焦场景',
      theory: 'N-BK7：n_d=1.5168、V_d=64.17；N-SF11：n_d=1.7847、V_d=25.68。正负焦度按色散比约 φ1/φ2≈−V1/V2≈−2.5 分配，起点取 1.65/−0.65 后由 ABCD 矩阵校正总焦距；实际折射率由 Optiland/SCHOTT 色散公式随波长计算，残余二级光谱与单色像差交给真实光线追迹判断。',
    },
    {
      id: 'triplet-cooke-nsk16-nf2', name: 'C · N-SK16 / N-F2 / N-SK16 经典 Cooke 三片', tag: '像差与视场余量最大 / 成本和装调最高', classicCooke: true, stopSurface: 4,
      elements: [{ material: 'N-SK16', powerShare: 0.9, bend: 0.45, centerMm: 3.25896, airAfterMm: 6.00755 }, { material: 'N-F2', powerShare: -0.8, bend: 0.1, centerMm: 2.2, airAfterMm: 4.75041 }, { material: 'N-SK16', powerShare: 0.9, bend: 0.45, centerMm: 2.95208, airAfterMm: 0 }],
      summary: '经典 Cooke 三分离式：N-SK16 正弯月 + N-F2 双凹负片 + N-SK16 正弯月，两个空气间隔、6 个球面折射面，光阑位于中间负片后表面（第 4 面）。种子采用公开经典 50 mm 处方按目标焦距等比缩放，并把中间负片中心厚度从约 1 mm 加厚到 2.2 mm 以远离边缘厚度边界。',
      pros: ['三片两种 SCHOTT 玻璃，宽波段与较大视场下比单片/双片有更多校正自由度', '正-负-正布局及中间的对称光阑对彗差、像散、场曲较友好', '经典 Cooke 处方是成熟起点，最终由本插件 Optiland 实算决定是否达到你的指标'],
      cons: ['三片、两个空气间隔，成本、装调与偏心/倾斜敏感度最高', 'F/4、半视场 5° 只是初步候选；更小 F/# 或更大视场仍需优化，未必一次达标', '仍非严格复消色差，二级光谱与可见光各波长性能必须用多波长追迹检查'],
      cost: '高', risk: '中', recommendedFor: 'F/3–4、半视场约 5°–15° 的通用可见光成像候选起点（以本机实算为准）',
      theory: 'N-SK16：n_d≈1.6204、V_d≈60.32；N-F2：n_d≈1.6201、V_d≈36.37。两者折射率相近而色散差明显，适合配合校正位置色差；实际折射率由 Optiland 内置 SCHOTT 色散数据随 F/d/C 波长计算。种子为 50 mm 经典 Cooke 数据（R=[22.01359,-435.76044,-22.21328,20.29192,79.68360,-18.39533] mm，光阑在第4面）的焦距缩放，中片中心厚取2.2 mm；上述近轴数只是设计估算，像差、MTF 与公差以 Optiland 真实追迹为准。',
    },
  ]
  const defs = visible ? visDefs : irDefs
  const preferred = visible
    ? ((s.fNumber <= 3.2 || s.halfFieldDeg >= 5) ? 'triplet-cooke-nsk16-nf2' : (s.fNumber >= 8 && s.halfFieldDeg <= 1.5) ? 'singlet-nbk7' : 'doublet-nbk7-nsf11')
    : ((s.fNumber <= 1.25 || s.halfFieldDeg >= 4) ? 'triplet-ge-znse-ge' : (s.fNumber >= 2.0 && s.halfFieldDeg <= 1.5) ? 'singlet-ge-conic' : 'doublet-ge-si')
  const candidates = defs.map((d) => {
    try {
      const seed = seedSurfaces(s, d)
      return { ...d, seed, recommended: d.id === preferred }
    } catch (e) { return { ...d, seed: null, seedError: e.message, recommended: false } }
  })
  const rec = candidates.find((c) => c.recommended)
  const reasons = []
  if (visible) {
    // Keep the explanation thresholds aligned with the recommendation rule
    // above; otherwise an F/4, 5° case recommends the triplet but explains
    // itself with the singlet fallback sentence.
    if (s.fNumber <= 3.2) reasons.push(`F/${s.fNumber} 相对孔径较大，可见光单片/双片球差与高级色差余量小`)
    if (s.halfFieldDeg >= 5) reasons.push(`半视场 ${s.halfFieldDeg.toFixed(2)}° 需要三片的多面型和场曲自由度`)
    if (!reasons.length) {
      if (preferred === 'doublet-nbk7-nsf11') reasons.push('F/# 与视场适中：推荐低色散冕牌正片 + 高色散火石负片，先压可见光宽波段色差，再平衡成本')
      else reasons.push(`F/${s.fNumber}、半视场 ${s.halfFieldDeg.toFixed(2)}° 较温和，按单片低成本与小视场风险推荐`)
    }
  } else {
    if (s.fNumber <= 1.25) reasons.push(`F/${s.fNumber} 相对孔径较大，单片/双片球差和轴外校正余量小`)
    if (s.halfFieldDeg >= 4) reasons.push(`半视场 ${s.halfFieldDeg.toFixed(2)}° 需要更多场相关像差自由度`)
    if (!reasons.length) reasons.push('当前相对孔径和视场较温和，按成本与复杂度的折中推荐')
  }
  return {
    spec: s, metrics: m, waves: wavelengths(s), candidates,
    recommendation: {
      id: preferred, name: rec?.name || preferred,
      reasons, caveat: '推荐仅基于一阶指标、像差风险与工艺折中，不代表已通过 Optiland 成像验收。最终选型由用户点击决定；若指标很紧，先在 Optiland 建立所选基线再判断是否需要变更结构。',
    },
    assumptions: visible
      ? ['可见光种子一阶计算采用 SCHOTT 冕牌/火石玻璃的 d 线标称折射率 n_d、常温、空气；ABCD 矩阵只决定近轴初始曲率，不替代复色像差分析。', '真实色散由 Optiland 0.7 内置 SCHOTT 玻璃目录逐波长追迹；未计入镀膜透过率、材料吸收、偏振、热致折射率变化与探测器噪声。', '本阶段未进行 Optiland 建模或仿真；初始种子不代表已达到成像指标。']
      : ['近轴计算采用标称折射率、常温、空气；未计入镀膜效率、探测器像素串扰与电路噪声。', '材料参数为理论起点近似值，实际设计应使用 OpticStudio 对应玻璃目录及厂家数据。', '本阶段未进行 Optiland 建模或仿真。'],
  }
}
export function buildRequest(candidate, spec) {
  const s = normalizeSpec(spec)
  if (!candidate?.seed?.surfaces) throw new Error('候选缺少可用的初始结构')
  return {
    spec: { apertureType: 'EPD', apertureValue: s.apertureMm },
    waves: wavelengths(s).map((w) => ({ um: w.um, weight: w.weight })),
    fields: [
      { x: 0, y: 0, weight: 1 },
      { x: 0, y: s.halfFieldDeg * 0.5, weight: 1 },
      { x: 0, y: s.halfFieldDeg, weight: 1 },
    ],
    // OpticStudio LDE includes the object (row 0) and image (last row); stop is the first lens front.
    surfaces: [
      { radius: 0, thickness: 0, material: '', comment: 'OBJ', semiDiameter: 0, conic: 0 },
      // Always copy: callers such as the automatic redesign loop modify radii and
      // thicknesses and must never mutate the approved candidate stored in project.json.
      ...candidate.seed.surfaces.map((r) => ({ ...r })),
      { radius: 0, thickness: 0, material: '', comment: 'IMA', semiDiameter: 0, conic: 0 },
    ], stop: Number(candidate.stopSurface || 1),
    targets: { efl: s.eflMm, maxTotalLength: s.maxLengthMm, minCenter: s.minCenterMm, maxCenter: s.maxCenterMm, minEdge: s.minEdgeMm, minAir: s.minAirMm, maxDistortionPct: 2 },
  }
}
export function variablesFor(candidate) {
  const n = candidate?.seed?.surfaces?.length || 0
  const v = []
  for (let i = 0; i < n; i++) {
    v.push({ surface: i + 1, field: 'radius' })
    if (i < n - 1) v.push({ surface: i + 1, field: 'thickness' })
  }
  return v
}

// Deterministic redesign starts for the automatic feasibility loop.  These change
// only the starting curvature radii and axial thicknesses of the approved
// topology; element count, materials and conic constants stay untouched.
export const AUTO_REDESIGN_PLANS = [
  { label: 'R1 · 打开两处镜间空气间隔，镜片略加厚并前移后焦', radiusScale: 1.0, centerScale: 1.10, gapAddMm: [7.6, 12.0], bflFactor: 0.90, cycles: 6 },
  { label: 'R2 · 重新分配曲率（半径×0.88），进一步打开间隔并缩短后焦', radiusScale: 0.88, centerScale: 1.15, gapAddMm: [9.0, 14.0], bflFactor: 0.85, cycles: 8 },
  { label: 'R3 · 重新分配曲率（半径×1.12），进一步打开间隔并缩短后焦', radiusScale: 1.12, centerScale: 1.20, gapAddMm: [10.0, 16.0], bflFactor: 0.80, cycles: 10 },
]
// Visible prescriptions have millimetre-scale air spaces rather than the
// multi-centimetre gaps of the LWIR seed. Redesign perturbations must stay
// proportionate or a geometrically valid Cooke seed is thrown away.
export const VISIBLE_AUTO_REDESIGN_PLANS = [
  { label: 'V1 · 曲率微调并略增中心厚与空气间隔', radiusScale: 1.04, centerScale: 1.06, gapAddMm: [0.4, 0.3], bflFactor: 0.94, cycles: 6 },
  { label: 'V2 · 曲率重新分配（半径×0.94），略开放间隔与后焦', radiusScale: 0.94, centerScale: 1.10, gapAddMm: [0.8, 0.6], bflFactor: 0.90, cycles: 8 },
  { label: 'V3 · 曲率重新分配（半径×1.08），进一步增加装配余量', radiusScale: 1.08, centerScale: 1.14, gapAddMm: [1.0, 0.8], bflFactor: 0.88, cycles: 10 },
]
export function redesignRequest(candidate, spec, attempt = 1) {
  const s = normalizeSpec(spec)
  const plans = s.band === 'VIS' ? VISIBLE_AUTO_REDESIGN_PLANS : AUTO_REDESIGN_PLANS
  const plan = plans[Math.max(0, Math.min(plans.length - 1, Math.round(Number(attempt) || 1) - 1))]
  const req = buildRequest(candidate, s)
  const optical = req.surfaces.slice(1, -1)
  const before = optical.map((r) => ({ radius: r.radius, thickness: r.thickness, material: r.material || '' }))
  let airIndex = 0
  optical.forEach((r, i) => {
    const isLastGap = i === optical.length - 1
    if (isLastGap) {
      r.thickness = Number((Number(r.thickness) * plan.bflFactor).toFixed(4))
    } else if (r.material) {
      const maxCenter = Math.min(10, Number(s.maxCenterMm) || 10)
      r.thickness = Number(Math.max(s.minCenterMm, Math.min(maxCenter, Number(r.thickness) * plan.centerScale)).toFixed(4))
    } else {
      const add = plan.gapAddMm[Math.min(airIndex, plan.gapAddMm.length - 1)]
      r.thickness = Number((Number(r.thickness) + add).toFixed(4))
      airIndex++
    }
    if (Number.isFinite(Number(r.radius)) && Math.abs(Number(r.radius)) > 1e-9) {
      r.radius = Number((Number(r.radius) * plan.radiusScale).toFixed(4))
    }
  })
  const after = optical.map((r) => ({ radius: r.radius, thickness: r.thickness, material: r.material || '' }))
  return {
    request: req,
    plan: {
      id: `${s.band === 'VIS' ? 'V' : 'R'}${attempt}`,
      label: plan.label,
      radiusScale: plan.radiusScale,
      centerScale: plan.centerScale,
      gapAddMm: plan.gapAddMm,
      bflFactor: plan.bflFactor,
      cycles: plan.cycles,
      note: `仅改同一已批准拓扑的起始曲率与轴向厚度：半径×${plan.radiusScale}、中心厚×${plan.centerScale}、内部空气间隔分别 +${plan.gapAddMm.join(' / ')} mm、后截距×${plan.bflFactor}；片数、材料、圆锥系数不变。`,
      before,
      after,
    },
  }
}
export function renderReport(state) {
  const p = state.project
  if (!p) return '# 尚无项目\n\n先填写需求并生成候选结构。\n'
  const out = []
  const hasFeas = !!(p.feasibility && p.feasibility.monteCarlo)
  const solidGeom = p.rawInspection?.geometry || p.feasibility?.geometry || {}
  const solidKnown = typeof solidGeom.isPhysicallyRealizable === 'boolean'
  const solidBad = solidGeom.isPhysicallyRealizable === false || p.feasibility?.physicalValidity?.status === 'invalid'
  const solidReasons = solidGeom.blockingIssues || p.feasibility?.physicalValidity?.blockingIssues || []
  out.push(`# ${p.title} — 光学设计报告`, '', `> 生成时间：${new Date().toISOString()}；状态：${state.phase}`, '',
    `> **计算来源声明：本报告由 Optiland 0.7 的真实光线追迹与数值优化生成，不是 Zemax ZOS-API 或 .zos 工程的计算结果。** ${solidBad ? '**实体几何硬门：不可行——存在镜片穿模或厚度不成立，本版本不能制造、不能装配、不能作为设计交付；后面的像质或良率数值不能改变这一否决。** ' : ''}${hasFeas ? '公差与可制造性结果见第 4 节（基于假设公差限的数值预筛，不是供应商承诺）' : '尚未完成正式公差、热分析'}，亦未完成实测样机验证；第 3 节未特别注明的指标为标称设计值。`, '',
    '## 1. 设计需求与整理后的规格', '', '| 项目 | 数值 |', '|---|---|')
  const s = p.spec
  for (const [k, v] of Object.entries(s)) out.push(`| ${k} | ${k === 'cooling' && s.band === 'VIS' ? '不适用（可见光波段）' : (Array.isArray(v) ? v.join(', ') : v)} |`)
  out.push('', '## 2. 理论温习与一阶估算', '')
  if (p.theory) {
    const m = p.theory.metrics
    out.push(`- 设计波段：**${m.bandLabel || s.band || '—'} ${s.waveMinUm}–${s.waveMaxUm} µm**；${s.band === 'VIS' ? '材料候选使用 SCHOTT 冕牌/火石玻璃；评价给出各采样波长的点列 RMS，优化采用跨波长光线残差，可帮助抑制离焦与位置色差；三个波长不足以单独宣称完整二级光谱指标。' : '材料候选使用红外透射材料，色散与折射率由 Optiland 对应目录逐波长计算。'}`)
    out.push(`- 中心波长 ${m.lambdaUm.toFixed(2)} µm；F/${s.fNumber} 艾里斑半径估算 **${m.airyRadiusUm.toFixed(1)} µm**。`)
    out.push(`- 非相干衍射截止频率 ${m.diffractionCutoffCyclesMm.toFixed(1)} cycles/mm；探测器 Nyquist ${m.nyquistCyclesMm.toFixed(1)} cycles/mm。评价 MTF 时至少关注 Nyquist 以内。`)
    out.push(`- 像高约 ${m.imageHeightMm.toFixed(3)} mm，探测器对角线 ${m.detectorDiagonalMm.toFixed(3)} mm，全视场 ${m.fullFieldDeg.toFixed(2)}°。`)
    out.push('', '### 候选结构与选择', '')
    out.push(`- 插件初选建议：**${p.theory.recommendation.name}**。理由：${p.theory.recommendation.reasons.join('；')}。`)
    if (p.choice) out.push(`- **用户选择：${p.choice.name}**（候选 ID：${p.choice.id}）`)
    else out.push('- **用户尚未选择，禁止进入建模。**')
    if (p.choice) {
      const c = p.theory.candidates.find((x) => x.id === p.choice.id)
      out.push('', `结构：${c.summary}`, '', `优点：${c.pros.join('；')}。`, '', `代价/风险：${c.cons.join('；')}。`, '', `理论计算：${c.theory}`)
      if (c.seed) out.push('', `种子一阶校验：ABCD 矩阵焦距 ${c.seed.paraxialEflMm.toFixed(4)} mm（目标 ${s.eflMm} mm）。`)
      out.push('', '初始表面数据：', '', '| 面 | 曲率半径 mm | 厚度/间隔 mm | 材料 | 半口径 mm | 圆锥系数 |', '|---|---|---|---|---|---|')
      c.seed?.surfaces.forEach((r, i) => out.push(`| ${i+1} | ${r.radius.toFixed(4)} | ${r.thickness.toFixed(4)} | ${r.material || '空气'} | ${r.semiDiameter.toFixed(3)} | ${r.conic ?? 0} |`))
    }
  } else out.push('尚未进行理论计算。')
  out.push('', '## 3. 真实 Optiland 建模与优化结果', '')
  if (!p.measurements) out.push('尚无真实引擎测量结果。以下性能指标均为待测；不能把理论种子当成验收结果。')
  else {
    const r = p.measurements
    out.push('以下数值来自Optiland 数值引擎返回：', '')
    if (r.firstOrder) out.push(`- 一阶：EFL **${r.firstOrder.eflMm ?? '—'} mm**，总长 ${r.firstOrder.totalLengthMm ?? '—'} mm，后焦距 ${r.firstOrder.bflMm ?? '—'} mm。`)
    if (r.eflErrorPct != null) out.push(`- 焦距相对目标偏差：${Number(r.eflErrorPct).toFixed(3)}%。`)
    if (r.rmsSpotUm != null) out.push(`- 点列图综合 RMS 半径：**${Number(r.rmsSpotUm).toFixed(2)} µm**（艾里斑 ${ (p.theory?.metrics.airyRadiusUm || 0).toFixed(1)} µm 为量级参考）。`)
    if (r.mtf?.series?.length) {
      out.push('', 'MTF（FFT MTF，由真实模型计算；越接近衍射极限越好）：', '', '| 曲线 | 视场 | @Nyquist | 曲线最低值 |', '|---|---|---|---|')
      const nyq = p.theory.metrics.nyquistCyclesMm
      for (const q of r.mtf.series) out.push(`| ${(q.label || q.field || '—')} | ${(q.field ?? '—')} | ${(q.atNyquist ?? '—')} | ${(q.min ?? '—')} |`)
    } else out.push('- MTF：引擎未返回数据（未测得）。')
    if (r.notes) out.push(`- 说明：${r.notes}`)
    if (p.rawInspection?.surfaces?.length) {
      const surf = p.rawInspection.surfaces
      out.push('', p.rounds?.length ? '### 优化后的最终表面数据（Optiland 实测模型）' : '### 基线表面数据（Optiland 实测模型）', '',
        '| 表面 | 曲率半径 mm | 厚度/间隔 mm | 材料 | 圆锥系数 |', '|---|---|---|---|---|')
      for (const row of surf) {
        const val = (v) => (v == null || !Number.isFinite(Number(v))) ? '∞' : Number(v).toFixed(4)
        out.push(`| ${row.isObject ? 'OBJ' : row.isImage ? 'IMA' : row.index} | ${val(row.radius)} | ${val(row.thickness)} | ${row.material || '空气'} | ${val(row.conic)} |`)
      }
    }
    if (p.rawInspection?.geometry?.lenses?.length) {
      const gg = p.rawInspection.geometry
      out.push('', '### 实体几何硬门与局部厚度检查', '')
      if (solidKnown) out.push(`- **判定：${solidBad ? '❌ 不可行（不能制造/装配/交付）' : '✅ 通过（仅表示未检出曲面穿模和厚度不成立，不等于量产可行）'}**。全口径最薄局部厚度 ${Number(gg.minimumLocalThicknessMm).toFixed(4)} mm；相邻镜片实际最小间隙 ${Number(gg.minimumAirGapMm).toFixed(4)} mm（顶点最小 ${Number(gg.minimumVertexAirGapMm).toFixed(4)} mm）。`)
      else out.push('- 旧版检查未含曲面矢高间隙；需重新运行仿真/可行性分析。')
      if (solidBad) { out.push('', '**阻断问题：**'); solidReasons.forEach((x) => out.push(`- ${x}`)) }
      out.push('', '| 镜片 | 材料 | 中心厚 mm | 全口径最薄局部厚 mm | 最小边缘厚 mm | 边缘口径 mm | 顶点后距 mm |', '|---|---|---|---|---|---|---|')
      for (const l of gg.lenses) out.push(`| ${l.name} | ${l.material} | ${Number(l.centerThicknessMm).toFixed(3)} | ${l.minimumLocalThicknessMm == null ? '—' : Number(l.minimumLocalThicknessMm).toFixed(3)} | ${Number(l.edgeThicknessMm).toFixed(3)} | ${Number(l.edgeSemiDiameterMm).toFixed(3)} | ${l.airAfterMm == null ? '—' : Number(l.airAfterMm).toFixed(3)} |`)
      if (Array.isArray(gg.airGaps) && gg.airGaps.length) {
        out.push('', '相邻镜片实际间隙（曲面矢高，不是顶点差）：', '', '| 位置 | 顶点间隔 mm | 实际最小间隙 mm | 最小间隙所在半径 mm | 判定 |', '|---|---:|---:|---:|---|')
        gg.airGaps.forEach((a) => out.push(`| ${a.between} | ${Number(a.vertexGapMm).toFixed(3)} | ${Number(a.minimumClearanceMm).toFixed(3)} | ${Number.isFinite(Number(a.minimumClearanceRadiusMm ?? a.atRadiusMm)) ? Number(a.minimumClearanceRadiusMm ?? a.atRadiusMm).toFixed(2) : '—'} | ${a.collision ? '❌ 实体穿模' : '未穿模'} |`))
      }
      out.push('', `要求中心厚 ${p.spec.minCenterMm}–${p.spec.maxCenterMm} mm、最小局部/边缘厚 ≥ ${p.spec.minEdgeMm} mm、最小实际空气间隙 ≥ ${p.spec.minAirMm} mm；口径按真实光线轨迹加 1 mm 径向余量。公差预筛见后文（如有执行）；无热化、杂散光${s.band === 'VIS' ? '/鬼像' : '/冷反射'}、镀膜与样机验证不在本轮结果内。`)
    }
    if (p.rounds?.length) {
      out.push('', '### 分轮优化历史', '', '| 轮次 | 残差评估次数 | 目标值（低者更优） | 约束结果 |', '|---|---|---|---|')
      for (const q of p.rounds) {
        const co = q.opt?.constraints || {}
        out.push(`| ${q.n} | ${q.opt?.nfev ?? '—'} | ${Number(q.meritBefore).toExponential(3)} → ${Number(q.meritAfter).toExponential(3)} | EFL 偏差 ${co.eflErrorMm == null ? '—' : Number(co.eflErrorMm).toExponential(2)} mm；最薄边 ${co.minEdgeThicknessMm == null ? '—' : Number(co.minEdgeThicknessMm).toFixed(2)} mm；总长 ${co.totalLengthMm == null ? '—' : Number(co.totalLengthMm).toFixed(2)} mm |`)
      }
    }
  }
  out.push('', '## 4. 加工可行性、公差与未完成项', '')
  const auto = p.autoDesign
  if (auto && Array.isArray(auto.attempts) && auto.attempts.length) {
    const autoStatus = auto.status === 'passed' ? `✅ 自动返工第 ${auto.passedAttempt || '—'}/${auto.maxRetries || 3} 次通过当前可行性预筛`
      : auto.status === 'exhausted' ? `❌ 已自动重新设计 ${auto.maxRetries || 3} 次仍未通过——请更换设计`
      : auto.status === 'running' ? `⏳ 自动返工进行中（第 ${auto.currentAttempt || auto.attempts.length}/${auto.maxRetries || 3} 次）`
      : '⚠ 未通过（未启用自动返工）'
    out.push('', '### 4.1 可行性驱动的自动返工记录', '',
      `- **最终状态：${autoStatus}。** ${auto.message || ''}`,
      '- **返工范围**：只在用户已批准的同一结构拓扑内重设起始曲率、中心厚度、内部空气间隔和后截距，再执行有限的真实 Optiland 局部优化、仿真和可行性检查；片数、材料、圆锥系数保持不变，不擅自增删镜片或换材料。',
      '- **通过判据**：实体几何硬门通过、标称光学指标通过绝对预筛、蒙特卡洛追迹无失败且稳健良率不低于 95%；只通过几何硬门不等于可交付。')
    if (auto.status === 'exhausted') {
      out.push('- **必须采取的动作**：当前模型不能作为可交付设计。请回到候选选择阶段更换初始结构，或更换材料体系 / 放宽指标后重新设计；继续在同一骨架上调参数不作为合格结果。')
    }
    if (auto.initialFailure?.reasons?.length) out.push(`- **触发返工的初始未通过项**：${auto.initialFailure.reasons.join('；')}`)
    out.push('', '| 尝试 | 调整方案 | 优化轮次 | 优化前后平均 RMS（µm） | 实体几何硬门 | 标称 EFL / RMS / 最低 MTF@Nyq | 蒙特卡洛稳健良率 | 未通过原因 |', '|---:|---|---:|---|---|---|---:|---|')
    for (const x of auto.attempts) {
      const nums = (a, b) => (a == null ? '—' : Number(a).toFixed(2)) + ' → ' + (b == null ? '—' : Number(b).toFixed(2))
      const geo = x.geometryValid == null ? (x.status === 'failed' && x.seedGeometryValid === false ? '❌ 起始种子未通过' : '—') : x.geometryValid ? '✅ 通过' : '❌ 不通过'
      const nom = x.nominal ? `${Number(x.nominal.eflMm).toFixed(4)} mm / ${Number(x.nominal.meanRmsUm).toFixed(2)} µm / ${Number(x.nominal.minMtfNyquist).toFixed(4)}` : '—'
      const yld = x.robustYieldPct == null ? '—' : `${Number(x.robustYieldPct).toFixed(1)}% (${x.robustPassCount ?? '—'}/${x.completed ?? '—'})`
      const why = x.error ? `异常：${x.error}` : (x.failureReasons || []).join('；') || (x.status === 'passed' ? '通过当前可行性预筛' : '—')
      out.push(`| ${x.n} | ${x.plan || '—'} | ${x.round ?? '—'} | ${x.optimize ? nums(x.optimize.before, x.optimize.after) : nums(null, x.afterRmsUm)} | ${geo} | ${nom} | ${yld} | ${why} |`)
    }
  }
  if (p.checks?.length) {
    out.push('| 检查项 | 状态 | 依据 |', '|---|---|---|')
    for (const c of p.checks) out.push(`| ${c.name} | ${c.ok ? '通过/范围内' : '未通过/关注'} | ${c.detail} |`)
  } else out.push('尚未执行引擎约束检查。')
  const f = p.feasibility
  if (f && f.monteCarlo) {
    const cfg = f.config || {}, nom = f.nominal || {}, lin = f.linear || {}, ms = f.monteCarlo.summary || {}, mf = f.manufacturability || {}
    const num = (v, d = 3) => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toFixed(d)
    const nominalPass = nom.ok && Math.abs(Number(nom.eflMm) / Number(cfg.eflTargetMm || p.spec.eflMm) - 1) * 100 <= Number(cfg.eflShiftPct ?? 1) && Number(nom.meanRmsUm) <= Number(cfg.rmsLimitUm) && Number(nom.minMtfNyquist) >= Number(cfg.mtfNyquistMin)
    const fv = f.physicalValidity || {}
    // Optiland emits physicalValidity.status === 'ok'; older feasibility objects used 'valid'.
    // Prefer the explicit booleans so a valid design is never reported as a geometry failure.
    const feasibleSolid = !solidBad && (fv.isPhysicallyRealizable === true || f.geometry?.isPhysicallyRealizable === true || fv.status === 'valid' || fv.status === 'ok')
    out.push('', '### 4.2 可制造性与公差可行性（Optiland 数值预筛）', '',
      `- **数据来源**：Optiland 0.7 对当前模型（${f.modelPath || p.modelPath}）实际追迹与数值扰动，非 Zemax 实测。分析时间：${f.timestamp || '—'}。`,
      `- **实体几何硬门（一票否决）：${feasibleSolid ? '通过——未检出曲面穿模、负局部厚度或镜像冲突' : '❌ 不可行——存在镜片实体穿模/厚度不成立；先修几何，不能制造或交付'}。** ${feasibleSolid ? '' : (fv.blockingIssues || solidReasons || []).join('；')}`,
      `- **结论摘要**：${feasibleSolid ? '' : '**几何硬门未通过，以下数值仅为诊断，不是合格设计。** '}标称结果${nominalPass ? '通过当前绝对预筛' : '未通过当前绝对预筛'}；稳健良率 **${num(ms.robustYieldPct, 1)}%**（${ms.robustPassCount ?? '—'}/${ms.completed ?? '—'}，95% Wilson CI ${(ms.robustYieldCi95Pct || []).map((v) => num(v, 1)).join('–') || '—'}%），绝对规格良率 ${num(ms.specYieldPct, 1)}%；${ms.traceFailures || 0} 次追迹失败。**不能仅凭标称或少量抽样声称可量产。**`,
      '', '| 项目 | 标称 | 线性 RSS 预测 | 线性最坏情况 | 蒙特卡洛统计 |', '|---|---|---|---|---|',
      `| 点列 RMS 半径（µm；越小越好） | ${num(nom.meanRmsUm, 2)} | ${num(lin.rmsPredictedRssUm, 2)} | ${num(lin.rmsPredictedWorstUm, 2)} | 均值 ${num(ms.rmsUm?.mean, 2)}，P95 ${num(ms.rmsUm?.p95, 2)}，最大 ${num(ms.rmsUm?.max, 2)} |`,
      `| Nyquist 处最低 MTF（越大越好） | ${num(nom.minMtfNyquist, 4)} | ${num(lin.mtfPredictedRss, 4)} | ${num(lin.mtfPredictedWorst, 4)} | 均值 ${num(ms.minMtfNyquist?.mean, 4)}，P05 ${num(ms.minMtfNyquist?.p05, 4)} |`,
      `| EFL（mm） | ${num(nom.eflMm, 4)} | — | ${num(lin.eflWorstLowMm, 4)}–${num(lin.eflWorstHighMm, 4)} | ${num(ms.eflMm?.min, 4)}–${num(ms.eflMm?.max, 4)} |`,
      `| 判据 | RMS ≤ ${cfg.rmsLimitUm} µm，最低 MTF@${num(cfg.nyquistCyclesMm, 2)} ≥ ${cfg.mtfNyquistMin} | 含相对偏差的线性叠加 | 含相对偏差的线性叠加 | 稳健通过：|ΔEFL|≤${cfg.eflShiftPct}%、RMS 劣化≤${cfg.rmsDegradationPct}%、MTF 下降≤${cfg.mtfDropMax}；绝对通过另加标称绝对预筛 |`,
      '', `- **假设公差限**：曲率半径 ±${cfg.radiusMm} mm，镜片中心厚 ±${cfg.centerThicknessMm} mm，空气间隔/后截距 ±${cfg.airGapMm} mm，材料等效 Δn_d ±${cfg.indexNd}，元件偏心 ±${cfg.decenterMm} mm、倾斜 ±${cfg.tiltDeg}°；共 ${f.toleranceCount} 项。MC 为 ${cfg.trials} 次（seed ${cfg.seed}），每项独立对称截断正态，公差限按 ±${cfg.sigmaLevel ?? 3}σ；无调焦补偿。`,
      '', '### 4.3 最敏感的公差项（按 RMS 变化绝对量）', '', '| 排序 | 扰动项 | 公差限 | 最坏 |ΔRMS| µm | MTF@Nyq 最大下降 | EFL 最大变化 % | 评估 |', '|---:|---|---:|---:|---:|---:|---|')
    const sens = [...(f.sensitivity || [])].sort((a, b) => Math.abs(Number(b.maxAbsRmsDeltaUm) || 0) - Math.abs(Number(a.maxAbsRmsDeltaUm) || 0))
    sens.slice(0, 10).forEach((s, i) => out.push(`| ${i + 1} | ${s.label} | ±${s.limit} ${s.unit} | ${num(s.maxAbsRmsDeltaUm, 3)} | ${num(s.mtfDropMax, 4)} | ${num(s.maxAbsEflPct, 4)} | ${s.ok ? '双向有数据' : '存在失败，不能当作通过'} |`))
    out.push('', `- 全部 ${sens.length} 项灵敏度保存在项目 feasibility 字段；若某扰动追迹失败，报告不把它算作低灵敏而是视为高风险。`)
  } else out.push('- 公差分析（灵敏度/最坏情况/良率）：**未执行**，本版不声称可稳定量产。')
  if (f && f.manufacturability) {
    const mf = f.manufacturability
    out.push('', '### 4.4 几何加工风险与限制', '')
    if (mf.airGapRatios?.length) {
      out.push('相邻镜片实际间隙（按前后曲面矢高求最小实体距离，不是顶点差）：', '', '| 位置 | 顶点间隔 mm | 实际最小间隙 mm | 最小间隙所在半径 mm | 判定 |', '|---|---:|---:|---:|---|')
      mf.airGapRatios.forEach((a) => out.push(`| ${a.between} | ${Number(a.vertexGapMm).toFixed(3)} | ${Number(a.gapMm).toFixed(3)} | ${Number.isFinite(Number(a.atRadiusMm)) ? Number(a.atRadiusMm).toFixed(2) : '—'} | ${a.collision ? '❌ 实体穿模' : '未穿模'} |`))
      out.push('')
    } else if ((mf.aspect?.length ?? 0) === 1) {
      out.push('本拓扑为单片（或单一胶合组）折射元件，没有镜间空气间隔；后截距仍参与后焦与公差检查。', '')
    }
    if (mf.aspect?.length) {
      out.push('| 镜片 | 中心厚 mm | 有效全口径 mm | 全口径/中心厚 |', '|---|---:|---:|---:|')
      mf.aspect.forEach((a) => out.push(`| ${a.lens} | ${Number(a.centerThicknessMm).toFixed(2)} | ${Number(a.clearDiameterMm).toFixed(2)} | ${Number(a.diameterToCenterRatio).toFixed(2)} |`))
    }
    if (mf.maxRimSlopeDeg != null) out.push('', `- 最大边沿斜率角约 ${Number(mf.maxRimSlopeDeg).toFixed(2)}°（几何预筛，不等同于可加工角度承诺）。`)
    mf.concerns?.forEach((c) => out.push(`- 风险：${c}`))
    if (mf.note) out.push(`- 说明：${mf.note}`)
    if (f.limitations?.length) { out.push('', '**本版可行性与公差分析的边界：**'); f.limitations.forEach((x) => out.push(`- ${x}`)) }
  }
  out.push(s.band === 'VIS' ? '- 温度变化引起的焦点漂移/无热化、镜头机械结构/隔圈与压圈设计、镀膜与吸收损耗、成像畸变/相对照度实测：**未执行**。' : '- 热离焦/无热化、冷反射/冷光阑（若制冷型）、镜头机械结构/隔圈与压圈设计、镀膜与吸收损耗：**未执行**。', '- 紧凑性/成本/可制造性为早期判断，需结构工程师与供应商复核。')
  out.push('', '## 5. 历史与交付物', '')
  // The bridge history is a shared activity stream. A project report must contain only
  // actions belonging to this project; legacy entries predate project tagging.
  const globalActions = new Set(['连接 Optiland', 'ping', '刷新状态'])
  for (const h of (state.history || []).filter((x) => !globalActions.has(x.action) && (x.project === p.slug || (!x.project && ((p.createdAt && String(x.time || '') >= String(p.createdAt)) || String(x.detail || '').includes(p.slug)))))) out.push(`- ${h.time || ''} ${h.action || ''} ${h.detail || ''}`.trim())
  out.push('', `- 模型文件：${p.modelPath || '尚未生成'}`, `- 项目清单：${p.projectFile || '—'}`, '')
  return out.join('\n')
}
