window.__ModuleLoader__.load({
  id: "dsh-optics-studio",
  factory: function (require) {
    "use strict";
    var React = require("react");
    var h = React.createElement;
    var ID = "dsh-optics-studio";
    var API = "/api/dsh-optics-studio";
    var TITLE = "光学系统设计";

    var C = { bg: "#ffffff", card: "#f8fafc", soft: "#f1f5f9", line: "#d8e0eb", text: "#142033", dim: "#526071", accent: "#1769e0", accentSoft: "#eaf3ff", good: "#18794e", warn: "#9a5b00", warnSoft: "#fff7e6", bad: "#c5221f", badSoft: "#fff0ee", purple: "#7c3aed" };
    var box = { background: C.card, border: "1px solid " + C.line, borderRadius: 10, padding: 14, marginBottom: 12 };
    var cell = { background: C.soft, padding: 8, borderRadius: 6 };
    var btn = { background: C.accent, color: "#ffffff", border: 0, borderRadius: 6, padding: "8px 13px", fontWeight: 700, cursor: "pointer", marginRight: 8, marginTop: 6 };
    var btn2 = { background: "#ffffff", color: C.text, border: "1px solid " + C.line, borderRadius: 6, padding: "7px 12px", fontWeight: 600, cursor: "pointer", marginRight: 8, marginTop: 6 };
    var input = { background: "#ffffff", color: C.text, border: "1px solid " + C.line, borderRadius: 5, padding: "6px 8px", width: "100%", boxSizing: "border-box" };
    var small = { color: C.dim, fontSize: 12, lineHeight: 1.6 };
    var mono = { fontFamily: "Consolas, monospace" };
    // The host mounts main-panel plugins inside a height-constrained slot that
    // clips overflow. Keep scrolling on this root so the mouse wheel and
    // scrollbar can always reach content below the fold.
    var scrollRoot = { height: "100%", maxHeight: "100%", minHeight: 0, overflowY: "auto", overflowX: "hidden", boxSizing: "border-box", background: C.bg, color: C.text, fontFamily: "system-ui, 'Microsoft YaHei', sans-serif", fontSize: 14, overscrollBehavior: "contain", scrollbarGutter: "stable" };
    var NUM = [["waveMinUm", "最短波长 (µm)"], ["waveMaxUm", "最长波长 (µm)"], ["eflMm", "有效焦距 EFL (mm)"], ["fNumber", "F 数 (F/#)"], ["halfFieldDeg", "半视场 (°；留空按探测器自动算)"], ["pitchUm", "探测器像元 (µm)"], ["pixelsX", "水平像元数"], ["pixelsY", "垂直像元数"], ["maxLengthMm", "总长上限 (mm)"], ["minCenterMm", "镜片中心厚度下限 (mm)"], ["minEdgeMm", "镜片边缘厚度下限 (mm)"], ["minAirMm", "空气间隔下限 (mm)"]];
    var DEFAULTS = { slug: "ir-50mm-f1-lwir", title: "50 mm F/1.0 非制冷长波红外镜头", waveMinUm: 8, waveMaxUm: 12, waveCount: 3, eflMm: 50, fNumber: 1.0, halfFieldDeg: "", pitchUm: 17, pixelsX: 640, pixelsY: 480, maxLengthMm: 120, minCenterMm: 2, minEdgeMm: 2.5, minAirMm: 0.4, cooling: "uncooled" };
    var PHASES = { idle: "空闲", draft: "草稿", theory: "待你选择", chosen: "方案已选", building: "建模中", built: "基线已建", evaluating: "仿真中", optimizing: "优化中", checking: "可行性分析中", redesigning: "自动返工 · 重新设计优化中", evaluated: "已有实测结果", "needs-redesign": "需更换设计", error: "出错", offline: "离线" };

    function post(action, body) {
      var payload = Object.assign({ action: action }, body || {});
      return fetch(API + "/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }).then(function (r) {
        return r.json().then(function (j) { if (!j.ok) throw new Error(j.error || ("HTTP " + r.status)); return j; });
      });
    }
    function dirOf(st) {
      var p = st && st.project;
      if (p && typeof p.dir === "string" && p.dir.trim()) return p.dir.trim();
      if (p && typeof p.projectFile === "string" && p.projectFile) return p.projectFile.replace(/[\\\/][^\\\/]+$/, "");
      if (st && typeof st.workDir === "string" && st.workDir.trim()) return st.workDir.trim() + "（尚未打开具体项目）";
      return "尚未返回工作目录，请先刷新状态";
    }
    function Pill(props) {
      var color = props.ok ? C.good : C.warn;
      return h("span", { style: { display: "inline-block", padding: "2px 8px", borderRadius: 99, fontSize: 12, border: "1px solid " + color, color: color, marginRight: 6, marginBottom: 4, background: props.ok ? "#effaf3" : C.warnSoft } }, props.children);
    }
    function SidebarIcon() { return h("span", { style: { fontSize: 17, lineHeight: 1 }, title: TITLE }, "◎"); }

    function finiteNum(v) { var n = Number(v); return v == null || v === "" || !isFinite(n) ? null : n; }
    function fmtNum(v, digits, suffix) { var n = finiteNum(v); return n == null ? "—" : n.toFixed(digits) + (suffix || ""); }
    function mtfSeriesOf(m) {
      if (!m || !m.mtf) return [];
      var out = [];
      if (Array.isArray(m.mtf.series) && m.mtf.series.length) {
        out = m.mtf.series.filter(function (q) { return q && Array.isArray(q.x) && Array.isArray(q.y) && q.x.length === q.y.length; });
      } else {
        var raw = m.mtf.raw && m.mtf.raw.series;
        (Array.isArray(raw) ? raw : []).forEach(function (ds) {
          var ys = Array.isArray(ds.y) ? ds.y : [], labels = Array.isArray(ds.seriesLabels) ? ds.seriesLabels : [];
          ys.forEach(function (y, i) {
            if (Array.isArray(y) && Array.isArray(ds.x) && y.length === ds.x.length) out.push({ label: String(labels[i] || ds.description || "曲线 " + (i + 1)), x: ds.x, y: y });
          });
        });
      }
      var ny = finiteNum(m.mtf.nyquistCyclesMm);
      return out.map(function (q) {
        var copy = Object.assign({}, q);
        if (copy.atNyquist == null && ny != null) copy.atNyquist = curveAt(q, ny);
        return copy;
      });
    }
    function curveAt(q, freq) {
      if (!q || !Array.isArray(q.x) || !Array.isArray(q.y) || freq == null) return null;
      for (var i = 0; i < q.x.length; i++) {
        var x0 = finiteNum(q.x[i]), y0 = finiteNum(q.y[i]);
        if (x0 == null || y0 == null) continue;
        if (Math.abs(x0 - freq) < 1e-9) return y0;
        if (i > 0) {
          var xp = finiteNum(q.x[i - 1]), yp = finiteNum(q.y[i - 1]);
          if (xp != null && yp != null && xp <= freq && x0 >= freq && x0 !== xp) return yp + (freq - xp) / (x0 - xp) * (y0 - yp);
        }
      }
      return null;
    }

    function MtfChart(props) {
      var series = Array.isArray(props.series) ? props.series.filter(function (q) { return q && Array.isArray(q.x) && Array.isArray(q.y) && q.x.length === q.y.length; }) : [];
      if (!series.length) return h("div", { style: small }, "尚无真实 MTF 数据。先建模、仿真，再回到这里看曲线。");
      var W = 760, H = 300, L = 46, R = 18, T = 18, B = 40, colors = [C.accent, "#d97706", C.purple, "#0891b2", "#be185d", "#18794e"];
      var maxX = 1, i, j;
      for (i = 0; i < series.length; i++) for (j = 0; j < series[i].x.length; j++) if (isFinite(series[i].x[j])) maxX = Math.max(maxX, series[i].x[j]);
      maxX = Math.ceil(maxX / 10) * 10 || 50;
      var ny = finiteNum(props.nyquist);
      function px(v) { return L + v / maxX * (W - L - R); }
      function py(v) { return T + (1 - Math.max(0, Math.min(1, v))) * (H - T - B); }
      var fieldColor = {}, ci = 0;
      var paths = series.map(function (q, idx) {
        var label = q.label || ("曲线 " + (idx + 1)), fieldKey = label.replace(/\s*(子午\s*T|弧矢\s*S|T|S)$/i, "");
        if (!(fieldKey in fieldColor)) fieldColor[fieldKey] = colors[ci++ % colors.length];
        var isSag = /弧矢|\bS\b/i.test(label), d = "";
        for (var k = 0; k < q.x.length; k++) if (isFinite(q.x[k]) && isFinite(q.y[k])) d += (d ? "L" : "M") + px(q.x[k]).toFixed(1) + " " + py(q.y[k]).toFixed(1);
        return h("path", { key: idx, d: d, fill: "none", stroke: fieldColor[fieldKey], strokeWidth: 2.2, strokeDasharray: isSag ? "7 4" : undefined, strokeLinejoin: "round", strokeLinecap: "round" });
      });
      var ticks = [0, 0.25, 0.5, 0.75, 1].map(function (v) { return h("g", { key: v }, h("line", { x1: L, x2: W - R, y1: py(v), y2: py(v), stroke: C.line, strokeWidth: 1 }), h("text", { x: L - 7, y: py(v) + 4, fill: C.dim, fontSize: 11, textAnchor: "end" }, v.toFixed(2))); });
      for (var t = 0; t <= maxX; t += maxX > 120 ? 20 : 10) ticks.push(h("text", { key: "x" + t, x: px(t), y: H - 16, fill: C.dim, fontSize: 11, textAnchor: "middle" }, t));
      if (ny != null) ticks.push(h("g", { key: "nyq" }, h("line", { x1: px(ny), x2: px(ny), y1: T, y2: H - B, stroke: C.bad, strokeWidth: 1.3, strokeDasharray: "4 4" }), h("text", { x: Math.min(W - R - 2, px(ny) + 5), y: T + 13, fill: C.bad, fontSize: 11, fontWeight: 700 }, "Nyquist " + ny.toFixed(2))));
      var legend = [];
      series.forEach(function (q, idx) {
        var label = q.label || ("曲线 " + (idx + 1)), fieldKey = label.replace(/\s*(子午\s*T|弧矢\s*S|T|S)$/i, ""), isSag = /弧矢|\bS\b/i.test(label), color = fieldColor[fieldKey];
        legend.push(h("span", { key: idx, style: { marginRight: 16, whiteSpace: "nowrap" } }, h("i", { style: { display: "inline-block", width: 20, height: 0, borderTop: "3px " + (isSag ? "dashed" : "solid") + " " + color, marginRight: 5, verticalAlign: "middle" } }), label, h("b", { style: { marginLeft: 4, color: q.atNyquist == null ? C.bad : C.text } }, q.atNyquist == null ? "Nyq 无结果" : "Nyq " + Number(q.atNyquist).toFixed(4))));
      });
      return h("div", null,
        h("svg", { viewBox: "0 0 " + W + " " + H, style: { width: "100%", height: "auto", background: "#ffffff", border: "1px solid " + C.line, borderRadius: 8 } }, ticks, paths, h("text", { x: W / 2, y: H - 1, fill: C.dim, fontSize: 11, textAnchor: "middle" }, "空间频率 cycles/mm"), h("text", { x: 6, y: 13, fill: C.dim, fontSize: 11 }, "调制传递函数 MTF")),
        h("div", { style: Object.assign({ marginTop: 8, display: "flex", flexWrap: "wrap", gap: "4px 0" }, small) }, legend));
    }

    function SpotMatrix(props) {
      var rows = Array.isArray(props.rows) ? props.rows : [], unit = props.unit || "µm", pitch = finiteNum(props.pitchUm);
      if (!rows.length) return h("div", { style: small }, "本次仿真没有返回逐视场/波长的点列半径。");
      var fields = [], waves = [];
      rows.forEach(function (r) { if (fields.indexOf(r.field) < 0) fields.push(r.field); if (waves.indexOf(r.wavelength) < 0) waves.push(r.wavelength); });
      fields.sort(function (a, b) { return Number(a) - Number(b); }); waves.sort(function (a, b) { return Number(a) - Number(b); });
      var cols = "92px repeat(" + waves.length + ", minmax(105px,1fr))";
      var cells = [h("div", { key: "h0", style: Object.assign({}, small, { fontWeight: 700 }) }, "视场 \\ 波长")];
      waves.forEach(function (w) { cells.push(h("div", { key: "hw" + w, style: Object.assign({}, small, { fontWeight: 700, textAlign: "center" }) }, w + " µm")); });
      fields.forEach(function (f) {
        cells.push(h("div", { key: "hf" + f, style: { fontWeight: 700, fontSize: 13, alignSelf: "center" } }, f + "°"));
        waves.forEach(function (w) {
          var r = rows.filter(function (x) { return x.field === f && x.wavelength === w; })[0] || {}, v = finiteNum(r.rmsspot);
          var bad = v == null, severe = v != null && pitch != null && v > pitch * 10, mild = v != null && pitch != null && v > pitch * 2;
          var bg = bad ? C.badSoft : severe ? "#fff0ee" : mild ? C.warnSoft : "#effaf3", fg = bad ? C.bad : severe ? C.bad : mild ? C.warn : C.good;
          var mult = v != null && pitch ? v / pitch : null, barW = v == null ? 100 : Math.max(5, Math.min(100, pitch ? v / (pitch * 25) * 100 : 50));
          cells.push(h("div", { key: "c" + f + "_" + w, style: { background: bg, border: "1px solid " + (bad ? "#f0b4ae" : severe ? "#f3c7c2" : mild ? "#f1dcae" : "#bce2ce"), borderRadius: 8, padding: "8px 9px" } },
            h("div", { style: { color: fg, fontWeight: 800, fontSize: 17, lineHeight: 1.2 } }, bad ? "无有效结果" : v.toFixed(v >= 100 ? 0 : 1) + " " + unit),
            h("div", { style: Object.assign({}, small, { color: fg, minHeight: 19 }) }, bad ? "追迹失败" : mult == null ? "仅量级参考" : "≈ " + mult.toFixed(1) + " × 像元"),
            h("div", { style: { height: 5, background: "#ffffff", borderRadius: 99, overflow: "hidden", marginTop: 4 } }, h("div", { style: { width: barW + "%", height: "100%", background: fg, borderRadius: 99 } }))));
        });
      });
      return h("div", null,
        h("div", { style: { display: "grid", gridTemplateColumns: cols, gap: 6, alignItems: "stretch" } }, cells),
        h("div", { style: Object.assign({ marginTop: 7 }, small) }, "表内为 Optiland 返回的 RMS 点列半径（越小越好），不是光斑散点图，也不是 Zemax 实测。颜色只提示相对探测器像元" + (pitch == null ? "" : " " + pitch + " µm") + "的量级，不是验收门限。"));
    }

    function LensLayout(props) {
      var surfaces = Array.isArray(props.surfaces) ? props.surfaces : [], lenses = Array.isArray(props.lenses) ? props.lenses : [], geometry = props.geometry || {};
      if (!surfaces.length || !lenses.length) return h("div", { style: small }, "尚未回读到镜片结构。");
      var last = surfaces.filter(function (r) { return r.isImage === true; })[0];
      var z = {}, pos = 0, startIdx = lenses[0].frontSurface, endIdx = lenses[lenses.length - 1].backSurface;
      for (var i = startIdx; i <= endIdx; i++) { z[i] = pos; var sr = surfaces.filter(function (r) { return r.index === i; })[0]; if (!sr) continue; if (i < endIdx) pos += Math.max(0, Number(sr.thickness) || 0); }
      if (last) { z[last.index] = pos + Math.max(0, Number(lenses[lenses.length - 1].airAfterMm) || 0); pos = z[last.index]; }
      var maxH = Math.max.apply(null, lenses.map(function (l) { return Number(l.edgeSemiDiameterMm) || 10; }));
      var W = 760, H = 210, padL = 34, padR = 28, axisY = 102, spanZ = Math.max(pos, 1), spanH = maxH * 2.35, scale = Math.min((W - padL - padR) / spanZ, (H - 60) / spanH);
      var zx = function (v) { return padL + v * scale + (W - padL - padR - spanZ * scale) / 2; }, hy = function (h) { return Math.max(4, h * scale); };
      var shapes = [];
      shapes.push(h("line", { key: "axis", x1: 14, x2: W - 14, y1: axisY, y2: axisY, stroke: C.line, strokeWidth: 1, strokeDasharray: "5 5" }));
      lenses.forEach(function (l, li) {
        var f = surfaces.filter(function (r) { return r.index === l.frontSurface; })[0], b = surfaces.filter(function (r) { return r.index === l.backSurface; })[0];
        if (!f || !b) return;
        var x1 = zx(z[l.frontSurface] || 0), x2 = zx(z[l.backSurface] || 0), h1 = hy(Number(l.edgeSemiDiameterMm) || Number(f.semiDiameter) || 10), h2 = hy(Number(l.edgeSemiDiameterMm) || Number(b.semiDiameter) || 10), dx = Math.max(8, x2 - x1);
        var pts = [[x1, axisY - h1], [x2, axisY - h2], [x2, axisY + h2], [x1, axisY + h1]].map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
        var mat = String(l.material || "").toUpperCase(), fill = { GE: "#8cc4ff", GERMANIUM: "#8cc4ff", ZNSE: "#ffd56b", SI: "#8fe0b6", ZNS: "#d8b4fe" }[mat] || "#b9c7db";
        shapes.push(h("polygon", { key: "lens" + li, points: pts, fill: fill, fillOpacity: 0.72, stroke: "#315680", strokeWidth: 1.7 }));
        shapes.push(h("text", { key: "lab" + li, x: (x1 + x2) / 2, y: axisY - Math.max(h1, h2) - 8, fill: C.text, fontSize: 13, fontWeight: 700, textAnchor: "middle" }, "L" + (li + 1) + " · " + l.material));
        shapes.push(h("text", { key: "th" + li, x: (x1 + x2) / 2, y: axisY + Math.max(h1, h2) + 16, fill: C.dim, fontSize: 11, textAnchor: "middle" }, "中心 " + fmtNum(l.centerThicknessMm, 1) + " mm"));
      });
      if (last) { var xi = zx(z[last.index] || spanZ - (Number(lenses[lenses.length - 1].airAfterMm) || 0)); shapes.push(h("line", { key: "img", x1: xi, x2: xi, y1: axisY - maxH * scale * 0.95, y2: axisY + maxH * scale * 0.95, stroke: C.bad, strokeWidth: 2 }), h("text", { key: "imgtxt", x: Math.min(W - 8, xi + 4), y: axisY - maxH * scale * 0.95 - 6, fill: C.bad, fontSize: 11, textAnchor: "end" }, "像面")); }
      return h("div", null,
        h("svg", { viewBox: "0 0 " + W + " " + H, style: { width: "100%", height: "auto", background: "#ffffff", border: "1px solid " + C.line, borderRadius: 8 } }, shapes),
        h("div", { style: Object.assign({ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 3 }, small) }, h("span", null, "总长 " + fmtNum(geometry.totalLengthMm, 2, " mm")), h("span", null, "BFL " + fmtNum(geometry.bflMm, 2, " mm")), h("span", null, "镜片 " + lenses.length + " 片：" + lenses.map(function (l) { return l.name + " " + l.material; }).join(" · ")), h("span", null, "结构按面位置、中心/边缘厚度与半口径示意，非 CAD 图。")));
    }

    function buildPlainDiagnosis(p, m, series) {
      p = p || {}; m = m || {}; series = Array.isArray(series) ? series : [];
      var spec = p.spec || {}, fo = m.firstOrder || {}, issues = [], good = [];
      var rows = (m.spot && Array.isArray(m.spot.rows)) ? m.spot.rows : [];
      var okRows = rows.filter(function (r) { return r.ok && finiteNum(r.rmsspot) != null; });
      var vals = okRows.map(function (r) { return Number(r.rmsspot); });
      var pitch = finiteNum(spec.pitchUm), avg = finiteNum(m.rmsSpotUm), checks = Array.isArray(p.checks) ? p.checks : [];
      var geom = (p.rawInspection && p.rawInspection.geometry) || (p.feasibility && p.feasibility.geometry) || {};
      var validity = (p.feasibility && p.feasibility.physicalValidity) || {};
      var physicalBad = geom.isPhysicallyRealizable === false || validity.status === 'invalid';
      var physicalReasons = (geom.blockingIssues && geom.blockingIssues.length ? geom.blockingIssues : validity.blockingIssues) || [];
      var ratio = pitch && avg != null ? avg / pitch : null;
      var progressText = "";
      if (Array.isArray(p.rounds) && p.rounds.length) {
        var lastRound = p.rounds[p.rounds.length - 1];
        if (lastRound.before != null && lastRound.after != null) progressText = "已经完成 " + p.rounds.length + " 轮优化，最近一轮把平均 RMS 点列从 " + Number(lastRound.before).toFixed(1) + " µm 降到 " + Number(lastRound.after).toFixed(1) + " µm。这是实打实的改善，但下面仍按当前最新结果判断还差在哪里。";
      }
      if (physicalBad) progressText = (progressText ? progressText + " " : "") + "但当前版本已被实体几何检查判为不可行：" + (physicalReasons.join("；") || "镜片实体干涉或厚度不成立") + "。这不是有效的像质改善，也不能作为可制造设计。";
      checks.forEach(function (c) {
        if (!c.ok) return;
        if (/EFL/.test(c.name)) good.push("焦距基本对准目标（偏差 " + fmtNum(m.eflErrorPct, 3, " %") + "）");
        else if (/总长/.test(c.name)) good.push("总长度没有超上限");
        else if (/中心厚度/.test(c.name)) good.push("镜片中心厚度在设定范围内");
        else if (/空气间隔/.test(c.name)) good.push("镜片之间的空气间隔够用");
      });
      if (rows.length) {
        if (!okRows.length) {
          issues.push({ title: "光斑追迹全部失败（最严重）", body: "这次仿真没有算出一组有效的点列结果。也就是说，目前连“光聚得好不好”都无法证明；不能把没有数据当成通过，需要先检查起始结构和光线是否能正常会聚。", severe: true });
        } else {
          var minR = Math.min.apply(null, vals), maxR = Math.max.apply(null, vals), failed = rows.length - okRows.length;
          var text = "目前有 " + okRows.length + " 组点列追迹有效，RMS 点列半径最小 " + minR.toFixed(0) + " µm，最大 " + maxR.toFixed(0) + " µm" + (avg == null ? "" : "，平均 " + avg.toFixed(0) + " µm") + "。";
          if (pitch && avg != null) {
            text += "探测器一个像元只有 " + pitch + " µm，现在平均光斑大小约为像元的 " + (avg / pitch).toFixed(1) + " 倍；最好的一组约为 " + (minR / pitch).toFixed(1) + " 倍，最差有效的一组约为 " + (maxR / pitch).toFixed(1) + " 倍。";
          }
          text += "RMS 点列可以理解成：本来应该聚成一个点的光，现在摊成了多大的一团。";
          if (ratio != null && ratio >= 10) text += "现在平均光斑比像元大几十倍，画面会严重发糊，细节基本留不住。";
          else if (ratio != null && ratio >= 2) text += "现在平均光斑仍是像元的好几倍，一个点的光会摊到邻近好几个像元里，画面会发糊，细小纹理不够清楚。";
          else if (ratio != null) text += "光斑大小已经接近像元量级，这一项比“摊成一大团”的情况好得多，但仍要结合 MTF 曲线看细节对比度。";
          if (failed > 0) {
            var failGroups = [];
            rows.forEach(function (r) { if (!r.ok || finiteNum(r.rmsspot) == null) { var k = r.field + "° / " + r.wavelength + " µm"; if (failGroups.indexOf(k) < 0) failGroups.push(k); } });
            text += "另外还有 " + failed + " 组追迹失败（" + failGroups.join("、") + "），这些不能当作通过；尤其是离轴边缘视场，说明光线很可能没能正常聚到像面上，实际边缘可能比数字显示的还要糟。";
          }
          var spotBad = failed > 0 || (ratio != null && ratio >= 2);
          if (spotBad) issues.push({ title: ratio != null && ratio >= 10 ? "光斑散得太开（最严重）" : "光斑仍然偏大", body: text, severe: failed > 0 || (ratio != null && ratio >= 4) });
          else if (ratio != null) good.push("光斑平均约为像元的 " + ratio.toFixed(1) + " 倍，大小相对接近像元量级");
        }
      } else {
        issues.push({ title: "没有点列数据", body: "这次仿真没有返回点列结果，无法判断光斑是否聚好，不能用其他指标代替。", severe: true });
      }
      var ny = finiteNum(m.mtf && m.mtf.nyquistCyclesMm);
      if (series.length) {
        var validNy = series.filter(function (q) { return finiteNum(q.atNyquist) != null; });
        var nyVals = validNy.map(function (q) { return Number(q.atNyquist); }), maxNy = nyVals.length ? Math.max.apply(null, nyVals) : null;
        var mtfText = "";
        var centerVals = [];
        if (maxNy != null) {
          mtfText += "在探测器能分辨的最高频率附近（Nyquist " + fmtNum(ny, 2, " cycles/mm") + "），所有视场里 MTF 最高为 " + maxNy.toFixed(4) + "。";
          mtfText += "MTF 可以理解成“明暗对比度还能保留多少”：1 是理想，0 是完全糊成一片。";
          if (maxNy < 0.1) mtfText += "现在最高连 0.1 都不到，细纹路和边缘基本保不住，整体对比度会非常差。";
          else if (maxNy < 0.2) mtfText += "现在最高不到 0.2，细节对比度明显不够，画面会发灰、发软。";
          else if (maxNy < 0.3) mtfText += "现在最高不足 0.3，说明细纹路的对比度余量仍然偏少，画面还不够锐利；是否算通过要以你确认的验收指标为准。";
          else mtfText += "单看最高值不算低，但还要看各个视场是否都能保持住。";
          var centerCurves = validNy.filter(function (q) { return /^视场\s*0°/.test(q.label || ""); });
          centerVals = centerCurves.map(function (q) { return Number(q.atNyquist); });
          if (centerCurves.length) {
            mtfText += "最靠中心的轴上视场，Nyquist 处 T/S 为 " + centerCurves.map(function (q) { return Number(q.atNyquist).toFixed(4); }).join(" / ") + "。";
            if (Math.max.apply(null, centerVals) < 0.15) mtfText += "轴上都已经偏低，中心画面不够清楚，这是需要优先关注的地方。";
          }
        } else {
          mtfText += "所有 MTF 曲线在 Nyquist 频率处都没有有效值，无法证明探测器最高频率附近的对比度。";
        }
        var missingNy = series.length - validNy.length;
        if (missingNy > 0) mtfText += "另外有 " + missingNy + " 条曲线在 Nyquist 处没有有效值，不能算通过。";
        var mtfBad = missingNy > 0 || maxNy == null || maxNy < 0.3 || (centerVals.length > 0 && Math.max.apply(null, centerVals) < 0.15);
        if (mtfBad) issues.push({ title: maxNy == null ? "没有有效的 Nyquist MTF" : maxNy < 0.1 ? "对比度几乎掉光（MTF 曲线）" : maxNy < 0.2 ? "对比度明显不足（MTF 曲线）" : "MTF 对比度仍然偏低", body: mtfText, severe: missingNy > 0 || maxNy == null || maxNy < 0.2 || (centerVals.length > 0 && Math.max.apply(null, centerVals) < 0.12) });
        else good.push("Nyquist 附近 MTF 最高为 " + maxNy.toFixed(4) + "，单看最高值不算低");
      } else {
        issues.push({ title: "没有 MTF 曲线", body: "没有返回调制传递函数结果，不能判断画面细节和对比度是否保得住。", severe: true });
      }
      if (okRows.length) {
        var fields = [], waves = [];
        okRows.forEach(function (r) { if (fields.indexOf(r.field) < 0) fields.push(Number(r.field)); if (waves.indexOf(r.wavelength) < 0) waves.push(Number(r.wavelength)); });
        fields.sort(function (a, b) { return a - b; }); waves.sort(function (a, b) { return a - b; });
        var trend = [];
        if (waves.length > 1) {
          var loW = waves[0], hiW = waves[waves.length - 1];
          fields.forEach(function (f) {
            var a = okRows.filter(function (r) { return Number(r.field) === f && Number(r.wavelength) === loW; })[0], b = okRows.filter(function (r) { return Number(r.field) === f && Number(r.wavelength) === hiW; })[0];
            if (a && b && Number(b.rmsspot) > Number(a.rmsspot) * 1.15) trend.push(f + "°：从 " + loW + " µm 的 " + Number(a.rmsspot).toFixed(0) + " µm 变成 " + hiW + " µm 的 " + Number(b.rmsspot).toFixed(0) + " µm");
          });
        }
        var byField = fields.map(function (f) { var a = okRows.filter(function (r) { return Number(r.field) === f; }).map(function (r) { return Number(r.rmsspot); }); return a.length ? { field: f, avg: a.reduce(function (x, y) { return x + y; }, 0) / a.length } : null; }).filter(Boolean);
        var trendText = "";
        if (trend.length) trendText += "同一视场里，波长更长时光斑明显变大（" + trend.join("；") + "），说明不同颜色（" + waves.join(" / ") + " µm）的焦点没有收在一起，色差类问题在拖后腿。";
        if (byField.length > 1 && byField[byField.length - 1].avg > byField[0].avg * 1.5) trendText += "离轴 " + byField[byField.length - 1].field + "° 的平均 RMS 点列约 " + byField[byField.length - 1].avg.toFixed(0) + " µm，比轴上 " + byField[0].avg.toFixed(0) + " µm 大很多，说明轴外像差也在明显恶化。";
        if (trendText) issues.push({ title: "视场和波长变化带来像差线索", body: trendText + "这类问题靠只拧一两个面通常很难同时压住，优化时要分别盯着轴上、轴外和多波长结果。", severe: false });
      }
      checks.filter(function (c) { return !c.ok && !/公差|热分析/.test(c.name); }).forEach(function (c) {
        var body = c.detail + "。";
        if (/边缘厚度/.test(c.name)) body += " 最薄的镜片边缘低于要求，实际加工时容易崩边，装夹和镀膜也可能更困难；这是加工可行性问题，不能为了追 MTF 就忽略。";
        else body += " 这个约束没有满足，需要先修正，不能把当前尺寸直接当成可制造方案。";
        issues.push({ title: "加工可行性不合格：" + c.name, body: body, severe: true });
      });
      var goodText = !physicalBad && good.length ? "也有做得对的地方：" + good.join("；") + "。" + (issues.length ? "所以先把火力集中在上面列出的短板上，不要因为一阶指标合格就以为成像已经过关。" : "这些是目前正常的部分。") : "";
      var nextText = "建议继续小步走：每轮只给 1–5 cycles，先看 RMS 点列和 MTF 是否继续改善，同时检查边缘厚度、空气间隔和总长。" + (ratio != null ? "目前平均光斑仍是像元的 " + ratio.toFixed(1) + " 倍；" : "") + "如果再优化几轮后光斑仍明显大于像元（例如平均仍是数倍以上），或者开始违反加工约束，就不要再靠原地微调，应回来检查起始光线分配或是否需要调整结构。增删镜片、换材料或新增非球面必须先征得你的同意。";
      if (physicalBad) issues.unshift({ title: "实体几何不可行：镜片穿模 / 厚度不成立", body: "物理实体检查发现：" + (physicalReasons.join("；") || "相邻镜片曲面在共同口径内相交或局部厚度不正") + "。这不是像差好坏的问题，而是镜片在真实空间里已经互相穿进去，根本加工不出来、也装配不进去。在消除这条硬红线之前，光斑和 MTF 的改善都不算数，更不能拿公差良率来证明“可制造”。", severe: true });
      if (physicalBad) nextText = "先停下局部像质优化，不要把更多 cycles 花在这组穿模参数上。应先调整空气间隔/曲率或换更可靠的起始结构，让每一片都有正厚度、相邻镜片真实不重叠；若需要增删镜片、换材料或新增非球面，必须先把结构改动理由报给你并征得同意。";
      var f = p.feasibility, toleranceText = "还没做公差分析：现在只是理想标称模型的结果。实际镜片有半径、厚度、材料折射率误差，还有装偏心、倾斜和温度变化，标称好不代表做得出来；目前不能声称已评估批量良率。";
      if (f && f.monteCarlo && f.monteCarlo.summary) {
        var fs = f.monteCarlo.summary;
        toleranceText = "已运行公差可行性数值预筛：" + (fs.completed || 0) + " 次有效蒙特卡洛，稳健良率 " + fmtNum(fs.robustYieldPct, 1, "%") + "，绝对规格良率 " + fmtNum(fs.specYieldPct, 1, "%") + "；这是假设公差下对当前模型的数值统计，不是供应商能力或量产承诺。";
        if (physicalBad) toleranceText += " 但当前实体几何不可行，良率数字不能当作可制造依据。";
      }
      return { issues: issues, progressText: progressText, goodText: goodText, nextText: nextText, toleranceText: toleranceText, physicalBad: physicalBad };
    }

    function PlainDiagnosis(props) {
      var state = React.useState(true), open = state[0], setOpen = state[1];
      var d = props.diagnosis;
      if (!d) return null;
      var issues = Array.isArray(d.issues) ? d.issues : [];
      var severeCount = issues.filter(function (it) { return it.severe; }).length;
      var toggle = h("button", { type: "button", "aria-expanded": open, onClick: function () { setOpen(!open); }, style: { background: open ? "#ffffff" : C.accent, color: open ? C.accent : "#ffffff", border: "1px solid " + C.accent, borderRadius: 7, padding: "7px 13px", fontWeight: 700, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" } }, open ? "收起大白话解读 ▲" : "展开大白话解读 ▼");
      var rows = open ? h("div", { style: { marginTop: 12 } },
        d.progressText ? h("div", { style: d.physicalBad ? { background: C.badSoft, border: "1px solid #f0b4ae", color: C.bad, borderRadius: 8, padding: "10px 12px", marginBottom: 9, lineHeight: 1.75, fontWeight: 600 } : { background: "#eef9f2", border: "1px solid #bce2ce", color: "#175c3b", borderRadius: 8, padding: "10px 12px", marginBottom: 9, lineHeight: 1.75, fontWeight: 600 } }, (d.physicalBad ? "⛔ " : "✓ ") + d.progressText) : null,
        issues.length ? issues.map(function (it, i) {
          var color = it.severe ? C.bad : C.warn;
          return h("div", { key: i, style: { background: "#ffffff", border: "1px solid " + (it.severe ? "#f1c9b8" : "#eed9ae"), borderLeft: "4px solid " + color, borderRadius: 8, padding: "10px 12px", marginBottom: 8 } },
            h("div", { style: { color: color, fontWeight: 800, fontSize: 15, marginBottom: 3 } }, (it.severe ? "严重问题 " : "需要重视 ") + (i + 1) + "：" + it.title),
            h("div", { style: { color: C.text, lineHeight: 1.8, fontSize: 14 } }, it.body));
        }) : h("div", { style: { background: "#eef9f2", border: "1px solid #bce2ce", color: "#175c3b", borderRadius: 8, padding: "10px 12px", lineHeight: 1.75, marginBottom: 8 } }, h("b", null, "目前结论："), "从本次仿真数据看，没有发现足以判定为严重的问题。是否正式达标仍以你的验收指标和报告为准。"),
        d.goodText ? h("div", { style: { background: "#f0faf4", border: "1px solid #bce2ce", color: "#175c3b", borderRadius: 8, padding: "9px 12px", lineHeight: 1.75, marginBottom: 8 } }, h("b", null, "先别全盘否定："), d.goodText) : null,
        h("div", { style: { background: "#f2f7ff", border: "1px solid #c7dcfa", color: "#1d477e", borderRadius: 8, padding: "10px 12px", lineHeight: 1.8, marginBottom: 8 } }, h("b", null, "接下来怎么办："), d.nextText),
        h("div", { style: { background: "#f6f7f9", border: "1px solid " + C.line, color: C.dim, borderRadius: 8, padding: "8px 12px", lineHeight: 1.75, fontSize: 13 } }, "⚠ " + d.toleranceText)) : null;
      return h("div", { style: { marginTop: 16, paddingTop: 14, borderTop: "1px dashed #d5b58a" } },
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" } },
          h("div", null, h("div", { style: { fontWeight: 800, fontSize: 16, color: C.text } }, issues.length ? "大白话解读：现在到底哪里有问题？" : "大白话解读：现在情况怎么样？"), h("div", { style: small, marginTop: 2 }, "不看公式也能懂 · 根据本次仿真数据自动生成 · " + (issues.length ? "共 " + issues.length + " 个需要重视的问题" + (severeCount ? "（" + severeCount + " 个严重）" : "") : "未发现严重问题") + " · 可手动收起")),
          toggle),
        rows);
    }

    function ResultsOverview(props) {
      var p = props.p, m = props.m || {}, fo = m.firstOrder || {}, spec = p.spec || {};
      var series = mtfSeriesOf(m), ny = finiteNum(m.mtf && m.mtf.nyquistCyclesMm);
      var hasResult = !!(series.length || m.rmsSpotUm != null || (m.spot && Array.isArray(m.spot.rows) && m.spot.rows.length));
      var geomInfo = (p.rawInspection && p.rawInspection.geometry) || {};
      var physicalBad = geomInfo.isPhysicallyRealizable === false;
      var physicalReasons = geomInfo.blockingIssues || [];
      var rows = (m.spot && Array.isArray(m.spot.rows)) ? m.spot.rows : [];
      var okRows = rows.filter(function (r) { return r.ok && finiteNum(r.rmsspot) != null; });
      var vals = okRows.map(function (r) { return Number(r.rmsspot); });
      var bestRow = okRows.slice().sort(function (a, b) { return a.rmsspot - b.rmsspot; })[0];
      var worstRow = okRows.slice().sort(function (a, b) { return b.rmsspot - a.rmsspot; })[0];
      var successes = finiteNum(m.spot && m.spot.successful), totalRuns = finiteNum(m.spot && m.spot.total);
      var nyVals = series.map(function (q) { return finiteNum(q.atNyquist); }).filter(function (v) { return v != null; });
      var bestNy = nyVals.length ? Math.max.apply(null, nyVals) : null;
      var mets = [
        ["有效焦距 EFL", fmtNum(fo.eflMm, 4, " mm"), "目标 " + fmtNum(spec.eflMm, 0, " mm") + " · 偏差 " + fmtNum(m.eflErrorPct, 3, " %")],
        ["F 数", fmtNum(fo.realFNum || fo.paraxialFNum, 4), "目标 F/" + fmtNum(spec.fNumber, 2)],
        ["总长 / BFL (mm)", fmtNum(fo.totalLengthMm, 2) + " / " + fmtNum(fo.bflMm, 2), "总长上限 " + fmtNum(spec.maxLengthMm, 0, " mm") + " · BFL=后截距"],
        ["平均 RMS 点列", fmtNum(m.rmsSpotUm, 2, " µm"), "有效 " + (successes == null ? okRows.length : successes) + " / " + (totalRuns == null ? rows.length : totalRuns) + " 组点列追迹"],
        ["MTF @ Nyquist", bestNy == null ? "无有效值" : bestNy.toFixed(4), "观测到的最佳值 · Nyquist " + fmtNum(ny, 2, " cyc/mm")]
      ];
      var dataCards = mets.map(function (x) {
        return h("div", { key: x[0], style: Object.assign({}, cell, { minWidth: 0 }) },
          h("div", { style: small }, x[0]),
          h("div", { style: { fontSize: 20, fontWeight: 800, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, title: x[1] }, x[1]),
          h("div", { style: Object.assign({}, small, { marginTop: 2 }) }, x[2]));
      });
      var diagnosis = hasResult ? buildPlainDiagnosis(p, m, series) : null;
      var verdict = null;
      if (hasResult && diagnosis) {
        var majorIssues = diagnosis.issues.filter(function (it) { return it.severe; });
        var minorIssues = diagnosis.issues.filter(function (it) { return !it.severe; });
        if (physicalBad) {
          verdict = h("div", { style: { background: C.badSoft, border: "2px solid #e89a92", color: C.bad, borderRadius: 8, padding: "11px 13px", marginBottom: 12, lineHeight: 1.7 } },
            h("b", { style: { fontSize: 15 } }, "⛔ 实体几何不可行：这个版本不能制造、不能装配，也不能作为设计交付。"),
            h("div", null, (physicalReasons.join("；") || "相邻镜片局部厚度不成立或实体发生干涉") + "。这是曲面矢高造成的真实重叠，不是“顶点间隔为正”就能通过；光斑和 MTF 再好也必须先否决此版本。"));
        } else if (majorIssues.length) {
          verdict = h("div", { style: { background: C.badSoft, border: "1px solid #f0b4ae", color: C.bad, borderRadius: 8, padding: "10px 12px", marginBottom: 12, lineHeight: 1.65 } },
            h("b", null, "当前结果仍有严重问题，不能当作已经合格可交付的镜头。"),
            h("span", null, " " + majorIssues.map(function (it) { return it.title; }).join("；") + "。往下看“大白话解读”可以知道具体差在哪里、下一步怎么做。"));
        } else if (minorIssues.length) {
          verdict = h("div", { style: { background: "#fff7e8", border: "1px solid #f0d49a", color: "#8a5a00", borderRadius: 8, padding: "10px 12px", marginBottom: 12, lineHeight: 1.65 } },
            h("b", null, "当前结果没有触发严重警报，但仍有需要重视的地方："),
            h("span", null, minorIssues.map(function (it) { return it.title; }).join("；") + "。是否正式达标仍以你的验收指标为准。"));
        } else {
          verdict = h("div", { style: { background: "#effaf3", border: "1px solid #bce2ce", color: C.good, borderRadius: 8, padding: "10px 12px", marginBottom: 12, fontWeight: 700 } }, "从本次仿真数据看，没有发现严重问题；是否正式达标仍以你的验收指标和报告为准。");
        }
      }
      var card = { background: "#ffffff", border: "1px solid " + C.line, borderRadius: 9, padding: 12 };
      var chartCard = hasResult ? h("div", { style: card },
        h("div", { style: { fontWeight: 800, marginBottom: 8 } }, "MTF 曲线（主波长 " + fmtNum(m.mtf && m.mtf.raw && m.mtf.raw.primaryWavelengthUm, 0, " µm") + "）"),
        h(MtfChart, { series: series, nyquist: ny }),
        h("div", { style: Object.assign({ marginTop: 7 }, small) }, "实线＝子午 T，虚线＝弧矢 S；同色为同一视场。红虚线是探测器 Nyquist 频率。曲线来自 FFT MTF 计算，不是 Zemax 实测。" + (m.notes ? " " + m.notes : ""))) : null;
      var spotCard = hasResult ? h("div", { style: card },
        h("div", { style: { fontWeight: 800, marginBottom: 3 } }, "点列半径矩阵"),
        h("div", { style: Object.assign({ marginBottom: 9 }, small) }, "各视场 × 波长的 RMS 点列半径" + (bestRow && worstRow ? "；最好 " + Number(bestRow.rmsspot).toFixed(0) + " µm（" + bestRow.field + "° / " + bestRow.wavelength + " µm），最差有效 " + Number(worstRow.rmsspot).toFixed(0) + " µm" : "") + "。"),
        h(SpotMatrix, { rows: rows, unit: m.spot && m.spot.unit || "µm", pitchUm: spec.pitchUm })) : null;
      var layoutCard = hasResult ? h("div", { style: card },
        h("div", { style: { fontWeight: 800, marginBottom: 6 } }, "当前镜头结构示意"),
        physicalBad ? h("div", { style: { background: C.badSoft, border: "1px solid #f0b4ae", color: C.bad, borderRadius: 6, padding: "7px 9px", marginBottom: 7, fontSize: 12.5, lineHeight: 1.7 } }, "⛔ 几何检查：实体干涉/厚度不成立，示意图里的重叠不是绘图错误：" + (physicalReasons.join("；") || "请以曲面矢高计算结果为准")) : null,
        h(LensLayout, { surfaces: p.rawInspection && p.rawInspection.surfaces || [], lenses: p.rawInspection && p.rawInspection.geometry && p.rawInspection.geometry.lenses || [], geometry: p.rawInspection && p.rawInspection.geometry || {} })) : null;
      var checksCard = hasResult ? h("div", { style: card },
        h("div", { style: { fontWeight: 800, marginBottom: 7 } }, "目标与制造可行性检查"),
        (p.checks || []).length ? p.checks.map(function (c, i) {
          var pending = c.pending === true || /公差|热分析/.test(c.name);
          return h("div", { key: i, style: { display: "flex", gap: 8, alignItems: "flex-start", padding: "5px 0", borderBottom: i === p.checks.length - 1 ? "none" : "1px solid #edf1f6" } },
            h("span", { style: { flex: "0 0 auto", color: c.ok ? C.good : pending ? C.dim : C.bad, fontWeight: 800 } }, c.ok ? "✓" : pending ? "○" : "✕"),
            h("div", null, h("b", { style: { color: c.ok ? C.good : pending ? C.warn : C.bad } }, c.name), h("div", { style: small }, c.detail)));
        }) : h("div", { style: small }, "暂无检查结果。")) : null;
      var headerRow = h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" } },
        h("div", null, h("h3", { style: { margin: 0 } }, "仿真结果总览"), h("div", { style: small }, hasResult ? "来源：Optiland · " + (m.timestamp || "") + " · 数值光线追迹，不是 Zemax 结果" : "还没有仿真结果。点击上方“② 运行仿真（MTF + 点列）”后，结果会直接汇总到这里。")),
        hasResult ? h("span", { style: physicalBad ? { background: C.badSoft, color: C.bad, borderRadius: 99, padding: "4px 11px", fontSize: 12, fontWeight: 700 } : { background: C.accentSoft, color: C.accent, borderRadius: 99, padding: "4px 11px", fontSize: 12, fontWeight: 700 } }, physicalBad ? "⛔ 实体几何不可行" : "✅ 已有仿真数据") : h("span", { style: { background: C.soft, color: C.dim, borderRadius: 99, padding: "4px 11px", fontSize: 12 } }, "待仿真"));
      var body = hasResult ? h("div", null,
        verdict,
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(155px,1fr))", gap: 9, marginBottom: 14 } }, dataCards),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(330px,1fr))", gap: 14, alignItems: "start" } }, chartCard, spotCard),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(290px,1fr))", gap: 14, marginTop: 14, alignItems: "start" } }, layoutCard, checksCard)) : null;
      return h("div", { key: "overview", style: Object.assign({}, box, { borderColor: hasResult ? "#9ec5ff" : C.line, boxShadow: hasResult ? "0 5px 22px rgba(23,105,224,.08)" : "none" }) }, headerRow, body, diagnosis ? h(PlainDiagnosis, { key: "plain-diagnosis", diagnosis: diagnosis }) : null);
    }

    // ---------------------------------------------------------------------
    // Manual Zemax entry sheet.  This is deliberately a read-only view of
    // the current Optiland model: it does not write a .zos file and does not
    // claim ZOS-API access.  Values are formatted only for human data entry.
    // ---------------------------------------------------------------------
    var ZEMAX_GLASS = { "GE": "GERMANIUM", "ZNSE": "ZNSE" };
    var numCell = { border: "none", borderBottom: "1px dashed #b8c7da", background: "transparent", color: C.text, padding: "2px 3px", fontFamily: "Consolas, monospace", fontSize: 13, cursor: "copy", whiteSpace: "nowrap" };
    function zemaxGlassName(material) {
      var up = String(material || "").toUpperCase();
      if (!up || up === "AIR") return "";
      return ZEMAX_GLASS[up] || up;
    }
    function fixed6(value, empty) {
      return (value == null || !isFinite(Number(value))) ? (empty || "—") : Number(value).toFixed(6);
    }
    function zemaxRows(p) {
      if (!p || !p.rawInspection || !Array.isArray(p.rawInspection.surfaces) || !p.rawInspection.surfaces.length) return null;
      var raw = p.rawInspection;
      var stopIndex = raw.stopSurface == null ? 1 : Number(raw.stopSurface);
      var rounds = Array.isArray(p.rounds) ? p.rounds : [];
      var versionLabel = rounds.length ? "第 " + rounds[rounds.length - 1].n + " 轮优化后的模型" : "建模基线";
      var rows = raw.surfaces.map(function (s) {
        var isObj = !!s.isObject, isImg = !!s.isImage, isStop = !isObj && !isImg && Number(s.index) === stopIndex;
        var rNum = s.radius == null ? null : Number(s.radius);
        var tNum = s.thickness == null ? null : Number(s.thickness);
        var materialCopy = (isObj || isImg) ? "" : zemaxGlassName(s.material);
        return {
          index: s.index,
          isObj: isObj, isImg: isImg, isStop: isStop,
          rowLabel: isObj ? "0 · OBJ" : isImg ? String(s.index) + " · IMA" : isStop ? String(s.index) + " · STO" : String(s.index),
          type: isObj ? "物面" : isImg ? "像面" : "标准面",
          comment: s.comment || (isObj ? "OBJ" : isImg ? "IMA" : ""),
          radiusDisplay: (rNum == null || !isFinite(rNum)) ? "∞" : rNum.toFixed(6),
          radiusCopy: (rNum == null || !isFinite(rNum)) ? "无限" : rNum.toFixed(6),
          radiusCopyValue: (rNum == null || !isFinite(rNum)) ? null : rNum.toFixed(6),
          thicknessDisplay: isImg ? "—" : (tNum == null || !isFinite(tNum)) ? "∞" : tNum.toFixed(6),
          thicknessCopy: isImg ? "—" : (tNum == null || !isFinite(tNum)) ? "无限" : tNum.toFixed(6),
          thicknessCopyValue: (isImg || tNum == null || !isFinite(tNum)) ? null : tNum.toFixed(6),
          materialCopy: materialCopy,
          materialDisplay: materialCopy || ((isObj || isImg) ? "—" : "空气（留空）"),
          semiDisplay: s.semiDiameter == null ? "—" : Number(s.semiDiameter).toFixed(6),
          semiCopyValue: s.semiDiameter == null ? null : Number(s.semiDiameter).toFixed(6),
          conicDisplay: fixed6(s.conic, "0.000000")
        };
      });
      var waves = (raw.wavelengthsUm || []).map(function (w) { return Number(w); });
      var fields = (raw.fieldsDeg || []).map(function (v) { return Number(v); });
      var primary = raw.primaryWavelengthUm == null ? null : Number(raw.primaryWavelengthUm);
      var spec = p.spec || {};
      return {
        raw: raw, rows: rows, waves: waves, fields: fields, primary: primary,
        stopIndex: stopIndex, versionLabel: versionLabel,
        apertureMm: spec.apertureMm == null ? null : Number(spec.apertureMm),
        firstOrder: raw.firstOrder || (p.measurements && p.measurements.firstOrder) || {}
      };
    }
    function zemaxInputText(p) {
      var x = zemaxRows(p);
      if (!x) return "";
      var lines = [];
      var epd = x.apertureMm == null ? "按项目规格" : x.apertureMm.toFixed(6) + " mm";
      lines.push("Zemax 2024 R1 中文界面｜手工照抄数据单");
      lines.push("来源：Optiland 当前模型（" + x.versionLabel + "）——不是 .zos 文件，不是 Zemax 自动导入或 Zemax 实测结果。");
      lines.push("项目：" + (p.title || p.slug || ""));
      lines.push("");
      lines.push("【① 左边｜系统选项 → 系统孔径】");
      lines.push("孔径类型：入瞳直径");
      lines.push("孔径值：" + epd);
      lines.push("以下按你截图保持默认不改：切趾类型=均匀；净口径余量 毫米=0.0；净口径余量 %=0.0；全局坐标参考面=1；半口径快速计算=勾选；远心物空间/无焦像空间/在更新时迭代求解/检查渐变折射率元件口径=不勾选。");
      lines.push("光阑面：序号 " + x.stopIndex + "，即镜头数据中“光阑”所在的表面。");
      lines.push("");
      lines.push("【视场】点左侧“设置”或“打开视场数据编辑器”；X 全为 0，权重全为 1.000：");
      x.fields.forEach(function (f, i) { lines.push("  " + (i + 1) + ". X = 0.000000    Y = " + f.toFixed(6) + "    权重 = 1.000"); });
      lines.push("");
      lines.push("【波长】点左侧“设置”；权重全为 1.000：");
      x.waves.forEach(function (w, i) { var pri = w === x.primary; lines.push("  " + (i + 1) + ". " + w.toFixed(6) + " µm    权重 = 1.000" + (pri ? "    ★ 主波长" : "")); });
      lines.push("");
      lines.push("【② 右边｜镜头数据】先把 0/1/2 三行扩成 0–7 八行：在“像面”前插入 5 个面。第 1 行保持光阑，表面 1–6 保持“标准面”。");
      lines.push(["序号", "表面类型", "标注", "曲率半径", "厚度", "材料", "膜层", "净口径", "延伸区", "机械半直径", "圆锥系数", "TCE x 1E-6"].join("\t"));
      x.rows.forEach(function (r) {
        var isEnd = r.isObj || r.isImg;
        var typeLabel = r.isObj ? "物面 · 标准面" : r.isImg ? "像面 · 标准面" : r.isStop ? "光阑 · 标准面" : "标准面";
        var radius = isEnd ? "∞（不用填）" : r.radiusCopyValue;
        var thick = r.isObj ? "∞（不用填）" : r.isImg ? "—" : r.thicknessCopyValue;
        var mat = isEnd ? "（留空）" : (r.materialCopy || "（留空）");
        lines.push([String(r.index), typeLabel, isEnd ? "" : r.comment, radius, thick, mat, "（不填）", isEnd ? "—" : r.semiCopyValue, "（不填）", "（不填）", isEnd ? "—" : r.conicDisplay, "—"].join("\t"));
      });
      lines.push("");
      lines.push("【照抄规则】");
      lines.push("• 只改：曲率半径、厚度、材料。表面 1–6 的圆锥系数保持 0 或填 0.000000。净口径可选。");
      lines.push("• 膜层、延伸区、机械半直径、TCE x 1E-6 全部保持软件默认，不用改。");
      lines.push("• 材料只填：第 1、5 行 GERMANIUM；第 3 行 ZNSE。第 2、4、6 行留空就是空气，不要输入 AIR；OBJ、像面不填材料。");
      lines.push("• 你截图左侧当前玻璃库是 SCHOTT；若输入 GERMANIUM / ZNSE 时提示找不到，请把当前玻璃库切到含红外材料的目录（如 INFRARED）再输入。");
      lines.push("• 净口径：想最省事就保留 Zemax 默认，让它自己算；若要和 Optiland 固定成同一口径，先把净口径列的求解类型设为 Fixed，再照表中数值填。");
      lines.push("• 不要输入中文“无限”：OBJ/像面的 ∞ 保持软件默认，或不用改它们。");
      var fo = (p.measurements && p.measurements.firstOrder) || x.firstOrder || {};
      lines.push("");
      lines.push("【完成后的核对值（Optiland 当前模型，不是 Zemax 实测）】");
      lines.push("EFL ≈ " + fmtNum(fo.eflMm, 4, " mm") + "；F/# ≈ " + fmtNum(fo.realFNum || fo.paraxialFNum, 4) + "；ENPD ≈ " + epd + "；总长 ≈ " + fmtNum(fo.totalLengthMm, 3, " mm") + "；BFL ≈ " + fmtNum(fo.bflMm, 3, " mm") + "。以 Zemax 实际追迹为准。");
      return lines.join("\n");
    }

    function ZemaxEntry(props) {
      var p = props.p;
      var copiedState = React.useState(""), copied = copiedState[0], setCopied = copiedState[1];
      var zmxState = React.useState({ busy: false, msg: "", err: "" }), zmx = zmxState[0], setZmx = zmxState[1];
      var x = zemaxRows(p);
      if (!x) return h("div", { key: "zemax-empty", style: box }, h("h3", { style: { marginTop: 0 } }, "Zemax 中文界面照抄单"), h("div", { style: small }, "还没有已建模的表面数据。先到“③ 建模与优化”完成建模和仿真，再回来查看可照抄的数值。"));
      function copyText(label, text) {
        var done = function () { setCopied(label); };
        var fail = function (e) { setCopied("复制失败：" + (e && e.message ? e.message : "请手动选中文本复制")); };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(fail);
            return;
          }
          var ta = document.createElement("textarea");
          ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
          document.body.appendChild(ta); ta.select();
          var ok = document.execCommand("copy");
          document.body.removeChild(ta);
          if (ok) done(); else fail(new Error("浏览器不允许剪贴板访问"));
        } catch (e) { fail(e); }
      }
      // User-verified OpticStudio 2024 R1 paste behaviour: a column paste does
      // not replace the object row, so the clipboard must carry surfaces 1..6
      // only (no heading line, no object row, no image row).
      function columnText(key) {
        return x.rows.filter(function (r) { return !r.isObj && !r.isImg; }).map(function (r) { return r[key] != null ? String(r[key]) : ""; }).join("\r\n");
      }
      function exportNativeZmx() {
        setZmx({ busy: true, msg: "", err: "" });
        fetch(API + "/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "export-zmx" }) }).then(function (r) { return r.json(); }).then(function (j) {
          if (!j.ok) throw new Error(j.error || "导出失败");
          var txt = j.text, bytes = new Uint8Array(2 + txt.length * 2); bytes[0] = 255; bytes[1] = 254;
          for (var i = 0; i < txt.length; i++) { var c = txt.charCodeAt(i); bytes[2 + i * 2] = c & 255; bytes[3 + i * 2] = c >> 8; }
          var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" })); a.download = j.filename || (p.slug || "design") + ".zmx"; a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
          setZmx({ busy: false, msg: "原生 ZMX 已生成并下载：" + j.path, err: "" });
        }).catch(function (e) { setZmx({ busy: false, msg: "", err: "生成原生 ZMX 失败：" + (e && e.message ? e.message : String(e)) }); });
      }
      var m = (p && p.measurements) || {};
      var fo = (m && m.firstOrder) || x.firstOrder || {};
      var epd = x.apertureMm == null ? "—" : x.apertureMm.toFixed(6);
      var skipStyle = { color: "#8b97a8", fontSize: 11 };
      function skip(label) { return h("span", { style: skipStyle }, label || "不填"); }
      var smallCopyBtn = Object.assign({}, btn2, { padding: "5px 10px", fontSize: 12, marginRight: 6, marginTop: 6 });
      function copyBtn(label, text, key) {
        return h("button", { key: key || label, type: "button", style: smallCopyBtn, onClick: function () { copyText(label, text); } }, "复制" + label);
      }
      function numericCell(text, label) {
        if (text == null) return skip("—");
        return h("button", { type: "button", style: Object.assign({}, numCell, { fontSize: 12, padding: "1px 2px" }), title: "点击复制：" + label + " = " + text, onClick: function () { copyText(label + " = " + text, text); } }, text);
      }

      var currentRms = finiteNum(m.rmsSpotUm);
      var zmxBtn = h("button", { type: "button", disabled: zmx.busy, style: Object.assign({}, btn, { background: C.good }), onClick: exportNativeZmx }, zmx.busy ? "正在生成原生 .zmx…" : "下载原生 Zemax .zmx（推荐）");
      var copyAllBtn = h("button", { type: "button", style: btn2, onClick: function () { copyText("说明单（仅供阅读，不是表格粘贴数据）", zemaxInputText(p)); } }, "复制说明单（只读）");
      var downloadBtn = h("button", { type: "button", style: btn2, onClick: function () { var b = new Blob([zemaxInputText(p)], { type: "text/plain;charset=utf-8" }); var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = (p.slug || "zemax") + "-说明单.txt"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); } }, "下载 .txt 说明单");
      var copiedBox = copied ? h("div", { style: { marginTop: 8, color: C.good, background: "#effaf3", border: "1px solid #bce2ce", borderRadius: 6, padding: "6px 10px", fontSize: 13, wordBreak: "break-word" } }, "✓ 已复制：" + copied) : null;
      var zmxBox = zmx.msg ? h("div", { style: { marginTop: 8, color: C.good, background: "#effaf3", border: "1px solid #bce2ce", borderRadius: 6, padding: "6px 10px", fontSize: 13, wordBreak: "break-word" } }, "✓ " + zmx.msg + "　请直接在 OpticStudio 用“文件 → 打开”打开它，不要再手工粘贴。") : zmx.err ? h("div", { style: { marginTop: 8, color: C.bad, background: C.badSoft, border: "1px solid #f0b4ae", borderRadius: 6, padding: "6px 10px", fontSize: 13 } }, zmx.err) : null;
      var nativeBanner = h("div", { style: { marginTop: 9, background: "#effaf3", border: "1px solid #bce2ce", color: "#175c3b", borderRadius: 8, padding: "8px 11px", lineHeight: 1.7, fontSize: 13 } },
        h("b", null, "推荐走原生文件，不再手工粘贴："), "点右上角“下载原生 Zemax .zmx（推荐）”，然后在项目文件夹里认准突出命名的 ", h("code", null, "【最新版】<项目名>_第N轮.zmx"), "，直接在 OpticStudio 里“文件 → 打开”。每次导出只保留一份这样的最新版文件，并同步保存到项目目录与下载目录。这个导出文件已按你安装的 OpticStudio 2024 R1 做过实际打开验证：表面 1/3/5 的材料、3 条视场、3 个波长与光阑都会直接落到正确行。页面下方的手工照抄与按列复制仅作备用核对。", zmxBox);
      var warningBox = h("div", { style: { marginTop: 9, background: C.warnSoft, border: "1px solid #eed9ae", color: "#7a4b00", borderRadius: 8, padding: "8px 11px", lineHeight: 1.7, fontSize: 13 } },
        h("b", null, "照抄规则："), "只改表里带下划线的数字和材料；写着“留空 / 不填 / 不改”的格子全部跳过。",
        h("div", { style: { marginTop: 3 } }, "数据来源：Optiland " + x.versionLabel + (currentRms == null ? "" : "，平均 RMS 点列 " + currentRms.toFixed(2) + " µm、仍属未达标中间模型") + "。这是按你截图的 Zemax 2024 R1 中文界面整理的人工照抄单，不是 .zos 文件，也不是 Zemax 实测结果；最终以 Zemax 实际追迹为准。"));

      var headerCard = h("div", { style: Object.assign({}, box, { borderColor: "#9ec5ff", boxShadow: "0 5px 22px rgba(23,105,224,.08)" }) },
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" } },
          h("div", null, h("h3", { style: { margin: 0 } }, "Zemax 2024 R1 中文界面｜照抄数据单"), h("div", { style: Object.assign({ marginTop: 4 }, small) }, "对应你截图：左边“系统选项”按 ① 设；右边“镜头数据”按 ② 的列顺序填。")),
          h("div", null, zmxBtn, h("div", { style: { marginTop: 6 } }, copyAllBtn, downloadBtn))),
        nativeBanner, copiedBox, warningBox);

      var zedPanel = { background: "#ffffff", border: "1px solid #c8d1dd", borderRadius: 6, overflow: "hidden" };
      var zedTitle = { background: "#eef2f7", borderBottom: "1px solid #c8d1dd", padding: "6px 10px", fontWeight: 800, fontSize: 13, color: "#1e2c3f" };
      var zedTd = { padding: "4px 6px", borderBottom: "1px solid #e6ebf1", fontSize: 12, whiteSpace: "nowrap", verticalAlign: "middle" };
      var zedTh = { padding: "5px 6px", borderBottom: "1px solid #b8c3d0", fontSize: 12, fontWeight: 700, color: "#2d3e54", background: "#f1f4f8", textAlign: "left", whiteSpace: "nowrap" };
      function settingLine(label, valNode, muted) {
        return h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "4px 0", borderBottom: "1px solid #edf0f4", fontSize: 12, color: muted ? C.dim : C.text } },
          h("span", null, label), h("span", { style: { fontWeight: muted ? 500 : 700, whiteSpace: "nowrap" } }, valNode));
      }
      var aperturePanel = h("div", { style: zedPanel },
        h("div", { style: zedTitle }, "系统孔径（左边“系统选项”里）"),
        h("div", { style: { padding: "5px 10px 8px" } },
          settingLine("孔径类型", "入瞳直径", false),
          settingLine("孔径值", numericCell(epd, "孔径值"), false),
          settingLine("切趾类型", "均匀（不改）", true),
          settingLine("净口径余量 毫米", "0.0（不改）", true),
          settingLine("净口径余量 %", "0.0（不改）", true),
          settingLine("全局坐标参考面", "1（不改）", true),
          h("div", { style: { marginTop: 6, fontSize: 11, lineHeight: 1.65, color: C.dim } }, "□ 远心物空间　□ 无焦像空间　☑ 半口径快速计算　□ 检查渐变折射率元件口径", h("br"), "这些复选框按你截图保持默认，不用改。")));

      var fieldRows = x.fields.map(function (f, i) {
        return h("tr", { key: i },
          h("td", { style: Object.assign({}, zedTd, { color: C.dim }) }, String(i + 1)),
          h("td", { style: zedTd }, numericCell("0.000000", "视场 " + (i + 1) + " X")),
          h("td", { style: zedTd }, numericCell(f.toFixed(6), "视场 " + (i + 1) + " Y")),
          h("td", { style: zedTd }, numericCell("1.000", "视场 " + (i + 1) + " 权重")));
      });
      var fieldsPanel = h("div", { style: zedPanel },
        h("div", { style: zedTitle }, "视场（左边“视场” → 设置）"),
        h("div", { style: { padding: "5px 9px 0", fontSize: 11, color: C.dim } }, "点“设置”或“打开视场数据编辑器”；把默认的 1 个视场改成 3 行。类型选角度；X 全 0；权重 1。"),
        h("table", { style: { width: "100%", borderCollapse: "collapse", marginTop: 4 } },
          h("thead", null, h("tr", null, ["#", "X 角度 (°)", "Y 角度 (°)", "权重"].map(function (t) { return h("th", { key: t, style: zedTh }, t); }))),
          h("tbody", null, fieldRows)));

      var waveRows = x.waves.map(function (w, i) {
        var pri = w === x.primary;
        return h("tr", { key: i, style: { background: pri ? "#fff8e8" : "#ffffff" } },
          h("td", { style: Object.assign({}, zedTd, { color: C.dim }) }, String(i + 1)),
          h("td", { style: zedTd }, numericCell(w.toFixed(6), "波长 " + (i + 1))),
          h("td", { style: zedTd }, numericCell("1.000", "波长 " + (i + 1) + " 权重")),
          h("td", { style: Object.assign({}, zedTd, { color: pri ? C.warn : C.dim, fontWeight: pri ? 800 : 400 }) }, pri ? "★ 主波长" : "—"));
      });
      var wavesPanel = h("div", { style: zedPanel },
        h("div", { style: zedTitle }, "波长（左边“波长” → 设置）"),
        h("div", { style: { padding: "5px 9px 0", fontSize: 11, color: C.dim } }, "点“设置”，把默认的 1 个波长改成 3 个；单位 µm，权重 1；10.000000 设为主波长。"),
        h("table", { style: { width: "100%", borderCollapse: "collapse", marginTop: 4 } },
          h("thead", null, h("tr", null, ["#", "波长 (µm)", "权重", "Primary"].map(function (t) { return h("th", { key: t, style: zedTh }, t); }))),
          h("tbody", null, waveRows)));

      var settingsCard = h("div", { style: box },
        h("h3", { style: { marginTop: 0 } }, "① 左边｜系统选项：先改这三块"),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 10, alignItems: "start" } }, aperturePanel, fieldsPanel, wavesPanel));

      function surfaceTypeNode(r) {
        var base = { fontWeight: 600 };
        var tail = h("span", { style: { fontWeight: 400, color: C.dim } }, " 标准面");
        if (r.isObj) return h("span", { style: base }, "物面", tail);
        if (r.isImg) return h("span", { style: base }, "像面", tail);
        if (r.isStop) return h("span", { style: base }, h("span", { style: { color: C.warn, fontWeight: 800 } }, "光阑"), " 标准面");
        return "标准面";
      }
      var ldeThStyle = Object.assign({}, zedTh, { padding: "5px 3px", fontSize: 11, textAlign: "center", borderRight: "1px solid #d6dde7", whiteSpace: "normal" });
      var ldeTd = Object.assign({}, zedTd, { padding: "4px 3px", fontSize: 12, borderRight: "1px solid #edf1f5", textAlign: "center", overflowWrap: "anywhere" });
      var ldeColWidths = ["3.5%", "7%", "16%", "10%", "8.5%", "9.5%", "5%", "9%", "4.5%", "8.5%", "9%", "9.5%"];
      var ldeRows = x.rows.map(function (r) {
        var isEnd = r.isObj || r.isImg;
        var rowBg = r.isStop ? "#fff8e8" : isEnd ? "#f4f6f9" : (r.index % 2 === 0 ? "#ffffff" : "#fbfcfe");
        var commentNode = isEnd ? skip("—") : h("span", { style: { color: C.dim } }, r.comment || "—");
        var radNode = isEnd ? skip("∞ 不用填") : numericCell(r.radiusCopyValue, "序号 " + r.index + " 曲率半径");
        var thickNode = r.isObj ? skip("∞ 不用填") : r.isImg ? skip("—") : numericCell(r.thicknessCopyValue, "序号 " + r.index + " 厚度");
        var matNode = isEnd ? skip("留空") : (r.materialCopy ? numericCell(r.materialCopy, "序号 " + r.index + " 材料") : skip("留空"));
        var semiNode = isEnd ? skip("—") : (r.semiCopyValue == null ? skip("可选") : numericCell(r.semiCopyValue, "序号 " + r.index + " 净口径（可选）"));
        var conicNode = isEnd ? skip("—") : numericCell(r.conicDisplay, "序号 " + r.index + " 圆锥系数");
        return h("tr", { key: r.index, style: { background: rowBg } },
          h("td", { style: Object.assign({}, ldeTd, { color: C.dim, fontWeight: 700 }) }, String(r.index)),
          h("td", { style: Object.assign({}, ldeTd, { textAlign: "left", color: "#1e2c3f" }) }, surfaceTypeNode(r)),
          h("td", { style: Object.assign({}, ldeTd, { textAlign: "left", whiteSpace: "normal" }) }, commentNode),
          h("td", { style: ldeTd }, radNode),
          h("td", { style: ldeTd }, thickNode),
          h("td", { style: Object.assign({}, ldeTd, { textAlign: "left" }) }, matNode),
          h("td", { style: ldeTd }, isEnd ? skip("—") : skip("不填")),
          h("td", { style: ldeTd }, semiNode),
          h("td", { style: ldeTd }, isEnd ? skip("—") : skip("不填")),
          h("td", { style: ldeTd }, isEnd ? skip("—") : skip("不填")),
          h("td", { style: ldeTd }, conicNode),
          h("td", { style: ldeTd }, isEnd ? skip("—") : skip("不填")));
      });
      var ldeTable = h("table", { style: { width: "100%", tableLayout: "fixed", borderCollapse: "collapse", color: C.text, fontSize: 12, background: "#ffffff" } },
        h("colgroup", null, ldeColWidths.map(function (w, i) { return h("col", { key: i, style: { width: w } }); })),
        h("thead", null, h("tr", null, ["序号", "表面类型", "标注", "曲率半径", "厚度", "材料", "膜层", "净口径", "延伸区", "机械半直径", "圆锥系数", "TCE x 1E-6"].map(function (t) { return h("th", { key: t, style: ldeThStyle }, t); }))),
        h("tbody", null, ldeRows));

      var colButtons = h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", marginTop: 2 } },
        copyBtn("曲率半径列（仅表面 1–6）", columnText("radiusCopyValue"), "col-r"),
        copyBtn("厚度列（仅表面 1–6）", columnText("thicknessCopyValue"), "col-t"),
        copyBtn("材料列（仅表面 1–6）", columnText("materialCopy"), "col-m"),
        copyBtn("圆锥系数列（仅表面 1–6）", columnText("conicDisplay"), "col-k"),
        copyBtn("净口径列（仅表面 1–6，可选）", columnText("semiCopyValue"), "col-sd"),
        h("span", { style: { fontSize: 12, color: C.dim, marginTop: 6 } }, "已按你确认的 Zemax 粘贴规则改为：剪贴板只含表面 1–6 的数据，不含列标题、不含物面、不含像面；先选中从表面 1 开始的对应列，再 Ctrl+V。仍建议直接用上面的原生 .zmx。"));
      var ldeNotes = h("div", { style: Object.assign({ marginTop: 9 }, small) },
        h("div", null, "• ", h("b", null, "只填这三列："), "曲率半径、厚度、材料。表面 1–6 的圆锥系数保持 0 或填 0.000000。"),
        h("div", null, "• ", h("b", null, "材料："), "第 1、5 面填 GERMANIUM，第 3 面填 ZNSE；第 2、4、6 面留空就是空气，不要输入 AIR；OBJ 和像面不填。"),
        h("div", { style: { color: "#7a4b00", background: "#fff8e8", border: "1px solid #eed9ae", borderRadius: 6, padding: "6px 9px", marginTop: 6 } },
          h("b", null, "你截图左边“材料库”当前是 SCHOTT："), "本设计用的是红外材料 GERMANIUM / ZNSE。若输入后提示找不到玻璃，点左侧材料库，把当前玻璃库切到含红外材料的目录（例如 INFRARED）后再填，不要改成别的材料。"),
        h("div", null, "• ", h("b", null, "膜层 / 延伸区 / 机械半直径 / TCE x 1E-6："), "保留你截图里的默认，全部不用填。"),
        h("div", null, "• ", h("b", null, "净口径是可选列："), "最省事是保留 Zemax 默认，让它自己算；如果要和 Optiland 用同一口径，先把该列求解类型设为 Fixed，再照蓝色数字填。"),
        h("div", null, "• ", h("b", null, "不要输入“∞”或中文“无限”："), "OBJ 和像面的无限半径保持软件默认即可。"));
      var ldeCard = h("div", { style: box },
        h("h3", { style: { marginTop: 0 } }, "② 右边｜镜头数据：完全按你屏幕上的列顺序照抄"),
        h("div", { style: small }, "你截图现在只有 0 物面 / 1 光阑 / 2 像面 三行：先在“像面”之前插入 5 个面，凑成 0–7 八行；第 1 行保持光阑，表面 1–6 保持“标准面”。然后按下列顺序从左到右填。"),
        colButtons,
        h("div", { style: { overflowX: "auto", marginTop: 4, border: "1px solid #c8d1dd", borderRadius: 6 } }, ldeTable),
        ldeNotes);

      var guideItems = [
        ["左边 · 系统孔径", "孔径类型选“入瞳直径”，孔径值填 " + epd + "；其余切趾、余量、坐标参考面和复选框照你截图不动。"],
        ["左边 · 视场和波长", "分别点“设置”，把默认的 1 项改成上表 3 项；10.000000 µm 点成 Primary（主波长）。"],
        ["右边 · 先把行数凑够", "在“像面”前插入 5 个面，变成 0–7 八行；第 1 行保持光阑，1–6 行表面类型保持“标准面”。"],
        ["右边 · 按列照抄", "只照抄曲率半径、厚度、材料、圆锥系数（1–6 行都是 0）；净口径可选；膜层 / 延伸区 / 机械半直径 / TCE 不填。"],
        ["左边 · 材料库", "当前 SCHOTT 找不到 GERMANIUM / ZNSE 时，切到含红外材料的目录（如 INFRARED）再填。"],
        ["完成后 · 核对右下角", "EFL ≈ " + fmtNum(fo.eflMm, 4, " mm") + "；F/# ≈ " + fmtNum(fo.realFNum || fo.paraxialFNum, 4) + "；ENPD ≈ " + epd + "；TOTR ≈ " + fmtNum(fo.totalLengthMm, 3, " mm") + "。然后看 Analysis → 2D Layout / Spot Diagram / MTF。"]
      ];
      var guideRows = guideItems.map(function (a, i) {
        return h("div", { key: i, style: { display: "grid", gridTemplateColumns: "26px 170px 1fr", gap: 8, padding: "5px 0", borderBottom: "1px solid #e7edf4", alignItems: "start", fontSize: 13 } },
          h("span", { style: { width: 21, height: 21, borderRadius: "50%", background: C.accentSoft, color: C.accent, display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 12 } }, String(i + 1)),
          h("b", null, a[0]), h("span", { style: { color: C.text, lineHeight: 1.65 } }, a[1]));
      });
      var guideCard = h("div", { style: box },
        h("h3", { style: { marginTop: 0 } }, "③ 按这个顺序照抄，不用理解公式"),
        h("div", null, guideRows),
        h("div", { style: Object.assign({ marginTop: 9 }, small) }, "核对值来自 Optiland 当前模型；Zemax 的材料库版本、折射率模型和口径求解可能带来小幅差别，最终以 Zemax 实际追迹为准，不要为了凑数去改参数。"));

      return h("div", { key: "zemax-entry" }, headerCard, settingsCard, ldeCard, guideCard);
    }

    function stopRowComment(rows, index) {
      var r = (rows || []).filter(function (q) { return q.isStop && q.index === index; })[0];
      return r ? r.comment : "";
    }

    function FeasHistogram(props) {
      var W = 500, H = 170, L = 40, R = 12, T = 10, B = 30;
      var vals = (props.values || []).map(Number).filter(function (v) { return isFinite(v); });
      var limit = finiteNum(props.limit);
      if (!vals.length) return h("div", { style: Object.assign({}, box, small) }, "没有可绘制的有效样本（全部追迹失败或未完成）。");
      var nums = limit == null ? vals.slice() : vals.concat([limit]);
      var lo = Math.min.apply(null, nums), hi = Math.max.apply(null, nums);
      if (hi === lo) { hi = lo + Math.max(Math.abs(lo) * 0.08, 0.01); lo = lo - Math.max(Math.abs(lo) * 0.08, 0.01); }
      var span = hi - lo, pad = span * 0.06; lo -= pad; hi += pad; span = hi - lo;
      var bins = 12, counts = [], j;
      for (j = 0; j < bins; j++) counts.push(0);
      vals.forEach(function (v) { var k = Math.min(bins - 1, Math.max(0, Math.floor((v - lo) / span * bins))); counts[k]++; });
      var maxC = Math.max.apply(null, counts) || 1;
      var x = function (v) { return L + (v - lo) / span * (W - L - R); };
      var bw = (W - L - R) / bins;
      var shapes = [];
      counts.forEach(function (c, i) {
        var bh = c / maxC * (H - T - B);
        shapes.push(h("rect", { key: "b" + i, x: L + i * bw + 1, y: H - B - bh, width: Math.max(1, bw - 2), height: Math.max(0, bh), rx: 2, fill: props.color || C.accent, fillOpacity: 0.78 }));
        if (c) shapes.push(h("text", { key: "c" + i, x: L + (i + 0.5) * bw, y: H - B - bh - 3, fontSize: 10, textAnchor: "middle", fill: C.dim }, String(c)));
      });
      shapes.push(h("line", { key: "axis", x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: C.line, strokeWidth: 1 }));
      [lo + pad, (lo + hi) / 2, hi - pad].forEach(function (v, i) { shapes.push(h("text", { key: "x" + i, x: x(v), y: H - 10, fontSize: 11, textAnchor: i === 0 ? "start" : i === 2 ? "end" : "middle", fill: C.dim }, Number(v).toFixed(props.digits == null ? 2 : props.digits))); });
      if (limit != null) {
        var lx = x(limit);
        shapes.push(h("line", { key: "lim", x1: lx, x2: lx, y1: T - 4, y2: H - B, stroke: C.bad, strokeWidth: 2, strokeDasharray: "4 3" }));
        shapes.push(h("text", { key: "limt", x: lx, y: T + 6, fontSize: 11, fontWeight: 700, textAnchor: props.limitLeft ? "start" : "middle", fill: C.bad }, (props.limitLabel || "门槛") + " " + limit.toFixed(props.digits == null ? 2 : props.digits)));
      }
      return h("div", { style: { minWidth: 0 } }, h("div", { style: { fontWeight: 700, marginBottom: 4 } }, props.title), h("div", { style: Object.assign({ marginBottom: 4 }, small) }, props.note || ""), h("svg", { viewBox: "0 0 " + W + " " + H, style: { width: "100%", height: "auto", background: "#ffffff", border: "1px solid " + C.line, borderRadius: 8 } }, shapes));
    }

    function AutoDesignBox(props) {
      var a = props.auto;
      if (!a || !Array.isArray(a.attempts)) return null;
      var attempts = a.attempts || [], maxRetries = a.maxRetries || 3;
      var passed = a.status === 'passed', running = a.status === 'running', exhausted = a.status === 'exhausted';
      var tone = passed ? C.good : running ? C.accent : exhausted ? C.bad : C.warn;
      var bg = passed ? "#effaf3" : running ? C.accentSoft : exhausted ? C.badSoft : C.warnSoft;
      var title = passed ? "✓ 自动返工成功：第 " + (a.passedAttempt || maxRetries) + " / " + maxRetries + " 次重新设计通过全部可行性预筛"
        : running ? "⟳ 自动返工进行中：第 " + (a.currentAttempt || Math.max(1, attempts.length)) + " / " + maxRetries + " 次"
        : exhausted ? "⛔ 已自动重新设计 " + maxRetries + " 次，仍未通过：请更换设计"
        : "⚠ 可行性分析未通过：本次未启用自动返工";
      var statusLabel = function (s) { return s === 'passed' ? "通过" : s === 'failed' ? "未通过" : "重新设计 / 优化 / 检验中…"; };
      var attemptRows = attempts.map(function (x) {
        var detail = [];
        if (x.error) detail.push("原因/异常：" + x.error);
        if (x.optimize) detail.push("本方案优化 " + x.optimize.cycles + " cycles：平均 RMS " + (x.optimize.before == null ? "—" : Number(x.optimize.before).toFixed(2) + " µm") + " → " + (x.optimize.after == null ? "—" : Number(x.optimize.after).toFixed(2) + " µm"));
        else if (x.afterRmsUm != null) detail.push("优化后平均 RMS " + Number(x.afterRmsUm).toFixed(2) + " µm");
        else if (x.seedRmsUm != null) detail.push("新起始种子平均 RMS " + Number(x.seedRmsUm).toFixed(2) + " µm");
        if (x.geometryValid != null) detail.push("优化后实体几何硬门：" + (x.geometryValid ? "通过" : "不通过"));
        if (x.nominal) detail.push("标称 EFL " + fmtNum(x.nominal.eflMm, 4, " mm") + "，平均 RMS " + fmtNum(x.nominal.meanRmsUm, 2, " µm") + "，最低 Nyquist MTF " + fmtNum(x.nominal.minMtfNyquist, 4));
        if (x.robustYieldPct != null) detail.push("稳健良率 " + Number(x.robustYieldPct).toFixed(1) + "%" + (x.completed != null ? "（" + (x.robustPassCount != null ? x.robustPassCount + "/" + x.completed : x.completed + " 样本") + "）" : ""));
        if (x.round != null) detail.push("已另存第 " + x.round + " 轮优化版本");
        return h("div", { key: x.n, style: { background: "#ffffff", border: "1px solid " + C.line, borderRadius: 8, padding: "9px 11px", marginTop: 8 } },
          h("div", { style: { fontWeight: 800, color: x.status === 'passed' ? C.good : x.status === 'failed' ? C.bad : C.accent } }, "第 " + x.n + " / " + maxRetries + " 次 · " + statusLabel(x.status)),
          h("div", { style: { fontSize: 13, fontWeight: 600, marginTop: 3 } }, (x.plan ? x.plan : "准备重新设计")),
          x.note ? h("div", { style: small }, x.note) : null,
          detail.length ? h("div", { style: Object.assign({ marginTop: 4 }, small, { color: C.text }) }, detail.join("；")) : null,
          (x.failureReasons || []).length ? h("div", { style: Object.assign({ marginTop: 5, color: C.bad }, small) }, x.failureReasons.map(function (r, j) { return h("div", { key: j }, "• 未通过：" + r); })) : null);
      });
      var initialReasons = (a.initialFailure && a.initialFailure.reasons) || [];
      return h("div", { style: { background: bg, border: "2px solid " + tone, borderRadius: 10, padding: 14, marginBottom: 12, lineHeight: 1.65 } },
        h("div", { style: { color: tone, fontWeight: 800, fontSize: 17 } }, title),
        a.message ? h("div", { style: { marginTop: 5, fontWeight: 700 } }, a.message) : null,
        exhausted ? h("div", { style: { marginTop: 7, background: "#ffffff", border: "1px solid #e89a92", borderRadius: 7, padding: "8px 10px", color: C.bad } }, "建议下一步：回到“② 候选与选择”重新选择初始结构，或更换材料体系 / 放宽指标后再设计。当前模型仍不能作为可交付设计；插件不会擅自增删镜片、换材料或改圆锥系数。") : null,
        passed ? h("div", { style: Object.assign({ marginTop: 5 }, small) }, "返工只在用户已批准的同一结构拓扑内调整起始曲率、中心厚度、空气间隔和后截距，再自动优化。这里的“通过”仍只是 Optiland 数值与假设公差预筛，不是 Zemax 实测或量产承诺。") : null,
        initialReasons.length ? h("div", { style: Object.assign({ marginTop: 7 }, small) }, h("b", null, "触发返工的初始未通过项："), initialReasons.join("；")) : null,
        attemptRows.length ? h("div", { style: { marginTop: 4 } }, attemptRows) : null,
        running ? h("div", { style: Object.assign({ marginTop: 8 }, small, { color: C.accent }) }, "每完成一次尝试会更新本清单；全部用尽或最后一次通过后自动停止。") : null);
    }

    function FeasibilityPanel(props) {
      var p = props.p, f = p && p.feasibility, locked = props.locked, busy = props.busy;
      var trialArr = React.useState(100), trials = trialArr[0], setTrials = trialArr[1];
      var spec = (p && p.spec) || {};
      var hasSim = !!(p && p.measurements && p.modelPath);
      var top = h("div", { key: "feas-action", style: box },
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" } },
          h("div", null, h("h3", { style: { margin: 0 } }, "可制造性与公差可行性分析（自动返工闭环）"), h("div", { style: Object.assign({ marginTop: 4 }, small) }, "先过实体几何硬门（全口径局部厚度 + 相邻镜片按曲面矢高求实际最小间隙），再做真实公差扰动：27 项灵敏度 + 最坏/RSS 预测 + 蒙特卡洛统计良率 + 工艺风险。不通过时自动在同一批准拓扑内重设起始参数并优化，最多 3 次；若仍不通过，会停下来提醒你更换设计。")),
          h("span", { style: { fontSize: 12, color: C.dim, border: "1px solid " + C.line, borderRadius: 99, padding: "3px 9px", background: "#ffffff" } }, "Optiland 数值预筛 · 非 Zemax 实测")),
        h("div", { style: { marginTop: 8 } },
          h("select", { style: Object.assign({}, input, { width: 180, height: 32, display: "inline-block", marginRight: 8, marginTop: 6 }), value: trials, onChange: function (e) { setTrials(Number(e.target.value)); }, disabled: locked }, [[30, "快速预筛 · 30 次 MC"], [100, "标准评估 · 100 次 MC"], [200, "严格评估 · 200 次 MC"]].map(function (x) { return h("option", { key: x[0], value: x[0] }, x[1]); })),
          h("button", { style: btn, disabled: locked || !hasSim, onClick: function () { props.run("feasibility", { trials: Number(trials), seed: 20261223, autoRedesign: true, maxRetries: 3 }); } }, busy === "feasibility" || props.st.busy && ["checking", "redesigning"].includes(props.st.phase) ? (props.st.phase === "redesigning" ? "自动返工中：重新设计并优化…" : "正在计算灵敏度与蒙特卡洛样本…") : f ? "重新运行可行性分析（自动返工最多 3 次）" : "运行可行性分析（自动返工最多 3 次）")),
        !hasSim ? h("div", { style: Object.assign({ marginTop: 6 }, small, { color: C.warn }) }, "请先到“③ 建模与优化”完成建模和标称仿真，再运行可行性分析。") : h("div", { style: Object.assign({ marginTop: 6 }, small) }, "运行时约 50 秒（快）到 2–3 分钟；建议先看标称结果是否已达基本要求，再用它评估“能不能稳定做出来”。"),
        h("details", { style: { marginTop: 8 } }, h("summary", { style: { cursor: "pointer", color: C.accent, fontWeight: 600, fontSize: 13 } }, "查看本次公差假设（可制造性预筛，不是供应商承诺）"),
          h("div", { style: Object.assign({ marginTop: 6 }, small) }, h("div", null, "• 曲率半径 ±0.05 mm；镜片中心厚 ±0.05 mm；空气间隔 / 后截距 ±0.05 mm。"), h("div", null, "• 材料等效 Δn_d ±0.0005；每片元件偏心 ±0.05 mm、倾斜 ±0.05°。"), h("div", null, "• 蒙特卡洛：各项独立、对称截断正态，限值按 ±3σ；不调焦、不补偿。"), h("div", null, "• 稳健通过：|ΔEFL| ≤ 1%、RMS 劣化 ≤ 20%、最低 MTF@Nyquist 下降 ≤ 0.05。"), h("div", null, "• 绝对预筛：EFL 偏差 ≤ 1%、平均 RMS ≤ 像元 " + (spec.pitchUm == null ? "—" : spec.pitchUm) + " µm、最低 MTF@Nyquist ≥ 0.3。"))));
      if (!f || !f.monteCarlo || !f.monteCarlo.summary) {
        return h("div", null, top, h(AutoDesignBox, { auto: p && p.autoDesign }), h("div", { style: Object.assign({}, box, { borderStyle: "dashed" }) }, h("b", null, "还没有可行性分析结果"), h("div", { style: Object.assign({ marginTop: 6 }, small) }, "标称仿真只能说明“理想情况下算出来是多少”。运行后会在这里先判定镜片实体是否真的互不干涉、各处厚度是否成立，再集中显示：最敏感的公差项、最坏/RSS 影响、蒙特卡洛 RMS 与 MTF 分布、稳健良率与绝对规格良率、超差原因、镜片口径厚比/边沿角/紧间隙/分离装调风险，以及本版未覆盖的项目。")));
      }
      var cfg = f.config || {}, ms = f.monteCarlo.summary || {}, nom = f.nominal || {}, lin = f.linear || {}, mf = f.manufacturability || {};
      var geomCheck = f.geometry || {}, pv = f.physicalValidity || {};
      var physicalKnown = typeof geomCheck.isPhysicallyRealizable === 'boolean';
      var physicalBad = geomCheck.isPhysicallyRealizable === false || pv.status === 'invalid';
      var physicalReasons = (geomCheck.blockingIssues && geomCheck.blockingIssues.length ? geomCheck.blockingIssues : pv.blockingIssues) || [];
      var actualMinGap = finiteNum(geomCheck.minimumAirGapMm), vertexMinGap = finiteNum(geomCheck.minimumVertexAirGapMm), localMin = finiteNum(geomCheck.minimumLocalThicknessMm);
      var rmsLimit = finiteNum(cfg.rmsLimitUm), mtfMin = finiteNum(cfg.mtfNyquistMin);
      var nominalPass = !!(nom.ok && finiteNum(nom.eflMm) != null && Math.abs(Number(nom.eflMm) / Number(cfg.eflTargetMm || spec.eflMm) - 1) * 100 <= Number(cfg.eflShiftPct || 1) && finiteNum(nom.meanRmsUm) != null && Number(nom.meanRmsUm) <= rmsLimit && finiteNum(nom.minMtfNyquist) != null && Number(nom.minMtfNyquist) >= mtfMin);
      var robustPct = finiteNum(ms.robustYieldPct) || 0, failures = Number(ms.traceFailures || 0), completed = Number(ms.completed || 0), planned = Number(ms.trials || cfg.trials || 0);
      var ci = Array.isArray(ms.robustYieldCi95Pct) && ms.robustYieldCi95Pct.length === 2 ? ms.robustYieldCi95Pct.map(function (v) { return Number(v).toFixed(1); }).join("–") + "%" : "—";
      var tone = C.bad, toneBg = C.badSoft, verdict = "当前不能作为可交付设计";
      var verdictText = "标称性能尚未通过绝对预筛：平均 RMS " + fmtNum(nom.meanRmsUm, 2, " µm") + "（目标 ≤ " + rmsLimit + " µm），最低 MTF@Nyquist " + fmtNum(nom.minMtfNyquist, 4) + "（目标 ≥ " + mtfMin + "）。即使部分公差样本能过，也不能把这样的标称设计当合格品。";
      if (nominalPass && failures === 0 && completed === planned && robustPct >= 95) {
        tone = C.good; toneBg = "#effaf3"; verdict = "当前公差假设下统计可行";
        verdictText = "标称结果通过绝对预筛，且 " + completed + " 次蒙特卡洛中稳健通过 " + (ms.robustPassCount || 0) + " 次（" + robustPct.toFixed(1) + "%）。这仍只是数值预筛，需要供应商确认公差、热分析和试制。";
      } else if (nominalPass) {
        tone = C.warn; toneBg = C.warnSoft; verdict = "标称达标，但批量/装配风险明显";
        verdictText = "标称性能通过绝对预筛；但在当前假设公差下，" + completed + " 次有效蒙特卡洛只稳健通过 " + (ms.robustPassCount || 0) + " 次（" + robustPct.toFixed(1) + "%，95% CI " + ci + "），另有 " + failures + " 次追迹失败。说明设计对装配/公差敏感，不能直接投产；应先定位最敏感项并优化稳健性，或与工艺确认后合理放宽公差。";
      } else if (completed > 0 && (ms.robustPassCount || 0) > 0) {
        verdict = "标称未达标，且存在批量风险";
        verdictText += " 蒙特卡洛稳健良率 " + robustPct.toFixed(1) + "%（" + (ms.robustPassCount || 0) + "/" + completed + "），绝对规格良率 " + fmtNum(ms.specYieldPct, 1, "%") + "。标称与统计都还不能支撑交付。";
      } else {
        verdict = "当前标称与公差稳健性均未通过";
        verdictText += " 蒙特卡洛稳健良率 " + robustPct.toFixed(1) + "%（" + (ms.robustPassCount || 0) + "/" + completed + "），绝对规格良率 " + fmtNum(ms.specYieldPct, 1, "%") + (failures ? "，" + failures + " 次追迹失败" : "") + "。";
      }
      if (physicalBad) {
        tone = C.bad; toneBg = C.badSoft; verdict = "不可行：实体几何不满足，不能作为设计方案";
        verdictText = "按真实口径与曲面矢高检查，这组镜片存在实体干涉或厚度不成立：" + (physicalReasons.join("；") || "实体几何检查未通过") + "。即使下面的统计良率非零，也只说明这组不可加工的错误几何对假设扰动是否敏感，不能当作“可制造”或“可交付”的依据。";
      } else if (!physicalKnown) {
        tone = C.warn; toneBg = C.warnSoft; verdict = "旧版可行性结果，缺少实体几何硬门";
        verdictText = "这次结果是旧引擎生成的，只检查过顶点间隔，没有按曲面矢高验证实体是否重叠。请点击“重新运行可行性分析”，得到新的实体几何判定后才能用它评价可制造性。";
      }
      var card = function (label, val, sub, ok) { return h("div", { style: Object.assign({}, cell, { minWidth: 0 } ) }, h("div", { style: small }, label), h("div", { style: { fontSize: 20, fontWeight: 800, color: ok === true ? C.good : ok === false ? C.bad : C.text, lineHeight: 1.5, overflowWrap: "anywhere" } }, val), sub ? h("div", { style: small }, sub) : null); };
      var geometryBox = physicalBad ? h("div", { key: "solid-gate", style: { background: C.badSoft, border: "2px solid #e89a92", color: C.bad, borderRadius: 10, padding: 14, marginBottom: 12, lineHeight: 1.75 } },
        h("div", { style: { fontWeight: 800, fontSize: 17, marginBottom: 4 } }, "⛔ 实体几何硬门：不通过（制造可行性 = 0）"),
        (physicalReasons.length ? physicalReasons : ["镜片局部厚度不成立或相邻实体干涉"]).map(function (x, i) { return h("div", { key: i, style: { marginTop: 4 } }, "• " + x); }),
        h("div", { style: Object.assign({ marginTop: 7 }, small, { color: C.bad }) }, "判定方法：每一片在共同口径内按局部矢高计算厚度；每对相邻镜片按真实曲面矢高算实际间隙 = 顶点间隔 + 后一片前表面矢高 − 前一片后表面矢高，而不是只看“顶点间隔 0.4 mm”。"),
        h("div", { style: Object.assign({ marginTop: 4 }, small, { color: C.bad }) }, "实测最薄局部厚度 " + fmtNum(localMin, 3, " mm") + "；相邻镜片实际最小间隙 " + fmtNum(actualMinGap, 3, " mm") + "（顶点最小 " + fmtNum(vertexMinGap, 3, " mm") + "）。负间隙＝两片实体穿模。")) :
        physicalKnown ? h("div", { key: "solid-gate", style: { background: "#effaf3", border: "1px solid #bce2ce", color: C.good, borderRadius: 10, padding: "10px 13px", marginBottom: 12, lineHeight: 1.75 } },
          h("b", null, "✓ 实体几何硬门通过："), "全口径最薄局部厚度 " + fmtNum(localMin, 3, " mm") + "，相邻镜片实际最小间隙 " + fmtNum(actualMinGap, 3, " mm") + "（顶点最小 " + fmtNum(vertexMinGap, 3, " mm") + "），未检出曲面穿模。仍不代表已具备可制造承诺。") :
        h("div", { key: "solid-gate", style: Object.assign({}, box, { borderColor: "#eac98e", background: C.warnSoft }) }, "⚠ 旧结果未包含实体几何硬门，无法判断镜片是否穿模；请重新运行可行性分析。");
      var verdictBox = h("div", { key: "verdict", style: Object.assign({}, box, { background: toneBg, borderColor: tone }) }, h("div", { style: { color: tone, fontWeight: 800, fontSize: 16 } }, verdict), h("div", { style: { marginTop: 5, lineHeight: 1.65 } }, verdictText), h("div", { style: Object.assign({ marginTop: 5 }, small) }, "结果来自 " + (f.timestamp || "—") + "；模型 " + (f.modelPath || p.modelPath || "—") + "；" + f.toleranceCount + " 项扰动，" + planned + " 次 MC，seed " + (cfg.seed || "—") + "。"));
      var cards = h("div", { key: "cards", style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 8, marginBottom: 12 } },
        card("稳健良率（校验通过样本数）", robustPct.toFixed(1) + "%", (ms.robustPassCount || 0) + " / " + completed + " · 95% CI " + ci, robustPct >= 95 && failures === 0),
        card("绝对规格良率", finiteNum(ms.specYieldPct) == null ? "—" : Number(ms.specYieldPct).toFixed(1) + "%", (ms.specPassCount || 0) + " / " + completed + " · 按标称绝对门槛"),
        card("MC 平均 RMS 点列", fmtNum(ms.rmsUm && ms.rmsUm.mean, 2, " µm"), "P95 " + fmtNum(ms.rmsUm && ms.rmsUm.p95, 2, " µm") + " · 最大 " + fmtNum(ms.rmsUm && ms.rmsUm.max, 2, " µm") + " · 门槛 ≤ " + rmsLimit + " µm"),
        card("MC 最低 MTF@Nyquist", fmtNum(ms.minMtfNyquist && ms.minMtfNyquist.mean, 4), "P05 " + fmtNum(ms.minMtfNyquist && ms.minMtfNyquist.p05, 4) + " · 门槛 ≥ " + mtfMin),
        card("线性最坏预测", fmtNum(lin.rmsPredictedWorstUm, 2, " µm"), "RMS；MTF@Nyq 预测 " + fmtNum(lin.mtfPredictedWorst, 4) + "（RSS " + fmtNum(lin.rmsPredictedRssUm, 2, " µm") + "）"),
        card("EFL 范围（MC）", fmtNum(ms.eflMm && ms.eflMm.min, 4) + "–" + fmtNum(ms.eflMm && ms.eflMm.max, 4) + " mm", "最大偏移 " + fmtNum(ms.eflMm && ms.eflMm.maxAbsShiftPct, 3, "%") + " · 门槛 ≤ " + (cfg.eflShiftPct || 1) + "%"));
      var samples = f.monteCarlo.samples || [];
      var rmsValues = samples.filter(function (s) { return s.ok; }).map(function (s) { return Number(s.meanRmsUm); });
      var mtfValues = samples.filter(function (s) { return s.ok; }).map(function (s) { return Number(s.minMtfNyquist); });
      var charts = h("div", { key: "charts", style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 12, marginBottom: 12 } },
        h("div", { style: box }, h(FeasHistogram, { title: "蒙特卡洛：平均 RMS 点列分布（越小越好）", note: "每个柱是一条有效公差样本；红色虚线为绝对门槛 RMS ≤ " + rmsLimit + " µm。样本在虚线上方即未达绝对预筛。", values: rmsValues, limit: rmsLimit, limitLeft: true, digits: 1 })),
        h("div", { style: box }, h(FeasHistogram, { title: "蒙特卡洛：最低 MTF@Nyquist 分布（越大越好）", note: "每个柱是一条有效公差样本；红色虚线为门槛 MTF ≥ " + mtfMin + "。越靠左说明最差视场/曲线在 Nyquist 处跌得越厉害。", values: mtfValues, limit: mtfMin, limitLeft: false, digits: 2, color: C.purple })));
      var sens = (f.sensitivity || []).slice().sort(function (a, b) { return Math.abs(Number(b.maxAbsRmsDeltaUm) || 0) - Math.abs(Number(a.maxAbsRmsDeltaUm) || 0); });
      var sensRow = function (s, i) { return h("tr", { key: s.id || i }, [String(i + 1), s.label || "—", "±" + s.limit + " " + (s.unit || ""), fmtNum(s.maxAbsRmsDeltaUm, 3, " µm"), fmtNum(s.mtfDropMax, 4), fmtNum(s.maxAbsEflPct, 4, "%"), s.ok ? "双向有数据" : "有失败，高风险"].map(function (v, k) { return h("td", { key: k, style: { padding: "5px 6px", borderBottom: "1px solid #e5eaf1", color: k === 6 && !s.ok ? C.bad : C.text, whiteSpace: k === 1 ? "normal" : "nowrap" } }, v); })); };
      var sensBox = h("div", { key: "sens", style: box },
        h("h3", { style: { marginTop: 0 } }, "最敏感的公差项（按 |ΔRMS| 排序）"),
        h("div", { style: Object.assign({ marginBottom: 8 }, small) }, "数值表示单个扰动从 0 向 ±limit 移动时相对标称的最坏变化。先盯住影响最大的半径、间隔和倾斜项；追迹失败不能当作低灵敏。"),
        h("div", { style: { overflowX: "auto" } }, h("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 } },
          h("thead", null, h("tr", null, ["排序", "扰动项", "假设公差", "最坏 |ΔRMS|", "MTF@Nyq 最大下降", "EFL 最大变化", "追迹结果"].map(function (x) { return h("th", { key: x, style: { textAlign: "left", padding: "5px 6px", borderBottom: "2px solid " + C.line, whiteSpace: "nowrap" } }, x); }))),
          h("tbody", null, sens.slice(0, 10).map(sensRow)))),
        sens.length > 10 ? h("details", { style: { marginTop: 8 } }, h("summary", { style: { cursor: "pointer", color: C.accent, fontSize: 13 } }, "展开全部 " + sens.length + " 项灵敏度"), h("div", { style: { overflowX: "auto", marginTop: 6 } }, h("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 } }, h("tbody", null, sens.map(sensRow)))) ) : null);
      var aspect = mf.aspect || [], slopes = mf.surfaceRimSlopes || [], gaps = mf.airGapRatios || [], concerns = mf.concerns || [];
      var mfgBox = h("div", { key: "mfg", style: box },
        h("h3", { style: { marginTop: 0 } }, "几何工艺风险（标称尺寸）"),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 10 } },
          h("div", null, h("b", null, "镜片全口径 / 中心厚"), aspect.length ? h("table", { style: { width: "100%", borderCollapse: "collapse", marginTop: 6, fontSize: 12.5 } }, h("thead", null, h("tr", null, ["镜片", "中心厚 mm", "有效全口径 mm", "全口径/中心厚"].map(function (x) { return h("th", { key: x, style: { textAlign: "left", padding: "4px 6px", borderBottom: "1px solid " + C.line } }, x); }))), h("tbody", null, aspect.map(function (a, i) { return h("tr", { key: i }, [a.lens, fmtNum(a.centerThicknessMm, 2), fmtNum(a.clearDiameterMm, 2), fmtNum(a.diameterToCenterRatio, 2)].map(function (v, k) { return h("td", { key: k, style: { padding: "4px 6px", borderBottom: "1px solid #e5eaf1" } }, String(v)); })); }))) : h("div", { style: small }, "未返回。")),
          h("div", null, h("b", null, "相邻镜片实际最小间隙（按曲面矢高）"), gaps.length ? h("table", { style: { width: "100%", borderCollapse: "collapse", marginTop: 6, fontSize: 12.5 } }, h("thead", null, h("tr", null, ["位置", "实际 mm", "顶点 mm", "最低点半径 mm", "判定"].map(function (x) { return h("th", { key: x, style: { textAlign: "left", padding: "4px 6px", borderBottom: "1px solid " + C.line } }, x); }))), h("tbody", null, gaps.map(function (a, i) { var cg = finiteNum(a.minimumClearanceMm != null ? a.minimumClearanceMm : a.gapMm), badGap = a.collision === true || (cg != null && cg < 0); return h("tr", { key: i }, [a.between, fmtNum(cg, 3), fmtNum(a.vertexGapMm != null ? a.vertexGapMm : a.gapMm, 3), fmtNum(a.minimumClearanceRadiusMm != null ? a.minimumClearanceRadiusMm : a.atRadiusMm, 2), badGap ? "⛔ 实体穿模" : "✓ 未穿模"].map(function (v, k) { return h("td", { key: k, style: { padding: "4px 6px", borderBottom: "1px solid #e5eaf1", color: k === 4 && badGap ? C.bad : C.text, fontWeight: k === 4 && badGap ? 700 : 400 } }, String(v)); })); }))) : h("div", { style: small, color: C.bad }, "旧结果不含矢高间隙；请重新运行可行性分析。"), slopes.length ? h("div", { style: Object.assign({ marginTop: 8 }, small) }, "各折射面边沿斜率角：" + slopes.map(function (a) { return "S" + a.surface + " " + fmtNum(a.rimSlopeDeg, 2, "°"); }).join(" · ") + "；最大 " + fmtNum(mf.maxRimSlopeDeg, 2, "°") + "。") : null)),
        concerns.length ? h("div", { style: { marginTop: 10 } }, h("b", { style: { color: C.warn } }, "工艺关注项"), concerns.map(function (c, i) { return h("div", { key: i, style: Object.assign({ marginTop: 4, padding: "7px 9px", borderRadius: 6, background: C.warnSoft, border: "1px solid #ecd4a5" }, small, { color: C.text }) }, "⚠ " + c); })) : null,
        h("div", { style: Object.assign({ marginTop: 8 }, small) }, mf.note || "几何工艺提示只是早期数值风险线索，需结构/工艺工程师复核。"));
      var limBox = h("div", { key: "limits", style: Object.assign({}, box, { background: "#ffffff" }) },
        h("h3", { style: { marginTop: 0 } }, "这版可行性分析包含什么、不包含什么"),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 8 } },
          h("div", null, h("b", { style: { color: C.good } }, "已计算（真实 Optiland 追迹）"), ["实体几何硬门：全口径局部厚度 + 相邻镜片按矢高求实际间隙，穿模直接否决", "灵敏度（27 项，逐项 ± 扰动）", "线性 RSS 与线性最坏情况预测", "蒙特卡洛统计良率、RMS/MTF/EFL 分布", "镜片中心/边缘厚、实际空气间隙、全口径厚比、边沿斜率"].map(function (x, i) { return h("div", { key: i, style: small }, "✓ " + x); })),
          h("div", null, h("b", { style: { color: C.warn } }, "尚未包含 / 不能声称"), ["公差限是假设，不是供应商加工能力承诺", "无热离焦/无热化、调焦补偿、冷反射/杂散光", "表面不规则度、局部光圈、粗糙度、材料批次梯度", "镀膜均匀性、胶合层/隔圈变形、实测样机"].map(function (x, i) { return h("div", { key: i, style: small }, "○ " + x); }))),
        (f.limitations || []).length ? h("div", { style: Object.assign({ marginTop: 8 }, small) }, f.limitations.map(function (x, i) { return h("div", { key: i }, "• " + x); })) : null);
      return h("div", null, top, h(AutoDesignBox, { auto: p && p.autoDesign }), geometryBox, verdictBox, cards, charts, sensBox, mfgBox, limBox);
    }

    function ProgressPanel(props) {
      var st = props.st, logs = (st.logs || []).slice(-14).reverse();
      var active = !!(st.busy || props.busy);
      var phase = PHASES[st.phase] || st.phase || "未知";
      return h("div", { style: Object.assign({}, box, { margin: "10px 16px 0", padding: active ? 12 : "9px 12px", background: active ? C.accentSoft : C.card, borderColor: active ? "#9ec5ff" : C.line }) },
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 } },
          h("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", flex: "1 1 420px" } }, active ? h("span", { style: { display: "inline-block", width: 9, height: 9, borderRadius: "50%", background: C.accent } }) : null, h("b", { style: { whiteSpace: "nowrap" } }, "实时进度"), h("span", { style: { color: active ? C.accent : C.dim, fontWeight: 700, fontSize: 12, whiteSpace: "nowrap" } }, active ? "正在运行 · " + phase : phase), h("span", { style: { fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" } }, st.message || "尚无执行消息。")),
          h("span", { style: small }, "每 0.25 秒自动刷新" + (props.updated ? " · 最近 " + props.updated : ""))),
        h("details", { open: active || st.phase === "error", style: { marginTop: 5 } },
          h("summary", { style: { cursor: "pointer", color: active ? C.accent : C.dim, fontSize: 12 } }, active ? "展开 / 收起本次运行的实时步骤日志" : "查看最近执行日志（建模与仿真的详细结果在下方对应标签页）"),
          h("div", { style: Object.assign({ marginTop: 6, maxHeight: active ? 120 : 170, overflow: "auto", background: "#ffffff", border: "1px solid " + C.line, borderRadius: 6, padding: "8px 10px" }, small) },
            logs.length ? logs.map(function (l, i) { return h("div", { key: i, style: Object.assign({ padding: "2px 0", color: l.level === "error" ? C.bad : l.level === "warn" ? C.warn : C.text }, mono) }, h("span", { style: { color: C.dim } }, l.time + " [" + l.level + "] "), l.text); }) : "尚无引擎日志。执行理论计算、建模、仿真或优化后，这里会实时显示步骤。")));
    }

    // ── Reflective / catadioptric result view (no legacy refractive controls) ──
    var REFLECTIVE_KIND = { "all-reflective": "全反射式", catadioptric: "折反式", "folded-refractive": "折叠折射式" };
    var REFLECTIVE_LAYOUT = { coaxial: "同轴", folded: "折叠光路", "off-axis": "离轴" };
    function reflectiveSag(radiusMm, y, conic) {
      var R = finiteNum(radiusMm); if (R == null || Math.abs(R) < 1e-12) return 0;
      var rad = y * y / (R * R), inside = 1 - (1 + (finiteNum(conic) || 0)) * rad;
      return inside < 0 ? null : (y * y / R) / (1 + Math.sqrt(inside));
    }
    function ReflectiveLayout(props) {
      var p = props.p || {}, r = p.reflective || {}, surfaces = Array.isArray(r.surfaces) ? r.surfaces : [], rays = Array.isArray(r.sampleRays) ? r.sampleRays : [];
      if (r.layoutMode && r.layoutMode !== "coaxial") return h("div", { style: Object.assign({}, box, { background: C.warnSoft, borderColor: "#e7c985" }) }, h("b", null, "当前布局为“" + (REFLECTIVE_LAYOUT[r.layoutMode] || r.layoutMode) + "”，本版示意图仅支持同轴结构。"), h("div", { style: Object.assign({ marginTop: 4 }, small) }, "不会用同轴图冒充离轴/折叠布局；请以下面的表面处方和外部脚本提供的光线/结果为准。"));
      if (!surfaces.length || surfaces.some(function (s) { return finiteNum(s.zMm) == null; })) return h("div", { style: small }, "尚未同步带轴向位置 zMm 的表面数据，无法绘制 2D 布局。");
      var zs = [], maxAbsY = 8;
      surfaces.forEach(function (s) { zs.push(finiteNum(s.zMm) || 0); var a = s.aperture || {}; var semi = finiteNum(a.semiDiameterMm) != null ? finiteNum(a.semiDiameterMm) : finiteNum(a.outerDiameterMm) != null ? finiteNum(a.outerDiameterMm) / 2 : 0; maxAbsY = Math.max(maxAbsY, semi || 0); });
      rays.forEach(function (q) { (q.points || []).forEach(function (pt) { zs.push(Number(pt.zMm)); maxAbsY = Math.max(maxAbsY, Math.abs(Number(pt.yMm)) || 0); }); (q.path || []).forEach(function (pt) { zs.push(Number(pt[0])); maxAbsY = Math.max(maxAbsY, Math.abs(Number(pt[1])) || 0); }); });
      if (!zs.every(isFinite)) return h("div", { style: small }, "光线采样点含非有限坐标，停止绘图。");
      var zmin = Math.min.apply(null, zs), zmax = Math.max.apply(null, zs), spanZ = Math.max(zmax - zmin, 1), W = 920, H = 360, L = 48, R = 34, T = 58, B = 36, axisY = T + (H - T - B) / 2, sx = (W - L - R) / spanZ, sy = (H - T - B - 16) / (maxAbsY * 2.18);
      function px(z) { return L + (z - zmin) * sx; }
      function py(y) { return axisY - y * sy; }
      function outerSemi(s) { var a = s.aperture || {}; var v = finiteNum(a.semiDiameterMm); if (v != null) return v; v = finiteNum(a.outerDiameterMm); return v != null ? v / 2 : 0; }
      function innerSemi(s) { var a = s.aperture || {}; return (finiteNum(a.innerDiameterMm) || 0) / 2; }
      function profile(s, y0, y1, steps) {
        var pts = [];
        for (var j = 0; j <= steps; j++) {
          var y = y0 + (y1 - y0) * j / steps, sag = reflectiveSag(s.radiusMm, y, s.conic);
          if (sag == null) return null;
          pts.push([px((finiteNum(s.zMm) || 0) + sag), py(y)]);
        }
        return pts;
      }
      var g = [], labels = [];
      g.push(h("line", { key: "axis", x1: 12, x2: W - 12, y1: axisY, y2: axisY, stroke: C.line, strokeWidth: 1, strokeDasharray: "5 5" }));
      // Refracting lens bodies: fill the area enclosed by their paired front/back profiles.
      (r.elements || []).filter(function (e) { return e.kind === "lens" && Array.isArray(e.surfaces) && e.surfaces.length >= 2; }).forEach(function (e, ei) {
        var a = surfaces.filter(function (s) { return s.index === e.surfaces[0]; })[0], b = surfaces.filter(function (s) { return s.index === e.surfaces[1]; })[0];
        if (!a || !b) return;
        var semi = Math.min(outerSemi(a), outerSemi(b)); if (!(semi > 0)) return;
        var pa = profile(a, -semi, semi, 28), pb = profile(b, semi, -semi, 28); if (!pa || !pb) return;
        var pts = pa.concat(pb).map(function (q) { return q[0].toFixed(1) + "," + q[1].toFixed(1); }).join(" ");
        var mat = String(e.material || a.material || "").toUpperCase(), fill = { ZNSE: "#f3d38a", GE: "#99c7f4", GERMANIUM: "#99c7f4", SI: "#a7dfc0", ZNS: "#d9c2f2" }[mat] || "#c8d8ea";
        g.push(h("polygon", { key: "lens" + ei, points: pts, fill: fill, fillOpacity: 0.58, stroke: "#375a7f", strokeWidth: 1.4 }));
      });
      // Reflective faces: draw the actual sag curves, including the central hole.
      surfaces.filter(function (s) { return s.isReflective || s.kind === "reflector"; }).forEach(function (s, mi) {
        var outer = outerSemi(s), inner = Math.min(innerSemi(s), outer * 0.95);
        var top = profile(s, inner, outer, 24), bot = profile(s, -outer, -inner, 24);
        if (top) g.push(h("path", { key: "m" + mi + "t", d: top.map(function (q, i) { return (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); }).join(" "), fill: "none", stroke: "#b45309", strokeWidth: 4.2, strokeLinecap: "round" }));
        if (bot) g.push(h("path", { key: "m" + mi + "b", d: bot.map(function (q, i) { return (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); }).join(" "), fill: "none", stroke: "#b45309", strokeWidth: 4.2, strokeLinecap: "round" }));
        if (inner > 0) { var z0 = px(finiteNum(s.zMm) || 0); g.push(h("line", { key: "hole" + mi, x1: z0, x2: z0, y1: py(-inner), y2: py(inner), stroke: "#b45309", strokeWidth: 1.2, strokeDasharray: "3 3" })); }
      });
      surfaces.forEach(function (s, si) {
        if (s.kind === "image") { var hi = outerSemi(s) || maxAbsY * 0.55, xi = px(finiteNum(s.zMm) || 0); g.push(h("line", { key: "img" + si, x1: xi, x2: xi, y1: py(-hi), y2: py(hi), stroke: "#166534", strokeWidth: 2.5 })); }
        if (s.kind === "object") { var ho = outerSemi(s) || maxAbsY * 0.55, xo = px(finiteNum(s.zMm) || 0); g.push(h("line", { key: "obj" + si, x1: xo, x2: xo, y1: py(-ho), y2: py(ho), stroke: "#94a3b8", strokeWidth: 1.5, strokeDasharray: "4 3" })); }
        if (!["object", "coordinate-break"].includes(s.kind)) {
          var semi2 = outerSemi(s) || maxAbsY * 0.5, lx = px((finiteNum(s.zMm) || 0) + (reflectiveSag(s.radiusMm, semi2, s.conic) || 0)), ltext = s.index + " " + (s.label || s.role || s.kind || "面");
          labels.push(h("text", { key: "lab" + si, x: Math.max(40, Math.min(W - 40, lx)), y: Math.max(13, Math.min(H - 8, py(semi2) - 8 - (si % 2) * 13)), fill: s.kind === "image" ? "#166534" : s.isReflective ? "#92400e" : "#375a7f", fontSize: 11, fontWeight: 700, textAnchor: "middle" }, ltext));
        }
      });
      var rayColors = ["#dc2626", "#2563eb", "#16a34a", "#7c3aed", "#0891b2", "#b45309"];
      rays.forEach(function (q, qi) {
        var pts = (q.points || []).map(function (pt) { return [Number(pt.zMm), Number(pt.yMm)]; });
        if (!pts.length && Array.isArray(q.path)) pts = q.path.map(function (pt) { return [Number(pt[0]), Number(pt[1])]; });
        if (pts.length < 2) return;
        var d = pts.map(function (q2, i) { return (i ? "L" : "M") + px(q2[0]).toFixed(1) + " " + py(q2[1]).toFixed(1); }).join(" ");
        g.push(h("path", { key: "ray" + qi, d: d, fill: "none", stroke: rayColors[qi % rayColors.length], strokeWidth: 1.8, strokeLinejoin: "round", strokeLinecap: "round", opacity: 0.86 }));
      });
      var lit = ["AI", "ZnSe", "Ge", "Si", "ZnS", "Sapphire"].filter(function (m) { return (r.elements || []).some(function (e) { return e.material === m; }); });
      return h("div", null,
        h("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "反射折反光路 2D 截面示意", style: { width: "100%", height: "auto", background: "linear-gradient(180deg,#ffffff,#f8fafc)", border: "1px solid " + C.line, borderRadius: 8 } }, g, labels),
        h("div", { style: Object.assign({ marginTop: 5, display: "flex", gap: 12, flexWrap: "wrap" }, small) },
          h("span", null, "棕色粗线：反射面（按曲率半径/圆锥系数绘矢高，中心孔处断开）"),
          h("span", null, "彩色填充：折射元件"), h("span", null, "彩色细线：外部脚本提供的光线采样点，共 " + rays.length + " 条；本插件未追迹"),
          lit.length ? h("span", null, "材料：" + lit.join(" / ")) : null));
    }
    function ReflectiveResults(props) {
      var p = props.p || {}, m = p.measurements, r = p.reflective || {}, eng = (m && m.engine) || r.engine || p.engine || {};
      if (!m) return h("div", { style: box }, h("h3", { style: { marginTop: 0 } }, "反射系统数值结果"), h("div", { style: small }, "尚未同步真实数值结果；不能展示为已有仿真或性能达标。等待外部反射脚本通过 optics_import_reflective 提供 measurements。"));
      var fo = m.firstOrder || {}, series = mtfSeriesOf(m), minMtf = null;
      series.forEach(function (q) { if (finiteNum(q.atNyquist) != null) minMtf = minMtf == null ? q.atNyquist : Math.min(minMtf, q.atNyquist); });
      var cards = [["有效焦距 EFL", fmtNum(fo.eflMm, 4, " mm")], ["F/#", fmtNum(fo.realFNum != null ? fo.realFNum : fo.paraxialFNum, 4)], ["总长", fmtNum(fo.totalLengthMm, 3, " mm")], ["后截距 BFL", fmtNum(fo.bflMm, 3, " mm")], ["平均 RMS 点列", fmtNum(m.rmsSpotUm != null ? m.rmsSpotUm : m.rmsSpotRadiusUm, 3, " µm")], ["MTF@Nyquist 最低值", fmtNum(minMtf, 4)]];
      var spotRows = m.spot && Array.isArray(m.spot.rows) ? m.spot.rows : [];
      var synth = m.isSynthetic === true || /SYNTHETIC/i.test(String(eng.name || m.engine || ""));
      var sourceLabel = synth ? "契约测试示例 · 不是实算" : eng.isZemaxMeasured === true ? "外部脚本声明为 Zemax 实测" : "外部反射脚本结果 · 非 Zemax 实测";
      var summaryBox = h("div", { style: box },
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 } },
          h("h3", { style: { margin: 0 } }, "反射系统数值结果"), h(Pill, { ok: !synth }, sourceLabel)),
        h("div", { style: Object.assign({ marginTop: 7 }, small) }, "来源：" + (eng.name || m.engine || "外部反射计算脚本（未声明）") + (eng.version ? " " + eng.version : "") + "。本页只整理同步数据，不在浏览器或旧 Optiland 折射引擎里重算。"),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(155px,1fr))", gap: 8, marginTop: 10 } },
          cards.map(function (x) { return h("div", { key: x[0], style: cell }, h("div", { style: small }, x[0]), h("b", { style: { fontSize: 18 } }, x[1])); })),
        m.notes ? h("div", { style: Object.assign({ marginTop: 8 }, small) }, "脚本备注：" + m.notes) : null);
      var mtfBox = h("div", { style: box },
        h("h3", { style: { marginTop: 0 } }, "MTF 曲线（外部数据）"),
        series.length ? h(MtfChart, { series: series, nyquist: m.mtf && m.mtf.nyquistCyclesMm }) : h("div", { style: small }, "外部脚本未提供有效 MTF 曲线（需要等长有限 x/y 数组）。"),
        h("div", { style: small }, "曲线由外部脚本同步的 x/y 数据绘制；本插件不重算，也不将其称为 Zemax 实测。"));
      var spotBox = null;
      if (spotRows.length) {
        spotBox = h("div", { style: box }, h("h3", { style: { marginTop: 0 } }, "点列 / 视场结果（外部数据）"),
          h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 8 } },
            spotRows.map(function (row, i) { return h("div", { key: i, style: cell }, h("div", { style: small }, String(row.label || ("视场 " + row.field + "°"))), h("b", null, fmtNum(row.rmsSpotUm != null ? row.rmsSpotUm : row.rmsspot, 3, " µm"))); })),
          h("div", { style: Object.assign({ marginTop: 6 }, small) }, "表内为外部脚本提供的逐视场/视场-波长汇总，不是光斑散点图。"));
      }
      return h("div", null, summaryBox, mtfBox, spotBox);
    }
    function ReflectiveFeasibility(props) {
      var p = props.p || {}, f = p.feasibility, r = p.reflective || {};
      if (!f) return h("div", { style: box }, h("h3", { style: { marginTop: 0 } }, "可制造性与公差可行性"), h("div", { style: Object.assign({ padding: 10, borderRadius: 6, background: C.warnSoft, border: "1px solid #e7c985" }) }, "尚未同步可行性 / 公差结果。未计算不等于通过，也不能声称可量产。等待反射脚本同步 physicalValidity、公差与良率。"), h("div", { style: Object.assign({ marginTop: 8 }, small) }, "本插件不会对反射/折反结构调用旧 Optiland 透射镜头的公差流程；需要专用反射求解器按真实镜面几何与装调模型计算，再通过 optics_import_reflective 导入。"));
      var pv = f.physicalValidity || {}, statusText = String(f.status || pv.status || "未声明"), verdict = f.verdict || statusText;
      var blocking = [].concat(pv.blockingIssues || [], f.blockingIssues || [], Array.isArray(f.errors) ? f.errors : []);
      var bad = statusText === "invalid" || statusText === "fail" || statusText === "needs-redesign" || r.status === "needs-redesign" || pv.status === "invalid" || p.phase === "needs-redesign";
      var demo = statusText === "demo-only" || pv.status === "demo-only";
      var good = !bad && !demo && pv.status === "valid" && (f.passed === true || f.verdict === "pass" || f.verdict === "passed");
      var checks = Array.isArray(pv.checks) ? pv.checks : Array.isArray(f.checks) ? f.checks : [];
      var ms = f.monteCarlo && f.monteCarlo.summary, sens = Array.isArray(f.sensitivity) ? f.sensitivity : [];
      return h("div", null,
        h("div", { style: Object.assign({}, box, { background: bad ? C.badSoft : good ? "#effaf3" : demo ? "#f1f5f9" : C.warnSoft, borderColor: bad ? "#f0b4ae" : good ? "#bce2ce" : "#e7c985" }) },
          h("h3", { style: { margin: "0 0 6px", color: bad ? C.bad : good ? C.good : C.warn } }, (bad ? "✖ " : good ? "✓ " : demo ? "◇ " : "○ ") + "可行性结论（外部反射脚本同步）"),
          h("div", { style: { fontWeight: 700 } }, String(verdict)),
          blocking.length ? h("div", { style: { marginTop: 7 } }, blocking.map(function (x, i) { return h("div", { key: i, style: { color: C.bad } }, "• " + String(x)); })) : null,
          h("div", { style: Object.assign({ marginTop: 7 }, small) }, "这是外部脚本同步的反射/折反可行性结果，不是本插件重新追迹或公差复算，也不自动等于 Zemax/OpticStudio 验收。")),
        h("div", { style: box }, h("h3", { style: { marginTop: 0 } }, "同步的可行性明细"),
          h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 8 } },
            h("div", { style: cell }, h("div", { style: small }, "总体状态"), h("b", null, statusText)),
            h("div", { style: cell }, h("div", { style: small }, "实体几何硬门"), h("b", null, pv.blockingIssues && pv.blockingIssues.length ? "不可行（" + pv.blockingIssues.length + " 项）" : (pv.status || "未同步")))),
          checks.length ? h("div", { style: { marginTop: 9 } }, checks.map(function (c, i) { return h("div", { key: i, style: Object.assign({ padding: "5px 0", borderBottom: "1px solid #e5eaf1" }, small) }, h("b", null, String(c.label || c.name || c.id || ("检查 " + (i + 1)))), "：" + String(c.status || c.verdict || "未声明") + (c.valueMm != null ? "；实测 " + c.valueMm + " mm" : "") + (c.limitMm != null ? "；限值 " + c.limitMm + " mm" : "") + (c.detail ? "；" + c.detail : "")); })) : null,
          ms ? h("div", { style: { marginTop: 10 } }, h("h4", null, "公差统计（同步值）"), h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 8 } }, [["计划 / 完成样本", String(ms.trials || "—") + " / " + String(ms.completed || "—")], ["稳健良率", fmtNum(ms.robustYieldPct, 1, "%")], ["绝对规格良率", fmtNum(ms.specYieldPct, 1, "%")], ["追迹失败", String(ms.traceFailures == null ? "—" : ms.traceFailures)]].map(function (x) { return h("div", { key: x[0], style: cell }, h("div", { style: small }, x[0]), h("b", null, x[1])); }))) : h("div", { style: Object.assign({ marginTop: 8 }, small) }, "未同步蒙特卡洛良率数字；不填 0%，也不写成通过。"),
          sens.length ? h("details", { style: { marginTop: 9 } }, h("summary", { style: { cursor: "pointer", color: C.accent, fontWeight: 700 } }, "展开同步的最敏感公差项（" + sens.length + " 项）"), sens.slice(0, 30).map(function (s, i) { return h("div", { key: i, style: Object.assign({ padding: "4px 0", borderBottom: "1px solid #e5eaf1" }, small) }, String(s.label || s.name || ("项 " + (i + 1))) + "  ±" + String(s.limit != null ? s.limit : "—") + String(s.unit || "") + " → ΔRMS " + fmtNum(s.maxAbsRmsDeltaUm != null ? s.maxAbsRmsDeltaUm : s.deltaRmsUm, 3, " µm")); })) : null),
        (Array.isArray(f.assumptions) && f.assumptions.length) || (Array.isArray(f.limitations) && f.limitations.length) ? h("div", { style: box }, h("h3", { style: { marginTop: 0 } }, "假设与未覆盖项"),
          (f.assumptions || []).map(function (x, i) { return h("div", { key: "a" + i, style: small }, "• 假设：" + x); }),
          (f.limitations || []).map(function (x, i) { return h("div", { key: "l" + i, style: Object.assign({ color: C.warn }, small) }, "• 限制：" + x); })) : null);
    }
    function ReflectiveOutputs(props) {
      var p = props.p || {}, r = p.reflective || {}, st = props.st || {}, report = props.report || p.reportMarkdown || "", rr = r.externalReportMarkdown || p.reportMarkdown || "";
      var canExport = !!(r.zmxPending || p.zmxPath || r.zmxSourceFile);
      return h("div", null,
        h("div", { style: box }, h("h3", { style: { marginTop: 0 } }, "原生 ZMX 交付"),
          h("div", { style: Object.assign({ padding: 10, borderRadius: 6, background: C.accentSoft, border: "1px solid #9ec5ff", marginBottom: 9 }, small) }, "ZMX 正文由外部反射求解脚本提供；插件只做反射面/偶次非球面一致性校验、归档上一份“最新版”并写出【最新版】文件。不是本插件原生生成，也不代表 Zemax 追迹验收。"),
          p.zmxPath ? h("div", { style: { color: C.good, fontWeight: 700, wordBreak: "break-all" } }, "已导出：" + p.zmxPath) : h("div", { style: { color: C.warn, marginBottom: 8 } }, r.zmxPending ? "已同步 ZMX 正文，待导出。" : "尚未导出 ZMX。"),
          h("button", { style: btn, disabled: !!props.locked || !canExport, onClick: function () { props.run("export-zmx"); } }, props.busy === "export-zmx" ? "正在校验并命名归档…" : "导出 / 刷新最新版 ZMX"),
          h("div", { style: Object.assign({ marginTop: 8 }, small) }, "只保留项目根目录一份【最新版】…zmx；上一份自动移入 _obsolete。不会调用旧透射镜头导出器。")),
        h("div", { style: box }, h("h3", { style: { marginTop: 0 } }, "反射/折反专用设计报告"),
          h("button", { style: btn, disabled: !!props.locked || !p, onClick: function () { props.run("report"); } }, props.busy === "report" ? "正在整理…" : "生成 / 刷新反射专用报告"),
          h("button", { style: btn2, disabled: !report, onClick: function () { var b = new Blob([report], { type: "text/markdown;charset=utf-8" }); var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = (p.slug || "reflective") + "-report.md"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); } }, "下载 report.md"),
          h("div", { style: Object.assign({ marginTop: 8 }, small) }, "报告路径：" + (p.reportPath || "尚未写出") + "。模板为反射/折反专用；外部脚本原文作为补充说明附录保留。"),
          report ? h("pre", { style: Object.assign({ maxHeight: 620, overflow: "auto", whiteSpace: "pre-wrap", background: "#ffffff", border: "1px solid " + C.line, borderRadius: 6, padding: 10, marginTop: 9 }, mono) }, report) : h("div", { style: Object.assign({ marginTop: 8 }, small) }, "报告正文尚未同步；点击生成后显示。")),
        h("div", { style: box }, h("h3", { style: { marginTop: 0 } }, "同步与操作记录"), (st.history || []).slice().reverse().map(function (x, i) { return h("div", { key: i, style: Object.assign({ padding: "4px 0", borderBottom: "1px solid #e5eaf1" }, small) }, x.time + " · " + x.action + " — " + x.detail); })));
    }
    function ReflectiveDashboard(props) {
      var st = props.st, p = st.project, r = p.reflective || {}, sub = REFLECTIVE_KIND[p.subtype] || p.subtype || "反射/折反", lay = REFLECTIVE_LAYOUT[r.layoutMode] || r.layoutMode || "未声明";
      var tabArr = React.useState("overview"), tab = tabArr[0], setTab = tabArr[1];
      var tabs = [["overview", "结果总览"], ["layout", "布局与结构"], ["feas", "可行性 / 公差"], ["outputs", "ZMX 与报告"]];
      var es = String((r.engine && r.engine.name) || "外部反射脚本"); var bad = st.phase === "needs-redesign" || r.status === "needs-redesign";
      var header = h("div", { style: { padding: 18, borderBottom: "1px solid " + C.line, background: "linear-gradient(135deg,#f3f8ff,#ffffff)" } },
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 } }, h("h2", { style: { margin: 0, color: C.text } }, "◎ 光学系统设计 · 反射 / 折反专用视图"), h("div", null, h(Pill, { ok: !bad }, bad ? "需更换设计" : "已同步外部结果"), h(Pill, { ok: true }, sub), h(Pill, { ok: r.layoutMode === "coaxial" }, lay), h("span", { style: small }, "v" + (st.version || "")))),
        h("div", { style: { marginTop: 8, color: C.dim, fontSize: 13 } }, p.title + "　·　项目标识：" + p.slug),
        h("div", { style: Object.assign({ marginTop: 5 }, small) }, "结果来源：" + es + "（不代表 Optiland 折射引擎或 Zemax 实测；本页为反射/折反专用结果编排）"),
        props.err || st.lastError ? h("div", { style: { marginTop: 8, background: C.badSoft, border: "1px solid " + C.bad, color: C.bad, padding: 10, borderRadius: 6, whiteSpace: "pre-wrap" } }, "错误：" + (props.err || st.lastError)) : null,
        h("div", { style: Object.assign({ marginTop: 8 }, small) }, "项目目录：" + dirOf(st)),
        h("div", { style: { marginTop: 8 } }, h("button", { style: btn2, onClick: function () { props.setErr(""); props.refresh(); } }, "刷新状态")));
      var progress = h(ProgressPanel, { st: st, busy: props.busy, updated: props.updated });
      var bar = h("div", { style: { display: "flex", gap: 4, padding: "12px 16px 0", flexWrap: "wrap", borderBottom: "1px solid " + C.line } }, tabs.map(function (t2) { return h("button", { key: t2[0], onClick: function () { setTab(t2[0]); }, style: { background: tab === t2[0] ? C.accent : "#fff", color: tab === t2[0] ? "#fff" : C.text, border: "1px solid " + (tab === t2[0] ? C.accent : C.line), borderRadius: "6px 6px 0 0", padding: "8px 14px", cursor: "pointer", fontWeight: 700 } }, t2[1]); }));
      var content = [];
      if (tab === "overview") {
        content.push(h("div", { key: "top", style: Object.assign({}, box, { borderColor: C.accent, background: C.accentSoft }) }, h("div", { style: { fontWeight: 700, color: C.accent } }, "专用反射 / 折反工作区"), h("div", { style: Object.assign({ marginTop: 4 }, small) }, "类型：" + sub + "　|　布局：" + lay + "　|　面数：" + (r.surfaces || []).length + "　|　反射面：" + (r.surfaces || []).filter(function (s) { return s.isReflective || s.kind === "reflector"; }).length + "　|　光线采样：" + (r.sampleRays || []).length + " 条"), h("div", { style: Object.assign({ marginTop: 5 }, small) }, "旧 Optiland 折射引擎的理论/建模/仿真/优化/公差接口对此项目已隔离；反射面型、坐标变换和评价函数由外部专用脚本负责，结果同步后在此显示。"), p.description ? h("div", { style: { marginTop: 5, fontSize: 13 } }, p.description) : null));
        content.push(h(ReflectiveResults, { key: "res", p: p }));
        content.push(h("div", { key: "spec", style: box }, h("h3", { style: { marginTop: 0 } }, "需求与规格"), Object.keys(p.spec || {}).length ? h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8 } }, Object.keys(p.spec).map(function (k) { return h("div", { key: k, style: cell }, h("div", { style: small }, k), h("b", null, String(p.spec[k]))); })) : h("div", { style: small }, "尚未同步规格。")));
        content.push(h("div", { key: "mini", style: box }, h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 } }, h("h3", { style: { margin: 0 } }, "2D 布局预览"), h("button", { style: btn2, onClick: function () { setTab("layout"); } }, "放大看结构 / 处方")), h("div", { style: { marginTop: 8 } }, h(ReflectiveLayout, { p: p }))));
        if (Array.isArray(r.checks) && r.checks.length) content.push(h("div", { key: "checks", style: box }, h("h3", { style: { marginTop: 0 } }, "外部脚本同步的设计检查"), r.checks.map(function (c, i) { return h("div", { key: i, style: Object.assign({ padding: "4px 0", borderBottom: "1px solid #e5eaf1" }, small) }, h("b", null, String(c.label || c.id || ("检查 " + (i + 1)))), "：" + String(c.status || c.verdict || "未声明") + (c.detail ? "；" + c.detail : "")); })));
      }
      if (tab === "layout") {
        content.push(h("div", { key: "l", style: box }, h("h3", { style: { marginTop: 0 } }, "2D 截面布局（同轴）"), h(ReflectiveLayout, { p: p }), h("div", { style: Object.assign({ marginTop: 8 }, small) }, "图只表达已同步的曲率半径、圆锥、口径、中心孔、坐标和采样光线；不是 CAD、不是实体公差验收，也不替代外部追迹结果。")));
        content.push(h("div", { key: "st", style: box }, h("h3", { style: { marginTop: 0 } }, "反射面与元件处方"), h("div", { style: Object.assign({ overflowX: "auto" }, small) }, h("table", { style: { width: "100%", borderCollapse: "collapse", color: C.text } }, h("thead", null, h("tr", null, ["面", "标签", "种类", "面型", "反射", "z (mm)", "R (mm)", "间隔 (mm)", "外径 (mm)", "孔内径 (mm)", "材料", "k", "非球面系数"].map(function (x) { return h("th", { key: x, style: { textAlign: "left", padding: 5, borderBottom: "1px solid " + C.line, whiteSpace: "nowrap" } }, x); }))), h("tbody", null, (r.surfaces || []).map(function (s) { var ap = s.aperture || {}; var asp = (s.asphere || []).map(function (a) { return typeof a === "number" ? a : (a.order + ":" + a.coefficient); }).join("; "); return h("tr", { key: s.index }, [s.index, s.label || s.role || s.kind, s.kind, s.surfaceType, s.isReflective ? "是" : "否", fmtNum(s.zMm, 3), s.radiusMm == null ? "∞" : fmtNum(s.radiusMm, 4), fmtNum(s.thicknessMm, 4), fmtNum(ap.outerDiameterMm, 3), fmtNum(ap.innerDiameterMm || 0, 3), s.material || "—", fmtNum(s.conic || 0, 5), asp || "—"].map(function (x, j) { return h("td", { key: j, style: { padding: 5, borderBottom: "1px solid #e5eaf1", whiteSpace: "nowrap" } }, String(x)); })); }))))),
          h("div", { style: Object.assign({ marginTop: 7 }, small) }, "说明：反射面的透射/空气建模由外部求解器定义；本表只显示同步的几何和属性，不生成或回写光路。"));
        content.push(h("div", { key: "el", style: box }, h("h3", { style: { marginTop: 0 } }, "元件、材料与装调信息"), (r.elements || []).length ? r.elements.map(function (e, i) { return h("div", { key: i, style: Object.assign({ padding: "5px 0", borderBottom: "1px solid #e5eaf1" }, small) }, h("b", null, String(e.label || e.id || e.kind)), " · 种类：" + e.kind + (Array.isArray(e.surfaces) ? " · 关联面：" + e.surfaces.join("/") : "") + (e.material ? " · 材料：" + e.material : "") + (e.substrateThicknessMm != null ? " · 基体厚 " + e.substrateThicknessMm + " mm" : "") + (e.mountClearanceMm != null ? " · 安装净空 " + e.mountClearanceMm + " mm" : "")); }) : h("div", { style: small }, "尚未同步元件列表；不能从示意图假定镜体厚度、安装结构或装调可行。")));
      }
      if (tab === "feas") content.push(h("div", { key: "f", style: { maxWidth: 1100 } }, h(ReflectiveFeasibility, { p: p })));
      if (tab === "outputs") content.push(h("div", { key: "o", style: { maxWidth: 1100 } }, h(ReflectiveOutputs, { p: p, st: st, report: props.report || p.reportMarkdown || "", busy: props.busy, locked: props.locked, run: props.run })));
      return h("div", { style: scrollRoot }, header, progress, bar, h("div", { style: { padding: 16, maxWidth: 1200, margin: "0 auto" } }, content));
    }

    function Dashboard() {
      var stArr = React.useState(null), st = stArr[0], setSt = stArr[1];
      var errArr = React.useState(""), err = errArr[0], setErr = errArr[1];
      var busyArr = React.useState(""), busy = busyArr[0], setBusy = busyArr[1];
      var tabArr = React.useState("req"), tab = tabArr[0], setTab = tabArr[1];
      var formArr = React.useState(DEFAULTS), form = formArr[0], setForm = formArr[1];
      var reportArr = React.useState(""), report = reportArr[0], setReport = reportArr[1];
      var cyclesArr = React.useState(5), cycles = cyclesArr[0], setCycles = cyclesArr[1];
      var updatedArr = React.useState(""), updated = updatedArr[0], setUpdated = updatedArr[1];

      function refresh() {
        return fetch(API + "/state", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (s) {
          setSt(s); setUpdated(new Date().toLocaleTimeString());
          if (s.project && s.project.slug) setForm(function (f) { return Object.assign({}, f, { slug: s.project.slug, title: s.project.title }); });
        }).catch(function (e) { setErr("读取面板状态失败: " + e.message); });
      }
      React.useEffect(function () { refresh(); var timer = setInterval(refresh, 250); return function () { clearInterval(timer); }; }, []);
      function run(action, body) {
        if (busy) return;
        setBusy(action); setErr("");
        post(action, body).then(function (j) { if (j.state) setSt(j.state); if (j.markdown != null) setReport(j.markdown); return refresh(); }).catch(function (e) { setErr(e.message); refresh(); }).finally(function () { setBusy(""); });
      }
      function setField(key, value) { setForm(Object.assign({}, form, { [key]: value })); }

      if (!st) return h("div", { style: Object.assign({}, scrollRoot, { padding: 24 }) }, err || "正在读取光学系统设计…");
      if (st.project && st.project.profile === "reflective") return h(ReflectiveDashboard, { st: st, err: err, setErr: setErr, report: report, setReport: setReport, updated: updated, busy: busy, locked: !!busy || !!st.busy, refresh: refresh, run: run });
      var p = st.project, theory = p && p.theory, m = p && p.measurements, choice = p && p.choice;
      var locked = !!busy || !!st.busy;
      var specForm = Object.assign({}, form);
      delete specForm.slug; delete specForm.title;
      if (specForm.halfFieldDeg === "") delete specForm.halfFieldDeg;
      NUM.forEach(function (a) { if (a[0] in specForm) specForm[a[0]] = Number(specForm[a[0]]); });

      var header = h("div", { style: { padding: 18, borderBottom: "1px solid " + C.line, background: "linear-gradient(135deg,#f3f8ff,#ffffff)" } },
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 } },
          h("h2", { style: { margin: 0, color: C.text } }, "◎ " + TITLE),
          h("div", null, h(Pill, { ok: st.connected }, st.connected ? "Optiland 引擎已连接" : "引擎未连接"), h(Pill, { ok: !st.busy && st.phase !== "error" && st.phase !== "needs-redesign" }, (st.busy ? "运行中 · " : "") + (PHASES[st.phase] || st.phase || "未知")), h("span", { style: small }, "v" + (st.version || "")))),
        h("div", { style: { marginTop: 8, color: C.dim, fontSize: 13 } }, st.message || ""),
        err ? h("div", { style: { marginTop: 8, background: C.badSoft, border: "1px solid " + C.bad, color: C.bad, padding: 10, borderRadius: 6, whiteSpace: "pre-wrap" } }, "错误：" + err) : null,
        h("div", { style: { marginTop: 10 } }, h("button", { style: btn, disabled: locked, onClick: function () { run("connect"); } }, busy === "connect" ? "连接中…" : "连接计算引擎"), h("button", { style: btn2, disabled: locked, onClick: function () { setErr(""); refresh(); } }, "刷新状态")),
        h("div", { style: Object.assign({ marginTop: 8 }, small) }, "工作目录：" + (st.workDir || "尚未返回工作目录")),
        h("div", { style: Object.assign({ marginTop: 2 }, small) }, "项目目录：" + dirOf(st)));
      var progress = h(ProgressPanel, { st: st, busy: busy, updated: updated });
      var tabs = [["req", "① 需求与理论"], ["plan", "② 候选与选择"], ["opt", "③ 建模与优化"], ["feas", "⑥ 可行性分析"], ["report", "④ 报告与记录"], ["zemax", "⑤ Zemax 手工录入"]];
      var bar = h("div", { style: { display: "flex", gap: 4, padding: "12px 16px 0", flexWrap: "wrap", borderBottom: "1px solid " + C.line } },
        tabs.map(function (t) { return h("button", { key: t[0], onClick: function () { setTab(t[0]); }, style: { background: tab === t[0] ? C.accent : "#ffffff", color: tab === t[0] ? "#ffffff" : C.text, border: "1px solid " + (tab === t[0] ? C.accent : C.line), borderRadius: "6px 6px 0 0", padding: "8px 14px", cursor: "pointer", fontWeight: 700 } }, t[1]); }));
      var content = [];

      if (tab === "req") {
        content.push(h("div", { key: "form", style: box },
          h("h3", { style: { marginTop: 0 } }, "给出工作波段、探测器与性能边界"),
          h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 } },
            h("label", null, h("div", { style: small }, "项目标识（ASCII）"), h("input", { style: input, value: form.slug, onChange: function (e) { setField("slug", e.target.value); } })),
            h("label", null, h("div", { style: small }, "项目标题"), h("input", { style: input, value: form.title, onChange: function (e) { setField("title", e.target.value); } })),
            NUM.map(function (a) { return h("label", { key: a[0] }, h("div", { style: small }, a[1]), h("input", { style: input, type: "number", step: "any", value: form[a[0]], onChange: function (e) { setField(a[0], e.target.value); } })); }),
            h("label", null, h("div", { style: small }, "探测器类型"), h("select", { style: input, value: form.cooling, onChange: function (e) { setField("cooling", e.target.value); } }, h("option", { value: "uncooled" }, "非制冷（本版优先验证）"), h("option", { value: "cooled" }, "制冷型（冷阑/无热化留待后续）"))),
            h("label", null, h("div", { style: small }, "波长采样数"), h("input", { style: input, type: "number", value: form.waveCount, onChange: function (e) { setField("waveCount", e.target.value); } }))),
          h("button", { style: btn, disabled: locked, onClick: function () { setTab("req"); run("theory", { slug: form.slug, title: form.title, spec: specForm }); } }, busy === "theory" ? "正在计算…" : "计算理论候选"),
          h("button", { style: btn2, disabled: locked, onClick: function () { setForm(DEFAULTS); } }, "恢复示例规格"),
          h("div", { style: Object.assign({ marginTop: 8 }, small) }, "输入由你给出；插件整理规格并列出假设。理论阶段不会改写 Optiland。改变需求会清空此前的选择与实测结果。")));
        if (theory) {
          var cells = [["工作波段", p.spec.band + " · " + p.spec.waveMinUm + "–" + p.spec.waveMaxUm + " µm"], ["EFL / F#", p.spec.eflMm + " mm / F/" + p.spec.fNumber], ["入瞳口径", (p.spec.apertureMm || 0).toFixed(2) + " mm"], ["半视场 / 全视场", p.spec.halfFieldDeg + "° / " + theory.metrics.fullFieldDeg.toFixed(3) + "°"], ["中心波长", theory.metrics.lambdaUm.toFixed(2) + " µm"], ["艾里斑半径估算", theory.metrics.airyRadiusUm.toFixed(1) + " µm = 1.22 λ F/#"], ["衍射截止频率", theory.metrics.diffractionCutoffCyclesMm.toFixed(1) + " cycles/mm"], ["探测器 Nyquist", theory.metrics.nyquistCyclesMm.toFixed(2) + " cycles/mm"], ["像高估算", theory.metrics.imageHeightMm.toFixed(3) + " mm"], ["设计域", "共轴 · 定焦 · 常温标称"]];
          content.push(h("div", { key: "reqsum", style: box }, h("h3", { style: { marginTop: 0 } }, "整理后的规格与衍射极限估算"),
            h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 8 } }, cells.map(function (x) { return h("div", { key: x[0], style: cell }, h("div", { style: small }, x[0]), h("b", null, x[1])); })),
            h("p", { style: small }, "以上为一阶理论估算，不是 Zemax 实测结果。设计必须先把理论一阶数据算对、核对达标，再做仿真与建模。"),
            theory.assumptions.map(function (a, i) { return h("div", { key: i, style: small }, "• " + a); })));
        }
      }

      if (tab === "plan") {
        if (!theory) content.push(h("div", { key: "none", style: box }, "还没有候选。先到“① 需求与理论”填写规格并计算。"));
        else {
          var rec = theory.recommendation;
          content.push(h("div", { key: "rec", style: Object.assign({}, box, { borderColor: C.accent, background: C.accentSoft }) }, h("b", { style: { color: C.accent } }, "插件推荐：" + rec.name), h("div", { style: { marginTop: 4 } }, rec.reasons.join("；")), h("div", { style: Object.assign({ marginTop: 6 }, small) }, "注意：" + rec.caveat)));
          theory.candidates.forEach(function (c) {
            var selected = choice && choice.id === c.id;
            var surfaceTable = null;
            if (c.seed) {
              surfaceTable = h("table", { style: { width: "100%", borderCollapse: "collapse", color: C.text } },
                h("thead", null, h("tr", null, ["面", "R (mm)", "厚度/间隔 (mm)", "材料", "半口径 (mm)", "圆锥 k"].map(function (x) { return h("th", { key: x, style: { textAlign: "left", padding: 4, borderBottom: "1px solid " + C.line } }, x); }))),
                h("tbody", null, c.seed.surfaces.map(function (r, i) { return h("tr", { key: i }, [i + 1, r.radius.toFixed(3), r.thickness.toFixed(3), r.material || "空气", r.semiDiameter.toFixed(2), Number(r.conic || 0).toFixed(3)].map(function (x, j) { return h("td", { key: j, style: { padding: 4, borderBottom: "1px solid #e5eaf1" } }, x); })); })));
            }
            content.push(h("div", { key: c.id, style: Object.assign({}, box, selected ? { borderColor: C.good, boxShadow: "inset 3px 0 0 " + C.good } : {}) },
              h("div", { style: { display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 } }, h("div", null, h("h3", { style: { margin: 0 } }, c.name), h("div", { style: Object.assign({ color: C.dim }, small) }, c.tag)), h("div", null, c.recommended ? h(Pill, { ok: true }, "★ 插件推荐") : null, selected ? h(Pill, { ok: true }, "✓ 已选") : null, h(Pill, { ok: c.cost === "低" }, "成本：" + c.cost), h(Pill, { ok: c.risk === "中" }, "风险：" + c.risk)))),
              h("p", null, c.summary),
              h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(250px,1fr))", gap: 12 } },
                h("div", null, h("b", { style: { color: C.good } }, "优点"), c.pros.map(function (x, i) { return h("div", { key: i, style: small }, "＋ " + x); }), h("b", { style: { color: C.warn } }, "代价与风险"), c.cons.map(function (x, i) { return h("div", { key: i, style: small }, "− " + x); })),
                h("div", null, h("b", null, "理论说明"), h("div", { style: small }, c.theory), h("div", { style: Object.assign({ marginTop: 6 }, small) }, "适合：" + c.recommendedFor))),
              c.seed ? h("details", { style: { marginTop: 8 } }, h("summary", { style: { cursor: "pointer", color: C.accent } }, "查看初始结构 · " + c.elements.length + " 片 / " + c.seed.surfaces.length + " 个折射面 · 一阶焦距 " + c.seed.paraxialEflMm.toFixed(3) + " mm"), h("div", { style: Object.assign({ overflowX: "auto", marginTop: 8 }, small) }, surfaceTable)) : h("div", { style: { color: C.bad } }, "种子生成失败：" + c.seedError),
              h("button", { style: selected ? Object.assign({}, btn, { background: C.good }) : btn, disabled: locked || selected, onClick: function () { run("choose", { candidateId: c.id }); } }, selected ? "你已选定此结构" : "选择这个结构"),
              h("div", { style: small }, "点击即记录为你本人的方案选择；选择后下一阶段才会解锁 Optiland 数值建模。"));
          });
        }
      }

      if (tab === "opt") {
        var mtfNow = mtfSeriesOf(m);
        var hasSim = !!(m && (mtfNow.length || m.rmsSpotUm != null || (m.spot && Array.isArray(m.spot.rows) && m.spot.rows.length)));
        var working = !!(busy || st.busy);
        var stages = [
          ["1", "建模", !!p && !!p.modelPath, (busy === "build" || st.phase === "building")],
          ["2", "仿真", hasSim, (busy === "evaluate" || st.phase === "evaluating")],
          ["3", "优化", !!(p && p.rounds && p.rounds.length), (busy === "optimize" || st.phase === "optimizing")],
          ["4", "可行性", !!(p && p.feasibility), (busy === "feasibility" || ["checking", "redesigning"].includes(st.phase))],
          ["5", "报告", !!(p && p.reportPath), busy === "report"]
        ];
        var stageView = h("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", margin: "10px 0 4px" } },
          stages.map(function (s, i) {
            var isActive = s[3], isDone = s[2] && !isActive;
            return h("div", { key: s[0], style: { display: "flex", alignItems: "center", gap: 6 } },
              h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 11px", borderRadius: 99, background: isActive ? C.accentSoft : isDone ? "#effaf3" : C.soft, border: "1px solid " + (isActive ? "#9ec5ff" : isDone ? "#bce2ce" : C.line), color: isActive ? C.accent : isDone ? C.good : C.dim, fontWeight: 700, fontSize: 13 } },
                h("span", null, isActive ? "◉" : isDone ? "✓" : "○"), h("span", null, s[0] + " " + s[1]), s[0] === "3" && p && p.rounds && p.rounds.length ? h("span", null, "· " + p.rounds.length + " 轮") : null),
              i < stages.length - 1 ? h("span", { style: { color: C.line, fontWeight: 800 } }, "→") : null);
          }));
        content.push(h("div", { key: "ops", style: box },
          h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" } },
            h("div", null, h("h3", { style: { margin: 0 } }, "建模、仿真与优化工作台"), h("div", { style: Object.assign({ marginTop: 3 }, small) }, choice ? "当前结构：" + choice.name + (choice.differsFromRecommendation ? "（你选择的不同路线）" : "（采用推荐）") : "还没有选定结构，请先到“② 候选与选择”点选。")),
            h("span", { style: { fontSize: 12, color: C.dim, border: "1px solid " + C.line, borderRadius: 99, padding: "3px 9px", background: "#ffffff" } }, "Optiland 数值引擎 · 非 Zemax ZOS-API")),
          stageView,
          h("div", { style: { marginTop: 8 } },
            h("button", { style: (p && !hasSim) ? btn : btn2, disabled: locked || !choice, onClick: function () { run("build"); } }, busy === "build" || st.busy && st.phase === "building" ? "正在建模…" : "① 重新建模 / 写入 Optiland"),
            h("button", { style: hasSim ? btn2 : btn, disabled: locked || !p || !p.modelPath, onClick: function () { run("evaluate"); } }, busy === "evaluate" || st.busy && st.phase === "evaluating" ? "正在计算 MTF / 点列…" : hasSim ? "② 重新运行仿真" : "② 运行仿真（MTF + 点列）"),
            h("select", { style: Object.assign({}, input, { width: 108, height: 32, display: "inline-block", marginRight: 6 }), value: cycles, onChange: function (e) { setCycles(Number(e.target.value)); }, disabled: locked || !p || !p.modelPath }, [1, 5, 10].map(function (n) { return h("option", { key: n, value: n }, n + " cycles"); })),
            h("button", { style: btn, disabled: locked || !p || !p.modelPath, onClick: function () { run("optimize", { cycles: cycles }); } }, busy === "optimize" || st.busy && st.phase === "optimizing" ? "优化中，完成后自动评估…" : "③ 优化一轮并另存版本")),
          h("div", { style: Object.assign({ marginTop: 8 }, small) }, working ? "正在执行：" + (st.message || "请稍候…") : "仿真完成后，指标、MTF 曲线、点列半径矩阵、结构示意和加工检查会集中显示在下方同一个结果界面；再到“⑥ 可行性分析”运行公差与批量统计良率。自动调参只改现有面的曲率和厚度/间隔；增删镜片、换材料、非球面等结构改动必须先征得你同意。")));
        content.push(h(ResultsOverview, { key: "results", p: p, m: m }));
        if (p && Array.isArray(p.buildProgress) && p.buildProgress.length) {
          content.push(h("div", { key: "buildsteps", style: box }, h("h3", { style: { marginTop: 0 } }, "本次建模步骤记录"),
            h("div", { style: small }, "Optiland 写入模型时逐条推送；记录保存在项目里，完成后可回看每一步写了哪些面的参数。"),
            p.buildProgress.map(function (ev, i) { return h("div", { key: i, style: { display: "flex", gap: 8, alignItems: "flex-start", padding: "6px 0", borderBottom: "1px solid #e5eaf1" } }, h("span", { style: Object.assign({ whiteSpace: "nowrap", color: C.dim }, mono, small) }, ev.time || ""), ev.step != null ? h("span", { style: { whiteSpace: "nowrap", color: C.accent, fontWeight: 700, fontSize: 12 } }, "步骤 " + ev.step + "/" + (ev.total || "?")) : null, h("span", { style: { flex: 1, color: C.text, lineHeight: 1.6 } }, ev.message || "")); })));
        }
        if (p && p.rawInspection && Array.isArray(p.rawInspection.surfaces)) {
          var rows = p.rawInspection.surfaces.map(function (r) { return h("tr", { key: r.index }, [r.index, r.comment || (r.isObject ? "OBJ" : r.isImage ? "IMA" : ""), r.radius == null ? "∞" : r.radius, r.thickness == null ? "∞" : r.thickness, r.material || "空气", r.semiDiameter, Number(r.conic || 0), r.isObject ? "物面" : r.isImage ? "像面" : "折射面"].map(function (x, j) { return h("td", { key: j, style: { padding: 4, borderBottom: "1px solid #e5eaf1", whiteSpace: j === 1 ? "normal" : "nowrap" } }, String(x)); })); });
          var lensRows = p.rawInspection.geometry && Array.isArray(p.rawInspection.geometry.lenses) ? p.rawInspection.geometry.lenses : [];
          var tables = h("div", null,
            h("h4", null, "全部表面（Optiland 引擎回读）"),
            h("div", { style: Object.assign({ overflowX: "auto" }, small) }, h("table", { style: { width: "100%", borderCollapse: "collapse", color: C.text } }, h("thead", null, h("tr", null, ["面", "注释", "R (mm)", "厚度 (mm)", "材料", "半口径 (mm)", "k", "类型"].map(function (x) { return h("th", { key: x, style: { textAlign: "left", padding: 4, borderBottom: "1px solid " + C.line, whiteSpace: "nowrap" } }, x); }))), h("tbody", null, rows))),
            lensRows.length ? h("div", null, h("h4", null, "镜片中心 / 边缘厚度与空气间隔"), h("div", { style: Object.assign({ overflowX: "auto" }, small) }, h("table", { style: { width: "100%", borderCollapse: "collapse", color: C.text } }, h("thead", null, h("tr", null, ["镜片", "材料", "中心厚度 (mm)", "边缘厚度 (mm)", "边缘半口径 (mm)", "其后空气间隔 (mm)"].map(function (x) { return h("th", { key: x, style: { textAlign: "left", padding: 4, borderBottom: "1px solid " + C.line, whiteSpace: "nowrap" } }, x); }))), h("tbody", null, lensRows.map(function (l, i) { var vals = [l.name, l.material, fmtNum(l.centerThicknessMm, 3), fmtNum(l.edgeThicknessMm, 3), fmtNum(l.edgeSemiDiameterMm, 3), fmtNum(l.airAfterMm, 3)]; return h("tr", { key: i }, vals.map(function (x, j) { return h("td", { key: j, style: { padding: 4, borderBottom: "1px solid #e5eaf1" } }, String(x)); })); }))))) : null);
          content.push(h("details", { key: "insp", style: box }, h("summary", { style: { cursor: "pointer", fontWeight: 700, color: C.accent } }, "展开完整结构数据：8 行表面表 + 镜片厚度 / 间隔表"), tables));
        }
      }

      if (tab === "feas") {
        content.push(h(FeasibilityPanel, { key: "feas", p: p, st: st, busy: busy, locked: locked, run: run }));
      }

      if (tab === "report") {
        content.push(h("div", { key: "rep", style: box }, h("h3", { style: { marginTop: 0 } }, "设计报告与交付物"),
          h("button", { style: btn, disabled: locked || !p, onClick: function () { run("report"); } }, busy === "report" ? "正在生成…" : "生成 / 刷新报告"),
          h("button", { style: btn2, disabled: !report, onClick: function () { var b = new Blob([report], { type: "text/markdown;charset=utf-8" }); var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = (p ? p.slug : "design") + "-report.md"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); } }, "下载 report.md"),
          p ? h("div", { style: Object.assign({ marginTop: 8 }, small) }, "模型：" + (p.modelPath || "尚未生成") + "　报告：" + (p.reportPath || "尚未写出")) : null));
        content.push(h("div", { key: "hist", style: box }, h("h3", { style: { marginTop: 0 } }, "操作历史"), (st.history || []).slice().reverse().map(function (x, i) { return h("div", { key: i, style: Object.assign({ padding: "4px 0", borderBottom: "1px solid #e5eaf1" }, small) }, h("span", { style: { color: C.accent } }, x.time + " · " + x.action), " — " + x.detail); })));
        content.push(h("div", { key: "log", style: box }, h("h3", { style: { marginTop: 0 } }, "全部引擎日志（最近 30 条）"), h("div", { style: { maxHeight: 180, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap", color: C.dim, background: "#ffffff", border: "1px solid " + C.line, borderRadius: 6, padding: 8, fontFamily: "Consolas, monospace" } }, (st.logs || []).slice(-30).map(function (l, i) { return h("div", { key: i, style: l.level === "error" ? { color: C.bad } : l.level === "warn" ? { color: C.warn } : l.level === "info" ? { color: C.text } : null }, l.time + " [" + l.level + "] " + l.text); }))));
        if (report) content.push(h("div", { key: "md", style: box }, h("h3", { style: { marginTop: 0 } }, "报告预览（Markdown 源）"), h("pre", { style: { whiteSpace: "pre-wrap", fontFamily: "Consolas, monospace", fontSize: 12, lineHeight: 1.6, margin: 0, color: C.text } }, report)));
      }

      if (tab === "zemax") {
        content.push(h(ZemaxEntry, { key: "zemax-entry", p: p }));
      }

      return h("div", { style: scrollRoot }, header, progress, bar, h("div", { style: { padding: 16, maxWidth: 1200, margin: "0 auto" } }, content));
    }

    class PanelBoundary extends React.Component {
      constructor(props) { super(props); this.state = { error: null }; }
      static getDerivedStateFromError(error) { return { error: error }; }
      render() {
        if (this.state.error) {
          var msg = this.state.error && this.state.error.message ? this.state.error.message : String(this.state.error);
          return h("div", { style: Object.assign({}, scrollRoot, { padding: 24 }) },
            h("div", { style: Object.assign({}, box, { borderColor: C.bad, background: C.badSoft }) },
              h("h3", { style: { marginTop: 0, color: C.bad } }, "面板显示遇到问题，数据和 Optiland 模型没有被改动"),
              h("div", { style: { whiteSpace: "pre-wrap", marginBottom: 10 } }, msg),
              h("button", { style: btn, onClick: function () { this.setState({ error: null }); }.bind(this) }, "重新加载显示")));
        }
        return this.props.children;
      }
    }
    function SafeDashboard() { return h(PanelBoundary, null, h(Dashboard)); }

    function apply(ctx) {
      ctx.slots.inject("sidebar.panellist", function () { return ctx.slots.register({ name: "sidebar.panellist", id: ID, order: 31, label: function () { return TITLE; } }, SidebarIcon); });
      ctx.slots.inject("main", function () { return ctx.slots.register({ name: "main", key: ID, order: 31, label: function () { return TITLE; } }, SafeDashboard); });
    }
    var module = { exports: { apply: apply, inject: ["slots"], Dashboard: Dashboard, SafeDashboard: SafeDashboard, MtfChart: MtfChart, ZemaxEntry: ZemaxEntry, AutoDesignBox: AutoDesignBox, FeasibilityPanel: FeasibilityPanel, ReflectiveDashboard: ReflectiveDashboard, ReflectiveLayout: ReflectiveLayout, ReflectiveResults: ReflectiveResults, ReflectiveFeasibility: ReflectiveFeasibility, ReflectiveOutputs: ReflectiveOutputs, zemaxInputText: zemaxInputText, zemaxRows: zemaxRows, ID: ID } };
    return module.exports;
  }
});
