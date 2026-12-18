// 한 시간 더 시제품: 상인 화면에서 연장을 누르면 같은 골목 세 곳 이상일 때 시민 지도에 골목이 켜집니다.
// 같은 브라우저의 다른 탭과는 BroadcastChannel로 상태를 나눕니다.
const WAGE = 16050; // 2027년 최저임금 10,700원 × 야간 가산 1.5 (상인이 바꿀 수 있음)
const NEED = 3;
const T = {
  ko: { title: '오늘 밤 열린 골목', open: (n) => `열린 가게 ${n}곳 · 23시까지`, wait: (n) => `연장 신청 ${n}/${NEED}곳 · 세 곳이 되면 골목이 켜집니다`, ends: '종료', until: '23시까지 · 마지막 주문 22:30', lit: '오늘 밤 열린 골목' },
  en: { title: 'Open alleys tonight', open: (n) => `${n} places open until 11 pm`, wait: (n) => `${n}/${NEED} places signed up`, ends: 'ends', until: 'until 23:00 · last order 22:30', lit: 'Open tonight' },
};
let D, area, night, lang = 'ko';
const state = { ext: {} }; // area id -> Set(shop id)
const ch = 'BroadcastChannel' in window ? new BroadcastChannel('hansigan') : null;
const $ = (id) => document.getElementById(id);
const nm = (x) => `${x.kind} ${x.n}호`;
const won = (v) => v == null ? '-' : v.toLocaleString('ko-KR') + '원';
const ppl = (v) => v.toLocaleString('ko-KR') + '명';

function extSet() { return state.ext[area.id] || (state.ext[area.id] = new Set()); }

async function init() {
  D = await (await fetch('data.json')).json();
  D.areas.forEach((a) => { const c = {}; a.shops.forEach((x) => { c[x.kind] = (c[x.kind] || 0) + 1; x.n = c[x.kind]; }); });
  $('area').innerHTML = D.areas.map((a, i) => `<option value="${i}">${a.name}</option>`).join('');
  $('area').onchange = () => pickArea(+$('area').value);
  $('night').onchange = () => { night = area.nights[+$('night').value]; centerMap(); renderMerchant(); renderCitizen(); renderBoard(); };
  $('m-food').oninput = renderBep; $('m-staff').onchange = renderBep;
  $('m-go').onclick = toggleExt;
  $('c-lang').onclick = () => { lang = lang === 'ko' ? 'en' : 'ko'; $('c-lang').textContent = lang === 'ko' ? 'EN' : '한국어'; renderCitizen(); };
  if (ch) ch.onmessage = (e) => { state.ext[e.data.area] = new Set(e.data.ids); if (e.data.area === area.id) { renderMerchant(); renderCitizen(); } };
  const q = new URLSearchParams(location.search);
  pickArea(+(q.get('area') || 0), q.get('night'));
  if (q.get('pre')) { // 화면 캡처용: 미리 연장한 가게 수
    const n = +q.get('pre'); const s = extSet();
    const mc = map.getCenter(); const c = [mc.lat, mc.lng]; const near = (a, b) => Math.hypot(a.lat - c[0], a.lon - c[1]) - Math.hypot(b.lat - c[0], b.lon - c[1]);
    const me = q.get('me') ? area.shops.filter((x) => x.kind === q.get('me')).sort(near)[0] : null;
    if (me) s.add(me.id);
    area.shops.filter((x) => x.kind === '호프' || x.kind === '주점').sort(near).slice(0, n - s.size).forEach((x) => s.add(x.id));
    const first = me ? me.id : [...s][0]; if (first != null) $('m-shop').value = first;
    renderMerchant(); renderCitizen();
  }
}

