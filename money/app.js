/* 몽글 가계부 — 뱅크샐러드 엑셀을 이 기기 안에서만 읽어서 보여줍니다.
   데이터는 서버로 보내지 않고 이 브라우저의 localStorage에만 저장됩니다. */
'use strict';
const KEY = 'monggeul_v1';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- 상태 ---------- */
let S = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
S.people ||= {};
S.settings = Object.assign({
  names: { me: '나', mate: '짝꿍' },
  budget: { me: 0, mate: 0 },
  oneoff: 1000000,
  investKw: '업비트,빗썸,코인원,코빗,증권,키움,미래에셋'
}, S.settings || {});
S.goals ||= [];
S.ui = Object.assign({ tab: 'me', month: null, hide: false, showAll: false }, S.ui || {});
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('저장 공간이 부족해요'); } };
let uploadFor = 'me';

/* ---------- 포맷 ---------- */
function won(n, sign) {
  const a = Math.abs(n), s = n < 0 ? '-' : (sign && n > 0 ? '+' : '');
  let t;
  if (a >= 1e8) t = (a / 1e8).toFixed(a >= 1e9 ? 1 : 2).replace(/\.?0+$/, '') + '억';
  else if (a >= 1e4) t = Math.round(a / 1e4).toLocaleString() + '만';
  else t = Math.round(a).toLocaleString();
  return `<span class="amtv">${s}${t}원</span>`;
}
const pct = (n, d = 0) => (isFinite(n) ? (n * 100).toFixed(d) : '–') + '%';
const ymLabel = m => `${m.slice(0, 4)}년 ${+m.slice(5)}월`;
const daysIn = m => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
const prevM = (m, k = 1) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 - k, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

/* ---------- 파서 ---------- */
function serialToYmd(v) {
  if (v == null) return null;
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5);
    return d.toISOString().slice(0, 10);
  }
  const m = String(v).match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
}
function timeFrac(v) {
  if (typeof v === 'number') return v % 1;
  const m = String(v || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? (+m[1] * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400 : 0;
}
async function parseFile(file) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const txName = wb.SheetNames.find(n => n.includes('가계부'));
  if (!txName) throw new Error("'가계부 내역' 시트를 못 찾았어요");
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[txName], { header: 1, raw: true, defval: null });
  const h = rows[0].map(x => String(x || '').trim());
  const ix = k => h.indexOf(k);
  const I = { d: ix('날짜'), t: ix('시간'), ty: ix('타입'), c: ix('대분류'), s: ix('소분류'), n: ix('내용'), a: ix('금액'), p: ix('결제수단') };
  if (I.d < 0 || I.a < 0) throw new Error('가계부 내역의 열 이름이 예상과 달라요');
  const tx = [];
  for (const r of rows.slice(1)) {
    const d = serialToYmd(r[I.d]);
    if (!d) continue;
    tx.push([d, +timeFrac(r[I.t]).toFixed(5), r[I.ty] || '', r[I.c] || '미분류', r[I.s] || '', String(r[I.n] ?? ''), +r[I.a] || 0, r[I.p] || '']);
  }
  tx.sort((a, b) => (b[0] + b[1]).localeCompare(a[0] + a[1]) || b[1] - a[1]);
  const sumName = wb.SheetNames.find(n => n.includes('현황'));
  const fin = sumName ? parseSummary(wb.Sheets[sumName]) : { assets: [], liabs: [], invests: [], loans: [] };
  return { tx, ...fin, asOf: tx.length ? tx[0][0] : null, uploadedAt: new Date().toISOString() };
}
function parseSummary(ws) {
  // 뱅샐현황 시트는 B열부터 시작해서, A열 기준으로 범위를 고정해야 열 번호가 맞아요
  const rg = XLSX.utils.decode_range(ws['!ref'] || 'A1'); rg.s.c = 0; rg.s.r = 0;
  const R = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, range: rg });
  const out = { assets: [], liabs: [], invests: [], loans: [], credit: null };
  let sec = '', hdr = false, gA = null, gL = null, done = false;
  for (const r of R) {
    const b = typeof r[1] === 'string' ? r[1].trim() : r[1];
    if (typeof b === 'string' && /^\d+\./.test(b)) { sec = b.replace(/^\d+\./, ''); hdr = false; done = false; continue; }
    if (done) continue;
    if (sec.includes('고객')) {
      if (b === '이름') { hdr = true; continue; }
      if (hdr && typeof r[4] === 'number') { out.credit = r[4]; done = true; }
    } else if (sec.includes('재무')) {
      if (b === '항목') { hdr = true; continue; }
      if (!hdr) continue;
      if (b === '총자산' || b === '순자산') { done = true; continue; }
      if (b) gA = b;
      if (r[5]) gL = r[5];
      if (r[2] != null && typeof r[4] === 'number') out.assets.push({ g: gA, n: String(r[2]), v: r[4] });
      if (r[6] != null && typeof r[8] === 'number') out.liabs.push({ g: gL, n: String(r[6]), v: r[8] });
    } else if (sec.includes('투자') || sec.includes('대출')) {
      // 머리글 이름으로 열 위치를 찾아요 (상품명 칸이 두 칸 병합되어 있음)
      if (b === '투자상품종류' || b === '대출종류') { hdr = {}; r.forEach((v, i) => { if (v != null) hdr[String(v).trim()] = i; }); continue; }
      if (!hdr) continue;
      if (b === '총계') { done = true; continue; }
      const H = k => r[hdr[k]];
      if (sec.includes('투자') && typeof H('평가금액') === 'number')
        out.invests.push({ t: b, org: H('금융사'), n: String(H('상품명')), cost: +H('투자원금') || 0, val: H('평가금액') });
      if (sec.includes('대출') && typeof H('대출잔액') === 'number')
        out.loans.push({ org: H('금융사'), n: String(H('상품명')), principal: +H('대출원금') || 0, bal: H('대출잔액'), rate: +H('대출금리') || 0, end: serialToYmd(H('대출만기일')) });
    }
  }
  // 마이너스 통장: 자산에 음수 잔액 + 부채에 같은 금액으로 이중 계상되는 것을 제거
  out.assets = out.assets.filter(a => !(a.v < 0 && out.liabs.some(l => Math.abs(Math.abs(a.v) - l.v) < 2)));
  return out;
}

