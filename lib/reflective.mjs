// Reflective / catadioptric projects are produced by dedicated external optical
// scripts. This module is the shared contract boundary: it validates their
// results, never invents rays or metrics, and renders reports without calling
// the legacy transmission-only Optiland pipeline.

export const REFLECTIVE_PROFILE = 'reflective'
export const REFLECTIVE_SCHEMA_VERSION = 1
export const REFLECTIVE_SUBTYPES = ['all-reflective', 'catadioptric', 'folded-refractive']
export const REFLECTIVE_LAYOUTS = ['coaxial', 'off-axis', 'folded']
export const REFLECTIVE_SURFACE_KINDS = ['object', 'reflector', 'refractor', 'aperture', 'stop', 'coordinate-break', 'image']
export const REFLECTIVE_SURFACE_TYPES = ['plane', 'sphere', 'conic', 'evenAsphere']

export function isReflective(p) {
  return !!(p && p.profile === REFLECTIVE_PROFILE)
}

function fail(message) { throw new Error('反射项目校验失败：' + message) }
function object(v, name, optional = false) {
  if ((v === undefined || v === null) && optional) return {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(name + ' 必须是对象')
  return v
}
function requiredText(v, name, max = 200) {
  if (typeof v !== 'string' || !v.trim()) fail(name + ' 必须是非空字符串')
  if (v.length > max) fail(name + ' 过长（上限 ' + max + ' 字符）')
  return v.trim()
}
function optionalText(v, name, max = 100000) {
  if (v === undefined || v === null) return ''
  if (typeof v !== 'string') fail(name + ' 必须是字符串')
  if (v.length > max) fail(name + ' 过长（上限 ' + max + ' 字符）')
  return v
}

/** Reject NaN / Infinity / functions anywhere a numeric result is expected. */
export function assertFiniteDeep(value, name = 'data', seen = new Set()) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(name + ' 含非有限数值（NaN / Infinity）')
    return value
  }
  if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') fail(name + ' 含不支持的数值类型')
  if (!value || typeof value !== 'object') return value
  if (seen.has(value)) fail(name + ' 含循环引用')
  seen.add(value)
  for (const [key, item] of Object.entries(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) fail(name + ' 含受限字段 ' + key)
    assertFiniteDeep(item, name + '.' + key, seen)
  }
  seen.delete(value)
  return value
}

function finiteOrNull(v, name, allowNull = true) {
  if (v === undefined || v === null) {
    if (allowNull) return null
    fail(name + ' 不能为空')
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(name + ' 必须是有限数字')
  return v
}

function coordinate(v, name) {
  if (v === undefined || v === null) return 0
  if (Array.isArray(v)) {
    if (v.length !== 2 || v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) fail(name + ' 必须是有限数字或二元数组')
    return v.slice()
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(name + ' 必须是有限数字或二元数组')
  return v
}

function normalizeAsphere(v, name, surfaceType) {
  if (v === undefined || v === null) {
    if (surfaceType === 'evenAsphere') fail(name + '：evenAsphere 必须提供非空 asphere 系数')
    return []
  }
  if (!Array.isArray(v)) fail(name + ' 必须是数组')
  if (surfaceType === 'evenAsphere' && !v.length) fail(name + '：evenAsphere 的 asphere 系数不能为空')
  return v.map((item, i) => {
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) fail(name + '[' + i + '] 非有限')
      return item
    }
    const obj = object(item, name + '[' + i + ']')
    const order = obj.order
    const coefficient = obj.coefficient ?? obj.coef ?? obj.value
    if (!Number.isInteger(order) || order < 4 || order % 2 !== 0) fail(name + '[' + i + '].order 必须是不小于 4 的偶数')
    if (typeof coefficient !== 'number' || !Number.isFinite(coefficient)) fail(name + '[' + i + '] 系数必须有限')
    return { order, coefficient }
  })
}