let map, layerPoly, layerShops, layerEvent;
function pickArea(i, nightDate) {
  area = D.areas[i]; $('area').value = i;
  $('night').innerHTML = area.nights.map((n, k) => `<option value="${k}">${n.date} (${n.wd})</option>`).join('');
  let k = area.nights.findIndex((n) => n.date === nightDate); if (k < 0) k = Math.max(0, area.nights.findIndex((n) => n.date === '2025-12-19'));
  $('night').value = k; night = area.nights[k];
  const opts = area.shops.slice().sort((a, b) => (a.kind + String(a.n).padStart(4, '0')).localeCompare(b.kind + String(b.n).padStart(4, '0')));
  $('m-shop').innerHTML = opts.map((s) => `<option value="${s.id}">${nm(s)}</option>`).join('');
  if (!map) {
    map = L.map('map', { zoomControl: false, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  }
  centerMap();
  renderMerchant(); renderCitizen(); renderBoard();
}
function centerMap() { const ev = night.event; map.setView(ev ? [(area.center[0] + ev.lat) / 2, (area.center[1] + ev.lon) / 2] : area.center, 15); }

function renderMerchant() {
  const pct = Math.round((night.pred / night.base - 1) * 100);
  $('m-where').textContent = `${area.name} (${area.dongName}) · ${night.date} ${night.wd}요일`;
  $('m-pct').textContent = (pct >= 0 ? '+' : '') + pct + '%';
  const max = Math.max(night.base, night.pred) * 1.15;
  $('m-base').style.width = (night.base / max * 100) + '%';
  $('m-pred').style.left = (night.pred / max * 100) + '%';
  $('m-basen').textContent = ppl(night.base);
  $('m-predn').textContent = ppl(night.pred);
  $('m-why').innerHTML = night.why.map((w) => `<span>${w}</span>`).join('');
  renderBep();
  const s = extSet(); const me = +$('m-shop').value;
  $('m-go').textContent = s.has(me) ? '연장 신청함 · 누르면 취소' : '오늘 23시까지 연장';
  $('m-go').classList.toggle('done', s.has(me));
  $('m-peers').innerHTML = Array.from({ length: NEED }, (_, k) => `<i class="${k < s.size ? 'on' : ''}"></i>`).join('');
  $('m-peerstxt').textContent = s.size >= NEED ? `같은 골목 ${s.size}곳 연장 · 시민 지도에 골목이 켜졌습니다` : `같은 골목 연장 신청 ${s.size}/${NEED}곳`;
}

function shopKind() { const id = +$('m-shop').value; const s = area.shops.find((x) => x.id === id); return s ? s.kind : '호프'; }
function renderBep() {
  const k = shopKind(); const ticket = area.ticket[k] || area.ticket['호프'];
  const food = +$('m-food').value / 100; const staff = +$('m-staff').value;
  $('m-ticket').textContent = `${won(ticket)} (${k}, 21~24시)`;
  $('m-wage').textContent = `${won(WAGE * staff)} (${staff}명)`;
  $('m-foodv').textContent = Math.round(food * 100) + '%';
  const bep = WAGE * staff / (ticket * (1 - food)); // 사장님 포함 일하는 사람 모두의 연장 1시간
  $('m-bep').textContent = `결제 ${bep.toFixed(2)}건 (${(bep * ticket / 10000).toFixed(1)}만 원)`;
  const ph = area.perHour[k] ?? area.perHour['호프']; $('m-usual').textContent = `${ph.toFixed(1)}건`;
  const need = bep / ph - 1; $('m-need').textContent = need > 0 ? `${Math.round(need * 100)}% 더` : '평소 결제로도 남음';
}
document.addEventListener('change', (e) => { if (e.target.id === 'm-shop') renderMerchant(); });

function toggleExt() {
  const s = extSet(); const me = +$('m-shop').value;
  if (s.has(me)) s.delete(me); else s.add(me);
  if (ch) ch.postMessage({ area: area.id, ids: [...s] });
  renderMerchant(); renderCitizen(); renderBoard();
}

function renderCitizen() {
  const t = T[lang]; const s = extSet(); const lit = s.size >= NEED;
  $('c-title').textContent = t.title;
  [layerPoly, layerShops, layerEvent].forEach((l) => l && map.removeLayer(l));
  layerPoly = L.layerGroup(area.polygon.map((p) => L.polygon(p, { color: lit ? '#d48806' : '#9aa1b1', weight: lit ? 3 : 1.5, fillColor: lit ? '#f2a516' : '#c9ced8', fillOpacity: lit ? 0.32 : 0.12 }))).addTo(map);
  layerShops = L.layerGroup(area.shops.map((x) => {
    const on = lit && s.has(x.id);
    return L.circleMarker([x.lat, x.lon], { radius: on ? 7 : 1.8, color: on ? '#fff' : '#7d8597', weight: on ? 2 : 0, fillColor: on ? '#1f7a4d' : '#7d8597', fillOpacity: on ? 1 : 0.35 })
      .bindTooltip(on ? `${x.kind} · ${t.until}` : x.kind);
  })).addTo(map);
  const ev = night.event; layerEvent = null;
  if (ev) {
    layerEvent = L.layerGroup([L.circleMarker([ev.lat, ev.lon], { radius: 9, color: '#1d3f8f', weight: 2, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip(`${lang === 'ko' ? ev.name : ev.en} ${ev.end} ${t.ends}`, { permanent: true, direction: 'right', offset: [8, 0] })]).addTo(map);
  }
  $('c-status').innerHTML = lit ? `<span class="lit-badge">${t.lit}</span> ${lang === 'ko' ? area.name : area.en} · ${t.open(s.size)}` : `<span class="label">${t.wait(s.size)}</span>`;
  $('c-list').innerHTML = lit ? [...s].map((id) => area.shops.find((x) => x.id === id)).map((x) => `<div class="shop"><span>${nm(x)}</span><em>${t.until}</em></div>`).join('') : '';
}

function renderBoard() {
  const rows = D.areas.map((a) => `<tr><td>${a.name}</td><td class="n">${(a.share18 * 100).toFixed(1)}%</td><td style="width:45%"><div class="bar2"><i style="width:${a.share18 * 100 / 0.6}%"></i><b style="left:${50 / 0.6}%"></b></div></td></tr>`).join('');
  $('b-share').innerHTML = `<tr><th>골목</th><th class="n">18시 이후 매출 비중</th><th>목표 50% 대비</th></tr>${rows}<tr><td>서울 전체 상권</td><td class="n">${(D.seoul.share18 * 100).toFixed(1)}%</td><td><div class="bar2"><i style="width:${D.seoul.share18 * 100 / 0.6}%"></i><b style="left:${50 / 0.6}%"></b></div></td></tr>`;
  $('b-night').innerHTML = `<tr><th>${area.name} 밤 10시</th><th class="n">평소</th><th class="n">예보</th><th class="n">실제</th></tr>` +
    area.nights.map((n) => `<tr><td>${n.date} (${n.wd})</td><td class="n">${n.base.toLocaleString()}</td><td class="n">${n.pred.toLocaleString()}</td><td class="n">${n.actual.toLocaleString()}</td></tr>`).join('');
}
init();
