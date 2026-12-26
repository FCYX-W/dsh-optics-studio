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

/**
 * Canonical even-asphere terms.  Plain number entries mean A4, A6, A8, ...
 * (Optiland's even-asphere convention); object entries use the explicit order.
 * The sag is: conic base + sum(coefficient * y^order), all lengths in mm.
 */
export function reflectiveAsphereTerms(asphere) {
  if (!Array.isArray(asphere)) return []
  return asphere.map((item, i) => typeof item === 'number'
    ? { order: 4 + 2 * i, coefficient: item }
    : { order: item?.order, coefficient: item?.coefficient ?? item?.coef ?? item?.value })
    .filter((x) => Number.isInteger(x.order) && x.order >= 4 && x.order % 2 === 0 && Number.isFinite(x.coefficient))
    .sort((a, b) => a.order - b.order)
}

/** Standard signed-radius conic sag, optionally including every even-asphere term. */
export function reflectiveSagValue(radiusMm, y, conic = 0, asphere = []) {
  if (typeof y !== 'number' || !Number.isFinite(y)) return null
  const R = radiusMm
  let sag = 0
  if (R != null) {
    if (typeof R !== 'number' || !Number.isFinite(R) || Math.abs(R) < 1e-15) return null
    const k = typeof conic === 'number' && Number.isFinite(conic) ? conic : 0
    const rho = y / R
    const inside = 1 - (1 + k) * rho * rho
    if (!Number.isFinite(inside) || inside < -1e-12) return null
    sag = (y * y / R) / (1 + Math.sqrt(Math.max(0, inside)))
  }
  for (const term of reflectiveAsphereTerms(asphere)) sag += term.coefficient * Math.pow(y, term.order)
  return Number.isFinite(sag) ? sag : null
}

/** Sag of a synchronized reflective surface, using all supported even terms. */
export function reflectiveSurfaceSag(surface, y) {
  if (!surface) return null
  return reflectiveSagValue(surface.radiusMm ?? null, y, surface.conic ?? 0, surface.asphere || [])
}