function normalizeAperture(s, name) {
  const ap = object(s.aperture, name + '.aperture', true)
  const rawOuter = ap.outerDiameterMm ?? s.outerDiameterMm
  const rawSemi = ap.semiDiameterMm ?? s.semiDiameterMm
  const outer = finiteOrNull(rawOuter, name + ' outerDiameterMm')
  const semi = finiteOrNull(rawSemi, name + ' semiDiameterMm')
  const innerRaw = ap.innerDiameterMm ?? s.centralHoleMm ?? s.innerDiameterMm
  const inner = finiteOrNull(innerRaw, name + ' innerDiameterMm') ?? 0
  const result = { ...ap, innerDiameterMm: inner }
  if (outer != null) {
    if (outer <= 0) fail(name + ' outerDiameterMm 必须 > 0')
    result.outerDiameterMm = outer
    if (semi == null) result.semiDiameterMm = outer / 2
  }
  if (semi != null) {
    if (semi <= 0) fail(name + ' semiDiameterMm 必须 > 0')
    result.semiDiameterMm = semi
    if (result.outerDiameterMm == null) result.outerDiameterMm = semi * 2
  }
  if (inner < 0) fail(name + ' innerDiameterMm 不能为负')
  if (result.outerDiameterMm != null && inner >= result.outerDiameterMm) fail(name + ' 中心孔内径必须小于外径')
  return result
}

function normalizeSurface(s, i) {
  const name = 'reflective.surfaces[' + i + ']'
  const obj = object(s, name)
  if (!Number.isInteger(obj.index) || obj.index < 0) fail(name + '.index 必须是非负整数')
  const kind = obj.kind
  if (!REFLECTIVE_SURFACE_KINDS.includes(kind)) fail(name + '.kind 不在支持清单 ' + REFLECTIVE_SURFACE_KINDS.join(' / '))
  const surfaceType = obj.surfaceType ?? 'plane'
  if (!REFLECTIVE_SURFACE_TYPES.includes(surfaceType)) fail(name + '.surfaceType 尚未支持：' + surfaceType)
  const isEnd = kind === 'object' || kind === 'image'
  const isReflective = !!obj.isReflective
  if (['reflector', 'refractor'].includes(kind) && kind === 'reflector' && !isReflective) fail(name + '：kind=reflector 时 isReflective 必须为 true')
  if (kind === 'refractor' && isReflective) fail(name + '：kind=refractor 时 isReflective 必须为 false')
  if (['object', 'image'].includes(kind) && isReflective) fail(name + '：物面/像面不能是反射面')
  let radius = finiteOrNull(obj.radiusMm, name + '.radiusMm')
  if (surfaceType === 'plane') {
    if (radius != null && Math.abs(radius) > 1e-12) fail(name + '：plane 面的 radiusMm 应为 null')
    radius = null
  } else if (radius == null || Math.abs(radius) < 1e-12) fail(name + '：' + surfaceType + ' 面必须提供非零有限 radiusMm')
  const conic = finiteOrNull(obj.conic, name + '.conic') ?? 0
  if (conic <= -1) fail(name + '.conic 必须大于 −1')
  const asphere = normalizeAsphere(obj.asphere, name + '.asphere', surfaceType)
  const thickness = finiteOrNull(obj.thicknessMm, name + '.thicknessMm')
  if (!isEnd && thickness == null) fail(name + '：非物面/像面必须提供 thicknessMm（到下一面的顶点间隔）')
  if (isEnd && thickness != null && thickness < 0) fail(name + '.thicknessMm 不能为负')
  const aperture = normalizeAperture(obj, name)
  if (!isEnd && aperture.outerDiameterMm == null) fail(name + '：必须提供真实 aperture.outerDiameterMm 或 aperture.semiDiameterMm')
  let material = obj.material == null ? null : requiredText(obj.material, name + '.material', 80)
  if (isReflective && material && !/MIRROR/i.test(material) && obj.material === 'AIR') fail(name + '：反射面材料不能是 AIR')
  if (kind === 'refractor' && !material) fail(name + '：折射面必须提供 material')
  return {
    ...obj,
    index: obj.index,
    label: optionalText(obj.label ?? obj.comment ?? obj.name, name + '.label', 200),
    comment: optionalText(obj.comment ?? obj.label, name + '.comment', 200),
    kind,
    isReflective,
    isStop: !!(obj.isStop || kind === 'stop'),
    surfaceType,
    radiusMm: radius,
    conic,
    asphere,
    material: isReflective ? (material || 'MIRROR') : material,
    thicknessMm: thickness,
    aperture,
    decenterMm: coordinate(obj.decenterMm, name + '.decenterMm'),
    tiltDeg: coordinate(obj.tiltDeg, name + '.tiltDeg'),
    role: optionalText(obj.role, name + '.role', 100),
  }
}

