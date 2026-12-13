/* 비욘드라인 — phone-first chart renderers (portrait versions of the desktop charts).
   Every chart is drawn in a 340-wide viewBox so text stays ~13-16px on a phone. */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const C = { main: '#3E4DA8', main2: '#5A68BC', main3: '#8D97D6', sub: '#C5CBEA', acc: '#F2B33D', acc2: '#B57A0E', tx: '#28283A', mute: '#6E6C80', line: '#EFE5CC', red: '#A2401B', up: '#D2403A' };
  const G = 'Gowun Dodum,sans-serif';
  const el = (p, t, a = {}, x) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (x != null) e.textContent = x; p.appendChild(e); return e; };
  const $ = id => document.getElementById(id);
  const fit = (s, w, h) => { s.setAttribute('viewBox', `0 0 ${w} ${h}`); s.setAttribute('width', '100%'); };

  /* vertical bars + margin circles. items: [{l:'3Q25', v:24.4, m:46.6}], fmt for value */
  function bars(id, items, o = {}) {
    const s = $(id); if (!s) return; const W = 340, H = 280; fit(s, W, H);
    const B = 228, T = 50, max = Math.max(...items.map(d => d.v)), k = (B - T) / max, step = W / items.length, bw = Math.min(46, step * .62);
    items.forEach((d, i) => {
      const cx = step * i + step / 2, h = d.v * k, last = i === items.length - 1;
      el(s, 'rect', { x: cx - bw / 2, y: B - h, width: bw, height: h, rx: 6, fill: last ? C.main : C.sub });
      el(s, 'text', { x: cx, y: B - h - 8, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700, fill: C.tx }, o.fmt ? o.fmt(d.v) : d.v);
      d.l.split('\n').forEach((t, j) => el(s, 'text', { x: cx, y: B + 18 + j * 15, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': j ? 700 : 400, fill: C.mute }, t));
      if (d.m != null) { const cy = Math.min(B - h + 26, B - 18); el(s, 'circle', { cx, cy, r: 17, fill: '#fff', stroke: C.acc, 'stroke-width': 2.5 }); el(s, 'text', { x: cx, y: cy + 4.5, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 800, fill: C.acc2 }, (o.mfmt ? o.mfmt(d.m) : Math.round(d.m)) + '%'); }
    });
    el(s, 'text', { x: 0, y: 14, 'font-size': 12, fill: C.mute }, o.unit || '');
    if (items[0].m != null) el(s, 'text', { x: W, y: 14, 'text-anchor': 'end', 'font-size': 12, 'font-weight': 700, fill: C.acc2 }, '○ 영업이익률');
  }

  /* horizontal bars, label above each bar. rows: [{l, v, c, t (text on bar end), note}] */
  function hbars(id, rows, o = {}) {
    const s = $(id); if (!s) return; const W = 340, rh = 52, top = o.top || 4, H = top + rows.length * rh + (o.ref ? 30 : 4); fit(s, W, H);
    const max = o.max || Math.max(...rows.map(r => Math.abs(r.v))), k = (W - 70) / max;
    rows.forEach((r, i) => {
      const y = top + i * rh;
      el(s, 'text', { x: 0, y: y + 14, 'font-size': 13, 'font-weight': 700, fill: C.tx }, r.l);
      if (r.note) el(s, 'text', { x: W, y: y + 14, 'text-anchor': 'end', 'font-size': 11.5, fill: C.mute }, r.note);
      const w = Math.max(Math.abs(r.v) * k, 3);
      el(s, 'rect', { x: 0, y: y + 21, width: w, height: 22, rx: 5, fill: r.c || C.main });
      el(s, 'text', { x: w + 6, y: y + 37, 'font-size': 13, 'font-weight': 800, fill: C.tx }, r.t != null ? r.t : r.v);
    });
    if (o.ref) {
      const x = o.ref.v * k, y2 = top + rows.length * rh;
      el(s, 'line', { x1: x, x2: x, y1: top, y2, stroke: C.up, 'stroke-dasharray': '4 4', 'stroke-width': 1.5 });
      el(s, 'text', { x: Math.min(x, W - 4), y: y2 + 18, 'text-anchor': x > W / 2 ? 'end' : 'start', 'font-size': 12, fill: C.up }, o.ref.l);
    }
  }

  /* vertical sankey: revenue -> gross profit -> operating income -> pre-tax -> net income.
     d = {rev, cogs, gp, opex, op, adj (signed: + inflow / - outflow), pbt, tax, ni, L:{...labels}} */
  function sankey(id, d) {
    const s = $(id); if (!s) return; const W = 340; const R = [34, 154, 274, 394, 514], H = 600; fit(s, W, H);
    const X = 104, k = 150 / d.rev, bh = 10;
    const rib = (sx, sw, sy, tx, ty, c, op) => { const m = (sy + ty) / 2; el(s, 'path', { d: `M${sx},${sy}C${sx},${m} ${tx},${m} ${tx},${ty}L${tx + sw},${ty}C${tx + sw},${m} ${sx + sw},${m} ${sx + sw},${sy}Z`, fill: c, 'fill-opacity': op }); };
    const node = (x, y, v, c) => el(s, 'rect', { x, y, width: Math.max(v * k, 4), height: bh, rx: 3, fill: c });
    const ml = (y, a, b, sub) => {
      el(s, 'text', { x: X - 10, y: y + 2, 'text-anchor': 'end', 'font-size': 13, 'font-weight': 700, fill: C.tx }, a);
      el(s, 'text', { x: X - 10, y: y + 20, 'text-anchor': 'end', 'font-size': 15, 'font-family': G, fill: C.main }, b);
      if (sub) el(s, 'text', { x: X - 10, y: y + 36, 'text-anchor': 'end', 'font-size': 11.5, fill: C.mute }, sub);
    };
    const cl = (x, y, lines, c) => { const r = x > 212; lines.forEach((t, i) => el(s, 'text', { x: r ? W : x, 'text-anchor': r ? 'end' : 'start', y: y + 30 + i * 15, 'font-size': i ? 11.5 : 12.5, 'font-weight': i ? 400 : 700, fill: i ? C.mute : (c || C.acc2) }, t)); };
    const off = 26;
    rib(X, d.gp * k, R[0] + bh, X, R[1], C.main, .22); const c1 = X + d.gp * k + off; rib(X + d.gp * k, d.cogs * k, R[0] + bh, c1, R[1], C.acc, .45);
    rib(X, d.op * k, R[1] + bh, X, R[2], C.main, .22); const c2 = X + d.op * k + off; rib(X + d.op * k, d.opex * k, R[1] + bh, c2, R[2], C.acc, .45);
    let c3 = null;
    if (d.adj < 0) { rib(X, d.pbt * k, R[2] + bh, X, R[3], C.main, .22); c3 = X + d.pbt * k + off; rib(X + d.pbt * k, -d.adj * k, R[2] + bh, c3, R[3], C.acc2, .38); }
    else { rib(X, d.op * k, R[2] + bh, X, R[3], C.main, .22); }
    rib(X, d.ni * k, R[3] + bh, X, R[4], C.main, .22); const c4 = X + d.ni * k + off; rib(X + d.ni * k, d.tax * k, R[3] + bh, c4, R[4], C.acc2, .38);
    node(X, R[0], d.rev, C.main); node(X, R[1], d.gp, C.main); node(c1, R[1], d.cogs, C.acc); node(X, R[2], d.op, C.main); node(c2, R[2], d.opex, C.acc);
    node(X, R[3], d.pbt, C.main); if (c3) node(c3, R[3], -d.adj, C.acc2); node(X, R[4], d.ni, C.main); node(c4, R[4], d.tax, C.acc2);
    const L = d.L;
    const NM = d.N || ['매출', '매출총이익', '영업이익', '세전이익', '순이익'];
    ml(R[0], NM[0], L.rev); ml(R[1], NM[1], L.gp[0], L.gp[1]); ml(R[2], NM[2], L.op[0], L.op[1]); ml(R[3], NM[3], L.pbt[0], L.pbt[1]); ml(R[4], NM[4], L.ni[0], L.ni[1]);
    cl(c1, R[1], L.cogs); cl(c2, R[2], L.opex);
    if (c3) cl(c3, R[3], L.adj, C.red); else L.adj.forEach((t, i) => el(s, 'text', { x: X + d.pbt * k + 8, y: R[3] + 9 + i * 15, 'font-size': i ? 11.5 : 12.5, 'font-weight': i ? 400 : 700, fill: i ? C.mute : C.main2 }, t));
    cl(c4, R[4], L.tax);
  }

  /* portrait two-column treemap. A/LE: [[name, value, prev]] ; o:{fmt, unit, left, right} */
  function squarify(items, x, y, W, H) {
    const tot = items.reduce((a, b) => a + b.v, 0), sc = W * H / tot, res = []; let rest = items.map(i => ({ ...i, a: i.v * sc }));
    const worst = (r, sd) => { const sum = r.reduce((a, b) => a + b.a, 0), mx = Math.max(...r.map(z => z.a)), mn = Math.min(...r.map(z => z.a)); return Math.max(sd * sd * mx / (sum * sum), sum * sum / (sd * sd * mn)); };
    while (rest.length) {
      const sd = Math.min(W, H); let row = [rest[0]], best = worst(row, sd), i = 1;
      while (i < rest.length) { const nr = row.concat(rest[i]), wv = worst(nr, sd); if (wv <= best) { row = nr; best = wv; i++; } else break; }
      const ra = row.reduce((a, b) => a + b.a, 0);
      if (W >= H) { const cw = ra / H; let yy = y; row.forEach(r => { const h = r.a / cw; res.push({ ...r, x, y: yy, w: cw, h }); yy += h; }); x += cw; W -= cw; }
      else { const ch = ra / W; let xx = x; row.forEach(r => { const w = r.a / ch; res.push({ ...r, x: xx, y, w, h: ch }); xx += w; }); y += ch; H -= ch; }
      rest = rest.slice(row.length);
    }
    return res;
  }
  function treemap(id, A, LE, o) {
    const s = $(id); if (!s) return; const W = 340, H = 470, top = 40, cw = 160; fit(s, W, top + H);
    const ac = ['#3E4DA8', '#4A58B3', '#5A68BC', '#6A77C4', '#7F89CB', '#929BD3', '#A7AEDC', '#BBC1E5'];
    const lc = ['#E4E1EC', '#D9D6E4', '#CCC8DA', '#BFBBCF', '#B3AEC6'];
    const f = o.fmt || (v => v);
    const fs = (n, base, w) => Math.max(8.5, Math.min(base, (w - 12) / (n.length * 0.98)));
    const draw = (list, x, col, tc) => squarify(list.map(([n, v, p], i) => ({ n, v, p, i })).sort((a, b) => b.v - a.v), x, top, cw, H).forEach(r => {
      el(s, 'rect', { x: r.x + 1.5, y: r.y + 1.5, width: r.w - 3, height: r.h - 3, rx: 7, fill: col(r) }); const t = tc(r);
      const d = r.p != null ? r.v - r.p : null, ds = d == null ? '' : '(' + (d >= 0 ? '+' : '−') + f(Math.abs(d)) + ')';
      if (r.h >= 58 && r.w >= 64) {
        el(s, 'text', { x: r.x + 8, y: r.y + 18, 'font-size': fs(r.n, 11.5, r.w), 'font-weight': 700, fill: t }, r.n);
        el(s, 'text', { x: r.x + 8, y: r.y + 38, 'font-size': r.h > 120 && r.w > 100 ? 20 : 15, 'font-family': G, fill: t }, f(r.v));
        if (ds && r.h >= 70) el(s, 'text', { x: r.x + 8, y: r.y + (r.h > 120 && r.w > 100 ? 56 : 52), 'font-size': 10.5, fill: t, 'fill-opacity': .85 }, ds);
      } else if (r.h >= 30) {
        el(s, 'text', { x: r.x + 6, y: r.y + 14, 'font-size': fs(r.n, 10.5, r.w), 'font-weight': 700, fill: t }, r.n);
        el(s, 'text', { x: r.x + 6, y: r.y + 27, 'font-size': 11, fill: t }, f(r.v));
      } else el(s, 'text', { x: r.x + 6, y: r.y + r.h / 2 + 4, 'font-size': 10, 'font-weight': 700, fill: t }, r.n + ' ' + f(r.v));
    });
    draw(A, 0, r => ac[Math.min(r.i, ac.length - 1)], r => r.i < 5 ? '#fff' : C.tx);
    const eq = LE.findIndex(x => x[0] === '자본');
    draw(LE, W - cw, r => r.i === eq ? C.acc : lc[Math.min(r.i - (r.i > eq ? 1 : 0), lc.length - 1)], () => C.tx);
    el(s, 'text', { x: 0, y: 16, 'font-size': 12.5, 'font-weight': 800, fill: C.main }, o.left);
    el(s, 'text', { x: W - cw, y: 16, 'font-size': 12.5, 'font-weight': 800, fill: C.acc2 }, o.right);
    el(s, 'text', { x: W / 2, y: top + H / 2 + 6, 'text-anchor': 'middle', 'font-size': 18, fill: C.mute }, '=');
  }

  /* horizontal waterfall as a list, grouped by activity.
     rows: ['b'|'h'|'d', label, value]  ('h' = group header with total text in value) */
  function waterfall(id, rows, o = {}) {
    const s = $(id); if (!s) return; const W = 340, LW = 104;
    const H = rows.reduce((a, r) => a + (r[0] === 'h' ? 34 : 30), 0) + 6; fit(s, W, H);
    let run = 0, max = 0; rows.forEach(r => { if (r[0] === 'b') run = r[2]; else if (r[0] === 'd') run += r[2]; max = Math.max(max, run); });
    const k = (W - LW - 52) / max, f = o.fmt || (v => v); let y = 0; run = 0;
    const bg = { o: '#E6E9F8', i: '#FFF1D2', f: '#EEEDF3', x: '#F4F2EA' }, fg = { o: C.main, i: C.acc2, f: C.tx, x: C.mute };
    rows.forEach(r => {
      const [t, n, v, g] = r;
      if (t === 'h') {
        el(s, 'rect', { x: 0, y: y + 4, width: W, height: 24, rx: 6, fill: bg[g] });
        el(s, 'text', { x: 8, y: y + 21, 'font-size': 12.5, 'font-weight': 800, fill: fg[g] }, n);
        el(s, 'text', { x: W - 8, y: y + 21, 'text-anchor': 'end', 'font-size': 12.5, 'font-weight': 800, fill: fg[g] }, v);
        y += 34; return;
      }
      let x0, x1, col;
      if (t === 'b') { x0 = 0; x1 = v; run = v; col = C.main; } else { x0 = Math.min(run, run + v); x1 = Math.max(run, run + v); col = v >= 0 ? C.main3 : C.acc; run += v; }
      el(s, 'text', { x: LW - 8, y: y + 19, 'text-anchor': 'end', 'font-size': 12.5, 'font-weight': t === 'b' ? 800 : 500, fill: C.tx }, n);
      el(s, 'rect', { x: LW + x0 * k, y: y + 5, width: Math.max((x1 - x0) * k, 2.5), height: 20, rx: 4, fill: col });
      el(s, 'text', { x: LW + x1 * k + 5, y: y + 19.5, 'font-size': 12.5, 'font-weight': 800, fill: t === 'b' ? C.main : (v >= 0 ? C.tx : C.acc2) }, t === 'b' ? f(v) : (v >= 0 ? '+' : '−') + f(Math.abs(v)));
      y += 30;
    });
  }

  /* phone tables: every .tbl cell gets its column name so CSS can stack rows as cards */
  function tables() {
    document.querySelectorAll('table.tbl').forEach(t => {
      const hs = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
      t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (hs[i]) td.setAttribute('data-label', hs[i]); }));
    });
  }

  window.MC = { bars, hbars, sankey, treemap, waterfall, tables, C };
  if (document.readyState !== 'loading') tables(); else document.addEventListener('DOMContentLoaded', tables);
})();