/** Largest real radial height of the conic base; null means unbounded (K <= -1). */
export function reflectiveConicDomainMaxRadiusMm(radiusMm, conic = 0) {
  if (radiusMm == null) return Infinity
  const R = Math.abs(radiusMm)
  const k = typeof conic === 'number' && Number.isFinite(conic) ? conic : 0
  if (1 + k <= 0) return Infinity
  return R / Math.sqrt(1 + k)
}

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
  if (surfaceType !== 'evenAsphere' && v.length) fail(name + '：只有 evenAsphere 面可以携带高阶系数，不能静默忽略')
  const seen = new Set()
  return v.map((item, i) => {
    let order
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) fail(name + '[' + i + '] 非有限')
      order = 4 + 2 * i
      if (seen.has(order)) fail(name + ' 含重复阶次 A' + order)
      seen.add(order)
      return item
    }
    const obj = object(item, name + '[' + i + ']')
    order = obj.order
    const coefficient = obj.coefficient ?? obj.coef ?? obj.value
    if (!Number.isInteger(order) || order < 4 || order % 2 !== 0) fail(name + '[' + i + '].order 必须是不小于 4 的偶数')
    if (seen.has(order)) fail(name + ' 含重复阶次 A' + order)
    seen.add(order)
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
  const asphere = normalizeAsphere(obj.asphere, name + '.asphere', surfaceType)
  const thickness = finiteOrNull(obj.thicknessMm, name + '.thicknessMm')
  if (!isEnd && thickness == null) fail(name + '：非物面/像面必须提供 thicknessMm（到下一面的顶点间隔）')
  if (isEnd && thickness != null && thickness < 0) fail(name + '.thicknessMm 不能为负')
  const aperture = normalizeAperture(obj, name)
  if (!isEnd && aperture.outerDiameterMm == null) fail(name + '：必须提供真实 aperture.outerDiameterMm 或 aperture.semiDiameterMm')
  if (surfaceType === 'plane') {
    if (Math.abs(conic) > 1e-12) fail(name + '：plane 面的 conic 应为 0')
  } else {
    const outer = aperture.outerDiameterMm
    const maxRadius = reflectiveConicDomainMaxRadiusMm(radius, conic)
    const semi = outer == null ? null : outer / 2
    if (semi != null && Number.isFinite(maxRadius) && semi > maxRadius * (1 + 1e-12) + 1e-12) {
      fail(name + '：有效口径半径 ' + semi + ' mm 超出曲面实定义域 ' + maxRadius.toFixed(6) + ' mm（R=' + radius + ', K=' + conic + '）；根号内会为负，不能把越界光线静默当成无矢高')
    }
    if (semi != null) {
      const edgeSag = reflectiveSagValue(radius, semi, conic, asphere)
      const negSag = reflectiveSagValue(radius, -semi, conic, asphere)
      if (edgeSag == null || negSag == null || !Number.isFinite(edgeSag) || !Number.isFinite(negSag)) fail(name + '：有效口径边缘矢高无有限实数解（R=' + radius + ', K=' + conic + '）；请检查 conic / 口径 / 高阶项')
    }
    if (surfaceType === 'evenAsphere' && aperture.semiDiameterMm != null) {
      const s = reflectiveSagValue(radius, aperture.semiDiameterMm, conic, asphere)
      if (s == null || !Number.isFinite(s)) fail(name + '：偶次非球面在全口径边缘的矢高不是有限实数')
    }
  }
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
      if (!Array.isArray(r.segments) || r.segments.length < 1) fail(name + '.segments 必须是至少含一段光线的数组')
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
  if (m.spot && m.spot.scatter !== undefined) {
    if (!Array.isArray(m.spot.scatter)) fail('measurements.spot.scatter 必须是数组')
    if (m.spot.scatter.length > 200) fail('measurements.spot.scatter 最多 200 幅点列图')
    m.spot = {
      ...m.spot,
      scatter: m.spot.scatter.map((item, i) => {
        const name = 'measurements.spot.scatter[' + i + ']'
        const d = object(item, name)
        if (d.points === undefined || !Array.isArray(d.points) || d.points.length < 1) fail(name + '.points 必须是至少含一个真实样本点的数组')
        if (d.points.length > 20000) fail(name + '.points 超过 20000 点上限')
        const fieldDeg = finiteOrNull(d.fieldDeg ?? d.field, name + '.fieldDeg')
        const wavelengthUm = finiteOrNull(d.wavelengthUm ?? d.wavelength, name + '.wavelengthUm')
        if (fieldDeg == null) fail(name + '.fieldDeg 必须是有限角度')
        if (wavelengthUm == null) fail(name + '.wavelengthUm 必须是有限波长')
        const rmsUm = finiteOrNull(d.rmsUm, name + '.rmsUm')
        const points = d.points.map((pt, j) => {
          if (Array.isArray(pt)) {
            const x = finiteOrNull(pt[0], name + '.points[' + j + '][0]')
            const y = finiteOrNull(pt[1], name + '.points[' + j + '][1]')
            if (x == null || y == null) fail(name + '.points[' + j + '] 必须是有限 [xUm,yUm]')
            return { xUm: x, yUm: y }
          }
          const q = object(pt, name + '.points[' + j + ']')
          const x = finiteOrNull(q.xUm ?? q.x, name + '.points[' + j + '].xUm')
          const y = finiteOrNull(q.yUm ?? q.y, name + '.points[' + j + '].yUm')
          if (x == null || y == null) fail(name + '.points[' + j + '] 必须含有限 xUm/yUm')
          return { xUm: x, yUm: y }
        })
        return { ...d, fieldDeg, wavelengthUm, rmsUm, points }
      }),
    }
  }
  return m
}