function normalizeElements(v) {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) fail('reflective.elements 必须是数组')
  return v.map((x, i) => {
    const e = object(x, 'reflective.elements[' + i + ']')
    if (typeof e.kind !== 'string' || !e.kind.trim()) fail('elements[' + i + '].kind 必须是非空字符串')
    if (e.surfaces !== undefined) {
      if (!Array.isArray(e.surfaces) || e.surfaces.some((n) => !Number.isInteger(n) || n < 0)) fail('elements[' + i + '].surfaces 必须是表面序号数组')
    }
    return { ...e }
  })
}

function normalizeSampleRays(v) {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) fail('reflective.sampleRays 必须是数组')
  if (v.length > 500) fail('reflective.sampleRays 数量超过 500 条')
  return v.map((x, i) => {
    const r = object(x, 'reflective.sampleRays[' + i + ']')
    const name = 'sampleRays[' + i + ']'
    let hasData = false
    if (r.points !== undefined) {
      if (!Array.isArray(r.points) || r.points.length < 2) fail(name + '.points 至少需要两个点')
      r.points.forEach((pt, j) => {
        const q = object(pt, name + '.points[' + j + ']')
        if (typeof q.zMm !== 'number' || !Number.isFinite(q.zMm) || typeof q.yMm !== 'number' || !Number.isFinite(q.yMm)) fail(name + '.points[' + j + '] 必须含有限 zMm / yMm')
      })
      hasData = true
    }
    if (r.path !== undefined) {
      if (!Array.isArray(r.path) || r.path.length < 2 || r.path.some((pt) => !Array.isArray(pt) || pt.length < 2 || !Number.isFinite(Number(pt[0])) || !Number.isFinite(Number(pt[1])))) fail(name + '.path 必须是至少两个 [zMm,yMm] 有限坐标')
      hasData = true
    }
    if (r.segments !== undefined) {
      if (!Array.isArray(r.segments)) fail(name + '.segments 必须是数组')
      r.segments.forEach((s, j) => {
        const q = object(s, name + '.segments[' + j + ']')
        if (!['z1Mm', 'y1Mm', 'z2Mm', 'y2Mm'].every((k) => typeof q[k] === 'number' && Number.isFinite(q[k]))) fail(name + '.segments[' + j + '] 必须含有限 z1Mm/y1Mm/z2Mm/y2Mm')
      })
      hasData = true
    }
    if (!hasData) fail(name + ' 必须含真实 points / path / segments，不能用空对象代替光线')
    return { ...r }
  })
}

function normalizeChecks(v, name) {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) fail(name + ' 必须是数组')
  return v.map((x, i) => {
    const c = object(x, name + '[' + i + ']')
    return { ...c, label: optionalText(c.label ?? c.name, name + '[' + i + '].label', 200) }
  })
}

export function normalizeReflectiveMeasurements(v) {
  if (v === undefined || v === null) return null
  const m = object(v, 'measurements')
  assertFiniteDeep(m, 'measurements')
  if (m.mtf && m.mtf.series !== undefined) {
    if (!Array.isArray(m.mtf.series)) fail('measurements.mtf.series 必须是数组')
    m.mtf.series.forEach((s, i) => {
      if (!s || !Array.isArray(s.x) || !Array.isArray(s.y) || s.x.length !== s.y.length || s.x.length < 2) fail('measurements.mtf.series[' + i + '] 必须含等长 x/y 数组（至少两点）')
      if (s.x.some((n) => typeof n !== 'number' || !Number.isFinite(n)) || s.y.some((n) => typeof n !== 'number' || !Number.isFinite(n))) fail('measurements.mtf.series[' + i + '] 含非有限数')
    })
  }
  if (m.spot && m.spot.rows !== undefined) {
    if (!Array.isArray(m.spot.rows)) fail('measurements.spot.rows 必须是数组')
  }
  return m
}

/**
 * Validate an external reflective result before any disk mutation.
 * The returned project is ready for the bridge to assign durable paths.
 */
