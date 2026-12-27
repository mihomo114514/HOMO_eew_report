// HOMO_eew 推算紀錄網站：讀 data/ 的 JSON（HOMO_eew 程式上傳），列出事件、和中央氣象署對照、每一報。不用任何外部函式庫。
// 資料：data/years.json = ["2026", …]；data/{年}/index.json = 事件摘要陣列；data/{年}/{事件代號}.json = 事件記錄（homo-sidecar records.rs）

const TZ_OFFSET_MS = 8 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, '0');
// 台灣時間 YYYY/MM/DD HH:MM:SS
function fmtTime(ms) {
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms + TZ_OFFSET_MS);
  return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
function km(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const x = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
}
const fix = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
async function getJson(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}：HTTP ${r.status}`);
  return r.json();
}
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
function niceTicks(min, max, count = 5) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

// 單一序列折線圖：points = [{x, y, low, label}]；truth = 真值（水平虛線）或 null
function lineChart(host, { points, truth, truthLabel, refClass = 'truth-line', yUnit, yMin, yFloorSpan = 1, xUnit = 's' }) {
  host.replaceChildren();
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) {
    host.append(el('div', { class: 'empty', text: '沒有資料' }));
    return;
  }
  const W = 520; const H = 230; const m = { l: 40, r: 56, t: 12, b: 30 };
  const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y).concat(Number.isFinite(truth) ? [truth] : []);
  const x0 = Math.min(0, ...xs); const x1 = Math.max(...xs, x0 + 1);
  let y0 = Math.min(...ys); let y1 = Math.max(...ys);
  if (Number.isFinite(yMin)) y0 = Math.min(yMin, y0);
  if (y1 - y0 < yFloorSpan) { const c = (y0 + y1) / 2; y0 = Number.isFinite(yMin) ? Math.max(yMin, c - yFloorSpan / 2) : c - yFloorSpan / 2; y1 = y0 + yFloorSpan; }
  const padY = (y1 - y0) * 0.08; y1 += padY; if (!Number.isFinite(yMin) || y0 - padY >= yMin) y0 -= padY;
  const X = (v) => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r);
  const Y = (v) => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const grid = svg('g', { class: 'grid' }); const axis = svg('g', { class: 'axis' });
  for (const t of niceTicks(y0, y1)) {
    grid.append(svg('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t) }));
    const tx = svg('text', { x: m.l - 6, y: Y(t) + 4, 'text-anchor': 'end' }); tx.textContent = `${+t.toFixed(2)}`; axis.append(tx);
  }
  for (const t of niceTicks(x0, x1, 6)) {
    const tx = svg('text', { x: X(t), y: H - m.b + 16, 'text-anchor': 'middle' }); tx.textContent = `${+t.toFixed(1)}`; axis.append(tx);
  }
  const xl = svg('text', { x: W - m.r, y: H - 2, 'text-anchor': 'end' }); xl.textContent = `第一個觸發後（${xUnit}）`; axis.append(xl);
  const yl = svg('text', { x: m.l - 6, y: m.t - 2, 'text-anchor': 'end' }); yl.textContent = yUnit; axis.append(yl);
  root.append(grid, axis);
  if (Number.isFinite(truth)) {
    root.append(svg('line', { class: refClass, x1: m.l, x2: W - m.r, y1: Y(truth), y2: Y(truth) }));
    const t = svg('text', { class: 'truth-label', x: W - m.r + 4, y: Y(truth) + 4 }); t.textContent = truthLabel; root.append(t);
  }
  root.append(svg('path', { class: 'series-line', d: pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('') }));
  for (const p of pts) root.append(svg('circle', { class: `series-dot${p.low ? ' low' : ''}`, cx: X(p.x), cy: Y(p.y), r: 4 }));
  // 最後一點直接標數值
  const last = pts[pts.length - 1];
  const end = svg('text', { class: 'end-label', x: X(last.x) + 7, y: Y(last.y) - 7 }); end.textContent = `${+last.y.toFixed(1)}`;
  if (!Number.isFinite(truth) || Math.abs(Y(last.y) - Y(truth)) > 12) root.append(end);
  // 懸停：十字線＋提示，命中範圍是整個繪圖區（找最近的報）
  const cross = svg('line', { class: 'crosshair', y1: m.t, y2: H - m.b, visibility: 'hidden' });
  const hit = svg('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' });
  root.append(cross, hit);
  const tip = document.getElementById('tooltip');
  hit.addEventListener('pointermove', (e) => {
    const box = root.getBoundingClientRect();
    const sx = (e.clientX - box.left) / box.width * W;
    const p = pts.reduce((a, b) => (Math.abs(X(b.x) - sx) < Math.abs(X(a.x) - sx) ? b : a));
    cross.setAttribute('x1', X(p.x)); cross.setAttribute('x2', X(p.x)); cross.setAttribute('visibility', 'visible');
    tip.textContent = p.label;
    tip.style.display = 'block';
    tip.style.left = `${Math.min(e.clientX + 12, window.innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${e.clientY + 12}px`;
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); tip.style.display = 'none'; });
  host.append(root);
}

// ── 驗證 ──
// 人工標籤（網站管理設定，index 的 label：real／fake）優先；沒標籤時，有中央氣象署報告的算真地震
function verdictOf(e) {
  if (e.label === 'real' || e.label === 'fake') return { v: e.label, manual: true };
  if (e.truth) return { v: 'real', manual: false };
  return { v: 'none', manual: false };
}
function verdictTag(e) {
  const { v, manual } = verdictOf(e);
  if (v === 'real') return el('span', { class: 'tag real', title: manual ? '人工確認是真的地震' : '中央氣象署有這個地震的報告', text: manual ? '真地震' : '真地震（中央氣象署）' });
  if (v === 'fake') return el('span', { class: 'tag fake', title: '人工確認不是地震（雜訊、遠方大地震誤判等）', text: '假事件' });
  return el('span', { class: 'tag', title: '沒有中央氣象署報告，也還沒人工確認', text: '未驗證' });
}

// ── 首頁 ──
async function renderIndex() {
  const tabs = document.getElementById('years');
  const body = document.getElementById('rows');
  const status = document.getElementById('status');
  let years;
  try { years = await getJson('data/years.json'); } catch (e) { status.textContent = '還沒有資料'; return; }
  years.sort().reverse();
  const show = async (year) => {
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.year === year));
    status.textContent = '載入中…';
    let list = [];
    try { list = await getJson(`data/${year}/index.json`); } catch (e) { status.textContent = String(e.message); return; }
    // 管理介面隱藏的事件（hidden: true）不列出；檔案還在，網址直接開仍看得到
    list = list.filter((e) => !e.hidden);
    const want = document.getElementById('f-verdict').value;
    if (want) list = list.filter((e) => verdictOf(e).v === want);
    list.sort((a, b) => (b.firstTriggerMs ?? 0) - (a.firstTriggerMs ?? 0));
    body.replaceChildren(...list.map((ev) => {
      const f = ev.final || {}; const t = ev.truth;
      const err = t && Number.isFinite(f.lat) ? km(f.lat, f.lng, t.lat, t.lng) : null;
      const link = el('a', { href: `event.html?y=${encodeURIComponent(year)}&id=${encodeURIComponent(ev.eventId)}`, text: fmtTime(f.originMs ?? ev.firstTriggerMs) });
      return el('tr', {},
        el('td', {}, link),
        // 沒有中央氣象署報告：經緯度後面加地名（程式記錄時用地圖同一套規則算好的 place；舊事件由網站管理補）
        el('td', { text: t ? t.location || '' : `${fix(f.lat, 2)}, ${fix(f.lng, 2)}${ev.place ? `（${ev.place}）` : ''}` }),
        el('td', { class: 'r', text: Number.isFinite(f.magnitude) ? `M ${fix(f.magnitude)}` : '—' }),
        el('td', { class: 'r', text: Number.isFinite(f.depth) ? `${Math.round(f.depth)} km` : '—' }),
        el('td', { class: 'r', text: String(ev.reports ?? '—') }),
        el('td', { class: 'r', text: t ? `M ${fix(t.magnitude)}・${fix(t.depth)} km` : '' }, t ? null : el('span', { class: 'tag', text: '無中央氣象署報告' })),
        el('td', { class: 'r', text: err === null ? '—' : `${fix(err)} km` }),
        el('td', {}, verdictTag(ev)),
        el('td', {}, ev.cancelled ? el('span', { class: 'tag', text: '已取消' }) : null,
          ev.rebuilt ? el('span', { class: 'tag', title: '用目前版本的程式，拿當時存下的測站資料事後重算；不是當時即時發出的結果', text: '事後重算' }) : null)
      );
    }));
    status.textContent = list.length ? `${year} 年共 ${list.length} 場` : (want ? `${year} 年沒有符合的事件` : `${year} 年還沒有事件`);
  };
  let current = null;
  document.getElementById('f-verdict').addEventListener('change', () => current && show(current));
  tabs.replaceChildren(...years.map((y) => {
    const b = el('button', { type: 'button', text: y, 'aria-pressed': 'false' });
    b.dataset.year = y;
    b.addEventListener('click', () => { current = y; show(y); });
    return b;
  }));
  if (years.length) { current = years[0]; show(years[0]); }
}

// ── 事件頁 ──
// PGA → 震度（與程式 intensityLabelForPga 相同）
function intensityOf(pga) {
  const v = Number(pga) || 0;
  const steps = [[0.8, '0'], [2.5, '1'], [8, '2'], [25, '3'], [80, '4'], [140, '5弱'], [250, '5強'], [400, '6弱'], [800, '6強']];
  for (const [lim, label] of steps) if (v < lim) return label;
  return '7';
}


// ── 震度對比（2026-11-28）：預估／P-Alert 實測／中央氣象署 三張本島鄉鎮色塊圖 ──
// 做法參考 ExpTech 報告頁的「色塊對比」：用附近測站的實測值推估各鄉鎮震度（越近的測站影響越大），離最近測站太遠的鄉鎮不上色。
// - 預估：Core 上傳時用最終報的震源與規模、地動模型（GMM）算好各鄉鎮的 PGA／PGV（estimate，model 是哪個模型算的）；中央氣象署新制：4 級以下看 PGA、5 弱以上看 PGV
// - P-Alert 實測：這個事件各站的最大 PGA、PGV（peaks，只有屬於這個事件的站），log 值依距離平方反比內插到鄉鎮代表點，震度一樣照新制
// - 中央氣象署：報告列出的測站震度（truth.stations）。鄉鎮裡有測站的照最大的那一站，沒有的才用附近的內插（震度級依距離平方反比）。
//   2026-12-27 以前全部用內插：20261227215613ok8 花蓮縣鳳林鎮那一站 3 級，跟旁邊 2 級、1 級的平均成 2 級；273 場裡 69 場的圖比報告低
// 「太遠」的距離：P-Alert 從這批站推（彼此最近距離的第 95 百分位，站密、半徑小）；
// 中央氣象署固定 CWA_COVER_KM（報告只列有震度的站、通常十幾二十站，第 95 百分位＝最孤立那站的距離，
// 2026-12-14 09:23 東部海域 19 站被彰化一站撐到 64 km、塗滿 200 個鄉鎮）
const estimatedBy = (est) => (est?.model === 'gmm-yuyu1015' ? 'ExpTech YuYu1015 的地動模型（GMM）' : '自訓練的地動模型（GMM，用 P-Alert 的紀錄練的）');
const INTENSITY_ORDER = ['0', '1', '2', '3', '4', '5弱', '5強', '6弱', '6強', '7'];
// 震度顏色：跟程式的震度圖示同一組（static/震度圖案新）
const INTENSITY_COLORS = { 1: '#0047AB', 2: '#00ACEB', 3: '#00FF00', 4: '#FFFF00', '5弱': '#D66B00', '5強': '#C23000', '6弱': '#990000', '6強': '#AD006E', 7: '#6500A8' };
// 中央氣象署 2020 新制 5 弱以上的 PGV 下限（cm/s）
const CWA_PGV_THRESHOLDS = [[140, '7'], [80, '6強'], [50, '6弱'], [30, '5強'], [15, '5弱']];
// 記錄裡的 PGV 記到小數第 2 位，0 當成一格來取 log
const PGV_STEP = 0.01;
const SHAKE_COVER_QUANTILE = 0.95;
// 中央氣象署報告：離最近測站超過這個距離的鄉鎮不上色（2026-12-19 使用者給的參考網站規則）
const CWA_COVER_KM = 35;
// 震度圖放大：有震度範圍外留的邊（範圍長邊的比例），以及最小範圍（全島寬的比例：只有一兩個鄉鎮時不會放大到看不出在哪）
const SHAKE_ZOOM_PAD = 0.15;
const SHAKE_ZOOM_MIN = 0.35;
// 實測圖照原始數值畫，不設門檻濾值（2026-11-29 使用者：保持數據真實）。
// 唯一例外是確定是假資料的站：開發初期手動測試時打進去的數值，不是儀器讀數。逐場逐站列出，不用規則猜。
const FAKE_PEAKS = {
  // 20250417 宜蘭近海：做地圖時測試框框亂打的值（金洋 648 gal、德拉楠 999 gal、花園 114 gal、苗栗國中 140 gal）
  '20250417170855cp3': ['W02B', 'W296', 'W25A', 'W15B'],
};
// 地圖投影：同統計頁（1° ≈ 100 單位、經度乘 cos 23.7°）
const SHAKE_KX = Math.cos(23.7 * Math.PI / 180);
const shakeProj = (lng, lat) => [(lng - 120) * SHAKE_KX * 100, (25.6 - lat) * 100];
let townTable = null;
async function towns() {
  if (!townTable) { try { townTable = await getJson('towns.json'); } catch { townTable = []; } }
  return townTable;
}

// 新制的震度：不到 80 gal 看 PGA，80 gal 以上看 PGV（跟程式的 newScale 同一套，tests/reportSite.test.cjs 對過）。
// 沒有 PGV 的（2026-12-24 以前的記錄）只能看 PGA
const FIVE = INTENSITY_ORDER.indexOf('5弱');
const rankOf = (x) => INTENSITY_ORDER.indexOf(levelOf(x.pga, x.pgv));
function levelOf(pga, pgv) {
  const byPga = intensityOf(pga);
  if (INTENSITY_ORDER.indexOf(byPga) < FIVE || !Number.isFinite(pgv)) return byPga;
  const hit = CWA_PGV_THRESHOLDS.find(([v]) => pgv >= v);
  return hit ? hit[1] : '4';
}
// 搖得大的排前面：先比震度；一樣的話，80 gal 以上的比 PGV（排在不到 80 gal 的前面）、其他比 PGA
const speedOf = (x) => (INTENSITY_ORDER.indexOf(intensityOf(x.pga)) >= FIVE ? x.pgv ?? 0 : -1);
const byShaking = (a, b) => rankOf(b) - rankOf(a) || speedOf(b) - speedOf(a) || b.pga - a.pga;

function coverRadius(points) {
  const nn = points.map((p, i) => points.reduce((m, q, j) => (i === j ? m : Math.min(m, km(p.lat, p.lng, q.lat, q.lng))), Infinity))
    .filter(Number.isFinite).sort((a, b) => a - b);
  return nn.length ? nn[Math.min(nn.length - 1, Math.floor(SHAKE_COVER_QUANTILE * nn.length))] : 0;
}


// 距離平方反比內插：points = [{lat, lng, v}]；超過 radius 的點不用；全部都太遠回 null
function idw(lat, lng, points, radius) {
  let sw = 0; let sv = 0;
  for (const p of points) {
    const d = km(lat, lng, p.lat, p.lng);
    if (d > radius) continue;
    const w = 1 / Math.max(d, 1) ** 2;
    sw += w; sv += w * p.v;
  }
  return sw > 0 ? sv / sw : null;
}

// 這個位置在哪個鄉鎮（tw 的第幾個；都不在＝-1）
const townAt = (lat, lng, tw) => tw.findIndex((t) => t.p.reduce((odd, ring) => ring.reduce((c, [x1, y1], i) => {
  const [x2, y2] = ring.at(i - 1);
  return (y1 > lat) !== (y2 > lat) && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1 ? !c : c;
}, odd), false));

// 各鄉鎮的值：裡面有測站的＝最大的那一站，沒有的用附近的內插。points 同 idw；回傳 (第幾個鄉鎮) => 值或 null
function townValues(points, tw, radius) {
  const inside = new Map();
  for (const p of points) {
    const i = townAt(p.lat, p.lng, tw);
    if (i >= 0) inside.set(i, Math.max(inside.get(i) ?? 0, p.v));
  }
  return (i) => inside.get(i) ?? idw(tw[i].c[0], tw[i].c[1], points, radius);
}

async function renderShakeCompare(ev, fin, st) {
  const host = document.getElementById('shake');
  if (!host) return;
  const tw = await towns();
  const est = ev.estimate;
  // 舊記錄（2026-11-28 前）只存了最大的 30 站：不畫實測圖。只有最大的幾站時，雜訊站的大值會被擴散成一大塊假的高震度
  // （20250417 宜蘭近海：新竹山區一站雜訊冒出一塊 5 弱）
  const fake = new Set(FAKE_PEAKS[ev.eventId] || []);
  const peaks = (ev.peaks || []).filter(([id]) => !fake.has(id)).map(([id, pga, pgv]) => ({ s: st.get(id), pga, pgv })).filter((x) => x.s && x.pga > 0);
  const cwa = (ev.truth?.stations || []).filter((x) => INTENSITY_ORDER.includes(String(x[2])));
  if (!tw.length || (!est && !peaks.length && !cwa.length)) { host.hidden = true; return; }
  // 本島範圍：海岸線外加一點（跟程式右上角預估圖同一塊）
  const main = tw.filter((t) => t.c && t.c[0] > 21.85 && t.c[0] < 25.4 && t.c[1] > 119.98 && t.c[1] < 122.1);
  const radii = [];
  const labels = [];
  if (est) {
    const m = new Map(est.towns.map((ti, i) => [ti, levelOf(est.pga[i], est.pgv[i])]));
    labels.push({ title: '預估（GMM）', frame: true, sub: `最終報 M${fix(fin.magnitude)}・${fix(fin.depth, 0)} km`, of: (i) => m.get(i) });
  }
  if (peaks.length) {
    const pts = peaks.map((x) => ({ lat: x.s.lat, lng: x.s.lon, v: Math.log10(x.pga) }));
    const speeds = peaks.filter((x) => Number.isFinite(x.pgv)).map((x) => ({ lat: x.s.lat, lng: x.s.lon, v: Math.log10(Math.max(x.pgv, PGV_STEP)) }));
    const radius = coverRadius(pts);
    if (fake.size) radii.push(`排除 ${fake.size} 站測試假資料`);
    radii.push(`P-Alert ${fix(radius)} km（站距的第 95 百分位）`);
    labels.push({ title: 'P-Alert 實測', sub: `${peaks.length} 站`, of: (i) => { const [v, s] = [pts, speeds].map((p) => idw(tw[i].c[0], tw[i].c[1], p, radius)); return v == null ? null : levelOf(10 ** v, s == null ? undefined : 10 ** s); } });
  }
  if (cwa.length) {
    const pts = cwa.map(([lat, lng, l]) => ({ lat, lng, v: INTENSITY_ORDER.indexOf(String(l)) }));
    const radius = CWA_COVER_KM;
    const level = townValues(pts, tw, radius);
    radii.push(`中央氣象署 ${fix(radius, 0)} km`);
    labels.push({ title: '中央氣象署報告', frame: true, sub: `${cwa.length} 站`, of: (i) => { const v = level(i); return v == null ? null : INTENSITY_ORDER[Math.round(v)]; } });
  }
  const paths = tw.map((t) => t.p.map((ring) => ring.map(([lng, lat], k) => { const [x, y] = shakeProj(lng, lat); return `${k ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join('') + 'Z').join(''));
  const [fx0, fy0] = shakeProj(119.95, 25.4); const [fx1, fy1] = shakeProj(122.1, 21.85);
  // 小地震只有一角有震度：三張圖用同一個放大範圍＝報告或預估有上色的鄉鎮＋兩個震央，外加一圈邊，維持全島的長寬比。
  // P-Alert 實測不參與決定範圍：雜訊站常年就有 1 級，會把範圍撐成整個島（圖上照畫，只是可能在框外）
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (x, y) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
  const framing = labels.filter((L) => L.frame);
  tw.forEach((t, i) => {
    if (!framing.some((L) => { const l = L.of(i); return l && l !== '0'; })) return;
    for (const ring of t.p) for (const [lng, lat] of ring) grow(...shakeProj(lng, lat));
  });
  if (Number.isFinite(fin.lat)) grow(...shakeProj(fin.lng, fin.lat));
  if (ev.truth) grow(...shakeProj(ev.truth.lng, ev.truth.lat));
  let [x0, y0, x1, y1] = [fx0, fy0, fx1, fy1];
  if (Number.isFinite(box[0])) {
    const pad = SHAKE_ZOOM_PAD * Math.max(box[2] - box[0], box[3] - box[1], SHAKE_ZOOM_MIN * (fx1 - fx0));
    const aspect = (fy1 - fy0) / (fx1 - fx0);
    let w = box[2] - box[0] + 2 * pad; let h = box[3] - box[1] + 2 * pad;
    if (h / w < aspect) h = w * aspect; else w = h / aspect;
    if (w < fx1 - fx0) {
      // 置中後推回全島範圍內
      const cx = Math.min(Math.max((box[0] + box[2]) / 2, fx0 + w / 2), fx1 - w / 2);
      const cy = Math.min(Math.max((box[1] + box[3]) / 2, fy0 + h / 2), fy1 - h / 2);
      [x0, y0, x1, y1] = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
    }
  }
  const zoom = (x1 - x0) / (fx1 - fx0); // 標記與線寬跟著縮，放大後看起來一樣粗
  const cross = (lat, lng, cls) => {
    const [x, y] = shakeProj(lng, lat); const r = 4 * zoom;
    return svg('path', { class: cls, d: `M${x - r},${y - r}L${x + r},${y + r}M${x + r},${y - r}L${x - r},${y + r}` });
  };
  const star = (lat, lng) => {
    const [x, y] = shakeProj(lng, lat);
    const p = Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + k * Math.PI / 5; const rr = (k % 2 ? 2.4 : 6) * zoom; return `${(x + rr * Math.cos(a)).toFixed(2)},${(y + rr * Math.sin(a)).toFixed(2)}`; });
    return svg('polygon', { class: 'shake-star', points: p.join(' ') });
  };
  const grid = el('div', { class: 'shake-grid' });
  for (const L of labels) {
    const root = svg('svg', { viewBox: `${x0.toFixed(1)} ${y0.toFixed(1)} ${(x1 - x0).toFixed(1)} ${(y1 - y0).toFixed(1)}`, role: 'img', style: `--z:${zoom.toFixed(3)}` });
    tw.forEach((t, i) => {
      if (!main.includes(t) && !(t.c && t.c[0] > 21.8 && t.c[0] < 25.5 && t.c[1] > 119.9 && t.c[1] < 122.2)) return;
      const l = L.of(i);
      const node = svg('path', { class: 'shake-town', d: paths[i], fill: l && l !== '0' ? INTENSITY_COLORS[l] : 'var(--shake-empty)' });
      if (l && l !== '0') node.append(Object.assign(svg('title'), { textContent: `震度 ${l}` }));
      root.append(node);
    });
    if (Number.isFinite(fin.lat)) root.append(cross(fin.lat, fin.lng, 'shake-cross'));
    if (ev.truth) root.append(star(ev.truth.lat, ev.truth.lng));
    grid.append(el('section', { class: 'card shake-card' }, el('h2', { text: L.title }), el('p', { class: 'desc', text: L.sub }), root));
  }
  const noSpeed = peaks.filter((x) => INTENSITY_ORDER.indexOf(intensityOf(x.pga)) >= FIVE && !Number.isFinite(x.pgv)).length;
  const legend = el('div', { class: 'legend-inline shake-legend' }, el('span', { class: 'muted', text: '震度' }),
    ...INTENSITY_ORDER.slice(1).map((l) => el('span', { class: 'key' }, el('span', { class: 'shake-swatch', style: `background:${INTENSITY_COLORS[l]}` }), l)),
    el('span', { class: 'key' }, el('span', { class: 'shake-swatch', style: 'background:var(--shake-empty)' }), '0／附近沒有測站'),
    el('span', { class: 'key', text: '× 推算震央' }), ev.truth ? el('span', { class: 'key', text: '★ 中央氣象署震央' }) : null);
  host.replaceChildren(
    el('h2', { style: 'font-size:16px;margin:0 0 6px', text: '震度對比' }),
    el('p', { class: 'note', text: `P-Alert 實測：用附近測站的值推估各鄉鎮震度（越近的測站影響越大）。中央氣象署報告：有測站的鄉鎮照最大的那一站，沒有的用附近測站推估。離最近測站太遠的鄉鎮不上色（${radii.join('、')}）。預估：用最終報的震源與規模，由${estimatedBy(est)}算出，只是推算。震度都照中央氣象署新制，80 gal 以上看速度${noSpeed ? `（P-Alert 有 ${noSpeed} 站沒有速度資料，只能看加速度）` : ''}。` }),
    legend, grid);
  host.hidden = false;
}

