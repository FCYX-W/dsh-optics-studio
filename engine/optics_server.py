#!/usr/bin/env python3
"""JSON-lines optical design engine (Optiland).

This is a *real* numerical ray-tracing engine, not a mock.  It speaks one JSON
request per stdin line and one JSON response per stdout line.  Library chatter
is redirected to stderr so stdout remains a clean protocol channel.
"""
from __future__ import annotations

import contextlib
import json
import math
import os
import sys
import time
import traceback
import warnings
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "vendor"))
os.environ.setdefault("MPLBACKEND", "Agg")
warnings.filterwarnings("ignore")
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
_PROTO = sys.stdout
sys.stdout = sys.stderr

import numpy as np  # noqa: E402
from optiland import optic, materials  # noqa: E402
from optiland.materials.material_spec import MatchPolicy  # noqa: E402
from optiland.fileio import load_optiland_file, save_optiland_file  # noqa: E402
from optiland.analysis import SpotDiagram  # noqa: E402
from optiland.mtf import FFTMTF  # noqa: E402
try:
    from optiland.tolerancing import Tolerancing  # noqa: E402
except ModuleNotFoundError as _tol_import_error:
    # The vendor tolerancing package imports seaborn for optional plotting only.
    # This engine never calls those plotting helpers, so an offline install
    # without seaborn can still perform the real numerical perturbations.
    if getattr(_tol_import_error, "name", "") != "seaborn":
        raise
    import types
    sys.modules["seaborn"] = types.ModuleType("seaborn")
    from optiland.tolerancing import Tolerancing  # noqa: E402

CURRENT: optic.Optic | None = None
CURRENT_PATH = ""
META: dict = {}
MATERIAL_MAP = {
    "GERMANIUM": ("Ge", "Li-293K"),
    "GE": ("Ge", "Li-293K"),
    "ZNSE": ("ZnSe", "Connolly"),
    "SILICON": ("Si", "Li-293K"),
    "SI": ("Si", "Li-293K"),
}
# Visible glasses are resolved by Optiland's bundled refractiveindex.info
# SCHOTT catalog. These names are valid OpticStudio SCHOTT glasses and are
# written verbatim by _zmx_text. Keep the spectral boundary explicit: these
# Sellmeier fits are not valid for thermal-infrared designs.
VISIBLE_GLASS_MAP = {
    "N-BK7": ("N-BK7", "SCHOTT"),
    "N-SF11": ("N-SF11", "SCHOTT"),
    "N-SK16": ("N-SK16", "SCHOTT"),
    "N-F2": ("N-F2", "SCHOTT"),
    "N-SF2": ("N-SF2", "SCHOTT"),
    "N-SF10": ("N-SF10", "SCHOTT"),
}
VISIBLE_WAVE_MIN_UM = 0.38
VISIBLE_WAVE_MAX_UM = 0.78


def emit(obj):
    _PROTO.write(json.dumps(obj, ensure_ascii=False, allow_nan=False) + "\n")
    _PROTO.flush()


def progress(message: str, step: int | None = None, total: int | None = None):
    event = {"event": "progress", "message": message}
    if step is not None:
        event["step"] = int(step)
    if total is not None:
        event["total"] = int(total)
    emit(event)


def _f(value, digits: int | None = None):
    try:
        x = float(np.asarray(value).reshape(-1)[0])
    except Exception:
        return None
    if not math.isfinite(x):
        return None
    return round(x, digits) if digits is not None else x


def _material(name: str):
    key = str(name or "").strip().upper()
    if not key or key in {"AIR", "VACUUM", ""}:
        return "air"
    if key in VISIBLE_GLASS_MAP:
        label, reference = VISIBLE_GLASS_MAP[key]
        return materials.Material(label, reference=reference, match_policy=MatchPolicy.STRICT)
    if key not in MATERIAL_MAP:
        raise ValueError(f"未映射的光学材料: {name}（当前支持热红外材料 Ge/Si/ZnSe 与可见光 SCHOTT N-BK7/N-SF11/N-SK16/N-F2/N-SF2/N-SF10）")
    label, reference = MATERIAL_MAP[key]
    return materials.Material(label, reference=reference)


def _is_visible_glass(name: str) -> bool:
    return str(name or "").strip().upper() in VISIBLE_GLASS_MAP


def _validate_material_spectrum(glass_names, waves_um):
    """Reject extrapolating a catalog glass outside its physical window."""
    visible = sorted({str(n).strip().upper() for n in glass_names if _is_visible_glass(n)})
    if visible:
        bad = [float(w) for w in waves_um if not (VISIBLE_WAVE_MIN_UM <= float(w) <= VISIBLE_WAVE_MAX_UM)]
        if bad:
            raise ValueError(f"可见光玻璃 {', '.join(visible)} 仅允许在 0.38–0.78 µm 内追迹；超出范围: {bad} µm。")
        for name in visible:
            mat = _material(name)
            lo = (mat.material_data or {}).get("min_wavelength")
            hi = (mat.material_data or {}).get("max_wavelength")
            if lo is not None and hi is not None:
                bad_cat = [float(w) for w in waves_um if not (float(lo) <= float(w) <= float(hi))]
                if bad_cat:
                    raise ValueError(f"{name} 在 Optiland 内置目录的有效折射率范围为 {lo}–{hi} µm，超出范围: {bad_cat} µm。")


def _material_name(surface) -> str:
    post = getattr(surface, "material_post", None)
    name = getattr(post, "name", None)
    return str(name) if name else "AIR"


def _is_stop(surface) -> bool:
    try:
        return bool(surface.is_stop)
    except Exception:
        return False


def _optical_surfaces(o):
    return [s for s in o.surfaces if s is not None]


def _sag_mm(surface, h: float):
    """Axial sag (mm) at radius h for a rotationally symmetric conic."""
    r = _f(getattr(surface.geometry, "radius", None))
    if r is None:
        return 0.0
    k = _f(getattr(surface.geometry, "k", 0)) or 0.0
    if not math.isfinite(r) or abs(r) > 1e12:
        return 0.0
    c = 1.0 / r
    v = 1.0 - (1.0 + k) * c * c * h * h
    if v <= 0:
        return None
    return float(c * h * h / (1.0 + math.sqrt(v)))


def _material_is_glass(mat) -> bool:
    return bool(mat) and str(mat).upper() not in {"AIR", "VACUUM"}


def _lens_runs(o):
    """Return (front_surface, back_surface) for each contiguous transmitting element.

    A cemented doublet has glass on surfaces a and a+1 and air on a+2, hence
    one run (a, a+2).  This is also the convention used by the optimizer's
    movable-element variables and prevents glued interfaces from being
    mistaken for air gaps.
    """
    n = len(o.surfaces)
    runs = []
    i = 1
    while i < n - 1:
        if _material_is_glass(_material_name(o.surfaces[i])):
            a = i
            while i + 1 < n - 1 and _material_is_glass(_material_name(o.surfaces[i + 1])):
                i += 1
            runs.append((a, i + 1))
        i += 1
    return runs


def _sag_samples(surface, h: float, count: int = 161):
    """Return (radii, sags) up to h; None if the conic is undefined or non-finite."""
    if h is None or not math.isfinite(float(h)) or h < 0:
        return None, None
    radii = np.linspace(0.0, float(h), max(9, int(count)))
    if h > 0:
        radii = np.unique(np.concatenate((radii, [h - 1e-6 * h, h])))
    sags = []
    for r in radii:
        v = _sag_mm(surface, float(r))
        if v is None or not math.isfinite(v):
            return None, None
        sags.append(float(v))
    return radii, np.asarray(sags, dtype=float)