/* ---------- 분석 ---------- */
const CAT_EMO = { '식비': '🍚', '카페/간식': '🍰', '술/유흥': '🍺', '생활': '🧺', '온라인쇼핑': '📦', '패션/쇼핑': '👗', '뷰티/미용': '💄', '교통': '🚌', '자동차': '🚗', '주거/통신': '🏠', '의료/건강': '💊', '금융': '🏦', '문화/여가': '🎬', '여행/숙박': '✈️', '교육/학습': '📚', '경조/선물': '🎁', '반려동물': '🐾', '육아': '🍼' };
const CAT_BG = ['#FFD6E0', '#CFF0DC', '#FFEDB0', '#D6EBFF', '#EADCFB', '#FFE0C7'];
const emo = c => CAT_EMO[c] || '🫧';

function classify(t) {
  const [, , type, cat, sub, desc, amt] = t;
  if (type === '수입') return 'in';
  if (type !== '지출') return 'xfer';
  if (cat === '금융' && sub === '카드') return 'card';           // 카드대금 = 이미 카드 결제로 잡힌 소비라 제외
  if (cat === '금융' && sub === '증권/투자') return 'inv';
  const kws = S.settings.investKw.split(',').map(s => s.trim()).filter(Boolean);
  if (kws.some(k => desc.includes(k))) return 'inv';             // 업비트 입금 등은 소비가 아니라 자산 이동
  if (-amt >= S.settings.oneoff) return 'big';
  return 'spend';
}
const cache = new WeakMap();
function analyze(p) {
  if (cache.has(p)) return cache.get(p);
  const M = {};
  for (const t of p.tx) {
    const m = t[0].slice(0, 7), c = classify(t), a = t[6];
    const o = M[m] ||= { in: 0, spend: 0, big: 0, inv: 0, cats: {}, bigs: [], items: [] };
    if (c === 'in') o.in += a;
    else if (c === 'spend') { o.spend -= a; o.cats[t[3]] = (o.cats[t[3]] || 0) - a; o.items.push(t); }
    else if (c === 'big') { o.big -= a; o.bigs.push(t); }
    else if (c === 'inv') o.inv -= a;
  }
  const res = { M, months: Object.keys(M).sort(), asOf: p.asOf };
  cache.set(p, res);
  return res;
}
const getM = (A, m) => A.M[m] || { in: 0, spend: 0, big: 0, inv: 0, cats: {}, bigs: [], items: [] };
function avgSpend(A, m, k = 3) {
  const v = []; for (let i = 1; i <= k; i++) { const x = A.M[prevM(m, i)]; if (x) v.push(x.spend); }
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
function avgCat(A, m, cat, k = 3) {
  let s = 0, n = 0; for (let i = 1; i <= k; i++) { const x = A.M[prevM(m, i)]; if (x) { s += x.cats[cat] || 0; n++; } }
  return n ? s / n : 0;
}
function elapsedFrac(m, asOf) {
  if (!asOf || asOf.slice(0, 7) !== m) return 1;
  return Math.min(1, +asOf.slice(8, 10) / daysIn(m));
}
function budgetFor(who, A, m) {
  const b = S.settings.budget[who];
  if (b > 0) return { v: b, auto: false };
  const avg = avgSpend(A, m);
  return { v: Math.max(100000, Math.round(avg / 1e5) * 1e5), auto: true };
}
function recurring(p, lastM) {
  const from = prevM(lastM, 6), G = {};
  for (const t of p.tx) {
    const m = t[0].slice(0, 7); if (m <= from || m > lastM) continue;
    const c = classify(t); if ((c !== 'spend' && c !== 'big') || t[6] >= 0) continue;
    const k = t[5].replace(/[\d\s_\-()*.,]/g, '').slice(0, 18) + '|' + t[3];
    const g = G[k] ||= { name: t[5], cat: t[3], sub: t[4], months: new Set(), amts: [] };
    g.months.add(m); g.amts.push(-t[6]);
  }
  return Object.values(G).filter(g => {
    if (g.months.size < 3 || g.amts.length / g.months.size > 1.5) return false;
    const mn = Math.min(...g.amts), mx = Math.max(...g.amts);
    return mx / mn <= 1.6;
  }).map(g => { const s = [...g.amts].sort((a, b) => a - b); return { ...g, est: s[s.length >> 1], n: g.months.size }; })
    .sort((a, b) => b.est - a.est);
}

/* ---------- 몽글이 (오리지널 캐릭터) ---------- */
function mascot(kind, mood, size = 110) {
  const body = kind === 'mate' ? '#FFE3EA' : '#FFFFFF';
  const L = '#4A3A2E';
  const acc = kind === 'mate'
    ? `<g transform="translate(84 30)"><circle r="6" cx="0" cy="-7" fill="#FFB3C6" stroke="${L}" stroke-width="2"/><circle r="6" cx="7" cy="-1" fill="#FFB3C6" stroke="${L}" stroke-width="2"/><circle r="6" cx="4" cy="7" fill="#FFB3C6" stroke="${L}" stroke-width="2"/><circle r="6" cx="-4" cy="7" fill="#FFB3C6" stroke="${L}" stroke-width="2"/><circle r="6" cx="-7" cy="-1" fill="#FFB3C6" stroke="${L}" stroke-width="2"/><circle r="4" fill="#FFE07A" stroke="${L}" stroke-width="2"/></g>`
    : `<path d="M60 30 C60 22 60 18 61 12" stroke="${L}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M61 14 C52 4 42 8 44 14 C48 20 57 18 61 14Z" fill="#9ED9A8" stroke="${L}" stroke-width="2.5"/><path d="M61 14 C68 3 80 6 78 13 C75 19 66 18 61 14Z" fill="#9ED9A8" stroke="${L}" stroke-width="2.5"/>`;
  let eyes, mouth, extra = '';
  if (mood === 'happy') {
    eyes = `<path d="M38 64 q7 -9 14 0 M68 64 q7 -9 14 0" stroke="${L}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
    mouth = `<path d="M53 72 q7 11 14 0 z" fill="#E86F7E" stroke="${L}" stroke-width="2.5" stroke-linejoin="round"/>`;
    extra = `<text x="96" y="40" font-size="14">✨</text>`;
  } else if (mood === 'cry') {
    eyes = `<circle cx="45" cy="62" r="8" fill="${L}"/><circle cx="75" cy="62" r="8" fill="${L}"/><circle cx="48" cy="59" r="3.2" fill="#fff"/><circle cx="78" cy="59" r="3.2" fill="#fff"/><circle cx="43" cy="65" r="1.6" fill="#fff"/><circle cx="73" cy="65" r="1.6" fill="#fff"/>
      <path d="M41 70 q-2 10 1 18 M79 70 q2 10 -1 18" stroke="#7DC4F0" stroke-width="5" fill="none" stroke-linecap="round" opacity=".9"/>`;
    mouth = `<path d="M52 80 q4 -5 8 0 q4 -5 8 0" stroke="${L}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  } else {
    eyes = `<circle cx="46" cy="62" r="5" fill="${L}"/><circle cx="74" cy="62" r="5" fill="${L}"/><circle cx="47.6" cy="60.4" r="1.8" fill="#fff"/><circle cx="75.6" cy="60.4" r="1.8" fill="#fff"/>`;
    if (mood === 'sweat') {
      mouth = `<path d="M51 76 q4.5 -4 9 0 q4.5 4 9 0" stroke="${L}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
      extra = `<path d="M100 40 q6 10 0 14 q-6 -4 0 -14z" fill="#9FD4F5" stroke="${L}" stroke-width="2"/>`;
    } else {
      mouth = `<path d="M53 72 q3.5 4 7 0 q3.5 4 7 0" stroke="${L}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
    }
  }
  return `<svg viewBox="0 0 120 112" width="${size}" height="${size * 112 / 120}" aria-hidden="true">
    <ellipse cx="60" cy="106" rx="34" ry="5" fill="#4A3A2E" opacity=".12"/>
    ${acc}
    <ellipse cx="17" cy="78" rx="8" ry="10" fill="${body}" stroke="${L}" stroke-width="3" transform="rotate(25 17 78)"/>
    <ellipse cx="103" cy="78" rx="8" ry="10" fill="${body}" stroke="${L}" stroke-width="3" transform="rotate(-25 103 78)"/>
    <path d="M60 28 C94 28 108 52 106 76 C104 96 86 104 60 104 C34 104 16 96 14 76 C12 52 26 28 60 28Z" fill="${body}" stroke="${L}" stroke-width="3.2"/>
    <ellipse cx="34" cy="76" rx="8" ry="5" fill="#FFAFC0" opacity=".85"/><ellipse cx="86" cy="76" rx="8" ry="5" fill="#FFAFC0" opacity=".85"/>
    ${eyes}${mouth}${extra}</svg>`;
}
function moodOf(spend, budget, frac) {
  const r = spend / Math.max(1, budget * frac);
  return r <= 0.85 ? 'happy' : r <= 1.05 ? 'calm' : r <= 1.3 ? 'sweat' : 'cry';
}
const LINES = {
  happy: ['오늘도 잘 아꼈다…! 칭찬해줘', '통장이 뽀송뽀송해 ✨', '이 페이스 너무 좋아…!'],
  calm: ['딱 적당히 쓰는 중이야', '이대로만 가자…!', '음… 나쁘지 않아!'],
  sweat: ['조금… 많이 쓴 것 같아…', '이번 주는 집밥 어때…?', '땀 삐질… 괜찮겠지…?'],
  cry: ['으앙… 예산이 울고 있어', '카드야 잠깐 쉬자…', '흐엥… 다음 달엔 꼭…']
};
const line = (mood, m) => LINES[mood][(+m.slice(5)) % 3];

/* ---------- 공통 조각 ---------- */
function monthNav(months, m) {
  const i = months.indexOf(m);
  return `<div class="monthnav"><button data-act="m-" ${i <= 0 ? 'disabled' : ''} aria-label="이전 달">◀</button><span>${ymLabel(m)}</span><button data-act="m+" ${i >= months.length - 1 ? 'disabled' : ''} aria-label="다음 달">▶</button></div>`;
}
function meter(spend, budget, frac, auto) {
  const r = spend / budget, cls = r > 1 ? 'bad' : r > frac * 1.05 ? 'warn' : '';
  const proj = spend / Math.max(frac, 0.03);
  const diff = proj - budget;
  const paceTxt = frac < 1
    ? `이 페이스면 월말 ${won(proj)} · 예산 ${diff > 0 ? '보다 ' + won(diff) + ' 초과 😵' : '안에서 ' + won(-diff) + ' 남아요 🌱'}`
    : (diff > 0 ? `예산보다 ${won(diff)} 더 썼어요` : `예산보다 ${won(-diff)} 덜 썼어요 🌱`);
  return `<div class="meter"><i class="${cls}" style="width:${Math.min(100, r * 100)}%"></i>${frac < 1 ? `<b style="left:${frac * 100}%" title="오늘 기준선"></b>` : ''}</div>
    <div class="meterlbl"><span>예산 ${won(budget)}${auto ? ' (최근 3달 평균)' : ''}</span><span>${pct(r)} 사용</span></div>
    <div class="pace">${paceTxt}</div>`;
}
function catList(cats, A, m, frac = 1, limit = 8) {
  const arr = Object.entries(cats).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!arr.length) return '<div class="mini">이번 달 소비가 없어요</div>';
  const max = arr[0][1];
  return arr.slice(0, limit).map(([c, v], i) => {
    let chip = '';
    if (A) {
      const avg = avgCat(A, m, c) * frac;
      if (avg > 0) { const d = v / avg - 1; chip = Math.abs(d) < .1 ? '<span class="chip neu">평소만큼</span>' : `<span class="chip ${d > 0 ? 'up' : 'dn'}">평소${d > 0 ? '보다 ↑' : '보다 ↓'}${pct(Math.abs(d))}</span>`; }
      else chip = '<span class="chip neu">새로 등장</span>';
    }
    return `<div class="row"><div class="emo" style="background:${CAT_BG[i % 6]}">${emo(c)}</div><div class="grow"><div class="nm">${esc(c)} ${chip}</div><div class="bar"><i style="width:${v / max * 100}%"></i></div></div><div class="amt">${won(v)}</div></div>`;
  }).join('');
}
function flowChart(series, sel, colors) {
  // series: [{m, parts:[n,...], inc}]
  const W = 330, H = 150, pad = 18, n = series.length, bw = Math.min(18, (W - pad * 2) / n * 0.62);
  const max = Math.max(1, ...series.map(s => s.parts.reduce((a, b) => a + b, 0)));
  const x = i => pad + (i + 0.5) * (W - pad * 2) / n, y = v => H - 22 - v / max * (H - 40);
  let g = '';
  series.forEach((s, i) => {
    let acc = 0;
    s.parts.forEach((v, k) => {
      if (v <= 0) return;
      const y0 = y(acc), y1 = y(acc + v); acc += v;
      g += `<rect x="${x(i) - bw / 2}" y="${y1}" width="${bw}" height="${Math.max(1, y0 - y1)}" rx="4" fill="${colors[k]}" stroke="#4A3A2E" stroke-width="1.8" ${colors[k] === 'none' ? 'stroke-dasharray="3 2"' : ''}/>`;
    });
    if (s.inc > 0) g += `<circle cx="${x(i)}" cy="${Math.max(10, y(s.inc))}" r="4" fill="#F2C94C" stroke="#4A3A2E" stroke-width="1.8"/>`;
    const on = s.m === sel;
    g += `<text x="${x(i)}" y="${H - 5}" text-anchor="middle" font-size="11" font-family="Jua" fill="${on ? '#4A3A2E' : '#B3A190'}">${+s.m.slice(5)}월</text>`;
    if (on) g += `<rect x="${x(i) - bw / 2 - 5}" y="8" width="${bw + 10}" height="${H - 26}" rx="8" fill="none" stroke="#F59AB1" stroke-width="2" stroke-dasharray="4 3"/>`;
    g += `<rect data-m="${s.m}" x="${x(i) - (W - pad * 2) / n / 2}" y="0" width="${(W - pad * 2) / n}" height="${H}" fill="transparent"/>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="월별 소비 그래프">${g}</svg>`;
}

/* ---------- 나 탭 ---------- */
function renderPerson(who) {
  const p = S.people[who];
  const nm = S.settings.names[who];
  if (!p) return emptyCard(who);
  const A = analyze(p);
  let m = S.ui.month && A.M[S.ui.month] ? S.ui.month : A.months[A.months.length - 1];
  S.ui.month = m;
  const o = getM(A, m), frac = elapsedFrac(m, A.asOf), B = budgetFor(who, A, m);
  const mood = moodOf(o.spend, B.v, frac);
  const net = o.in - o.spend - o.big;
  const sr = o.in >= 100000 ? net / o.in : NaN;
  const prev = getM(A, prevM(m));
  const dPrev = prev.spend > 0 ? o.spend / prev.spend - 1 : NaN;

  let h = `<section class="card hero ${who === 'mate' ? 'mate' : ''}">
    ${monthNav(A.months, m)}
    <div class="mascots"><div class="bob">${mascot(who, mood, 130)}</div></div>
    <div class="bubble">${line(mood, m)}</div>
    <div class="cap">${esc(nm)}의 ${frac < 1 ? `이번 달 소비 (${+A.asOf.slice(8)}일까지)` : '한 달 소비'}</div>
    <div class="bignum">${won(o.spend)}</div>
    ${meter(o.spend, B.v, frac, B.auto)}
  </section>
  <div class="stats">
    <div class="stat s1"><div class="l">💰 들어온 돈</div><div class="v">${won(o.in)}</div></div>
    <div class="stat s2"><div class="l">🧾 지난달보다</div><div class="v">${isFinite(dPrev) ? `<span class="${dPrev > 0 ? 'neg' : 'pos'}">${dPrev > 0 ? '↑' : '↓'}${pct(Math.abs(dPrev))}</span>` : '–'}</div></div>
    <div class="stat s3"><div class="l">🐷 남긴 돈 (저축률)</div><div class="v">${won(net)} <small style="font-size:13px">${isFinite(sr) ? pct(sr) : ''}</small></div></div>
    <div class="stat s4"><div class="l">📈 투자로 옮긴 돈</div><div class="v">${won(o.inv)}</div></div>
  </div>`;

  h += `<section class="card"><h2>🧺 어디에 썼을까?<span class="sub">${frac < 1 ? '같은 기간 ' : ''}최근 3달 평균과 비교</span></h2>${catList(o.cats, A, m, frac)}</section>`;

  const series = A.months.slice(-13).map(mm => { const x = getM(A, mm); return { m: mm, parts: [x.spend, x.big], inc: x.in }; });
  h += `<section class="card"><h2>📊 1년 흐름<span class="sub">막대를 누르면 그 달로 이동</span></h2>
    ${flowChart(series, m, ['#9ED9C0', '#FFFFFF'])}
    <div class="mini">🟩 평소 소비 · ⬜ 큰 지출(${won(S.settings.oneoff)} 이상) · 🟡 수입</div></section>`;

  if (o.bigs.length) {
    h += `<section class="card"><div class="tape"></div><h2>🎈 이번 달 큰 지출<span class="sub">평소 소비에선 뺐어요</span></h2>
      ${o.bigs.map(t => `<div class="row"><div class="emo">${emo(t[3])}</div><div class="grow"><div class="nm">${esc(t[5])}</div><div class="mini">${t[0].slice(5).replace('-', '/')} · ${esc(t[3])}</div></div><div class="amt">${won(-t[6])}</div></div>`).join('')}</section>`;
  }

  const rec = recurring(p, A.months[A.months.length - 1]);
  if (rec.length) {
    const tot = rec.reduce((a, r) => a + r.est, 0);
    h += `<section class="card"><h2>🔁 매달 나가는 돈<span class="sub">월 약 ${won(tot)}</span></h2>
      ${rec.slice(0, 8).map(r => `<div class="row"><div class="emo">${emo(r.cat)}</div><div class="grow"><div class="nm">${esc(r.name)}</div><div class="mini">최근 6달 중 ${r.n}달 · ${esc(r.sub || r.cat)}</div></div><div class="amt">${won(r.est)}</div></div>`).join('')}
      <div class="mini" style="margin-top:6px">안 쓰는 구독이 있다면 몽글이가 울지 않게 정리해 줘요 🥺</div></section>`;
  }

  h += wealthCard(p, nm);

  const items = o.items.concat(o.bigs).sort((a, b) => (b[0] + b[1]).localeCompare(a[0] + a[1]));
  const lim = S.ui.showAll ? items.length : 12;
  h += `<section class="card"><h2>🧾 최근 내역<span class="sub">${items.length}건</span></h2>
    ${items.slice(0, lim).map(t => `<div class="row"><div class="emo">${emo(t[3])}</div><div class="grow"><div class="nm">${esc(t[5])}</div><div class="mini">${t[0].slice(5).replace('-', '/')} · ${esc(t[4] || t[3])} · ${esc(String(t[7]).slice(0, 14))}</div></div><div class="amt ${t[6] > 0 ? 'pos' : ''}">${t[6] > 0 ? '+' : ''}${won(Math.abs(t[6]))}</div></div>`).join('')}
    ${items.length > lim ? '<button class="more" data-act="all">전부 보기</button>' : ''}</section>`;

  h += `<div style="display:flex;gap:10px;margin:14px 0"><button class="btn y full" data-act="share" data-who="${who}">📸 공유 카드 만들기</button><button class="btn full" data-act="upload" data-who="${who}">🔄 새 파일</button></div>
    <p class="mini" style="text-align:center">데이터 기준일 ${A.asOf || '-'} · 이 폰에만 저장돼요</p>`;
  return h;
}
function wealthCard(p, nm) {
  const ta = p.assets.reduce((a, x) => a + x.v, 0), tl = p.liabs.reduce((a, x) => a + x.v, 0);
  if (!p.assets.length && !p.liabs.length) return '';
  const nw = ta - tl, G = {};
  p.assets.forEach(a => { G[a.g] = (G[a.g] || 0) + a.v; });
  const groups = Object.entries(G).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const inv = p.invests.filter(x => x.val > 0).sort((a, b) => b.val - a.val);
  const ic = inv.reduce((a, x) => a + x.cost, 0), iv = inv.reduce((a, x) => a + x.val, 0);
  const tot = ta + tl || 1;
  let h = `<section class="card"><h2>🏡 ${esc(nm)}의 재무상태표<span class="sub">내보낸 시점 기준</span></h2>
    <div class="cap">순자산</div><div class="bignum" style="font-size:32px">${won(nw)}</div>
    <div class="nw"><div style="flex:${Math.max(ta, 1)};background:var(--mint)">자산 ${won(ta)}</div><div style="flex:${Math.max(tl, tot * .18)};background:var(--pink)">부채 ${won(tl)}</div></div>
    ${groups.map(([g, v]) => `<div class="row"><div class="grow nm">${esc(g)}</div><div class="amt">${won(v)}</div></div>`).join('')}`;
  if (inv.length) {
    const r = ic ? iv / ic - 1 : 0;
    h += `<h2 style="margin-top:14px">🌱 투자 텃밭<span class="sub">원금 ${won(ic)} → <b class="${r >= 0 ? 'pos' : 'neg'}">${pct(r, 1)}</b></span></h2>
    ${inv.slice(0, 8).map(x => { const rr = x.cost ? x.val / x.cost - 1 : 0; return `<div class="row"><div class="emo">${rr >= 0 ? '🌷' : '🥀'}</div><div class="grow nm">${esc(x.n)}</div><div class="amt">${won(x.val)}<div class="mini ${rr >= 0 ? 'pos' : 'neg'}">${rr >= 0 ? '+' : ''}${pct(rr, 1)}</div></div></div>`; }).join('')}`;
  }
  if (p.loans.length) {
    h += `<h2 style="margin-top:14px">🎒 갚아야 할 돈</h2>
    ${p.loans.map(l => `<div class="row"><div class="emo">🏦</div><div class="grow"><div class="nm">${esc(l.n)}</div><div class="mini">금리 ${l.rate}% · 한 달 이자 약 ${won(l.bal * l.rate / 1200)}${l.end ? ' · 만기 ' + l.end : ''}</div></div><div class="amt">${won(l.bal)}</div></div>`).join('')}`;
  }
  return h + '</section>';
}
function emptyCard(who) {
  const nm = S.settings.names[who];
  return `<section class="card empty"><div class="bob">${mascot(who, 'calm', 140)}</div>
    <h2>${esc(nm)}의 뱅크샐러드 엑셀을 넣어줘…!</h2>
    <div class="steps"><b>준비물</b><ol><li>뱅크샐러드 앱에서 <b>엑셀 내보내기</b>로 받은 파일 (.xlsx)</li><li>메일이나 파일 앱에 받은 그 파일을 아래 버튼으로 선택</li></ol></div>
    <button class="btn ${who === 'mate' ? 'p' : 'm'} full" data-act="upload" data-who="${who}">📂 엑셀 파일 고르기</button>
    <div class="lock">🔒 파일은 이 폰 안에서만 읽어요. 서버로 보내지 않아요.</div></section>`;
}

/* ---------- 가족 탭 ---------- */
function renderFamily() {
  const me = S.people.me, mate = S.people.mate, N = S.settings.names;
  if (!me) return `<section class="card empty"><div class="mascots"><div class="bob">${mascot('me', 'calm', 110)}</div><div class="bob b2">${mascot('mate', 'calm', 110)}</div></div><h2>먼저 '나' 탭에서 내 파일을 넣어줘!</h2></section>`;
  if (!mate) return `<section class="card empty"><div class="mascots"><div class="bob">${mascot('me', 'happy', 110)}</div><div class="bob b2" style="opacity:.45">${mascot('mate', 'calm', 110)}</div></div>
    <h2>${esc(N.mate)}의 파일도 넣으면 우리집 대시보드가 열려요</h2>
    <div class="steps"><ol><li>${esc(N.mate)}가 뱅크샐러드에서 엑셀을 내보내서</li><li>카톡이나 AirDrop으로 이 폰에 보내주면</li><li>아래 버튼으로 골라주세요</li></ol>가족 탭에서는 <b>카테고리 합계만</b> 보여주고, 각자의 상세 내역은 보여주지 않아요.</div>
    <button class="btn p full" data-act="upload" data-who="mate">💌 ${esc(N.mate)} 파일 넣기</button>
    <div class="lock">🔒 이 폰 안에만 저장돼요</div></section>`;

  const Am = analyze(me), Af = analyze(mate);
  const months = [...new Set([...Am.months, ...Af.months])].sort();
  let m = S.ui.month && months.includes(S.ui.month) ? S.ui.month : months[months.length - 1];
  S.ui.month = m;
  const a = getM(Am, m), b = getM(Af, m);
  const asOf = [Am.asOf, Af.asOf].filter(Boolean).sort()[0];
  const frac = elapsedFrac(m, asOf);
  const Ba = budgetFor('me', Am, m), Bb = budgetFor('mate', Af, m);
  const spend = a.spend + b.spend, budget = Ba.v + Bb.v;
  const mood = moodOf(spend, budget, frac);
  const inc = a.in + b.in, net = inc - spend - a.big - b.big, sr = inc >= 100000 ? net / inc : NaN;
  const sa = spend > 0 ? a.spend / spend : .5;

  let h = `<section class="card hero fam">
    ${monthNav(months, m)}
    <div class="mascots"><div class="bob">${mascot('me', moodOf(a.spend, Ba.v, frac), 100)}</div><div style="font-size:22px;margin-bottom:40px">💞</div><div class="bob b2">${mascot('mate', moodOf(b.spend, Bb.v, frac), 100)}</div></div>
    <div class="bubble">${mood === 'happy' || mood === 'calm' ? '우리 둘이 잘하고 있어…!' : mood === 'sweat' ? '우리… 이번 달 조금만 줄여볼까?' : '같이 울자… 그리고 같이 아끼자…'}</div>
    <div class="cap">우리집 ${frac < 1 ? '이번 달' : '한 달'} 소비</div>
    <div class="bignum">${won(spend)}</div>
    ${meter(spend, budget, frac, Ba.auto && Bb.auto)}
    <div class="split"><div style="flex:${Math.max(sa, .08)};background:#fff">${esc(N.me)} ${pct(sa)}</div><div style="flex:${Math.max(1 - sa, .08)};background:var(--pink2)">${esc(N.mate)} ${pct(1 - sa)}</div></div>
  </section>
  <div class="stats">
    <div class="stat s1"><div class="l">💰 우리집 수입</div><div class="v">${won(inc)}</div></div>
    <div class="stat s3"><div class="l">🐷 남긴 돈 (저축률)</div><div class="v">${won(net)} <small style="font-size:13px">${isFinite(sr) ? pct(sr) : ''}</small></div></div>
  </div>`;

  const nw = x => x.assets.reduce((s, v) => s + v.v, 0) - x.liabs.reduce((s, v) => s + v.v, 0);
  const n1 = nw(me), n2 = nw(mate), nt = n1 + n2;
  h += `<section class="card"><div class="tape"></div><h2>🏡 우리집 순자산<span class="sub">각자 내보낸 시점 기준</span></h2>
    <div class="bignum" style="font-size:34px">${won(nt)}</div>
    <div class="row"><div class="emo" style="background:var(--mint)">🌱</div><div class="grow nm">${esc(N.me)}</div><div class="amt">${won(n1)}</div></div>
    <div class="row"><div class="emo" style="background:var(--pink)">🌸</div><div class="grow nm">${esc(N.mate)}</div><div class="amt">${won(n2)}</div></div></section>`;

  h += goalsCard(nt);

  const cats = {};
  for (const o of [a, b]) for (const [c, v] of Object.entries(o.cats)) cats[c] = (cats[c] || 0) + v;
  h += `<section class="card"><h2>🧺 우리집은 어디에 썼을까?<span class="sub">합계만 보여요</span></h2>${catList(cats, null, m)}</section>`;

  const series = months.slice(-13).map(mm => ({ m: mm, parts: [getM(Am, mm).spend, getM(Af, mm).spend], inc: getM(Am, mm).in + getM(Af, mm).in }));
  h += `<section class="card"><h2>📊 우리집 1년 흐름</h2>${flowChart(series, m, ['#9ED9C0', '#F8B6C6'])}
    <div class="mini">🟩 ${esc(N.me)} · 🩷 ${esc(N.mate)} · 🟡 수입 (큰 지출 제외)</div></section>`;

  const bigN = a.bigs.length + b.bigs.length;
  if (bigN) h += `<section class="card"><h2>🎈 이번 달 큰 지출</h2><div class="row"><div class="grow nm">${esc(N.me)} ${a.bigs.length}건 · ${esc(N.mate)} ${b.bigs.length}건</div><div class="amt">${won(a.big + b.big)}</div></div><div class="mini">상세 내역은 각자 탭에서만 볼 수 있어요</div></section>`;

  h += `<div style="display:flex;gap:10px;margin:14px 0"><button class="btn y full" data-act="share" data-who="fam">📸 우리집 공유 카드</button><button class="btn p full" data-act="upload" data-who="mate">🔄 ${esc(N.mate)} 파일</button></div>`;
  return h;
}
function goalsCard(nt) {
  const g = S.goals;
  return `<section class="card goal"><h2>🎯 우리의 목표<span class="sub"><button data-act="goal-add" style="text-decoration:underline">+ 추가</button></span></h2>
    ${g.length ? g.map((x, i) => { const cur = x.manual != null ? x.manual : nt; const r = Math.max(0, Math.min(1, cur / x.target)); return `<div class="row"><div class="grow"><div class="nm">${esc(x.name)} <span class="chip neu">${pct(r)}</span></div><div class="bar"><i style="width:${r * 100}%"></i></div><div class="mini">${won(cur)} / ${won(x.target)}${x.manual != null ? ' (직접 입력)' : ' (순자산 기준)'}</div></div><button class="mini" data-act="goal-del" data-i="${i}">✕</button></div>`; }).join('')
      : '<div class="mini">내 집 마련, 여행, 비상금… 같이 모을 목표를 추가해 봐요</div>'}</section>`;
}

/* ---------- 설정 ---------- */
function openSettings() {
  const st = S.settings;
  $('#sheetIn').innerHTML = `<h2 class="j" style="margin:0 0 6px">⚙️ 설정</h2>
    <div class="field"><label>내 이름</label><input id="s-n1" value="${esc(st.names.me)}"></div>
    <div class="field"><label>짝꿍 이름</label><input id="s-n2" value="${esc(st.names.mate)}"></div>
    <div class="field"><label>내 월 예산 (원, 0이면 최근 3달 평균)</label><input id="s-b1" inputmode="numeric" value="${st.budget.me || 0}"></div>
    <div class="field"><label>짝꿍 월 예산 (원, 0이면 최근 3달 평균)</label><input id="s-b2" inputmode="numeric" value="${st.budget.mate || 0}"></div>
    <div class="field"><label>이 금액 이상 한 건은 '큰 지출'로 따로 보기 (원)</label><input id="s-big" inputmode="numeric" value="${st.oneoff}"></div>
    <div class="field"><label>소비가 아니라 투자로 볼 단어 (쉼표로 구분)</label><input id="s-kw" value="${esc(st.investKw)}"></div>
    <button class="btn m full" data-act="set-save">저장</button>
    <div style="display:flex;gap:10px;margin-top:14px"><button class="btn full" data-act="upload" data-who="me">내 파일 바꾸기</button><button class="btn full" data-act="upload" data-who="mate">짝꿍 파일 바꾸기</button></div>
    <button class="btn full" style="margin-top:14px;color:#B5404C" data-act="wipe">🗑 이 폰에서 모든 데이터 지우기</button>
    <p class="mini">카드대금 출금은 이미 카드 사용으로 잡혀 있어서 소비에서 뺍니다. 계좌 간 이체도 소비가 아니에요. 마이너스 통장이 자산과 부채에 두 번 잡히는 것도 한 번만 셉니다.</p>`;
  $('#sheet').classList.add('on');
}
const num = v => Math.max(0, +String(v).replace(/[^\d]/g, '') || 0);

/* ---------- 공유 카드 (금액 없이 비율만) ---------- */
async function shareCard(who) {
  const fam = who === 'fam';
  let m = S.ui.month, mood, title, stats;
  if (fam) {
    const Am = analyze(S.people.me), Af = analyze(S.people.mate);
    const a = getM(Am, m), b = getM(Af, m), frac = elapsedFrac(m, [Am.asOf, Af.asOf].sort()[0]);
    const bud = budgetFor('me', Am, m).v + budgetFor('mate', Af, m).v, sp = a.spend + b.spend, inc = a.in + b.in;
    mood = moodOf(sp, bud, frac);
    const cats = {}; for (const o of [a, b]) for (const [c, v] of Object.entries(o.cats)) cats[c] = (cats[c] || 0) + v;
    const top = Object.entries(cats).sort((x, y) => y[1] - x[1])[0];
    title = '우리집 몽글 리포트';
    stats = [['예산 사용', pct(sp / bud)], ['저축률', inc >= 100000 ? pct((inc - sp - a.big - b.big) / inc) : '–'], ['최애 지출', top ? emo(top[0]) + ' ' + top[0] : '–']];
  } else {
    const p = S.people[who], A = analyze(p), o = getM(A, m), frac = elapsedFrac(m, A.asOf), B = budgetFor(who, A, m);
    mood = moodOf(o.spend, B.v, frac);
    const top = Object.entries(o.cats).sort((x, y) => y[1] - x[1])[0];
    title = `${S.settings.names[who]}의 몽글 리포트`;
    stats = [['예산 사용', pct(o.spend / B.v)], ['저축률', o.in >= 100000 ? pct((o.in - o.spend - o.big) / o.in) : '–'], ['최애 지출', top ? emo(top[0]) + ' ' + top[0] : '–']];
  }
  await document.fonts.load('40px Jua').catch(() => {});
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const x = c.getContext('2d');
  x.fillStyle = fam ? '#FFEDB0' : who === 'mate' ? '#FFD6E0' : '#CFF0DC'; x.fillRect(0, 0, 1080, 1350);
  x.fillStyle = '#ffffff55'; for (let i = 0; i < 1080; i += 36) for (let j = 0; j < 1350; j += 36) { x.beginPath(); x.arc(i, j, 3, 0, 7); x.fill(); }
  const rr = (X, Y, W, H, R, fill) => { x.beginPath(); x.roundRect(X, Y, W, H, R); x.fillStyle = '#4A3A2E'; x.save(); x.translate(8, 10); x.fill(); x.restore(); x.fillStyle = fill; x.fill(); x.lineWidth = 6; x.strokeStyle = '#4A3A2E'; x.stroke(); };
  const T = (s, X, Y, sz, al = 'center', col = '#4A3A2E') => { x.font = `${sz}px Jua, sans-serif`; x.fillStyle = col; x.textAlign = al; x.fillText(s, X, Y); };
  T(title, 540, 130, 64); T(ymLabel(m), 540, 205, 40, 'center', '#8A7564');
  const svg = fam ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 112">${mascot('me', mood, 120).replace(/^<svg[^>]*>|<\/svg>$/g, '')}<g transform="translate(120 0)">${mascot('mate', mood, 120).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g></svg>`
    : mascot(who, mood, 120).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const iw = fam ? 820 : 480, ih = fam ? iw * 112 / 240 : iw * 112 / 120;
  x.drawImage(img, 540 - iw / 2, 250, iw, ih);
  rr(150, 250 + ih + 10, 780, 100, 50, '#fff'); T(line(mood, m), 540, 250 + ih + 78, 46);
  let y = 250 + ih + 150;
  stats.forEach(([k, v], i) => { rr(110, y, 860, 110, 34, ['#D6EBFF', '#FFF6EA', '#FFFFFF'][i]); T(k, 160, y + 72, 42, 'left', '#8A7564'); T(v, 920, y + 74, 54, 'right'); y += 140; });
  T('금액은 비밀 🤫  ·  몽글 가계부', 540, 1300, 34, 'center', '#8A7564');
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const f = new File([blob], `monggeul-${m}.png`, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = f.name; a.click();
  toast('이미지를 저장했어요');
}

/* ---------- 렌더 & 이벤트 ---------- */
function render() {
  document.body.classList.toggle('hide-amt', !!S.ui.hide);
  const tab = S.ui.tab;
  $('#app').innerHTML = `<header class="top"><h1>몽글 가계부 <small>${tab === 'fam' ? '우리집' : esc(S.settings.names.me)}</small></h1>
    <button class="ib" data-act="hide" aria-label="금액 가리기">${S.ui.hide ? '🙈' : '👀'}</button><button class="ib" data-act="settings" aria-label="설정">⚙️</button></header>
    ${tab === 'fam' ? renderFamily() : renderPerson('me')}`;
  $('#tabs').innerHTML = `<button class="tab me ${tab === 'me' ? 'on' : ''}" data-act="tab" data-t="me">${mascot('me', 'calm', 30)} 나</button>
    <button class="tab fam ${tab === 'fam' ? 'on' : ''}" data-act="tab" data-t="fam">${mascot('mate', 'happy', 30)} 가족</button>`;
}
function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 1800); }

document.addEventListener('click', async e => {
  const bar = e.target.closest('[data-m]');
  if (bar) { S.ui.month = bar.dataset.m; S.ui.showAll = false; save(); render(); return; }
  const el = e.target.closest('[data-act]');
  if (!el) { if (e.target.id === 'sheet') $('#sheet').classList.remove('on'); return; }
  const act = el.dataset.act;
  if (act === 'tab') { S.ui.tab = el.dataset.t; S.ui.showAll = false; save(); render(); scrollTo(0, 0); }
  else if (act === 'm-' || act === 'm+') {
    const months = [...new Set(Object.values(S.people).flatMap(p => analyze(p).months))].sort();
    const i = months.indexOf(S.ui.month) + (act === 'm+' ? 1 : -1);
    if (months[i]) { S.ui.month = months[i]; S.ui.showAll = false; save(); render(); }
  }
  else if (act === 'upload') { uploadFor = el.dataset.who; $('#file').value = ''; $('#file').click(); }
  else if (act === 'hide') { S.ui.hide = !S.ui.hide; save(); render(); }
  else if (act === 'all') { S.ui.showAll = true; render(); }
  else if (act === 'settings') openSettings();
  else if (act === 'set-save') {
    const st = S.settings;
    st.names.me = $('#s-n1').value.trim() || '나'; st.names.mate = $('#s-n2').value.trim() || '짝꿍';
    st.budget.me = num($('#s-b1').value); st.budget.mate = num($('#s-b2').value);
    st.oneoff = num($('#s-big').value) || 1000000; st.investKw = $('#s-kw').value;
    for (const p of Object.values(S.people)) cache.delete(p);
    save(); $('#sheet').classList.remove('on'); render(); toast('저장했어요');
  }
  else if (act === 'wipe') { if (confirm('이 폰에 저장된 모든 가계부 데이터를 지울까요?')) { localStorage.removeItem(KEY); location.reload(); } }
  else if (act === 'goal-add') {
    const name = prompt('목표 이름 (예: 내 집 마련)'); if (!name) return;
    const target = num(prompt('목표 금액 (원)', '100000000')); if (!target) return;
    const man = prompt('현재 모은 금액을 직접 입력할까요? 비워두면 우리집 순자산으로 계산해요', '');
    S.goals.push({ name, target, manual: man ? num(man) : null }); save(); render();
  }
  else if (act === 'goal-del') { S.goals.splice(+el.dataset.i, 1); save(); render(); }
  else if (act === 'share') { try { await shareCard(el.dataset.who); } catch (err) { toast('카드를 만들지 못했어요'); console.error(err); } }
});
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  toast('몽글몽글 읽는 중…');
  try {
    const data = await parseFile(f);
    S.people[uploadFor] = data; S.ui.month = null;
    if (uploadFor === 'mate') S.ui.tab = 'fam';
    save(); $('#sheet').classList.remove('on'); render();
    toast(`${data.tx.length.toLocaleString()}건을 읽었어요!`);
  } catch (err) { console.error(err); toast(err.message || '파일을 읽지 못했어요'); }
});
render();