// 測站表列幾站
const TOP_STATIONS = 30;
// 穩定度：從第幾報起，之後每一報都在最終報附近（震央 5 km、深度 10 km、規模 0.3 內）。回傳那一報（沒有就 null）
const STABLE = { km: 5, depth: 10, mag: 0.3 };
function stableFrom(reps, fin) {
  const near = (r) => km(r.lat, r.lng, fin.lat, fin.lng) <= STABLE.km && Math.abs(r.depth - fin.depth) <= STABLE.depth
    && (!Number.isFinite(fin.magnitude) || !Number.isFinite(r.magnitude) || Math.abs(r.magnitude - fin.magnitude) <= STABLE.mag);
  let k = reps.length;
  while (k > 0 && near(reps[k - 1])) k -= 1;
  return k < reps.length ? reps[k] : null;
}

// 測站表（stations.json：[[代號, 縣市, 站名, 緯度, 經度], …]）
let stationTable = null;
async function stations() {
  if (!stationTable) {
    try { stationTable = new Map((await getJson('stations.json')).map(([id, area, name, lat, lon]) => [id, { area, name, lat, lon }])); }
    catch { stationTable = new Map(); }
  }
  return stationTable;
}

async function renderEvent() {
  const q = new URLSearchParams(location.search);
  const year = q.get('y'); const id = q.get('id');
  const title = document.getElementById('title');
  if (!year || !id || !/^[\w-]+$/.test(id) || !/^\d{4}$/.test(year)) { title.textContent = '找不到事件'; return; }
  let ev;
  try { ev = await getJson(`data/${year}/${id}.json`); } catch (e) { title.textContent = `找不到事件 ${id}`; return; }
  const reps = ev.reports || [];
  const fin = [...reps].reverse().find((r) => r.kind !== 'report') || reps[reps.length - 1] || {};
  const t = ev.truth;
  document.title = `${t?.location || id} · HOMO_eew 推算紀錄`;
  title.textContent = t?.location || `事件 ${id}`;
  document.getElementById('meta').textContent = `事件代號 ${id}・第一個觸發 ${fmtTime(ev.firstTriggerMs)}・共 ${reps.length} 報${ev.cancelled ? '・已取消' : ''}`
    + (ev.algo?.version ? `・版本 ${ev.algo.version}` : '')
    + (ev.rebuilt ? '・事後重算（用這個版本的程式，拿當時存下的測站資料重算，不是當時即時發出的結果）' : '');

  // 驗證狀態：標籤在年份索引裡（網站管理設定）
  let entry = null;
  try { entry = ((await getJson(`data/${year}/index.json`)) || []).find((e) => e.eventId === id) || null; } catch { /* 沒索引就只看真值 */ }
  const vbox = document.getElementById('verify');
  const { v, manual } = verdictOf({ ...(entry || {}), truth: t });
  const why = v === 'fake' ? '人工確認：這不是地震（雜訊、遠方大地震誤判等），推算結果不用看。'
    : v === 'real' && manual ? '人工確認：這是真的地震。' + (t ? '' : '中央氣象署沒有發報告（通常是規模小）。')
    : v === 'real' ? '中央氣象署有這個地震的報告，下面拿它當真值比對。'
    : '沒有中央氣象署報告，也還沒人工確認是不是真的地震。';
  vbox.replaceChildren(el('strong', { text: '驗證' }), verdictTag({ ...(entry || {}), truth: t }), el('span', { class: 'why', text: why }));
  vbox.hidden = false;

  const st = await stations();
  // 搖最大的幾站：有速度的記錄從全部站裡挑（加速度最大的 30 站不一定都是搖最大的），沒有的用記錄裡存好的 30 站
  const hasSpeed = (ev.peaks || []).some((x) => Number.isFinite(x[2]));
  const top = ((hasSpeed ? ev.peaks : ev.topStations) || []).map(([id, pga, pgv]) => ({ id, pga, pgv, info: st.get(id) })).sort(byShaking).slice(0, TOP_STATIONS);
  const dist = (x) => (x.info ? km(fin.lat, fin.lng, x.info.lat, x.info.lon) : NaN);
  const nearest = top.map(dist).filter(Number.isFinite).reduce((a, b) => Math.min(a, b), Infinity);
  const maxSt = top[0];
  // 沒有中央氣象署地名：用最近觸發站的縣市當標題（標明是推算）
  if (!t) {
    // 地名：記錄裡的 place（地圖同一套規則）或索引裡補上的；都沒有才用最近觸發站的縣市
    const named = fin.place || ev.place || entry?.place;
    const near = top.filter((x) => x.info).sort((a, b) => dist(a) - dist(b))[0];
    const place = named ? `${named}（推算）` : near ? `${near.info.area}附近（推算）` : '推算震央';
    title.textContent = place;
    document.title = `${place} · HOMO_eew 推算紀錄`;
  }
  const stable = stableFrom(reps, fin);
  const stableText = stable ? `第 ${stable.report} 報` : '—';
  const stableSub = stable ? `觸發後 ${fix(stable.sinceFirstS, 0)} 秒起，之後都在最終報附近` : '';

  // 摘要
  const stat = (label, value, sub) => el('div', { class: 'card stat' }, el('div', { class: 'label', text: label }), el('div', { class: 'value', text: value }), el('div', { class: 'sub', text: sub }));
  const first = reps[0] || {};
  const summary = document.getElementById('summary');
  if (t) {
    summary.replaceChildren(
      stat('震央誤差（最終報）', Number.isFinite(fin.lat) ? `${fix(km(fin.lat, fin.lng, t.lat, t.lng))} km` : '—', `${fix(fin.lat, 2)}, ${fix(fin.lng, 2)}｜CWA ${fix(t.lat, 2)}, ${fix(t.lng, 2)}`),
      stat('規模（最終報）', Number.isFinite(fin.magnitude) ? `M ${fix(fin.magnitude)}` : '—', `CWA M ${fix(t.magnitude)}（差 ${fix(fin.magnitude - t.magnitude)}）`),
      stat('深度（最終報）', Number.isFinite(fin.depth) ? `${Math.round(fin.depth)} km` : '—', `CWA ${fix(t.depth)} km（差 ${fix(fin.depth - t.depth, 0)} km）`),
      stat('第一報', Number.isFinite(first.dataMs) ? `發震後 ${fix((first.dataMs - t.originMs) / 1000, 0)} 秒` : '—', Number.isFinite(first.lat) ? `震央差 ${fix(km(first.lat, first.lng, t.lat, t.lng))} km` : ''),
      stat('穩定', stableText, stableSub)
    );
  } else {
    summary.replaceChildren(
      stat('最終推算', Number.isFinite(fin.magnitude) ? `M ${fix(fin.magnitude)}・${Math.round(fin.depth)} km` : `${Math.round(fin.depth)} km`, `${fix(fin.lat, 2)}, ${fix(fin.lng, 2)}・發震 ${fmtTime(fin.originMs)}`),
      stat('穩定', stableText, stableSub),
      stat('證據', `${fin.stations ?? '—'} 站`, `${Number.isFinite(nearest) ? `最近觸發站 ${fix(nearest)} km・` : ''}P ${fin.phaseP ?? '—'}・S ${fin.phaseS ?? '—'}`),
      stat('最大震度', maxSt ? levelOf(maxSt.pga, maxSt.pgv) : '—', maxSt ? `${maxSt.info ? `${maxSt.info.area} ${maxSt.info.name}` : maxSt.id} ${fix(maxSt.pga)} gal${Number.isFinite(maxSt.pgv) ? `・${fix(maxSt.pgv, 2)} cm/s` : ''}` : ''),
      stat('第一報', `觸發後 ${fix(first.sinceFirstS, 0)} 秒`, Number.isFinite(first.lat) ? `離最終報 ${fix(km(first.lat, first.lng, fin.lat, fin.lng))} km` : '')
    );
  }

  // 震度對比（有資料才畫；舊事件沒有就整段不顯示）
  renderShakeCompare(ev, fin, st);

  // 收斂圖：只有對得到中央氣象署的事件才畫（2026-11-22 使用者：小地震不用折線圖，每報列出就好）
  if (!t) {
    document.getElementById('conv').hidden = true;
    document.getElementById('th-epi').textContent = '離最終報 km';
  }
  // 有真值對真值（紅）；沒有真值時這段不顯示（保留對最終報的畫法，之後要再打開只改上面）
  const ref = t || { lat: fin.lat, lng: fin.lng, depth: fin.depth, magnitude: fin.magnitude };
  const refName = t ? 'CWA' : '最終';
  const refClass = t ? 'truth-line' : 'ref-line';
  if (!t) {
    document.getElementById('conv-title').textContent = '和最終報對照';
    const note = document.getElementById('conv-note');
    note.hidden = false;
    note.textContent = '這個事件沒有中央氣象署報告（通常是規模小、沒有發布），沒有真值可比；下面量的是推算多快穩定下來，不代表準確。';
    document.getElementById('legend-ref').textContent = '最終報';
    document.getElementById('legend-ref-swatch').className = 'swatch-ref';
    document.getElementById('t-epi').textContent = '離最終報的距離';
    document.getElementById('d-epi').textContent = '每一報的震央離最終報震央多遠';
    document.getElementById('d-mag').textContent = '每一報的規模，虛線是最終報';
    document.getElementById('d-depth').textContent = '每一報的深度，虛線是最終報';
  }
  const label = (r, extra) => `第 ${r.report} 報${r.kind === 'final' ? '（最終）' : r.kind === 'supplement' ? '（追加）' : ''}・觸發後 ${fix(r.sinceFirstS, 0)} 秒\n${extra}`;
  const pt = (r, y, extra, low = false) => ({ x: r.sinceFirstS, y, low, label: label(r, extra) });
  lineChart(document.getElementById('c-epi'), {
    points: reps.map((r) => { const d = km(r.lat, r.lng, ref.lat, ref.lng); return pt(r, d, `${t ? '震央誤差' : '離最終報'} ${fix(d)} km`); }), yUnit: 'km', yMin: 0, yFloorSpan: 5
  });
  lineChart(document.getElementById('c-mag'), {
    points: reps.map((r) => pt(r, r.magnitude, `M ${fix(r.magnitude)}${r.magLow ? '（低精度）' : ''}・${r.magStations ?? '—'} 站`, !!r.magLow)),
    truth: ref.magnitude, truthLabel: `${refName} ${fix(ref.magnitude)}`, refClass, yUnit: 'M', yFloorSpan: 1
  });
  lineChart(document.getElementById('c-depth'), {
    points: reps.map((r) => pt(r, r.depth, `深度 ${fix(r.depth, 0)} km`)),
    truth: ref.depth, truthLabel: `${refName} ${fix(ref.depth, t ? 1 : 0)}`, refClass, yUnit: 'km', yMin: 0, yFloorSpan: 10
  });
  lineChart(document.getElementById('c-st'), {
    points: reps.map((r) => pt(r, r.stations, `${r.stations} 站（P ${r.phaseP}・S ${r.phaseS}・O ${r.phaseO}）`)), yUnit: '站', yMin: 0, yFloorSpan: 5
  });

  // 測站觀測：沒有速度的記錄不多一欄
  document.getElementById('st-title').textContent = hasSpeed ? '各站最大加速度、速度' : '各站最大加速度';
  document.getElementById('th-pgv').hidden = !hasSpeed;
  document.getElementById('st-rows').replaceChildren(...(top.length ? top.map((x) => el('tr', {},
    el('td', { text: x.info ? `${x.info.area} ${x.info.name}` : x.id }),
    el('td', { class: 'r', text: fix(dist(x)) }),
    el('td', { class: 'r', text: fix(x.pga, 2) }),
    hasSpeed ? el('td', { class: 'r', text: fix(x.pgv, 2) }) : null,
    el('td', { class: 'r', text: levelOf(x.pga, x.pgv) })
  )) : [el('tr', {}, el('td', { colspan: '4', class: 'muted', text: '這筆記錄沒有測站資料（較早的版本）' }))]));

  // 每一報
  document.getElementById('rows').replaceChildren(...reps.map((r) => el('tr', {},
    el('td', { text: `${r.report}${r.kind === 'final' ? '（終）' : r.kind === 'supplement' ? `（追加 ${r.revision}）` : ''}` }),
    el('td', { class: 'r', text: fix(r.sinceFirstS, 0) }),
    // 發震後秒數：有中央氣象署用它的發震時間，沒有就用我們最終報的發震時間
    el('td', { class: 'r', text: fix((r.dataMs - (t ? t.originMs : fin.originMs)) / 1000, 0) }),
    el('td', { text: `${fix(r.lat, 2)}, ${fix(r.lng, 2)}` }),
    el('td', { class: 'r', text: t ? fix(km(r.lat, r.lng, t.lat, t.lng)) : fix(km(r.lat, r.lng, fin.lat, fin.lng)) }),
    el('td', { class: 'r', text: fix(r.depth, 0) }),
    el('td', { class: 'r', text: Number.isFinite(r.magnitude) ? `${fix(r.magnitude)}${r.magLow ? '（低）' : ''}` : '—' }),
    el('td', { class: 'r', text: String(r.stations) }),
    el('td', { class: 'r', text: `${r.phaseP}/${r.phaseS}/${r.phaseO}` }),
    el('td', { class: 'r', text: Number.isFinite(r.maxPga) ? fix(r.maxPga) : '—' })
  )));
}