def _geometry_report(o) -> dict:
    """Physical geometry from traced ray envelopes and real conic sag surfaces.

    A positive vertex air gap alone does not prove that two lens bodies are
    separate.  For every neighbouring pair we subtract the back-surface sag
    of the preceding lens and the front-surface sag of the next lens over
    their common radial aperture.  Negative clearance is an impossible solid
    overlap.  Lens thickness is likewise sampled locally, so steep spheres or
    negative conic aspheres cannot hide a thin/negative interior section.
    """
    n = len(o.surfaces)
    fields = [abs(float(f.y)) for f in o.fields]
    waves = [float(w.value) for w in o.wavelengths]
    max_field = max(fields or [1.0]) or 1.0
    peak = [0.0] * n
    for f in fields:
        for w in waves:
            try:
                o.trace(0.0, f / max_field, w, num_rays=2, record=True)
                for i in range(1, n - 1):
                    rr = np.hypot(np.asarray(o.surfaces[i].x, dtype=float),
                                  np.asarray(o.surfaces[i].y, dtype=float))
                    rr = rr[np.isfinite(rr)]
                    if rr.size:
                        peak[i] = max(peak[i], float(np.max(rr)))
            except Exception:
                pass
    margin = 1.0  # radial mechanical allowance on each surface, mm
    semi = [None] + [(peak[i] + margin if peak[i] > 0 else None) for i in range(1, n - 1)] + [None]
    # Vertex z measured from surface 1; thickness[i] is the distance from i to i+1.
    z_vertex = [None] * n
    z = 0.0
    for i in range(1, n - 1):
        z_vertex[i] = z
        t = _f(getattr(o.surfaces[i], "thickness", None))
        z = z + (float(t) if t is not None else 0.0)
    z_vertex[n - 1] = z

    blocking = []
    thickness_violations = []
    lenses = []
    runs = _lens_runs(o)
    for idx, (a, b) in enumerate(runs):
        mat = _material_name(o.surfaces[a]) or "UNKNOWN"
        center = _f(getattr(o.surfaces[a], "thickness", None))
        h_a, h_b = semi[a], semi[b]
        edge = None
        h_edge = None
        min_local = None
        at_r = None
        valid_local = True
        if h_a is not None and h_b is not None:
            h_edge = max(float(h_a), float(h_b))
            sa, sb = _sag_mm(o.surfaces[a], h_edge), _sag_mm(o.surfaces[b], h_edge)
            edge = None if (sa is None or sb is None) else float((center or 0) + sb - sa)
            ha_local = min(float(h_a), float(h_b))
            radii, sa_arr = _sag_samples(o.surfaces[a], ha_local)
            _, sb_arr = _sag_samples(o.surfaces[b], ha_local)
            if radii is None or sa_arr is None or sb_arr is None:
                valid_local = False
            else:
                thick = float(center or 0) + sb_arr - sa_arr
                kmin = int(np.argmin(thick))
                min_local = float(thick[kmin])
                at_r = float(radii[kmin])
            if not valid_local:
                msg = f"L{idx + 1} 的曲面矢高在通光口径内无定义，无法确认实体厚度。"
                blocking.append(msg)
        else:
            valid_local = False
            blocking.append(f"L{idx + 1} 缺少有效光线口径，无法确认实体几何。")
        if edge is not None and (edge <= 0 or min_local is None or min_local <= 0):
            msg = f"L{idx + 1} 出现负厚度或零厚度（最薄 {min_local if min_local is not None else edge:.4f} mm）。"
            thickness_violations.append(msg)
            blocking.append(msg)
        # For a cemented run, interior glass/glass interfaces are not an air gap.
        air_after = _f(getattr(o.surfaces[b], "thickness", None)) if b < n - 2 else None
        lenses.append({"name": f"L{idx + 1}", "material": mat,
                       "frontSurface": a, "backSurface": b,
                       "centerThicknessMm": center,
                       "edgeThicknessMm": _f(edge), "edgeSemiDiameterMm": _f(h_edge),
                       "minimumLocalThicknessMm": _f(min_local), "minimumThicknessRadiusMm": _f(at_r),
                       "frontVertexZMm": _f(z_vertex[a]), "backVertexZMm": _f(z_vertex[b]),
                       "semiAperturesMm": [_f(h_a), _f(h_b)],
                       "airAfterMm": air_after})

    # Real finite-aperture clearance between every adjacent lens pair.
    air_gaps = []
    for idx in range(len(lenses) - 1):
        l1, l2 = lenses[idx], lenses[idx + 1]
        b, a2 = l1["backSurface"], l2["frontSurface"]
        vertex_gap = None
        if z_vertex[a2] is not None and z_vertex[b] is not None:
            vertex_gap = float(z_vertex[a2] - z_vertex[b])
        h1, h2 = semi[b], semi[a2]
        gap = {"between": f"{l1['name']}–{l2['name']}", "backSurface": b, "frontSurface": a2,
               "vertexGapMm": _f(vertex_gap), "minimumClearanceMm": None,
               "minimumClearanceRadiusMm": None, "overlapMm": None,
               "collision": False, "verified": False}
        if vertex_gap is None or h1 is None or h2 is None:
            msg = f"{l1['name']}–{l2['name']} 缺少顶点位置或有效口径，无法排除元件干涉。"
            blocking.append(msg)
        else:
            h_common = min(float(h1), float(h2))
            radii, sag1 = _sag_samples(o.surfaces[b], h_common, 257)
            _, sag2 = _sag_samples(o.surfaces[a2], h_common, 257)
            if radii is None or sag1 is None or sag2 is None:
                msg = f"{l1['name']}–{l2['name']} 的曲面矢高在共同口径内无定义，无法确认是空气间隙。"
                blocking.append(msg)
            else:
                clear = float(vertex_gap) + sag2 - sag1
                kmin = int(np.argmin(clear))
                cmin = float(clear[kmin])
                rad = float(radii[kmin])
                overlap = max(0.0, -cmin)
                gap.update({"minimumClearanceMm": _f(cmin), "minimumClearanceRadiusMm": _f(rad),
                            "overlapMm": _f(overlap), "collision": bool(cmin < -1e-7),
                            "verified": True})
                if cmin < -1e-7:
                    msg = (f"{l1['name']} 后表面与 {l2['name']} 前表面实体干涉：在半径 {rad:.2f} mm 处"
                           f"最大过盈 {overlap:.3f} mm（顶点间隙 {vertex_gap:.3f} mm，实际最小间隙 {cmin:.3f} mm）。")
                    blocking.append(msg)
                elif cmin <= 0:
                    gap["collision"] = True
                    blocking.append(f"{l1['name']} 与 {l2['name']} 在半径 {rad:.2f} mm 处贴合，无装配间隙。")
        # Keep the vertex value separately for auditability; never use it as the
        # minimum clearance when a curved-surface collision exists.
        l1["airGapAfterMinimumClearanceMm"] = _f(gap.get("minimumClearanceMm"))
        l1["airGapAfterAtRadiusMm"] = _f(gap.get("minimumClearanceRadiusMm"))
        air_gaps.append(gap)

    total = sum(float(o.surfaces[i].thickness or 0) for i in range(1, n - 1))
    bfl = _f(o.surfaces[-2].thickness) if n > 2 else None
    def min_finite(values):
        vals = [float(v) for v in values if v is not None and math.isfinite(float(v))]
        return _f(min(vals)) if vals else None
    return {
        "method": "真实光线口径 + 1.0 mm 径向余量；161 点局部厚度采样 + 相邻镜片共同口径 257 点矢高间隙采样（顶点间隙不能替代实体间隙）",
        "semiAperturesMm": semi, "lenses": lenses, "airGaps": air_gaps,
        "geometryStatus": "invalid" if blocking else "ok",
        "isPhysicallyRealizable": not blocking,
        "blockingIssues": blocking, "thicknessViolations": thickness_violations,
        "totalLengthMm": _f(total), "bflMm": bfl,
        "minimumEdgeThicknessMm": min_finite(x["edgeThicknessMm"] for x in lenses),
        "minimumLocalThicknessMm": min_finite(x["minimumLocalThicknessMm"] for x in lenses),
        "minimumCenterThicknessMm": min_finite(x["centerThicknessMm"] for x in lenses),
        "minimumAirGapMm": min_finite(g.get("minimumClearanceMm") for g in air_gaps),
        "minimumVertexAirGapMm": min_finite(g.get("vertexGapMm") for g in air_gaps),
        "airGapCollisions": [g for g in air_gaps if g.get("collision")],
    }


def _inspect(o, detailed: bool = False) -> dict:
    efl = _f(o.paraxial.f2())
    pfno = _f(o.paraxial.FNO())
    surfaces = []
    stop_index = None
    for i, s in enumerate(o.surfaces):
        if stop_index is None and _is_stop(s):
            stop_index = i
        r = _f(getattr(s.geometry, "radius", 0))
        k = _f(getattr(s.geometry, "k", 0), 8)
        t = _f(s.thickness)
        try:
            sd = _f(getattr(s, "semi_diameter", getattr(s, "semi_aperture", None)))
        except Exception:
            sd = None
        surfaces.append({
            "index": i, "isObject": i == 0, "isImage": i == len(o.surfaces) - 1,
            "comment": getattr(s, "comment", "") or "", "material": _material_name(s),
            "radius": r, "thickness": t, "conic": k, "semiDiameter": sd,
        })
    # The last non-image thickness is the back focal distance in current Optiland.
    bfl = _f(o.surfaces[-2].thickness) if len(o.surfaces) > 2 else None
    total = _f(o.total_track)
    fld = 0.0
    try:
        fld = max(abs(float(f.y)) for f in o.fields)
    except Exception:
        pass
    image_height = abs(efl or 0) * math.tan(math.radians(fld))
    result = {
        "status": "ok",
        "firstOrder": {"efl": efl, "realFNum": pfno, "paraxialFNum": pfno,
                       "imageHeight": image_height, "bflMm": bfl, "totalLengthMm": total},
        "surfaces": surfaces,
        "stopSurface": stop_index,
        "fieldsDeg": [float(f.y) for f in o.fields],
        "wavelengthsUm": [float(w.value) for w in o.wavelengths],
        "primaryWavelengthUm": float(o.primary_wavelength),
        "engine": "Optiland 0.7.0 / Python",
    }
    if detailed:
        result["geometry"] = _geometry_report(o)
        result["surfaces"][-2]["semiDiameter"] = None
        for i, v in enumerate(result["geometry"]["semiAperturesMm"]):
            if i < len(result["surfaces"]):
                result["surfaces"][i]["semiDiameter"] = v
    return result


def _load(path: str):
    global CURRENT, CURRENT_PATH
    if not path or not Path(path).exists():
        raise FileNotFoundError(f"找不到模型文件: {path}")
    CURRENT = load_optiland_file(path)
    CURRENT_PATH = str(Path(path).resolve())
    return CURRENT


def _derive_merit_time_budget(cycles: int) -> int:
    # DLS is a bounded, deterministic numerical step, not an open-ended search.
    return max(40, min(360, int(cycles) * 60))