export function validateReflectiveImport(input) {
  const src = object(input && input.project ? input.project : input, 'project')
  assertFiniteDeep(src, 'project')
  const slug = requiredText(src.slug, 'slug', 60)
  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(slug)) fail('slug 只能是小写字母、数字和连字符，长度 2–48；不接受路径分隔符')
  const title = requiredText(src.title, 'title', 200)
  const subtype = src.subtype ?? src.reflective?.subtype
  if (!REFLECTIVE_SUBTYPES.includes(subtype)) fail('subtype 必须是 ' + REFLECTIVE_SUBTYPES.join(' / '))
  const r = object(src.reflective ?? input.reflective, 'reflective')
  if (r.schemaVersion !== REFLECTIVE_SCHEMA_VERSION) fail('reflective.schemaVersion 必须为 ' + REFLECTIVE_SCHEMA_VERSION)
  const layoutMode = r.layoutMode ?? r.topology?.layoutMode ?? src.topology?.layoutMode ?? 'coaxial'
  if (!REFLECTIVE_LAYOUTS.includes(layoutMode)) fail('layoutMode 必须是 ' + REFLECTIVE_LAYOUTS.join(' / '))
  if (!Array.isArray(r.surfaces) || r.surfaces.length < 2) fail('reflective.surfaces 至少要有两个面')
  const surfaces = r.surfaces.map(normalizeSurface).sort((a, b) => a.index - b.index)
  if (new Set(surfaces.map((s) => s.index)).size !== surfaces.length) fail('reflective.surfaces 的 index 不能重复')
  const indices = new Set(surfaces.map((s) => s.index))
  const elements = normalizeElements(r.elements)
  elements.forEach((e, i) => { if (e.surfaces) for (const idx of e.surfaces) if (!indices.has(idx)) fail('elements[' + i + '] 引用了不存在的表面 ' + idx) })
  const sampleRays = normalizeSampleRays(r.sampleRays)
  for (const [i, ray] of sampleRays.entries()) if (ray.points) ray.points.forEach((pt, j) => { if (pt.surfaceIndex != null && !indices.has(pt.surfaceIndex)) fail('sampleRays[' + i + '].points[' + j + '] 引用了不存在的表面 ' + pt.surfaceIndex) })
  const checks = normalizeChecks(src.checks ?? r.checks, 'checks')
  const measurements = normalizeReflectiveMeasurements(src.measurements)
  if (measurements && measurements.engine == null && r.engine == null) fail('提供 measurements 时必须声明 engine（如 Optiland 0.7 + 自定义反射脚本），不能默认冒充 Zemax 实测')
  const feasibility = src.feasibility === undefined || src.feasibility === null ? null : assertFiniteDeep(object(src.feasibility, 'feasibility'), 'feasibility')
  const rounds = src.rounds === undefined || src.rounds === null ? [] : assertFiniteDeep(Array.isArray(src.rounds) ? src.rounds : fail('rounds 必须是数组'), 'rounds')
  const spec = src.spec === undefined ? {} : assertFiniteDeep(object(src.spec, 'spec'), 'spec')
  const capabilities = src.capabilities ?? r.capabilities ?? {}
  if (typeof capabilities !== 'object' || Array.isArray(capabilities)) fail('capabilities 必须是对象（布尔能力标记或说明字段）')
  const titleRound = Number.isInteger(r.round) ? r.round : Number.isInteger(src.round) ? src.round : null
  const zmxText = typeof src.zmxText === 'string' ? src.zmxText : typeof src.zmx?.text === 'string' ? src.zmx.text : ''
  if (src.zmx?.text !== undefined && typeof src.zmx.text !== 'string') fail('zmx.text 必须是字符串')
  if (zmxText.length > 1_500_000) fail('zmxText 过长（上限 1.5 MB 字符）')
  const reportMarkdown = optionalText(src.reportMarkdown ?? r.reportMarkdown, 'reportMarkdown', 500_000)
  const project = {
    slug, title, profile: REFLECTIVE_PROFILE, subtype,
    dir: '', projectFile: '', createdAt: new Date().toISOString(),
    spec, inputSpec: spec,
    description: optionalText(src.description, 'description', 2000),
    topology: assertFiniteDeep(r.topology ?? src.topology ?? { layoutMode }, 'topology'),
    capabilities,
    reflective: {
      ...r,
      schemaVersion: REFLECTIVE_SCHEMA_VERSION,
      layoutMode,
      surfaces, elements, sampleRays,
      checks,
      round: titleRound,
    },
    measurements, checks: checks.length ? checks : (measurements?.checks || []),
    feasibility, rounds,
    reportMarkdown, reportPath: '',
    modelPath: '', choice: null, theory: null,
    engine: assertFiniteDeep(r.engine ?? src.engine ?? measurements?.engine ?? { name: 'external-reflective-script', isZemaxMeasured: false }, 'engine'),
  }
  return { project, zmxText, zmxPath: optionalText(src.zmxPath ?? src.zmx?.path, 'zmxPath', 2000), zmxRound: Number.isInteger(src.zmx?.round) ? src.zmx.round : titleRound }
}