function normalizeRequirements(v) {
  if (v === undefined || v === null) return []
  if (Array.isArray(v)) {
    const seen = new Set()
    return v.map((item, i) => {
      const req = object(item, 'requirements[' + i + ']')
      const id = optionalText(req.id ?? req.key ?? req.name, 'requirements[' + i + '].id', 80)
      if (!id) fail('requirements[' + i + '] 需要 id（或 key/name）')
      if (seen.has(id)) fail('requirements[' + i + '] 的 id 重复：' + id)
      seen.add(id)
      return { ...req, id }
    })
  }
  const map = object(v, 'requirements')
  return Object.keys(map).map((id, i) => {
    const item = map[id]
    if (item && typeof item === 'object' && !Array.isArray(item)) return { ...assertFiniteDeep(item, 'requirements.' + id), id: item.id ?? id }
    return { id, target: item }
  })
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
  const requirements = assertFiniteDeep(normalizeRequirements(src.requirements ?? r.requirements), 'requirements')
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
    requirements,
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

function refReportValue(v, unit = '') {
  if (v == null || v === '') return '未计算/未同步'
  if (Array.isArray(v)) return v.map((x) => refReportValue(x)).join(' – ') + (unit ? ' ' + unit : '')
  if (typeof v === 'number') return Number.isFinite(v) ? String(Number(v.toFixed(4))) + (unit ? ' ' + unit : '') : '未计算/未同步'
  return mdCell(v) + (unit ? ' ' + unit : '')
}
function refReportActual(p, key) {
  const m = p.measurements || {}, fo = m.firstOrder || {}, mt = m.mtf || {}, r = p.reflective || {}, top = r.topology || p.topology || {}, series = Array.isArray(mt.series) ? mt.series : [], k = String(key || '').toLowerCase().replace(/[\s_\-/]/g, '')
  if (/wave(band)?(um|range)|wavelengthrange|bandum|波段/.test(k)) return m.wavebandUm || m.wavelengthRangeUm || (m.waveMinUm != null && m.waveMaxUm != null ? [m.waveMinUm, m.waveMaxUm] : null)
  if (/^detector|detectortype|探测器/.test(k)) return m.detector || m.detectorType || null
  if (/^eflmm?$|effectivefocallength|有效焦距/.test(k)) return fo.eflMm ?? m.eflMm ?? null
  if (/^fnumber$|^fnum$|^faperture$|相对孔径/.test(k)) return fo.realFNum ?? fo.paraxialFNum ?? null
  if (/aperturemm|entrancepupil|epdmm|effectiveaperture|入瞳/.test(k)) return fo.entrancePupilDiameterMm ?? fo.entrancePupilMm ?? fo.epdMm ?? m.entrancePupilDiameterMm ?? m.effectiveApertureMm ?? null
  if (/halffielddeg|^fielddeg$|半视场/.test(k)) return fo.halfFieldDeg ?? m.halfFieldDeg ?? m.maxFieldDeg ?? null
  if (/imageheightmm|halfimageheight|像高/.test(k)) return fo.halfImageHeightMm ?? fo.imageHeightMm ?? m.imageHeightMm ?? m.halfImageHeightMm ?? null
  if (/totallengthmm|totallength|总长/.test(k)) return fo.totalLengthMm ?? m.totalLengthMm ?? null
  if (/bflmm|backfocal|后截距/.test(k)) return fo.bflMm ?? m.bflMm ?? null
  if (/obscuration|遮挡/.test(k)) return m.obscurationRatio ?? fo.obscurationRatio ?? top.obscurationRatio ?? null
  if (/rms.*spot|spot.*rms|rms点列|点列.*rms/.test(k)) return m.rmsSpotUm ?? m.rmsSpotRadiusUm ?? null
  if (/mtf.*onaxis|onaxis.*mtf|mtf.*轴上|轴上.*mtf/.test(k)) {
    if (mt.onAxisAtNyquist != null) return mt.onAxisAtNyquist
    if (m.mtfOnAxisNyquist != null) return m.mtfOnAxisNyquist
    const q = series.find((x) => Number(x.fieldDeg) === 0 || /轴上|on.?axis|0°/.test(String(x.label || '')))
    return q?.atNyquist ?? null
  }
  if (/mtf.*fullfield|fullfield.*mtf|mtf.*全视场|全视场.*mtf/.test(k)) {
    if (mt.fullFieldAtNyquist != null) return mt.fullFieldAtNyquist
    if (m.mtfFullFieldNyquist != null) return m.mtfFullFieldNyquist
    const f = series.filter((x) => Number.isFinite(Number(x.fieldDeg)))
    if (f.length) { const mx = Math.max(...f.map((x) => Number(x.fieldDeg))); return f.find((x) => Number(x.fieldDeg) === mx && Number.isFinite(x.atNyquist))?.atNyquist ?? null }
    return null
  }
  if (/mtf.*worst|worst.*mtf|mtf.*最低/.test(k)) return mt.worstAtNyquist ?? refReportMtfStats(series).worst
  return null
}
function refReportMtfStats(series) {
  const list = (series || []).map((q) => q.atNyquist).filter((v) => typeof v === 'number' && Number.isFinite(v))
  return { count: series.length, valid: list.length, worst: list.length ? Math.min(...list) : null }
}
function refReportJudge(p, req) {
  const key = req.key || req.id || req.metric || req.name, actual = Object.prototype.hasOwnProperty.call(req, 'actual') ? req.actual : refReportActual(p, key)
  let target = req.target ?? req.expected ?? (req.min != null && req.max != null ? [req.min, req.max] : null)
  const unit = req.unit || '', op = String(req.operator || req.op || '').toLowerCase()
  let verdict = '未判定', detail = '缺目标/规则/实际值——不当成通过'
  if (actual != null && target != null) {
    const a = Number(actual), t = Number(target)
    if (op === 'match') { const ok = String(actual).trim().toLowerCase() === String(target).trim().toLowerCase(); verdict = ok ? '通过' : '未通过'; detail = ok ? '一致' : '不一致' }
    else if (Array.isArray(target) || Array.isArray(actual)) { const ar = actual.map(Number), tr = target.map(Number); if (ar.length === 2 && tr.length === 2 && [...ar, ...tr].every(Number.isFinite)) { const ok = ar[0] >= tr[0] && ar[1] <= tr[1]; verdict = ok ? '通过' : '未通过'; detail = ok ? '在目标区间内' : '超出目标区间' } }
    else if (Number.isFinite(a) && Number.isFinite(t)) {
      if (op === 'withinpct' && Number.isFinite(Number(req.tolerancePct ?? req.tolerance))) { const d = (a - t) / Math.abs(t) * 100; verdict = Math.abs(d) <= Number(req.tolerancePct ?? req.tolerance) ? '通过' : '未通过'; detail = '相对偏差 ' + d.toFixed(3) + '%' }
      else if (op === '<=') { verdict = a <= t ? '通过' : '未通过'; detail = '余量 ' + (t - a).toFixed(4) + (unit ? ' ' + unit : '') }
      else if (op === '>=') { verdict = a >= t ? '通过' : '未通过'; detail = '余量 ' + (a - t).toFixed(4) + (unit ? ' ' + unit : '') }
      else if (op === '==' || op === '=') { const tol = Number(req.toleranceAbs ?? req.tolerance ?? 0); const d = a - t; verdict = Math.abs(d) <= tol + 1e-9 ? '通过' : '未通过'; detail = '偏差 ' + (d >= 0 ? '+' : '') + d.toFixed(4) + (unit ? ' ' + unit : '') + '；容差 ±' + tol }
    }
  }
  return { label: req.label || req.title || req.id || key || '指标', target: target, actual, unit, verdict, detail }
}
function refReportIsHardInvalid(f, r) {
  const pv = f?.physicalValidity || {}, g = f?.geometry || {}, blocking = pv.blockingIssues || f?.blockingIssues || g.blockingIssues || []
  return f?.status === 'invalid' || f?.status === 'fail' || pv.status === 'invalid' || pv.status === 'needs-redesign' || r?.status === 'needs-redesign' || g.isPhysicallyRealizable === false || blocking.length > 0
}
/** Self-contained report for reflective projects. The legacy renderer is never called. */
export function renderReflectiveReport(p) {
  if (!isReflective(p)) fail('不是反射项目')
  const r = p.reflective || {}, eng = r.engine || p.engine || {}, m = p.measurements || null, f = p.feasibility || null
  const hardInvalid = refReportIsHardInvalid(f, r), hardPass = !!f && !hardInvalid && f.demoOnly !== true && f.status !== 'demo-only' && ((f.physicalValidity || {}).status === 'valid' || (f.physicalValidity || {}).passed === true || (f.physicalValidity || {}).ok === true || f.geometry?.isPhysicallyRealizable === true)
  const L = [], synthetic = m?.isSynthetic === true || /SYNTHETIC/i.test(String(eng.name || ''))
  L.push('# ' + p.title + ' — 反射/折反光学设计报告', '')
  L.push('> 生成时间：' + new Date().toISOString() + '；数据来源：**' + ([eng.name, eng.version].filter(Boolean).join(' ') || '外部反射计算脚本（未声明版本）') + '**。')
  L.push('> **数值结果性质：** ' + (synthetic ? '**SYNTHETIC FIXTURE / 契约测试示例，不是实算，所有性能数字仅为演示。**' : eng.isZemaxMeasured === true ? '脚本声明为 Zemax 实测；仍需以本机 OpticStudio 对应版本复算。' : '外部反射脚本数值结果，**不是 Optiland 折射引擎实测，也不是 Zemax 实测**。') + ' 本报告只编排同步数据，不补算光线或发明指标。')
  if (hardInvalid) L.push('> **实体几何硬门：不可行。** 存在穿模、负间隙或厚度不成立等一票否决项；本版本不能制造、不能装配、不能作为设计交付。公差/像质数字均不能改变这一否决。')
  else if (f?.demoOnly === true || f?.status === 'demo-only') L.push('> **可行性：契约测试示例，不是可行性结论。**')
  else if (!hardPass) L.push('> **可行性：几何硬门未同步明确通过。** 未计算不等于通过；公差数字不作为验收结论。')
  L.push('', '## 1. 需求与规格对照', '')
  const reqs = Array.isArray(p.requirements) ? p.requirements : []
  if (reqs.length) {
    L.push('| 指标 | 目标 | 当前外部实算 | 偏差或余量 | 判定 |', '|---|---|---|---|---|')
    for (const req of reqs) { const j = refReportJudge(p, req); L.push('| ' + [mdCell(j.label), refReportValue(j.target, j.unit), refReportValue(j.actual, j.unit), mdCell(j.detail), j.verdict].join(' | ') + ' |') }
    L.push('', '只有结构化目标提供了目标与可计算规则、且当前同步数据含对应实算值时才判通过；未计算/未提供/缺规则均为未判定，不等于通过。')
  } else if (Object.keys(p.spec || {}).length) {
    L.push('| 原始规格键 | 目标值 |', '|---|---|')
    for (const [k, v] of Object.entries(p.spec)) L.push('| ' + mdCell(k) + ' | ' + mdCell(typeof v === 'object' ? JSON.stringify(v) : v) + ' |')
    L.push('', '未同步结构化目标与判定规则；仅展示原始规格，不能由本报告推断达标。')
  } else L.push('未同步需求或规格；未判定。')
  L.push('', '## 2. 系统拓扑、镜面与装调', '')
  L.push('- 系统类型：`' + (p.subtype || '未声明') + '`；布局：`' + (r.layoutMode || '未声明') + '`；说明：' + (p.description || '未提供'))
  if (r.topology || p.topology) L.push('- 拓扑：`' + JSON.stringify(r.topology || p.topology) + '`')
  if (r.layoutMode && r.layoutMode !== 'coaxial') L.push('- **界面边界：** 当前内置 2D SVG 示意仅校核同轴；该布局不会被同轴图冒充，以本表和外部原始数据为准。')
  L.push('', '| 序号 | 标签 | 类型 | 面型 | 反射 | 光阑 | z (mm) | R (mm) | 厚度/间隔 (mm) | 外径 (mm) | 孔内径 (mm) | 材料 | 圆锥 k | 偶次非球面系数 |', '|---:|---|---|---|---|---|---:|---:|---:|---:|---:|---|---:|---|')
  for (const s of r.surfaces || []) { const terms = reflectiveAsphereTerms(s.asphere).map((a) => 'A' + a.order + '=' + a.coefficient).join('; '); L.push('| ' + [s.index, mdCell(s.label || s.role || s.kind), s.kind, s.surfaceType, s.isReflective || s.kind === 'reflector' ? '是' : '否', s.isStop ? '是' : '否', mdCell(s.zMm), mdCell(s.radiusMm ?? '∞'), mdCell(s.thicknessMm), mdCell(s.aperture?.outerDiameterMm), mdCell(s.aperture?.innerDiameterMm || 0), mdCell(s.material || '—'), mdCell(s.conic ?? 0), mdCell(terms || '—')].join(' | ') + ' |') }
  L.push('', '### 元件、材料与装调信息', '')
  for (const e of r.elements || []) L.push('- ' + mdCell(e.label || e.id || e.kind) + '：`' + e.kind + '`' + (e.surfaces ? '，关联面 ' + e.surfaces.join('/') : '') + (e.material ? '，材料 ' + e.material : '') + (e.substrateThicknessMm != null ? '，基体厚 ' + e.substrateThicknessMm + ' mm' : '') + (e.mountClearanceMm != null ? '，安装净空 ' + e.mountClearanceMm + ' mm' : ''))
  if (!(r.elements || []).length) L.push('- 未同步元件/装调定义；不推断结构可装调。')
  L.push('', '## 3. 外部计算的性能、点列与优化历史', '')
  if (!m) L.push('**未计算 / 未同步。** 不能声称性能达标。')
  else {
    const fo = m.firstOrder || {}, mtf = refReportMtfStats(m.mtf?.series || []), on = refReportActual(p, 'mtfOnAxisNyquist'), full = refReportActual(p, 'mtfFullFieldNyquist'), obsc = m.obscurationRatio ?? fo.obscurationRatio ?? r.topology?.obscurationRatio
    L.push('| 指标 | 同步值 |', '|---|---|')
    for (const [label, value] of [['有效焦距 EFL', mdNum(fo.eflMm, 4) + ' mm'], ['F/#', mdNum(fo.realFNum ?? fo.paraxialFNum, 4)], ['入瞳/有效口径', mdNum(fo.entrancePupilDiameterMm ?? m.entrancePupilDiameterMm ?? m.effectiveApertureMm, 3) + ' mm'], ['半视场', mdNum(fo.halfFieldDeg ?? m.halfFieldDeg ?? m.maxFieldDeg, 3) + '°'], ['半像高', mdNum(fo.halfImageHeightMm ?? fo.imageHeightMm ?? m.halfImageHeightMm ?? m.imageHeightMm, 3) + ' mm'], ['总长', mdNum(fo.totalLengthMm, 3) + ' mm'], ['后截距 BFL', mdNum(fo.bflMm, 3) + ' mm'], ['遮挡比', obsc == null ? '未同步' : mdNum(obsc, 4)], ['平均 RMS 点列', mdNum(m.rmsSpotUm ?? m.rmsSpotRadiusUm, 3) + ' µm'], ['MTF@Nyquist 轴上/全视场/最低', [on, full, mtf.worst].map((v) => mdNum(v, 4)).join(' / ') + '（有效曲线 ' + mtf.valid + '/' + mtf.count + '）']]) L.push('| ' + label + ' | ' + value + ' |')
    if (m.notes) L.push('', '脚本备注：' + mdCell(m.notes))
    const series = m.mtf?.series || []
    if (series.length) { L.push('', '### MTF 曲线（外部同步坐标）', '', '| 曲线 | 视场 (°) | 点数 | 起点 | Nyquist 附近值 |', '|---|---:|---:|---|---:|'); for (const q of series) { const y = Array.isArray(q.y) ? q.y : []; L.push('| ' + [mdCell(q.label || '未标注'), mdCell(q.fieldDeg), String(y.length), mdCell(y[0] ?? '—'), mdNum(q.atNyquist, 4)].join(' | ') + ' |') } }
    const rows = m.spot?.rows || [], scatter = m.spot?.scatter || []
    if (rows.length || scatter.length) {
      L.push('', '### 点列 / 视场汇总与散点', '')
      for (const row of rows) L.push('- ' + mdCell(row.label || ('视场 ' + row.field + '°')) + '：RMS ' + mdNum(row.rmsSpotUm ?? row.rmsspot, 3) + ' µm')
      if (scatter.length) { L.push('', '| 点列图 | 视场 (°) | 波长 (µm) | 点数 | RMS (µm) |', '|---|---:|---:|---:|---:|'); for (const d of scatter) L.push('| ' + [mdCell(d.label || '未标注'), mdCell(d.fieldDeg), mdCell(d.wavelengthUm), String(d.points.length), mdNum(d.rmsUm, 3)].join(' | ') + ' |') }
      else L.push('', '未同步 points 散点；只有 RMS 汇总，本报告不伪造散点。')
    }
  }
  const rounds = Array.isArray(p.rounds) ? p.rounds : []
  L.push('', '### 优化轮次与结论（全部同步记录）', '')
  if (!rounds.length) L.push('未同步优化历史；未提供轮次不等于一轮通过。')
  else for (const [i, ro] of rounds.entries()) {
    const n = ro.n ?? ro.round ?? i + 1, vars = ro.variableSummary ?? ro.variables ?? ro.adjustments ?? ro.changes ?? ro.summary ?? '未提供', fmt = (v) => v == null || typeof v !== 'number' || !Number.isFinite(v) ? '未提供' : String(v), rb = ro.rmsBeforeUm ?? ro.rmsBefore ?? ro.before?.rmsSpotUm ?? ro.before?.rmsUm, ra = ro.rmsAfterUm ?? ro.rmsAfter ?? ro.after?.rmsSpotUm ?? ro.after?.rmsUm, mb = ro.mtfBefore ?? ro.mtfBeforeNyquist ?? ro.before?.mtfOnAxisNyquist ?? ro.before?.mtfAtNyquist, ma = ro.mtfAfter ?? ro.mtfAfterNyquist ?? ro.after?.mtfOnAxisNyquist ?? ro.after?.mtfAtNyquist
    const status = ro.constraintRejected === true ? '被几何约束否决' : ro.converged === false ? '未收敛' : ro.passed === true ? '通过' : ro.passed === false ? '未通过' : mdCell(ro.status || ro.verdict || '未声明')
    L.push('- **第 ' + n + ' 轮 — ' + status + '**：变量调整 ' + mdCell(typeof vars === 'string' ? vars : JSON.stringify(vars)) + '；RMS 点列 ' + fmt(rb) + ' → ' + fmt(ra) + ' µm；MTF@Nyquist ' + fmt(mb) + ' → ' + fmt(ma) + '；结论：' + mdCell(ro.conclusion || ro.decision || ro.note || '未声明') + '。')
  }
  L.push('', '## 4. 可制造性与公差可行性', '')
  if (!f) L.push('**未计算 / 未同步。** 未计算不等于通过，本报告不作可制造承诺。')
  else {
    const pv = f.physicalValidity || {}, blocking = pv.blockingIssues || f.blockingIssues || f.geometry?.blockingIssues || [], demo = f.demoOnly === true || f.status === 'demo-only' || pv.status === 'demo-only'
    L.push('- 结论：' + mdCell(f.verdict || f.status || pv.status || '未提供明确结论'))
    L.push('- **实体几何硬门：' + (hardInvalid ? '不通过（一票否决）' : hardPass ? '通过' : demo ? '契约示例，不是实算' : '未同步明确通过') + '**' + (demo ? '：SYNTHETIC FIXTURE / 非实算。' : '。'))
    for (const issue of blocking) L.push('  - 阻断项：' + mdCell(issue))
    const checks = pv.checks || f.checks || []
    if (checks.length) { L.push('', '| 检查项 | 判定 | 实测 | 限值 | 位置 / 说明 |', '|---|---|---|---|---|'); for (const c of checks) { const actual = c.actualMm ?? c.measuredMm ?? c.valueMm ?? c.actualValue ?? c.actual ?? c.value; const limit = c.limitMm ?? c.thresholdMm ?? c.requiredMm ?? c.limit ?? c.threshold ?? c.required; L.push('| ' + [mdCell(c.label || c.name || c.id), mdCell(c.status ?? c.verdict ?? (c.passed === true ? '通过' : c.passed === false ? '不通过' : '未声明')), actual != null ? actual + ' mm' : '未同步', limit != null ? limit + ' mm' : '未同步', mdCell([c.location || c.region || c.face || '', c.detail || c.note || ''].filter(Boolean).join('；') || '—')].join(' | ') + ' |') } }
    if (hardPass && !demo) {
      const ms = f.monteCarlo?.summary, lin = f.linear || {}
      if (ms) L.push('', '- 公差统计（外部样本）：计划/完成 ' + mdCell(ms.trials) + '/' + mdCell(ms.completed) + '，追迹失败 ' + mdCell(ms.traceFailures ?? '未同步') + '，稳健良率 ' + mdNum(ms.robustYieldPct, 1) + '%，绝对规格良率 ' + mdNum(ms.specYieldPct, 1) + '%。')
      else L.push('', '- 公差统计：未同步蒙特卡洛样本；不推断良率。')
      if (lin.rmsPredictedWorstUm != null || lin.rmsPredictedRssUm != null || lin.mtfPredictedWorst != null || lin.mtfPredictedRss != null) L.push('- 线性预测：最坏 RMS ' + mdNum(lin.rmsPredictedWorstUm, 3) + ' µm，RSS RMS ' + mdNum(lin.rmsPredictedRssUm, 3) + ' µm，最坏 MTF@Nyq ' + mdNum(lin.mtfPredictedWorst, 4) + '，RSS MTF@Nyq ' + mdNum(lin.mtfPredictedRss, 4) + '。')
      else L.push('- 线性最坏/RSS 预测：未同步；不把缺失值当 0。')
      const comp = f.compensation ?? f.refocus ?? f.compensators ?? f.compensator
      L.push('- 补偿器 / 重调焦声明：' + (comp == null ? '未声明（不假设已计入）' : mdCell(typeof comp === 'string' ? comp : JSON.stringify(comp))) + '。')
      const sens = Array.isArray(f.sensitivity) ? f.sensitivity : []
      if (sens.length) {
        const absRms = (s) => Math.abs(Number(s.maxAbsRmsDeltaUm ?? s.maxAbsRmsUm ?? s.deltaRmsUm ?? s.rmsDeltaUm ?? 0)) || 0
        L.push('', '### 敏感公差项（按 |ΔRMS| 从大到小；前 10 项）', '', '| 排序 | 扰动项 | 假设公差 | 最坏 |ΔRMS| (µm) | ΔMTF@Nyq | ΔEFL |', '|---:|---|---|---:|---:|---:|')
        for (const [i, s] of [...sens].sort((a, b) => absRms(b) - absRms(a)).slice(0, 10).entries()) L.push('| ' + [i + 1, mdCell(s.label || s.name || s.item), mdCell(s.assumedLimit ?? ('±' + (s.limit ?? '—') + (s.unit || ''))), mdNum(s.maxAbsRmsDeltaUm ?? s.deltaRmsUm, 3), mdNum(s.deltaMtfNyquist ?? s.mtfDropNyquist ?? s.mtfDeltaNyquist, 4), mdCell(s.deltaEflPct ?? s.eflDeltaPct ?? s.deltaEfl ?? '—')].join(' | ') + ' |')
        L.push('', '公差限为外部脚本假设，不是供应商承诺；追迹失败的项不当作低灵敏度。')
      } else L.push('- 敏感公差项：未同步；空表不表示没有敏感项。')
    } else if (!demo) L.push('', '**几何硬门未通过或未声明通过：不展示/推断公差统计结论；先修正并重新同步实体几何。**')
    L.push('', '- 公差假设：' + (f.assumptions?.length ? f.assumptions.join('；') + '。' : '未同步明细；这是计算假设，不是供应商承诺。'))
    const notIncluded = f.limitations || f.notCovered || f.notIncluded || []
    L.push('- 未覆盖 / 不声称：' + (notIncluded.length ? notIncluded.join('；') : '未同步完整未覆盖项；热/无热化、镀膜、冷反射/杂散光、装配公差、样机试制等均不能据本报告推断已执行。'))
  }
  L.push('', '## 5. 交付物与能力边界', '')
  const falseCaps = Object.entries(p.capabilities || {}).filter(([, v]) => v === false).map(([k]) => k)
  if (falseCaps.length) L.push('- 尚未支持：' + falseCaps.join('、'))
  L.push('- ZMX：' + (p.zmxPath ? '已导出 `' + p.zmxPath + '`（外部脚本提供正文；本插件不原生生成反射 ZMX）' : '尚未导出/未由脚本提供正文'))
  L.push('- 面板布局图为按同步几何与外部采样光线绘制的示意图，不是 CAD，不替代外部追迹。', '')
  const supplement = r.externalReportMarkdown || p.reportMarkdown
  if (supplement) L.push('---', '', '## 6. 外部脚本补充说明（原文）', '', supplement)
  return L.join('\n') + '\n'
}