def _safe_metric(o, maxfreq: float, samples: int, do_mtf: bool = True) -> dict:
    """Return geometry spot metrics and primary-wavelength FFT MTF.

    Each field/wavelength is isolated so a single non-focusing field cannot
    destroy the report for the remaining fields.
    """
    fields = [float(f.y) for f in o.fields]
    max_field = max((abs(x) for x in fields), default=1.0) or 1.0
    waves = [float(w.value) for w in o.wavelengths]
    primary = float(o.primary_wavelength)
    rows = []
    warnings_out = []
    for fi, f in enumerate(fields):
        normalized_field = (0.0, f / max_field)
        for wi, wl in enumerate(waves):
            progress(f"仿真阶段 1/2：点列追迹 视场 {f:g}° / 波长 {wl:g} µm（{fi + 1}/{len(fields)}，{wi + 1}/{len(waves)}）")
            try:
                sd = SpotDiagram(o, fields=[normalized_field], wavelengths=[wl], num_rings=4,
                                 reference="centroid")
                rms_mm = _f(sd.rms_spot_radius()[0][0])
                rows.append({
                    "field": f, "fieldIndex": fi, "wavelength": wl,
                    "rmsspot": None if rms_mm is None else rms_mm * 1000.0,
                    "unit": "um", "ok": rms_mm is not None,
                })
            except Exception as exc:
                rows.append({"field": f, "fieldIndex": fi, "wavelength": wl,
                             "rmsspot": None, "unit": "um", "ok": False,
                             "error": str(exc)[:160]})
                warnings_out.append(f"点列 {f:g}°/{wl:g}µm: {str(exc)[:80]}")
    series = []
    mtf_error = ""
    if do_mtf:
        for fi, f in enumerate(fields):
            normalized_field = (0.0, f / max_field)
            progress(f"仿真阶段 2/2：FFT MTF 视场 {f:g}°（{fi + 1}/{len(fields)}）")
            try:
                mtf = FFTMTF(o, fields=[normalized_field], wavelength=primary, num_rays=64,
                             grid_size=128, max_freq=max(1.0, float(maxfreq)))
                fx = np.asarray(mtf.freq_tang[0], dtype=float).ravel()
                fs = np.asarray(mtf.freq_sag[0], dtype=float).ravel()
                val = np.asarray(mtf.mtf[0], dtype=float)
                tx = np.asarray(val[0], dtype=float).ravel()
                sx = np.asarray(val[1], dtype=float).ravel()
                def clean_curve(values):
                    # JSON has no NaN/Infinity. Keep positions aligned but mark
                    # non-finite samples as null instead of turning them into 0.
                    vals = [_f(v) for v in values]
                    return vals
                x_clean, tx_clean, sx_clean = clean_curve(fx), clean_curve(tx), clean_curve(sx)
                if not any(v is not None for v in tx_clean + sx_clean):
                    raise ValueError("MTF returned no finite samples")
                series.append({
                    "description": f"{f:g} deg / primary {primary:g} um",
                    "x": x_clean, "y": [tx_clean, sx_clean],
                    "seriesLabels": [f"视场 {f:g}° 子午 T", f"视场 {f:g}° 弧矢 S"],
                })
                if fs.shape != fx.shape:
                    series[-1]["sagFreq"] = clean_curve(fs)
            except Exception as exc:
                mtf_error = f"{f:g}°: {str(exc)[:120]}"
                warnings_out.append(f"MTF {f:g}°: {str(exc)[:80]}")
    rms_values = [r["rmsspot"] for r in rows if isinstance(r.get("rmsspot"), (int, float))]
    finite = sum(1 for r in rows if r.get("ok"))
    return {
        "firstOrder": {"efl": _f(o.paraxial.f2()), "realFNum": _f(o.paraxial.FNO()),
                       "paraxialFNum": _f(o.paraxial.FNO()),
                       "imageHeight": _f(abs(_f(o.paraxial.f2()) or 0) * math.tan(math.radians(max_field))),
                       "bflMm": _f(o.surfaces[-2].thickness) if len(o.surfaces) > 2 else None,
                       "totalLengthMm": _f(o.total_track)},
        "spot": {"rows": rows, "unit": "um", "sample": "hexapolar, 4 rings, centroid",
                 "successful": finite, "total": len(rows)},
        "mtf": {"series": series, "primaryWavelengthUm": primary,
                "message": ("主波长 FFT MTF；每个视场独立成功率判定。" +
                            ("； ".join(dict.fromkeys(warnings_out)) if warnings_out else "")),
                "error": mtf_error},
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
    }