export function reflectivePhase(p) {
  if (!isReflective(p)) return null
  const status = p.reflective?.status ?? p.status
  if (['needs-redesign', 'replace-design', 'needs_change'].includes(status) || p.feasibility?.status === 'needs-redesign') return 'needs-redesign'
  return 'reflective'
}

export function validateReflectiveZmxText(text, p) {
  if (!isReflective(p)) fail('当前不是反射/折反项目')
  if (p.capabilities?.zmx === false || p.reflective?.capabilities?.zmx === false) fail('同步结果声明当前面型/坐标断开不支持 ZMX 导出；拒绝降阶写出')
  if (typeof text !== 'string' || !text.trim()) fail('反射系统的 ZMX 必须由反射计算脚本提供正文（zmxText）；不会回落到折射导出器')
  if (!/VERS/i.test(text) || !/SURF/i.test(text) || !/TYPE/i.test(text)) fail('ZMX 文本缺少 VERS/SURF/TYPE，拒绝写盘')
  const reflectors = (p.reflective?.surfaces || []).filter((s) => s.isReflective || s.kind === 'reflector').length
  const zmxMirrors = (text.match(/GLAS\s+MIRROR/g) || []).length + (text.match(/^GLAS\s+[^\r\n]*MIRROR/gi) || []).length
  if (reflectors > 0 && zmxMirrors < reflectors) fail('ZMX 中检测到 GLAS MIRROR 面 ' + zmxMirrors + ' 个，少于当前反射面 ' + reflectors + ' 个；疑似退化为折射结构，拒绝写盘')
  const requiredKinds = (p.reflective?.surfaces || []).filter((s) => s.surfaceType === 'evenAsphere').length
  if (requiredKinds > 0 && !/EVENASPH/i.test(text)) fail('当前结构含偶次非球面，但 ZMX 未出现 EVENASPH；拒绝降阶写出')
  return { evenAspheres: requiredKinds, reflectors, zmxMirrors }
}

function mdCell(v) {
  if (v === null || v === undefined || v === '') return '未计算/未同步'
  return String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}
function mdNum(v, digits = 4) {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '未计算/未同步'
}