def _score(metrics: dict, target_efl: float) -> float:
    """Lower is better.  Used only to accept/reject a candidate optimization."""
    spot = [r["rmsspot"] for r in metrics.get("spot", {}).get("rows", [])
            if isinstance(r.get("rmsspot"), (int, float))]
    mtf_vals = []
    for ds in metrics.get("mtf", {}).get("series", []):
        for y in ds.get("y", []):
            arr = np.asarray(y, dtype=float)
            if arr.size:
                mtf_vals.append(float(np.mean(arr[:max(1, len(arr) // 2)])))
    efl = metrics.get("firstOrder", {}).get("efl") or 0
    efl_pen = abs(float(efl) / target_efl - 1) if target_efl else 0
    # Geometric RMS is expressed in micrometres.  Missing rays are penalised.
    spot_term = float(np.mean(spot)) if spot else 1e6
    mtf_term = (1 - float(np.mean(mtf_vals))) * 100 if mtf_vals else 50
    return spot_term + 100 * efl_pen + 20 * mtf_term


def _tol_metric(o, maxfreq: float) -> dict:
    """Fast, consistently-defined per-trial metrics for tolerance work.

    Spot diagrams use 3 rings per field (the detailed evaluation uses 4) and
    FFT MTF uses a 32-ray / 64-grid quick grid.  Nominal is measured by this
    same function, so all sensitivity deltas are apples-to-apples.  Any failed
    field/wavelength invalidates the trial; it is never replaced by zero.
    """
    out = {"ok": False}
    try:
        efl = float(o.paraxial.f2())
        fno = float(o.paraxial.FNO())
        fields = [float(f.y) for f in o.fields]
        max_field = max((abs(v) for v in fields), default=1.0) or 1.0
        waves = [float(w.value) for w in o.wavelengths]
        primary = float(o.primary_wavelength)
        spot_values = []
        for f in fields:
            for wl in waves:
                sd = SpotDiagram(o, fields=[(0.0, f / max_field)], wavelengths=[wl], num_rings=3,
                                 reference="centroid")
                rms_mm = _f(sd.rms_spot_radius()[0][0])
                if rms_mm is None or rms_mm < 0:
                    raise ValueError(f"non-finite spot radius at field {f:g} / wave {wl:g}")
                spot_values.append(rms_mm * 1000.0)
        if len(spot_values) != len(fields) * len(waves):
            raise ValueError("incomplete spot grid")
        mtf_values = []
        for f in fields:
            mtf = FFTMTF(o, fields=[(0.0, f / max_field)], wavelength=primary, num_rays=32,
                         grid_size=64, max_freq=max(1.0, float(maxfreq)))
            fx = np.asarray(mtf.freq_tang[0], dtype=float).ravel()
            val = np.asarray(mtf.mtf[0], dtype=float)
            tx = np.asarray(val[0], dtype=float).ravel()
            sx = np.asarray(val[1], dtype=float).ravel()
            for curve in (tx, sx):
                at = float(np.interp(float(maxfreq), fx, curve))
                if not math.isfinite(at):
                    raise ValueError(f"non-finite MTF at field {f:g}")
                mtf_values.append(at)
        if len(mtf_values) != 2 * len(fields):
            raise ValueError("incomplete MTF set")
        if not (math.isfinite(efl) and efl > 0 and math.isfinite(fno) and fno > 0):
            raise ValueError("invalid first-order result")
        out.update({
            "ok": True, "eflMm": efl, "realFNum": fno,
            "meanRmsUm": float(np.mean(spot_values)),
            "minRmsUm": float(np.min(spot_values)),
            "maxRmsUm": float(np.max(spot_values)),
            "minMtfNyquist": float(np.min(mtf_values)),
            "maxMtfNyquist": float(np.max(mtf_values)),
            "spotCount": len(spot_values), "mtfCurveCount": len(mtf_values),
        })
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:180]}
    return out


def _tol_metric_public(m: dict) -> dict:
    keys = ("ok", "eflMm", "realFNum", "meanRmsUm", "minRmsUm", "maxRmsUm",
            "minMtfNyquist", "maxMtfNyquist")
    return {k: (_f(m[k], 7) if isinstance(m.get(k), (int, float, np.floating)) else m.get(k))
            for k in keys if k in m} | ({"error": m["error"]} if m.get("error") else {})


def _wilson_interval(successes: int, n: int, z: float = 1.959963984540054):
    if n <= 0:
        return [None, None]
    p = successes / n
    den = 1.0 + z * z / n
    center = (p + z * z / (2 * n)) / den
    half = z * math.sqrt((p * (1 - p) + z * z / (4 * n)) / n) / den
    return [round(max(0.0, center - half) * 100, 2), round(min(1.0, center + half) * 100, 2)]


def _truncated_normal(rng, sigma: float, limit: float, sigma_level: float) -> float:
    """Symmetric normal truncated at ±sigma_level·sigma (no mass piled on bounds)."""
    for _ in range(40):
        value = float(rng.normal(0.0, sigma))
        if abs(value) <= limit:
            return value
    return float(np.clip(rng.normal(0.0, sigma), -limit, limit))


def op_feasibility(req):
    """Real manufacture-oriented tolerance sensitivity and Monte Carlo yield.

    Only existing surfaces are perturbed.  No lens, material, coating or
    conic is changed, and the loaded model is reset before returning.
    """
    global CURRENT
    if CURRENT is None:
        raise RuntimeError("当前没有已加载模型；请先 build 或 load。")
    o = CURRENT
    def num(name, default, low, high):
        value = req.get(name)
        try:
            value = float(default if value in (None, "") else value)
        except Exception:
            value = float(default)
        if not math.isfinite(value):
            value = float(default)
        return max(low, min(high, value))

    cfg = {
        "radiusMm": num("radiusMm", 0.05, 0.0, 10.0),
        "centerThicknessMm": num("centerThicknessMm", 0.05, 0.0, 5.0),
        "airGapMm": num("airGapMm", 0.05, 0.0, 5.0),
        "indexNd": num("indexNd", 0.0005, 0.0, 0.05),
        "decenterMm": num("decenterMm", 0.05, 0.0, 5.0),
        "tiltDeg": num("tiltDeg", 0.05, 0.0, 2.0),
        "sigmaLevel": num("sigmaLevel", 3.0, 1.0, 6.0),
        "trials": int(num("trials", 100, 5, 500)),
        "seed": int(num("seed", 20261223, 0, 2147483647)),
        "nyquistCyclesMm": num("nyquistCyclesMm", 29.411764705882355, 0.01, 10000.0),
        "rmsLimitUm": num("rmsLimitUm", 17.0, 0.001, 100000.0),
        "mtfNyquistMin": num("mtfNyquistMin", 0.3, 0.0, 1.0),
        "eflShiftPct": num("eflShiftPct", 1.0, 0.0, 100.0),
        # The public bridge spelling is rmsDegradationPct; accept it as an alias.
        "rmsDegradePct": num("rmsDegradePct", num("rmsDegradationPct", 20.0, 0.0, 10000.0), 0.0, 10000.0),
        "mtfDropMax": num("mtfDropMax", 0.05, 0.0, 1.0),
    }
    efl_target = num("eflTargetMm", 50.0, 0.001, 100000.0)
    maxfreq = max(1.0, cfg["nyquistCyclesMm"])

    progress("公差分析 0/4：测量同一快评口径下的名义指标…")
    nominal = _tol_metric(o, maxfreq)
    if not nominal.get("ok"):
        raise RuntimeError("名义模型的公差快评失败，无法开始分析：" + str(nominal.get("error", "未知原因")))

    # Build tolerance objects on the real loaded optic.  These are the same
    # Optiland tolerance types used by its own sensitivity/Monte-Carlo classes.
    t = Tolerancing(o)
    tol_items = []  # (public metadata, tolerance object)
    def add(tid, category, label, typ, limit, unit, **kw):
        if limit <= 0:
            return
        tol = t.add_tolerance(typ, limit=float(limit), **kw)
        tol_items.append((
            {"id": tid, "category": category, "label": label, "limit": float(limit), "unit": unit},
            tol,
        ))

    n_s = len(o.surfaces)
    def mat_name(i):
        return (_material_name(o.surfaces[i]) or "AIR").upper()
    def is_glass(i):
        return 0 < i < n_s - 1 and mat_name(i) not in {"AIR", "VACUUM"}
    lens_pairs = _lens_runs(o)
    if not lens_pairs:
        raise RuntimeError("没有识别到折射镜片，无法建立元件偏心和倾斜公差。")

    for s in range(1, n_s - 1):
        try:
            r = float(o.surfaces[s].geometry.radius)
        except Exception:
            r = math.inf
        if math.isfinite(r) and abs(r) > 1e-9:
            add(f"R{s}", "radius", f"表面 {s} 曲率半径", "radius", cfg["radiusMm"], "mm",
                surface_number=s)
    for a, b in lens_pairs:
        lname = f"L{lens_pairs.index((a, b)) + 1}"
        add(f"CT{a}", "centerThickness", f"{lname}（面 {a}）中心厚度", "thickness",
            cfg["centerThicknessMm"], "mm", surface_number=a)
    for idx, (a, b) in enumerate(lens_pairs):
        gap_name = f"{lname} 后截距" if idx == len(lens_pairs) - 1 else f"L{idx + 1} 后空气间隔"
        label = (f"L{len(lens_pairs)} 后截距（面 {b}）" if idx == len(lens_pairs) - 1
                 else f"L{idx + 1}–L{idx + 2} 空气间隔（面 {b}）")
        add(f"GAP{b}", "airGap", label, "thickness", cfg["airGapMm"], "mm", surface_number=b)
    for a, b in lens_pairs:
        lname = f"L{lens_pairs.index((a, b)) + 1}"
        add(f"ND{a}", "index", f"{lname} 材料折射率偏差 Δn_d（面 {a}）", "index",
            cfg["indexNd"], "Δn_d", surface_number=a)
    for idx, (a, b) in enumerate(lens_pairs):
        for axis in ("x", "y"):
            add(f"DEC{idx + 1}{axis.upper()}", "decenter", f"L{idx + 1} 偏心 {axis.upper()} 方向",
                "element_decenter", cfg["decenterMm"], "mm", first=a, last=b, axis=axis)
        for axis in ("x", "y"):
            add(f"TILT{idx + 1}{axis.upper()}", "tilt", f"L{idx + 1} 倾斜 {axis.upper()} 轴",
                "element_tilt", cfg["tiltDeg"], "deg", first=a, last=b, axis=axis)
    if not tol_items:
        raise RuntimeError("所有公差输入均为 0，没有可分析的扰动。")

    try:
        # ------------------------------------------------------------------
        # One-at-a-time sensitivity at the two tolerance limits.
        # ------------------------------------------------------------------
        total_sens = len(tol_items) * 2
        k = 0
        sensitivity = []
        for meta, tol in tol_items:
            measured = {}
            for sign, key, limit in ((-1, "minus", abs(float(tol.minus))), (1, "plus", abs(float(tol.plus)))):
                k += 1
                progress(f"灵敏度 {k}/{total_sens}：{meta['label']} {'−' if sign < 0 else '+'}{limit:g} {meta['unit']}", k, total_sens)
                t.reset()
                try:
                    tol.apply_value(sign * limit)
                    measured[key] = _tol_metric(o, maxfreq)
                except Exception as exc:
                    measured[key] = {"ok": False, "error": str(exc)[:180]}
                finally:
                    t.reset()
            mm, mp = measured["minus"], measured["plus"]
            def pct_delta(m, key="eflMm"):
                return ((m.get(key) - nominal[key]) / nominal[key] * 100.0) if m.get("ok") else None
            efl_pct = {"minus": pct_delta(mm), "plus": pct_delta(mp)}
            rms_delta = {"minus": ((mm["meanRmsUm"] - nominal["meanRmsUm"]) if mm.get("ok") else None),
                         "plus": ((mp["meanRmsUm"] - nominal["meanRmsUm"]) if mp.get("ok") else None)}
            mtf_delta = {"minus": ((mm["minMtfNyquist"] - nominal["minMtfNyquist"]) if mm.get("ok") else None),
                         "plus": ((mp["minMtfNyquist"] - nominal["minMtfNyquist"]) if mp.get("ok") else None)}
            ok = bool(mm.get("ok") and mp.get("ok"))
            if ok:
                efl_abs_max = max(abs(efl_pct["minus"]), abs(efl_pct["plus"]))
                rms_abs_max = max(abs(rms_delta["minus"]), abs(rms_delta["plus"]))
                rms_degrade_max = max(0.0, rms_delta["minus"], rms_delta["plus"])
                mtf_drop_max = max(0.0, -mtf_delta["minus"], -mtf_delta["plus"])
            else:
                efl_abs_max = rms_abs_max = rms_degrade_max = mtf_drop_max = None
            row = dict(meta)
            row.update({
                "minus": _tol_metric_public(mm), "plus": _tol_metric_public(mp), "ok": ok,
                "eflPctDelta": efl_pct, "rmsDeltaUm": rms_delta, "mtfDelta": mtf_delta,
                "maxAbsEflPct": None if efl_abs_max is None else round(efl_abs_max, 6),
                "maxAbsRmsDeltaUm": None if rms_abs_max is None else round(rms_abs_max, 6),
                "rmsDegradeMaxUm": None if rms_degrade_max is None else round(rms_degrade_max, 6),
                "mtfDropMax": None if mtf_drop_max is None else round(mtf_drop_max, 6),
                "score": None if rms_abs_max is None else round(
                    max(efl_abs_max / cfg["eflShiftPct"],
                        abs(rms_delta["minus"]) / (nominal["meanRmsUm"] * cfg["rmsDegradePct"] / 100.0),
                        abs(rms_delta["plus"]) / (nominal["meanRmsUm"] * cfg["rmsDegradePct"] / 100.0),
                        mtf_drop_max / cfg["mtfDropMax"] if cfg["mtfDropMax"] > 0 else 0.0), 4),
            })
            sensitivity.append(row)

        good_rows = [r for r in sensitivity if r["ok"]]
        failed_sens = [r for r in sensitivity if not r["ok"]]
        sens_complete = len(failed_sens) == 0
        if good_rows:
            worst_efl_low = sum(min(r["eflPctDelta"]["minus"], r["eflPctDelta"]["plus"]) for r in good_rows)
            worst_efl_high = sum(max(r["eflPctDelta"]["minus"], r["eflPctDelta"]["plus"]) for r in good_rows)
            sum_rms = sum(r["maxAbsRmsDeltaUm"] for r in good_rows)
            rss_rms = math.sqrt(sum(r["maxAbsRmsDeltaUm"] ** 2 for r in good_rows))
            sum_mtf_drop = sum(r["mtfDropMax"] for r in good_rows)
            rss_mtf_drop = math.sqrt(sum(r["mtfDropMax"] ** 2 for r in good_rows))
            linear = {
                "complete": sens_complete, "failedCount": len(failed_sens),
                "rmsDegradeWorstUm": round(sum_rms, 6),
                "rmsPredictedWorstUm": round(nominal["meanRmsUm"] + sum_rms, 6),
                "rmsDegradeRssUm": round(rss_rms, 6),
                "rmsPredictedRssUm": round(nominal["meanRmsUm"] + rss_rms, 6),
                "mtfDropWorst": round(sum_mtf_drop, 6),
                "mtfPredictedWorst": round(max(0.0, nominal["minMtfNyquist"] - sum_mtf_drop), 6),
                "mtfDropRss": round(rss_mtf_drop, 6),
                "mtfPredictedRss": round(max(0.0, nominal["minMtfNyquist"] - rss_mtf_drop), 6),
                "eflShiftPctWorstLow": round(worst_efl_low, 6),
                "eflShiftPctWorstHigh": round(worst_efl_high, 6),
                "eflWorstLowMm": round(nominal["eflMm"] * (1.0 + worst_efl_low / 100.0), 6),
                "eflWorstHighMm": round(nominal["eflMm"] * (1.0 + worst_efl_high / 100.0), 6),
            }
        else:
            linear = {"complete": False, "failedCount": len(failed_sens)}

        # ------------------------------------------------------------------
        # Monte Carlo: independent truncated-normal draws around zero.  A
        # tolerance value is treated as ±sigmaLevel·σ (default ±3σ).  All
        # values are applied simultaneously per trial; no refocus compensator
        # is assumed.  Seed is explicit and recorded, so runs are repeatable.
        # ------------------------------------------------------------------
        rng = np.random.default_rng(cfg["seed"])
        trials = cfg["trials"]
        sigma_level = cfg["sigmaLevel"]
        samples = []
        robust_pass = spec_pass = trace_fail = 0
        progress(f"蒙特卡洛开始：{trials} 次，随机种子 {cfg['seed']}，公差限按 ±{sigma_level:g}σ 截断正态；未假设调焦补偿", 0, trials)
        for it in range(trials):
            t.reset()
            applied = []
            # reuse explicit draws stored for auditability in each sample later
            try:
                for meta, tol in tol_items:
                    limit = float(meta["limit"])
                    delta = _truncated_normal(rng, limit / sigma_level, limit, sigma_level)
                    tol.apply_value(delta)
                    applied.append(delta)
                m = _tol_metric(o, maxfreq)
            except Exception as exc:
                m = {"ok": False, "error": str(exc)[:180]}
            finally:
                t.reset()
            if m.get("ok"):
                efl_shift_pct = (m["eflMm"] / nominal["eflMm"] - 1.0) * 100.0
                target_shift_pct = abs(m["eflMm"] / efl_target - 1.0) * 100.0
                rms_degrade_pct = (m["meanRmsUm"] / nominal["meanRmsUm"] - 1.0) * 100.0
                mtf_drop = nominal["minMtfNyquist"] - m["minMtfNyquist"]
                robust_ok = bool(abs(efl_shift_pct) <= cfg["eflShiftPct"] + 1e-9
                                 and rms_degrade_pct <= cfg["rmsDegradePct"] + 1e-9
                                 and mtf_drop <= cfg["mtfDropMax"] + 1e-9)
                spec_ok = bool(target_shift_pct <= cfg["eflShiftPct"] + 1e-9
                               and m["meanRmsUm"] <= cfg["rmsLimitUm"] + 1e-9
                               and m["minMtfNyquist"] >= cfg["mtfNyquistMin"] - 1e-9)
                robust_pass += int(robust_ok)
                spec_pass += int(spec_ok)
            else:
                robust_ok = spec_ok = False
                efl_shift_pct = rms_degrade_pct = mtf_drop = None
                trace_fail += 1
            samples.append({
                "index": it + 1, "ok": bool(m.get("ok")),
                "eflMm": None if not m.get("ok") else round(m["eflMm"], 6),
                "meanRmsUm": None if not m.get("ok") else round(m["meanRmsUm"], 4),
                "minMtfNyquist": None if not m.get("ok") else round(m["minMtfNyquist"], 6),
                "eflShiftPct": None if efl_shift_pct is None else round(efl_shift_pct, 5),
                "rmsDegradePct": None if rms_degrade_pct is None else round(rms_degrade_pct, 3),
                "mtfDrop": None if mtf_drop is None else round(mtf_drop, 6),
                "robustPass": robust_ok, "specPass": spec_ok,
                "error": m.get("error") if not m.get("ok") else None,
            })
            if m.get("ok"):
                progress(f"蒙特卡洛 {it + 1}/{trials}：RMS {m['meanRmsUm']:.2f} µm，最差 MTF@Nyq {m['minMtfNyquist']:.4f}，EFL 偏差 {efl_shift_pct:+.3f}%", it + 1, trials)
            else:
                progress(f"蒙特卡洛 {it + 1}/{trials}：光线追迹失败（{str(m.get('error'))[:60]}）", it + 1, trials)

        ok_samples = [s for s in samples if s["ok"]]
        arr_rms = np.asarray([s["meanRmsUm"] for s in ok_samples], dtype=float)
        arr_mtf = np.asarray([s["minMtfNyquist"] for s in ok_samples], dtype=float)
        arr_efl = np.asarray([s["eflMm"] for s in ok_samples], dtype=float)
        def pct(arr, q):
            return None if arr.size == 0 else round(float(np.percentile(arr, q)), 6)
        mc_summary = {
            "trials": trials, "completed": len(ok_samples), "traceFailures": trace_fail,
            "seed": cfg["seed"], "sigmaLevel": sigma_level,
            "robustPassCount": robust_pass, "robustYieldPct": round(robust_pass / trials * 100.0, 2),
            "robustYieldCi95Pct": _wilson_interval(robust_pass, trials),
            "specPassCount": spec_pass, "specYieldPct": round(spec_pass / trials * 100.0, 2),
            "specYieldCi95Pct": _wilson_interval(spec_pass, trials),
            "rmsUm": {"min": round(float(arr_rms.min()), 4), "mean": round(float(arr_rms.mean()), 4),
                      "p50": pct(arr_rms, 50), "p95": pct(arr_rms, 95), "p99": pct(arr_rms, 99),
                      "max": round(float(arr_rms.max()), 4)},
            "minMtfNyquist": {"min": round(float(arr_mtf.min()), 6), "mean": round(float(arr_mtf.mean()), 6),
                              "p05": pct(arr_mtf, 5), "p50": pct(arr_mtf, 50)},
            "eflMm": {"min": round(float(arr_efl.min()), 6), "max": round(float(arr_efl.max()), 6),
                      "maxAbsShiftPct": round(float(np.max(np.abs((arr_efl / nominal["eflMm"] - 1.0) * 100.0))), 5)},
        }
    finally:
        t.reset()

    # REAL geometry validity is a hard gate.  A tolerance study with good
    # statistics is meaningless if curved lens bodies intersect.  Always
    # evaluate solid clearance from actual sag surfaces, not vertex spacing.
    geom = _geometry_report(o)
    lenses = geom.get("lenses") or []
    air_gaps = geom.get("airGaps") or []
    blocking = geom.get("blockingIssues") or []
    thickness_violations = geom.get("thicknessViolations") or []
    aspect = []
    for l in lenses:
        d = 2.0 * float(l.get("edgeSemiDiameterMm") or 0)
        tcenter = float(l.get("centerThicknessMm") or 0)
        aspect.append({"lens": l.get("name"), "clearDiameterMm": round(d, 4),
                       "centerThicknessMm": round(tcenter, 4),
                       "diameterToCenterRatio": None if tcenter <= 0 else round(d / tcenter, 3)})
    slope_angles = []
    semis = geom.get("semiAperturesMm") or []
    for s in range(1, n_s - 1):
        try:
            r = float(o.surfaces[s].geometry.radius)
            k = float(getattr(o.surfaces[s].geometry, "k", 0) or 0)
            h = float(semis[s] or 0)
            if math.isfinite(r) and abs(r) > 1e-12 and h > 0:
                c = 1.0 / r
                rad = (1.0 + k) * (c * h) ** 2
                if rad < 1.0:
                    ang = abs(math.degrees(math.atan2(abs(c * h), math.sqrt(1.0 - rad))))
                    slope_angles.append({"surface": s, "rimSlopeDeg": round(ang, 3)})
        except Exception:
            pass
    air_ratios = []
    for idx in range(len(lenses) - 1):
        pair = air_gaps[idx] if idx < len(air_gaps) else {}
        gap = pair.get("minimumClearanceMm")
        if gap is None:
            continue
        d1 = float(lenses[idx].get("edgeSemiDiameterMm") or 0) * 2
        d2 = float(lenses[idx + 1].get("edgeSemiDiameterMm") or 0) * 2
        dmin = min(d1, d2)
        air_ratios.append({"between": f"{lenses[idx].get('name')}–{lenses[idx + 1].get('name')}",
                           "gapMm": round(float(gap), 4),
                           "vertexGapMm": pair.get("vertexGapMm"),
                           "atRadiusMm": pair.get("minimumClearanceRadiusMm"),
                           "collision": bool(pair.get("collision")),
                           "ratioToSmallerDiameter": None if dmin <= 0 else round(float(gap) / dmin, 5)})
    concerns = []
    for issue in blocking:
        concerns.append("【严重实体干涉】" + issue)
    if aspect:
        ma = max((a["diameterToCenterRatio"] or 0) for a in aspect)
        if ma >= 5.0:
            concerns.append(f"最大有效口径/中心厚度比约 {ma:.2f}，属于较薄的大口径元件，注塑/车削与装夹变形风险需工艺复核。")
    if slope_angles:
        ms = max(a["rimSlopeDeg"] for a in slope_angles)
        if ms >= 60.0:
            concerns.append(f"最大边缘斜率约 {ms:.1f}°，球面陡度较高，抛光/车削和镀膜均匀性风险需工艺复核。")
    for ar in air_ratios:
        if ar["ratioToSmallerDiameter"] is not None and 0 <= ar["ratioToSmallerDiameter"] < 0.02:
            concerns.append(f"{ar['between']} 实际最小空气间隔 {ar['gapMm']:.3f} mm，仅约为相邻口径的 {ar['ratioToSmallerDiameter'] * 100:.2f}%，装配间隙很紧、隔圈/压圈设计难度较高。")
    if len(lenses) > 1:
        concerns.append("当前为多片分离式装调，元件偏心/倾斜灵敏度和最终胶合/镜筒定位方式需结构工程师确认。")
    elif len(lenses) == 1:
        concerns.append("当前为单片（或单一胶合组）折射元件，无镜间空气间隔；需由结构设计确定镜片定心、压圈/镜筒固定与后焦装配公差。")
    if not concerns:
        concerns.append("从已有几何指标未发现明显工艺红线；仍须结构工程师复核装夹、定心、镀膜与成本。")
    manufact = {
        "aspect": aspect,
        "surfaceRimSlopes": slope_angles,
        "maxRimSlopeDeg": round(max((a["rimSlopeDeg"] for a in slope_angles), default=0.0), 3),
        "airGapRatios": air_ratios,
        "concerns": concerns,
        "note": "仅为基于当前理想模型的早期工艺风险提示，不是供应商可制造性承诺。",
    }
    physical_validity = {
        "status": "invalid" if blocking else "ok",
        "isPhysicallyRealizable": not blocking,
        "blockingIssues": blocking,
        "thicknessViolations": thickness_violations,
        "minimumAirGapMm": geom.get("minimumAirGapMm"),
        "minimumVertexAirGapMm": geom.get("minimumVertexAirGapMm"),
        "description": "按实际曲面矢高与通光口径检查：镜片局部厚度必须大于 0，相邻元件在共同口径内不得相交；不通过时公差良率不能作为可行性结论。",
    }

    # Strip non-JSON tolerance objects from metadata already captured.
    public_tols = [meta for meta, _tol in tol_items]
    visible_design_tol = any(_is_visible_glass(mat_name(i)) for i in range(1, n_s - 1))
    index_note = ("材料公差为 Optiland IndexTolerance 的等效 d 线折射率偏差 Δn_d；可见光版未单独建模各玻璃的完整色散曲线公差或供应商实测分布。" if visible_design_tol else "材料公差为 Optiland IndexTolerance 的等效 d 线折射率偏差 Δn_d；不是 LWIR 波段直接测量的折射率公差。")
    environment_note = ("本版未加入调焦/后焦补偿；后截距按固定值±airGapMm 扰动，也未执行热离焦/无热化、杂散光/鬼像、镀膜或样机验证。" if visible_design_tol else "本版未加入调焦/后焦补偿；后截距按固定值±airGapMm 扰动，也未执行热离焦/无热化、冷反射/杂散光或样机验证。")
    result = {
        "engine": "Optiland 0.7.0", "kind": "manufacturability-and-tolerance",
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        "config": cfg, "eflTargetMm": efl_target,
        "metricDefinition": {
            "spot": "每视场×波长 SpotDiagram：3 rings，质心参考，RMS 半径；9 组均有效才计为有效试验",
            "mtf": "主波长 FFT MTF：3 个视场，32 rays / 64 grid；插值到 Nyquist 后取 T/S 共 6 条曲线的最小值",
            "warning": "公差快评口径与主仿真（4 rings / 64 rays / 128 grid）采样不同，名义值会有小幅差异；灵敏度与良率内部使用同一口径。",
        },
        "nominal": _tol_metric_public(nominal),
        "tolerances": public_tols, "toleranceCount": len(public_tols),
        "sensitivity": sensitivity, "linear": linear,
        "monteCarlo": {"summary": mc_summary, "samples": samples},
        "geometry": geom, "manufacturability": manufact,
        "physicalValidity": physical_validity,
        "geometryStatus": physical_validity["status"],
        "limitations": [
            "公差限是预筛假设，不是供应商承诺；默认风险按公差限=±3σ 的对称截断正态抽样。",
            "几何实体检查只覆盖当前一组镜片：不模拟镜筒、压圈、胶层、倒角与装配工具；外径和矢高按未倒角理想曲面计算。",
            "灵敏度与蒙特卡洛仅移动已存在的半径、中心厚度、空气间隔、后截距、等效 Δn_d、元件偏心和倾斜；未包含表面不规则度、局部光圈、粗糙度、材料批次梯度、镀膜均匀性等。",
            index_note,
            environment_note,
        ],
    }
    progress("公差分析完成：已合并灵敏度 / RSS / 最坏情况 / 蒙特卡洛良率；模型已恢复到名义状态。")
    return result


def op_connect(_req):
    return {"mode": "Optiland 0.7 (local numerical engine, not Zemax ZOS-API)",
            "connected": True, "license": "open-source Optiland; no Zemax API required"}


def op_build(req):
    global CURRENT, CURRENT_PATH, META
    name = req.get("title", "Optical design")
    progress(f"建模 1/6：读取已批准结构「{name}」，校验面数据与目标规格…", 1, 6)
    s = optic.Optic(name=name)
    s.surfaces.add(index=0, radius=np.inf, thickness=np.inf, material="air")
    raw_surfaces = req.get("surfaces") or []
    if len(raw_surfaces) < 3:
        raise ValueError("surfaces 至少需含 OBJ、透射面和 IMAG")
    wl_pre = req.get("waves") or [{"um": 10, "weight": 1}]
    glass_pre = [str(row.get("material") or "") for row in raw_surfaces[1:-1]]
    _validate_material_spectrum(glass_pre, [float(w["um"]) for w in wl_pre])
    img_index = len(raw_surfaces) - 1
    for i, row in enumerate(raw_surfaces[1:], start=1):
        is_image = i == img_index
        row_material = "AIR" if is_image else str(row.get("material") or "AIR")
        mat = "air" if is_image else _material(row.get("material"))
        raw_radius = row.get("radius")
        radius = np.inf if raw_radius in (0, None) else float(raw_radius)
        thick = 0.0 if is_image else float(row.get("thickness") or 0)
        kwargs = {"index": i, "radius": radius, "thickness": thick, "material": mat,
                  "is_stop": bool(i == int(req.get("stop", 1))), "comment": row.get("comment", "")}
        if not is_image:
            kwargs["conic"] = float(row.get("conic") or 0)
        radius_label = "∞（平面）" if not math.isfinite(radius) else f"{radius:.4f} mm"
        thick_label = "像面" if is_image else f"{thick:.4f} mm"
        progress(
            f"建模 2/6：写入面 {i}/{img_index}「{row.get('comment') or ('像面' if is_image else '透射面')}」"
            f" — R={radius_label}，厚度={thick_label}，材料={row_material}，k={kwargs.get('conic', 0):.4f}",
            2, 6,
        )
        s.surfaces.add(**kwargs)
    spec = req.get("spec") or {}
    s.set_aperture(str(spec.get("apertureType", "EPD")), float(spec.get("apertureValue", 50)))
    s.fields.set_type("angle")
    raw_fields = req.get("fields") or [{"x": 0, "y": 0}]
    for f in raw_fields:
        if abs(float(f.get("x", 0))) > 1e-12:
            s.fields.add(x=float(f.get("x", 0)), y=float(f.get("y", 0)))
        else:
            s.fields.add(y=float(f.get("y", 0)))
    wl = wl_pre
    primary_um = float(wl[len(wl) // 2].get("um")) if wl else 10
    for w in wl:
        s.wavelengths.add(value=float(w["um"]), is_primary=(float(w["um"]) == primary_um))
    field_text = "、".join(f"{float(f.get('y', 0)):g}°" for f in raw_fields)
    wave_text = "、".join(f"{float(w['um']):g} µm" for w in wl)
    progress(
        f"建模 3/6：设置入瞳 {spec.get('apertureType', 'EPD')}={float(spec.get('apertureValue', 50)):g} mm，"
        f"视场 {field_text}，波长 {wave_text}（主波长 {primary_um:g} µm）",
        3, 6,
    )
    target = req.get("targets") or {}
    META = {"targets": target, "buildRequest": {k: v for k, v in req.items() if k not in ("id", "cmd")}}
    insp = _inspect(s, detailed=True)
    fo = insp.get("firstOrder") or {}
    geom = insp.get("geometry") or {}
    progress(
        f"建模 4/6：引擎回读 {len(insp.get('surfaces') or [])} 行表面 — EFL={fo.get('efl', '—'):.4f} mm，"
        f"F/#={fo.get('realFNum', '—'):.4f}，BFL={fo.get('bflMm', '—'):.3f} mm，"
        f"总长={fo.get('totalLengthMm', '—'):.3f} mm；最薄边缘={geom.get('minimumEdgeThicknessMm', '—'):.3f} mm",
        4, 6,
    )
    CURRENT = s
    out = Path(req.get("path") or (ROOT.parent / "tmp-design.opt.json"))
    out.parent.mkdir(parents=True, exist_ok=True)
    progress(f"建模 5/6：保存 Optiland 数值模型到 {out} …", 5, 6)
    save_optiland_file(s, str(out))
    CURRENT_PATH = str(out.resolve())
    progress("建模 6/6：模型保存完成，参数已回传；下一步可运行仿真计算点列与 MTF。", 6, 6)
    return {"saved": True, "path": str(out.resolve()), "inspection": insp,
            "engine": "Optiland 0.7", "note": "Optiland 光学模型；非 Zemax .zos 文件"}


def op_evaluate(req):
    if CURRENT is None:
        raise RuntimeError("当前没有已加载模型；请先 build 或 load。")
    maxfreq = float(req.get("maxFrequency") or 60)
    # mtfSamples is retained in protocol for compatibility; the real FFT is computed.
    progress("仿真：开始读取当前 Optiland 模型，准备真实光线追迹（不是 Zemax）…")
    data = _safe_metric(CURRENT, maxfreq, int(req.get("mtfSamples") or 128))
    progress("仿真：整理一阶指标、表面厚度/空气间隔与可制造性检查…")
    data["inspection"] = _inspect(CURRENT, detailed=True)
    return data


def op_optimize(req):
    """Bounded least-squares optimization with real ray-traced RMS residuals.

    Only radii and thicknesses/air gaps are varied. Glass materials, conic
    constants and the number/order of surfaces are held fixed. The optimizer
    works on the local Open-source Optiland engine, not Zemax ZOS-API.
    """
    global CURRENT
    if CURRENT is None:
        raise RuntimeError("当前没有已加载模型；请先 build 或 load。")
    from scipy.optimize import least_squares

    o = CURRENT
    n = len(o.surfaces)
    req_vars = list(req.get("variables") or [])
    targets = req.get("targets") or META.get("targets") or {}
    def tgt(default, *keys):
        for key in keys:
            if targets.get(key) not in (None, ""):
                return float(targets[key])
        return float(default)
    target_efl = tgt(req.get("targetEflMm") or 50.0, "eflMm", "efl")
    min_center = tgt(2.0, "minCenterThicknessMm", "minCenter")
    min_edge = tgt(2.5, "minEdgeThicknessMm", "minEdge")
    min_air = tgt(0.4, "minAirGapMm", "minAir")
    max_total = tgt(120.0, "maxTotalLengthMm", "maxTotalLength")
    # A manufacturing-oriented internal cap: do not let a compact 50 mm lens
    # drift into three 15 mm thick plates just because the user's outer limit
    # permits it. The declared user limit is still checked separately.
    max_center = min(tgt(15.0, "maxCenterThicknessMm", "maxCenter"), 10.0)
    max_air = 30.0

    def material_name_i(i):
        return (_material_name(o.surfaces[i]) or "AIR").upper()

    def is_glass(i):
        return 0 < i < n - 1 and material_name_i(i) not in {"AIR", "VACUUM"}

    # Maximal contiguous runs of transmitting media = individual lens elements.
    lens_pairs = []
    i = 1
    while i < n - 1:
        if is_glass(i):
            a = i
            while i + 1 < n - 1 and is_glass(i + 1):
                i += 1
            lens_pairs.append((a, i + 1))
        i += 1

    visible_design = any(_is_visible_glass(_material_name(o.surfaces[a])) for a, _b in lens_pairs)
    if visible_design:
        # A visible triplet is not allowed to "cheat" by turning into three thick
        # plates separated by centimetre air gaps.  Keep its search inside a
        # realistic compact Cooke-type envelope; the declared user limits are
        # still enforced separately.  Infrared designs keep their previous values.
        max_center = min(max_center, max(4.5, min(8.0, 0.12 * target_efl)))
        max_air = max(2.0, min(8.0, 0.12 * target_efl))
    min_bfl, max_bfl = (min(15.0, max(1.0, target_efl * 0.1)), max(100.0, target_efl * 2.0)) if visible_design else (15.0, 100.0)

    radius_idx = sorted({int(v["surface"]) for v in req_vars
                         if str(v.get("field", "")).lower() == "radius" and 1 <= int(v.get("surface", 0)) < n - 1})
    if not radius_idx:
        radius_idx = [j for j in range(1, n - 1) if math.isfinite(float(getattr(o.surfaces[j].geometry, "radius", math.inf)))]
    thick_idx = sorted({int(v["surface"]) for v in req_vars
                        if str(v.get("field", "")).lower() in {"thickness", "airgap", "air"}
                        and 1 <= int(v.get("surface", 0)) < n - 1})
    if n - 2 not in thick_idx:
        thick_idx.append(n - 2)  # last optical gap focuses the image for fixed-focus systems
    thick_idx = sorted(set(thick_idx))

    x0, lo, hi, var_desc = [], [], [], []
    for idx in radius_idx:
        r0 = float(o.surfaces[idx].geometry.radius)
        if not math.isfinite(r0) or abs(r0) < 1e-9:
            continue
        if visible_design:
            # 可见光双片/三片在 EFL=50 mm 时合理半径可远小于 25 mm；
            # 仍保留 |R| 上限，并允许强弯月面到 |R|=2 mm。
            rmax = min(2500.0, max(1000.0, abs(r0) * 4.0))
            bounds = (2.0, rmax) if r0 > 0 else (-rmax, -2.0)
        elif r0 > 0:
            bounds = (25.0, min(2500.0, max(1500.0, abs(r0) * 4.0)))
        else:
            bounds = (max(-2500.0, min(-1500.0, abs(r0) * 4.0 * -1.0)), -20.0)
        x0.append(r0); lo.append(bounds[0]); hi.append(bounds[1])
        var_desc.append(("radius", idx, "曲率半径"))
    for idx in thick_idx:
        t0 = float(o.surfaces[idx].thickness or 0)
        if is_glass(idx):
            bounds = (min_center, max_center)
        elif idx == n - 2:
            bounds = (min_bfl, max_bfl)
        else:
            bounds = (min_air, max_air)
        t0 = min(max(t0, bounds[0]), bounds[1])
        x0.append(t0); lo.append(bounds[0]); hi.append(bounds[1])
        var_desc.append(("thickness", idx, "中心厚度" if is_glass(idx) else ("后工作距" if idx == n - 2 else "空气间隔")))
    if not x0:
        raise ValueError("没有可优化的半径或厚度变量。")
    x0 = np.asarray(x0, dtype=float)
    lo = np.asarray(lo, dtype=float); hi = np.asarray(hi, dtype=float)

    def setvars(x):
        for (field, idx, _label), value in zip(var_desc, x):
            if field == "radius":
                o.updater.set_radius(float(value), idx)
            else:
                o.updater.set_thickness(float(value), idx)

    fields = [float(f.y) for f in o.fields]
    max_field = max((abs(v) for v in fields), default=1.0) or 1.0
    waves = [float(w.value) for w in o.wavelengths]
    primary = float(o.primary_wavelength)
    wave_span = (max(waves) - min(waves)) if waves else 0.0
    primary_tol = max(1e-12, wave_span * 0.001)

    def edge_thicknesses():
        """Clear-aperture edge thickness using paraxial envelope + 1 mm allowance."""
        ya, _ = o.paraxial.marginal_ray()
        yc, _ = o.paraxial.chief_ray()
        ya = np.asarray(ya, dtype=float).reshape(-1)
        yc = np.asarray(yc, dtype=float).reshape(-1)
        out = []
        for a, b in lens_pairs:
            ha = abs(float(ya[a])) + abs(float(yc[a])) + 1.0
            hb = abs(float(ya[b])) + abs(float(yc[b])) + 1.0
            h = max(ha, hb)
            sa, sb = _sag_mm(o.surfaces[a], h), _sag_mm(o.surfaces[b], h)
            if sa is None or sb is None:
                out.append(-100.0)
            else:
                out.append(float(o.surfaces[a].thickness or 0) + sb - sa)
        return out

    def solid_margins():
        """Approximate physical envelope during optimization: local lens
        thickness and finite-aperture clearance between adjacent solids.
        Final acceptance/reporting always uses ray-envelope `_geometry_report`."""
        ya, _ = o.paraxial.marginal_ray()
        yc, _ = o.paraxial.chief_ray()
        ya = np.asarray(ya, dtype=float).reshape(-1)
        yc = np.asarray(yc, dtype=float).reshape(-1)
        hs = {}
        for a, b in lens_pairs:
            for s in (a, b):
                if s not in hs:
                    try:
                        hs[s] = abs(float(ya[s])) + abs(float(yc[s])) + 1.0
                    except Exception:
                        hs[s] = None
        local_mins = []
        for a, b in lens_pairs:
            if hs.get(a) is None or hs.get(b) is None:
                local_mins.append(-100.0)
                continue
            ha = min(float(hs[a]), float(hs[b]))
            ra, sa = _sag_samples(o.surfaces[a], ha, 41)
            _, sb = _sag_samples(o.surfaces[b], ha, 41)
            if ra is None or sa is None or sb is None:
                local_mins.append(-100.0)
            else:
                local_mins.append(float(np.min(float(o.surfaces[a].thickness or 0) + sb - sa)))
        gap_mins = []
        for idx in range(len(lens_pairs) - 1):
            b = lens_pairs[idx][1]
            a2 = lens_pairs[idx + 1][0]
            if hs.get(b) is None or hs.get(a2) is None:
                gap_mins.append(-100.0)
                continue
            # Vertex gap is the sum of intervening thicknesses; for adjacent
            # elements that is the single air thickness on surface b.
            vertex_gap = 0.0
            for s in range(b, a2):
                vertex_gap += float(o.surfaces[s].thickness or 0)
            h = min(float(hs[b]), float(hs[a2]))
            rr, s1 = _sag_samples(o.surfaces[b], h, 41)
            _, s2 = _sag_samples(o.surfaces[a2], h, 41)
            if rr is None or s1 is None or s2 is None:
                gap_mins.append(-100.0)
            else:
                gap_mins.append(float(np.min(vertex_gap + s2 - s1)))
        return local_mins, gap_mins

    def residual(x):
        try:
            setvars(x)
            vals = []
            nr = 3 if visible_design else 2
            points = 2 * (1 + 3 * nr * (nr + 1))  # x and y of every traced sample
            for fld in fields:
                # In the visible band, centring every wavelength independently
                # hides lateral colour (different colours land at different
                # image heights).  Gather the samples for one field first and
                # subtract one shared centroid so sphero-chromatic residuals
                # and lateral colour are both penalised.  Infrared keeps its
                # established per-wavelength centring.
                samples = []
                for wl in waves:
                    try:
                        ray = o.trace(0.0, fld / max_field, wl, num_rays=nr, record=False)
                        xx = np.asarray(ray.x, dtype=float)
                        yy = np.asarray(ray.y, dtype=float)
                        if not (np.all(np.isfinite(xx)) and np.all(np.isfinite(yy))):
                            raise ValueError("non-finite ray hits")
                        weight = 1.0 if abs(wl - primary) <= primary_tol else 0.75
                        samples.append((xx, yy, weight))
                    except Exception:
                        samples.append(None)
                if visible_design:
                    valid = [s for s in samples if s is not None]
                    if valid:
                        wsum = sum(float(s[2]) * len(s[0]) for s in valid)
                        xref = sum(float(s[2]) * float(np.sum(s[0])) for s in valid) / wsum
                        yref = sum(float(s[2]) * float(np.sum(s[1])) for s in valid) / wsum
                    for s in samples:
                        if s is None:
                            vals.extend([5000.0] * points)
                        else:
                            xx, yy, weight = s
                            vals.extend((weight * (xx - xref) * 100.0).tolist())
                            vals.extend((weight * (yy - yref) * 100.0).tolist())
                else:
                    for s in samples:
                        if s is None:
                            vals.extend([5000.0] * points)
                        else:
                            xx, yy, weight = s
                            xx = xx - np.mean(xx); yy = yy - np.mean(yy)
                            # Every sampled ray contributes; 1 mm axial error -> 100 residual units.
                            vals.extend((weight * xx * 100.0).tolist())
                            vals.extend((weight * yy * 100.0).tolist())
            try:
                efl = float(o.paraxial.f2())
            except Exception:
                efl = 0.0
            total = float(o.total_track or 0.0)
            edges = edge_thicknesses()
            vals.append((efl - target_efl) * 2000.0)
            vals.append(max(0.0, total - max_total) * 10.0)
            # Keep a 0.5 mm numerical/manufacturing buffer above the requested minimum.
            vals.append(sum(max(0.0, (min_edge + 0.5) - e) for e in edges) * 300.0)
            try:
                local_mins, gap_mins = solid_margins()
                # Hard manufacturing penalties: every lens must retain >=0
                # local thickness everywhere, and adjacent elements must have
                # real air clearance over their common clear aperture.  The
                # small buffers make the optimum stay off the boundary.
                vals.append(sum(max(0.0, (min_edge + 0.25) - e) for e in local_mins) * 500.0)
                vals.append(sum(max(0.0, (min_air + 0.25) - g) for g in gap_mins) * 800.0)
            except Exception:
                vals.extend([5000.0, 5000.0])
            return np.asarray(vals, dtype=float)
        except Exception:
            return np.full(len(fields) * len(waves) * 2 + 5, 50.0, dtype=float)

    cost0 = 0.5 * float(np.dot(residual(x0), residual(x0)))
    nfev = max(60, min(1800, int(req.get("cycles") or 5) * (120 if visible_design else 60)))
    progress(f"开始局部优化：{len(var_desc)} 个半径/厚度变量，最多 {nfev} 次残差评估；真实光线 RMS 目标")
    try:
        sol = least_squares(residual, x0, bounds=(lo, hi), method="trf", x_scale="jac",
                            max_nfev=nfev, ftol=1e-8, xtol=1e-8, gtol=1e-8)
        setvars(sol.x)
    except Exception:
        setvars(x0)
        raise
    # A physically impossible shape is never accepted as an optimization win.
    # If the penalised optimizer cannot remove an overlap/negative thickness,
    # roll back every parameter instead of persisting a pretty-but-fake model.
    final_geom = _geometry_report(o)
    if not final_geom.get("isPhysicallyRealizable"):
        setvars(x0)
        raise RuntimeError("优化未找到无实体干涉的可行解，已撤回本次改动：" + "；".join(final_geom.get("blockingIssues") or ["几何不可行"]))
    final_res = residual(sol.x)
    cost1 = 0.5 * float(np.dot(final_res, final_res))
    efl_final = _f(o.paraxial.f2())
    total_final = _f(o.total_track)
    edges_final = [float(e) for e in edge_thicknesses()]
    variables = []
    for (field, idx, label), before, after in zip(var_desc, x0, sol.x):
        variables.append({"surface": idx, "field": field, "label": label,
                          "before": float(before), "after": float(after)})
    progress(f"局部优化完成：目标值 {cost0:.4g} → {cost1:.4g}，评估 {sol.nfev} 次")
    inspected = _inspect(o, detailed=True)
    final_local, final_gaps = solid_margins()
    return {
        "ok": True, "success": True, "status": "max_evaluations" if sol.status == 0 else "converged",
        "message": str(sol.message), "cycles": int(req.get("cycles") or 5), "nfev": int(sol.nfev),
        "objectiveBefore": cost0, "objectiveAfter": cost1,
        "meritBefore": cost0, "meritAfter": cost1,
        "variables": variables,
        "constraints": {"eflErrorMm": _f((float(efl_final or 0) - target_efl)),
                        "totalLengthMm": total_final, "maxTotalLengthMm": max_total,
                        "minEdgeThicknessMm": _f(min(edges_final) if edges_final else None),
                        "requiredMinEdgeThicknessMm": min_edge,
                        "edgeThicknessesMm": [_f(e) for e in edges_final],
                        "minLocalThicknessMm": final_geom.get("minimumLocalThicknessMm"),
                        "minAirGapMm": final_geom.get("minimumAirGapMm"),
                        "minVertexAirGapMm": final_geom.get("minimumVertexAirGapMm"),
                        "geometryStatus": final_geom.get("geometryStatus"),
                        "isPhysicallyRealizable": final_geom.get("isPhysicallyRealizable"),
                        "blockingIssues": final_geom.get("blockingIssues") or []},
        "inspection": inspected, "inspectedAfter": inspected,
        "method": "Scipy least_squares / TRF；半径与厚度局部连续优化；真实光线 RMS 点列残差；含全口径局部厚度与相邻镜片实体间隙的可制造性罚项；不接受实体干涉解；未改镜片数/材料/圆锥系数",
    }


def op_load(req):
    _load(req.get("path", ""))
    return {"inspection": _inspect(CURRENT, detailed=True)}


def op_save(req):
    if CURRENT is None:
        raise RuntimeError("当前没有可保存的模型。")
    out = Path(req["path"])
    out.parent.mkdir(parents=True, exist_ok=True)
    save_optiland_file(CURRENT, str(out))
    CURRENT_PATH = str(out.resolve())
    return {"saved": True, "path": str(out.resolve()), "inspection": _inspect(CURRENT, detailed=True)}


def _zmx_text(inspection: dict, name: str = "DSH Optiland design") -> str:
    """Serialize the current *real* Optiland surface prescription as an editable
    sequential ZMX.  This is a file converter (not a claim that Zemax agrees
    numerically): the user can open it in OpticStudio and verify there.
    Mirrors the header/surface record structure of OptilandStudio's own
    sequential ZMX samples (UTF-16 text, 24 wavelength slots).
    """
    if CURRENT is None:
        raise RuntimeError("当前没有已加载模型，请先建模或打开项目。")
    info = _inspect(CURRENT, detailed=True)
    surfs = info["surfaces"]
    if len(surfs) < 3:
        raise RuntimeError("模型表面数不足，不能导出 ZMX。")
    for s in surfs:
        if str(s.get("material") or "").strip().upper() not in ("", "AIR", "AIR (EMPTY)", "VACUUM"):
            if str(s.get("type") or "STANDARD").upper() != "STANDARD":
                raise RuntimeError("当前原生 ZMX 导出只支持共轴标准球面；检测到非标准面。")
    efl = info.get("firstOrder", {}).get("efl") or 0
    fields = [float(v) for v in info.get("fieldsDeg") or [0.0]]
    waves = [float(v) for v in info.get("wavelengthsUm") or [0.55]]
    primary_value = float(info.get("primaryWavelengthUm") or waves[0])
    try:
        pidx = min(range(len(waves)), key=lambda i: abs(waves[i] - primary_value))
    except Exception:
        pidx = 0
    epd = float(CURRENT.aperture.value) if hasattr(CURRENT, "aperture") and CURRENT.aperture is not None else 0.0
    nf = len(fields)
    if nf < 1 or nf > 24:
        raise RuntimeError("当前 ZMX 导出仅支持 1–24 个视场。")
    safe_name = "".join(ch if 32 <= ord(ch) < 127 else "_" for ch in str(name))[:40] or "Optics"
    L = ["VERS 210914 16 113763 L113763", "MODE SEQ", f"NAME  {safe_name}", "AUTH ", "IWDP 0", "PFIL 0 0 0", "LANG 0",
         "UNIT MM X W X CM MR CPMM", f"ENPD {epd:.12g}", "ENVD 20 1 0", "GFAC 0 0",
         "GCAT SCHOTT MISC CORNING INFRARED ", "RAIM 0 0 1 1 0 0 0 0 0 1", "PUSH 0 0 0 0 0 0", "SDMA 0 1 1", "OMMA 1 1",
         f"FTYP 0 0 {nf} 3 0 0 0 {nf}", "ROPD 2", "HYPR 0", "PICB 1", "XFLN " + " ".join(f"{float(v):.12g}" for v in [0.0] * nf),
         "YFLN " + " ".join(f"{v:.12g}" for v in fields), "FWGN " + " ".join("1" for _ in fields),
         "VDXN " + " ".join("0" for _ in fields), "VDYN " + " ".join("0" for _ in fields),
         "VCXN " + " ".join("0" for _ in fields), "VCYN " + " ".join("0" for _ in fields),
         "VANN " + " ".join("0" for _ in fields), "XAIM 0", "YAIM 0", "ZAIM 0"]
    # Zemax's .zmx has a fixed 24-slot wavelength table.  Fill unused slots
    # with the last real wavelength; only the first len(waves) are visible.
    for i in range(24):
        w = waves[i] if i < len(waves) else waves[-1]
        # Unused slots stay disabled (weight 0); the real wavelengths above
        # keep weight 1 and the primary is selected by PWAV.
        L.append(f"WAVM {i + 1} {w:.15g} {1 if i < len(waves) else 0}")
    L += [f"PWAV {pidx + 1}", "POLS 1 0 1 0 0 1 0", "GLRS 2 0",
          "GSTD 0 100.000 100.000 100.000 100.000 100.000 100.000 0 1 1 0 0 1 1 1 1 1 1",
          "NSCD 100 500 0 0.001 10 9.9999999999999995e-07 0 0 0 0 0 0 1000000 0 2",
          'COFN QF "COATING.DAT" "SCATTER_PROFILE.DAT" "ABG_DATA.DAT" "PROFILE.GRD"',
          "COFN COATING.DAT SCATTER_PROFILE.DAT ABG_DATA.DAT PROFILE.GRD", "LUID 4"]
    stop_idx = int(info.get("stopSurface") or 1)
    for i, s in enumerate(surfs):
        L += [f"SURF {i}", f"  SSID {i}"]
        if i == stop_idx:
            L.append("  STOP")
        L += ["  TYPE STANDARD", "  FIMP ", ""]
        r = s.get("radius")
        curv = 0.0 if r is None or not math.isfinite(float(r)) or abs(float(r)) < 1e-30 else 1.0 / float(r)
        L.append(f'  CURV {curv:.18g} 0 0 0 0 ""')
        L += ["  HIDE 0 0 0 0 0 0 0 0 0 0", "  MIRR 2 0", f"  SLAB {10 + i}"]
        if i == 0:
            L.append("  DISZ INFINITY")
        else:
            t = s.get("thickness")
            tval = 0.0 if t is None or not math.isfinite(float(t)) else float(t)
            if i == len(surfs) - 1:
                tval = 0.0
            L.append(f"  DISZ {tval:.16g}")
        k = s.get("conic") or 0.0
        if i not in (0, len(surfs) - 1) and abs(float(k)) > 1e-15:
            L.append(f"  CONI {float(k):.16g}")
        mat = str(s.get("material") or "").strip()
        if mat and mat.upper() not in ("AIR", "AIR (EMPTY)", "VACUUM") and 0 < i < len(surfs) - 1:
            # Optiland material class names -> exact names in OpticStudio's
            # INFRARED.AGF glass catalog.
            mat_z = {"GE": "GERMANIUM", "ZNSE": "ZNSE", "SI": "SILICON", "ZNS": "ZNS_BROAD"}.get(mat.upper(), mat.upper())
            L.append(f"  GLAS {mat_z} 0 0 0 0 0 0 0 0 0 0 ")
        sd = s.get("semiDiameter")
        if sd is None or not math.isfinite(float(sd)) or float(sd) <= 0:
            dia = "0 0 0 0 1"
        else:
            dia = f"{float(sd):.12g} 0 0 0 1"
        L += [f'  DIAM {dia} ""', f'  MEMA {dia} ""', "  POPS 0 0 0 0 0 0 0 0 1 1 1 1 0 0 0 0"]
    return "\r\n".join(L) + "\r\n"


def op_export_zmx(req):
    info = _inspect(CURRENT, detailed=True) if CURRENT is not None else None
    if info is None:
        raise RuntimeError("当前没有已加载模型，请先建模或打开项目。")
    path = Path(req["path"])
    path.parent.mkdir(parents=True, exist_ok=True)
    txt = _zmx_text(info, req.get("name") or path.stem)
    path.write_bytes(txt.encode("utf-16"))
    return {"path": str(path.resolve()), "text": txt, "format": "ZMX UTF-16", "firstOrder": info.get("firstOrder"),
            "note": "由当前 Optiland 表面处方转换的原生 .zmx 文本；可直接用 OpticStudio 打开，Zemax 实际追迹与材料数据需在该软件中核对。"}


def op_shutdown(_req):
    # The wrapper handles process lifetime; acknowledge cleanly.
    return {"bye": True}


def main():
    global CURRENT
    for line in sys.stdin:
        if not line.strip():
            continue
        rid = "?"
        try:
            req = json.loads(line)
            rid = req.get("id", "?")
            cmd = str(req.get("cmd", ""))
            progress(f"引擎收到请求: {cmd}")
            if cmd == "ping":
                data = {"engine": "Optiland 0.7.0", "python": sys.version.split()[0],
                        "optics_dir_unused": req.get("opticsDir", "")}
            elif cmd == "connect":
                data = op_connect(req)
            elif cmd == "build":
                data = op_build(req)
            elif cmd == "evaluate":
                data = op_evaluate(req)
            elif cmd == "optimize":
                data = op_optimize(req)
            elif cmd == "feasibility":
                data = op_feasibility(req)
            elif cmd == "load":
                data = op_load(req)
            elif cmd == "save":
                data = op_save(req)
            elif cmd == "export_zmx":
                data = op_export_zmx(req)
            elif cmd == "shutdown":
                emit({"id": rid, "ok": True, "data": op_shutdown(req)})
                break
            else:
                raise ValueError(f"未知引擎命令: {cmd}")
            emit({"id": rid, "ok": True, "data": data})
        except Exception as exc:  # noqa: BLE001
            emit({"id": rid, "ok": False, "error": str(exc), "kind": type(exc).__name__})
            traceback.print_exc(file=sys.stderr)


if __name__ == "__main__":
    main()