/** Self-contained report for reflective projects. The legacy renderer is never called. */
export function renderReflectiveReport(p) {
  if (!isReflective(p)) fail('不是反射项目')
  const r = p.reflective || {}, eng = r.engine || p.engine || {}, m = p.measurements || null, f = p.feasibility || null
  const L = []
  L.push('# ' + p.title + ' — 反射/折反光学设计报告', '')
  const engineName = [eng.name, eng.version].filter(Boolean).join(' ') || '外部反射计算脚本（未声明版本）'
  L.push('> 生成时间：' + new Date().toISOString() + '；来源：**' + engineName + '**。')
  L.push('> **数值结果性质：** ' + (eng.isZemaxMeasured === true ? '脚本声明为 Zemax 实测；仍需以 OpticStudio 对应版本复算。' : '外部脚本数值结果，**不是 Zemax ZOS-API 实测**。') + ' 本报告只编排同步数据，不补算光线或发明指标。', '')
  L.push('## 1. 方案与边界', '')
  L.push('- 系统类型：`' + (p.subtype || '未声明') + '`；布局：`' + (r.layoutMode || '未声明') + '`')
  if (p.description) L.push('- 说明：' + p.description)
  L.push('- 状态：' + ((r.status === 'needs-redesign' || f?.status === 'needs-redesign') ? '**需更换设计**' : '已同步外部计算结果（仍需通过设计评审）'), '')
  if (f) {
    const pv = f.physicalValidity || {}, invalid = pv.status === 'invalid' || f.geometry?.isPhysicallyRealizable === false || f.status === 'invalid' || f.status === 'fail'
    if (invalid) {
      const blocking = pv.blockingIssues || f.geometry?.blockingIssues || f.errors || []
      L.push('> **可行门警示：** 当前同步的可行性结果未通过' + (blocking.length ? '：' + blocking.join('；') : '') + '。不能作为可制造/可装配/可交付设计。', '')
    }
  } else L.push('> **可行性：** 尚未同步计算，不能视为可行。', '')
  L.push('## 2. 需求与规格', '', '| 参数 | 数值 |', '|---|---|')
  for (const [k, v] of Object.entries(p.spec || {})) L.push('| ' + mdCell(k) + ' | ' + mdCell(v) + ' |')
  if (!Object.keys(p.spec || {}).length) L.push('| 未同步 | 未计算/未同步 |')
  L.push('', '## 3. 拓扑与反射面处方', '')
  if (r.topology) L.push('- 拓扑：`' + (typeof r.topology === 'string' ? r.topology : JSON.stringify(r.topology)) + '`')
  const unsupported = r.layoutMode && r.layoutMode !== 'coaxial'
  if (unsupported) L.push('- **界面限制：** 当前版布局图只验证同轴系统，`' + r.layoutMode + '` 不会用同轴图冒充；请以本表和外部追迹数据为准。')
  L.push('', '| 序号 | 标签 | 类型 | 面型 | 反射 | R (mm) | 厚度/间隔 (mm) | 外径 (mm) | 中心孔内径 (mm) | 材料 | 圆锥 k | 非球阶次 |', '|---:|---|---|---|---|---:|---:|---:|---:|---|---:|---|')
  for (const s of r.surfaces || []) {
    const orders = (s.asphere || []).map((a, i) => typeof a === 'number' ? (4 + 2 * i) : a.order).join(', ')
    L.push('| ' + [s.index, mdCell(s.label), s.kind, s.surfaceType, s.isReflective ? '是' : '否', mdCell(s.radiusMm), mdCell(s.thicknessMm), mdCell(s.aperture?.outerDiameterMm), mdCell(s.aperture?.innerDiameterMm), mdCell(s.material), mdCell(s.conic), mdCell(orders)].join(' | ') + ' |')
  }
  L.push('', '### 元件与装调', '')
  if ((r.elements || []).length) for (const e of r.elements) L.push('- ' + mdCell(e.label || e.id || e.kind) + '：`' + e.kind + '`' + (e.surfaces ? '，关联表面 ' + e.surfaces.join('/') : '') + (e.material ? '，材料 ' + e.material : '') + (e.substrateThicknessMm != null ? '，基体厚 ' + e.substrateThicknessMm + ' mm' : '') + (e.mountClearanceMm != null ? '，安装净空 ' + e.mountClearanceMm + ' mm' : ''))
  else L.push('- 未同步元件定义；不能据示意图假定安装结构或镜体厚度。')
  L.push('', '## 4. 真实数值性能（同步结果）', '')
  if (!m) L.push('**未计算 / 未同步。** 不能声称性能达标。')
  else {
    const fo = m.firstOrder || {}
    L.push('| 指标 | 同步值 |', '|---|---|')
    L.push('| 有效焦距 EFL | ' + mdNum(fo.eflMm, 4) + ' mm |')
    L.push('| F/# | ' + mdNum(fo.realFNum ?? fo.paraxialFNum, 4) + ' |')
    L.push('| 总长 | ' + mdNum(fo.totalLengthMm, 3) + ' mm |')
    L.push('| 后截距 BFL | ' + mdNum(fo.bflMm, 3) + ' mm |')
    L.push('| 平均 RMS 点列 | ' + mdNum(m.rmsSpotUm ?? m.rmsSpotRadiusUm, 3) + ' µm |')
    if (Array.isArray(m.mtf?.series)) L.push('| MTF 曲线 | ' + m.mtf.series.length + ' 条；' + (m.mtf.series.map((s) => mdCell(s.label || '未标注') + ' @Nyquist=' + mdNum(s.atNyquist ?? s.atNyquistValue, 4)).join('；') || '无数据') + ' |')
    L.push('', '说明：' + (m.notes || '未提供说明。'))
  }
  L.push('', '## 5. 可行性 / 公差结果（同步结果）', '')
  if (!f) L.push('**未计算 / 未同步。** 本报告不把“未计算”写成“通过”。')
  else {
    const pv = f.physicalValidity || {}
    L.push('- 结论：' + mdCell(f.verdict || f.status || pv.status || '未提供明确结论'))
    L.push('- 实体几何硬门：' + mdCell(pv.status || (f.geometry?.isPhysicallyRealizable === true ? 'valid' : f.geometry?.isPhysicallyRealizable === false ? 'invalid' : '未同步')))
    for (const issue of (pv.blockingIssues || f.geometry?.blockingIssues || [])) L.push('  - 阻断项：' + issue)
    for (const c of (pv.checks || f.checks || [])) L.push('  - ' + mdCell(c.label || c.name || c.id) + '：' + mdCell(c.status || c.verdict) + (c.valueMm != null ? '；实测 ' + c.valueMm + ' mm' : '') + (c.limitMm != null ? '；限值 ' + c.limitMm + ' mm' : '') + (c.detail ? '；' + c.detail : ''))
    if (Array.isArray(f.assumptions) && f.assumptions.length) L.push('- 公差假设：' + f.assumptions.join('；') + '。这是计算假设，不是供应商承诺。')
    const ms = f.monteCarlo?.summary
    if (ms) {
      L.push('- 蒙特卡洛：计划 ' + mdCell(ms.trials) + '，完成 ' + mdCell(ms.completed) + '，追迹失败 ' + mdCell(ms.traceFailures ?? 0) + '，稳健通过 ' + mdCell(ms.robustPassCount) + '（' + mdNum(ms.robustYieldPct, 1) + '%），绝对规格良率 ' + mdNum(ms.specYieldPct, 1) + '%。')
      L.push('- 样本分布：RMS 平均/P95/最大 ' + [ms.rmsUm?.mean, ms.rmsUm?.p95, ms.rmsUm?.max].map((v) => mdNum(v, 2)).join(' / ') + ' µm；最低 MTF@Nyquist 最小/P05/平均 ' + [ms.minMtfNyquist?.min, ms.minMtfNyquist?.p05, ms.minMtfNyquist?.mean].map((v) => mdNum(v, 4)).join(' / ') + '；EFL 范围 ' + mdNum(ms.eflMm?.min, 4) + '–' + mdNum(ms.eflMm?.max, 4) + ' mm。')
    }
    if (Array.isArray(f.sensitivity) && f.sensitivity.length) {
      L.push('- 最敏感项前五：' + f.sensitivity.slice(0, 5).map((s) => mdCell(s.label || s.name) + ' ±' + mdCell(s.limit) + mdCell(s.unit) + ' → ΔRMS ' + mdNum(s.maxAbsRmsDeltaUm ?? s.deltaRmsUm, 3) + ' µm').join('；'))
    }
    if (f.limitations?.length) L.push('- 限制：' + f.limitations.join('；'))
  }
  L.push('', '## 6. 能力与交付物', '')
  const falseCaps = Object.entries(p.capabilities || {}).filter(([, v]) => v === false).map(([k]) => k)
  if (falseCaps.length) L.push('- 尚未支持：' + falseCaps.join('、'))
  L.push('- ZMX：' + (p.zmxPath ? '已导出，路径 `' + p.zmxPath + '`（外部脚本提供正文；本插件不原生生成反射 ZMX）' : '尚未导出/未由脚本提供正文'))
  L.push('- 未覆盖：热/无热化、镀膜、冷反射和杂散光、样机试制，除非外部脚本明确提供并验证；本报告不作推断。', '')
  const supplement = r.externalReportMarkdown || p.reportMarkdown
  if (supplement) { L.push('---', '', '## 7. 外部脚本补充说明（原文）', '', supplement) }
  return L.join('\n') + '\n'
}
