import { welcome } from "./welcome.js?v=a1";
import { wordmark, icon, haptic, countUp, foodPhoto, shopPhoto, squarePhoto, devicePhoto } from "./brand.js?v=a1";
// 사장님 앱. 실제 API만 쓰고, 시연용 방(rehearsal room)은 읽거나 쓰지 않는다.
const css = document.createElement("link");
css.rel = "stylesheet";
css.href = "/static/merchant.css?v=a1";
document.head.append(css);
await new Promise((r) => {
  css.onload = r;
  css.onerror = r;
});

const $ = (id) => document.getElementById(id);
const money = (value) => Number(value).toLocaleString("ko-KR");
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
// 시각은 그날 밤 00:00부터 센 분이다. 자정을 넘긴 같은 밤은 1440 이상(01:00 = 1500)이고 화면에는 01:00으로 접어 쓴다. 자정 정각 마감만 24:00.
const clock = (t) => {
  const m = t > 1440 ? t - 1440 : t;
  return [Math.floor(m / 60), m % 60].map((v) => String(v).padStart(2, "0")).join(":");
};
// 밤 날짜: 새벽 6시 전까지는 전날 밤으로 본다(서버 worker/src/clubs.js의 clock()과 같은 규칙)
const DAY_SHIFT = 360;
const localDay = () => new Date(Date.now() + 32400000 - DAY_SHIFT * 60000).toISOString().slice(0, 10);
const nextDay = (d) => new Date(Date.parse(d + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
// 예보 시각("YYYY-MM-DD HH:MM")을 오늘 밤 기준 시로 바꾼다. 자정 넘긴 새벽은 24~29시, 다른 밤이면 null.
function nightHour(time, today) {
  const h = +time.slice(11, 13),
    d = time.slice(0, 10);
  return d === today && h >= DAY_SHIFT / 60 ? h : d === nextDay(today) && h < DAY_SHIFT / 60 ? h + 24 : null;
}
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const dayLabel = (d) => {
  const w = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay();
  return `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 ${WEEK[w]}요일`;
};
// 체험 모드(예시 가게)는 실제 가게 정보와 다른 칸에 저장한다.
const STORE = globalThis.HOUR_TRY ? "seoul.try." : "seoul.v1.";
const store = {
  read(k) {
    try {
      return JSON.parse(localStorage.getItem(STORE + k));
    } catch {
      return null;
    }
  },
  save(k, value) {
    try {
      localStorage.setItem(STORE + k, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
};
const validCode = (s) => typeof s === "string" && /^[a-f0-9]{16,64}$/.test(s);
const invited = location.hash.slice(1);
let code = validCode(invited) ? invited : store.read("club") || "";
if (!validCode(code)) code = "";
let identity = store.read("owner");
if (!/^[a-f0-9]{32}$/.test(identity || "")) {
  identity = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  if (!store.save("owner", identity)) identity = null;
}
let area = store.read("area") || "POI068",
  places = {},
  // 상권 결제 자료가 있어 예상 손님을 낼 수 있는 동네(static/area/estimate.json). 카카오맵 영업시간을 아직 모으지 못한 동네는 다른 동네 것을 합쳐 쓴다.
  ready = null,
  // 카카오맵 가게 자료까지 있어 가게 이름으로 찾을 수 있는 동네(static/area/index.json)
  shopsReady = null,
  club = null,
  stale = false,
  loading = false,
  changing = false,
  onboarding = "",
  shareAfter = false,
  lastItem = null;
let profile = store.read("store"),
  cost = store.read("cost");

const btn = (id, label, cls = "", attrs = "") => `<button type="button" data-tap="${id}" class="${cls}" ${attrs}>${label}</button>`;
const submit = (label, cls = "btn btn-primary btn-block") => `<button type="submit" class="${cls}">${label}</button>`;
const field = (name, label, type, value, attrs = "", unit = "") =>
  `<label class="field">${label}<span class="${unit ? "unit" : ""}"><input type="${type}" name="${name}" value="${esc(value ?? "")}" ${attrs} required>${unit ? `<b>${unit}</b>` : ""}</span></label>`;
// 금액 칸은 쉼표를 넣어 보여 주고, 읽을 때는 숫자만 쓴다.
const num = (v) => Number(String(v ?? "").replace(/[^\d]/g, ""));
const moneyField = (name, label, value, max, attrs = "", required = true) =>
  `<label class="field">${label}<span class="unit"><input type="text" name="${name}" value="${value ? money(value) : ""}" inputmode="numeric" autocomplete="off" data-money data-max="${max}" ${attrs} ${required ? "required" : ""}><b>원</b></span></label>`;
function moneyInputs(form) {
  for (const el of form.querySelectorAll("[data-money]")) {
    const check = () => {
      const v = num(el.value);
      el.setCustomValidity(el.value && (v < Number(el.dataset.min ?? 1) || v > Number(el.dataset.max)) ? "범위를 확인해 주세요" : "");
    };
    el.addEventListener("input", () => {
      const d = el.value.replace(/[^\d]/g, "").replace(/^0+(?=\d)/, "").slice(0, 10);
      el.value = d ? money(Number(d)) : "";
      check();
    });
    check();
  }
}

/* ---------- 연장 계획: 평소 마감(start) → 연장 마감(end), 마지막 주문(last) ---------- */
const LENS = [30, 60, 90, 120];
const STARTS = [];
for (let t = 1080; t <= 1560; t += 30) STARTS.push(t); // 평소 마감 18:00~다음 날 02:00
const LAST_END = 1680; // 연장 마감은 다음 날 04:00까지
const OPENS = [];
for (let t = 360; t <= 1200; t += 30) OPENS.push(t); // 평소 영업 시작 06:00~20:00
const CATS = { food: "음식점", cafe: "카페", bar: "술집", shop: "상점", culture: "문화·여가", other: "기타" };
const catOf = (x) => (Object.hasOwn(CATS, x?.category) ? x.category : "food");
// 서울시 상권분석서비스 업종. 세부 업종마다 밤 결제와 점포 수가 달라 예상 손님 계산에 따로 쓴다.
// 세 번째 값은 '문을 연 ○○ 1곳'처럼 가게를 가리킬 때 쓰는 이름
const SUBS = {
  food: [
    ["한식음식점", "한식", "한식당"],
    ["중식음식점", "중식", "중식당"],
    ["일식음식점", "일식", "일식당"],
    ["양식음식점", "양식", "양식당"],
    ["분식전문점", "분식", "분식집"],
    ["치킨전문점", "치킨", "치킨집"],
    ["패스트푸드점", "패스트푸드", "패스트푸드점"],
  ],
  cafe: [
    ["커피-음료", "커피·음료", "카페"],
    ["제과점", "빵·디저트", "빵집"],
  ],
  bar: [["호프-간이주점", "호프·주점", "주점"]],
  shop: [
    ["일반의류", "옷가게"],
    ["화장품", "화장품", "화장품 가게"],
    ["신발", "신발", "신발 가게"],
    ["가방", "가방", "가방 가게"],
    ["문구", "문구·소품", "문구·소품 가게"],
    ["서적", "책방"],
    ["etc", "그 밖의 상점"],
  ],
  culture: [
    ["노래방", "노래방"],
    ["PC방", "PC방"],
    ["당구장", "당구장"],
    ["골프연습장", "골프연습장"],
    ["etc", "공방·전시 등"],
  ],
};
// 상점과 문화·여가는 세부 업종끼리 손님 흐름이 달라, 그 업종 자료가 없으면 묶음 평균으로 대신하지 않는다(guests())
const STRICT = ["shop", "culture"];
const subOf = (x) => {
  const list = SUBS[catOf(x)];
  return list ? (list.find(([k]) => k === x?.trade) || list[0]) : null;
};
const lastLabel = (x) => ({ culture: "입장 마감", shop: "영업 종료", other: "영업 종료" })[catOf(x)] || "마지막 주문";
const itemLabel = (x) => ({ shop: "대표 상품", culture: "대표 프로그램", other: "대표 상품·서비스" })[catOf(x)] || "대표 메뉴";
const openOf = () => (OPENS.includes(profile?.open) ? profile.open : 660);
const DEFAULT_COST = { staff: 2, wage: 16050, food: 35, ticket: 25000 };
const span = (m) => (m < 60 ? `${m}분` : m % 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m / 60}시간`);
// 좁은 연장 버튼용: 1시간 30분은 "1시간 반"으로 줄여 한 줄에 들어가게 한다
const spanShort = (m) => (m > 60 && m % 60 === 30 ? `${Math.floor(m / 60)}시간 반` : span(m));
const startOf = () => (STARTS.includes(profile?.start) ? profile.start : 1320);
const lensFor = (start) => LENS.filter((l) => start + l <= LAST_END);
const lastChoices = (start, end) => {
  const out = [];
  for (let t = end; t > start; t -= 10) out.push(t);
  return out;
};
// 오늘 밤 혜택: 할인율(0~50%, 남는 돈과 본전 계산에 들어감)과 혜택 문구(20자, 손님에게 보이기만 함)는 따로 저장한다.
// 연장을 신청하거나 고칠 때마다 서버에 함께 보내고(worker/src/clubs.js setOffer), 다음 밤에도 그대로 이어 쓴다.
const OFFER_MAX = 50,
  PERK_MAX = 20;
function offerNow() {
  const o = store.read("offer") || {};
  return {
    discount: Number.isInteger(o.discount) && o.discount > 0 && o.discount <= OFFER_MAX ? o.discount : 0,
    perk: typeof o.perk === "string" ? o.perk.trim().slice(0, PERK_MAX) : "",
  };
}
const offerText = (o = offerNow()) => [o.discount ? `${o.discount}% 할인` : "", esc(o.perk)].filter(Boolean).join(" · ");
const offerBody = (o = offerNow()) => ({ discount: o.discount, perk: o.perk });
const tonight = () => ({ ...(cost || DEFAULT_COST), off: offerNow().discount });
function plan() {
  const start = startOf(),
    saved = store.read("plan") || {},
    lens = lensFor(start);
  if (!lens.length) return { start, len: 0, end: start, last: start, none: true };
  const len = lens.includes(saved.len) ? saved.len : lens.includes(60) ? 60 : lens.at(-1);
  const end = start + len;
  const before = Number.isInteger(saved.before) && saved.before >= 0 && saved.before < len ? saved.before : len >= 60 ? 30 : 10;
  return { start, len, end, last: end - before };
}
function savePlan(len, last) {
  store.save("plan", { len, before: startOf() + len - last });
}
const laborOf = (c, len) => Math.round((c.staff * c.wage * len) / 60);
// 매출 중 남는 비율(%): 재료비와 오늘 밤 할인율(off)을 뺀다. 혜택 문구는 계산에 넣지 않는다.
const marginOf = (c) => Math.max(1, 100 - c.food - (c.off || 0));
const breakEven = (c, len) => Math.ceil((laborOf(c, len) * 100) / marginOf(c));
const usualSales = (c, len) => (c?.usual ? Math.round((c.usual * len) / 60) : null);
const usualMargin = (c, len) => (c?.usual ? Math.floor((usualSales(c, len) * marginOf(c)) / 100) - laborOf(c, len) : null);
const signed = (v) => (v >= 0 ? "+" : "−") + money(Math.abs(v));
// 시간대별 동네 인구(예보 중앙값). 추천은 인구만 보고, 인구를 매출로 바꾸지 않는다.
let hourly = {};
function recommend(start) {
  if (night.data?.kinds?.[catOf(profile)] && guests(start, start + (lensFor(start)[0] || 0))) {
    const k = tonight();
    let best = null;
    for (const len of lensFor(start)) {
      const g = guests(start, start + len);
      if (!g) break;
      const net = netOf(g, k, len);
      if (net > 0 && (!best || net > best.net)) best = { len, net, end: start + len };
    }
    return best;
  }
  const baseHour = Math.floor(start / 60) - 1,
    base = hourly[baseHour];
  if (!base) return null;
  let best = null;
  for (const len of lensFor(start)) {
    const hours = [];
    for (let h = Math.floor(start / 60); h <= Math.floor((start + len - 1) / 60); h++) hours.push(h);
    if (hours.some((h) => !hourly[h])) break;
    const ratio = Math.min(...hours.map((h) => hourly[h] / base));
    if (ratio < 0.8) break;
    best = { len, ratio, hour: hours.at(-1), baseHour, end: start + len };
  }
  if (best) return best;
  const h = Math.floor(start / 60);
  return hourly[h] ? { len: lensFor(start)[0], ratio: hourly[h] / base, hour: h, baseHour, low: true } : null;
}
/* ---------- 예상 손님 ---------- */
// 상권의 시간대 결제 건수(서울시 상권분석서비스)를 그 시각에 문을 연 가게 수(카카오맵 영업시간)로 나누고,
// 오늘 인구 예보가 평소 같은 시간대보다 얼마나 많은지로 맞춘다.
let hourRange = {},
  night = { area: "", data: null },
  tradeCheck = null;
// 세부 업종별 평소 결제 기준선의 분기 검증 오차(analysis/baseline_by_trade.py)
fetch("/static/trade_check.json")
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => (tradeCheck = j?.trades || null))
  .catch(() => {});
// 오늘 밤 함께 볼 신호에 쓰는 정적 자료: 단기체류 외국인(analysis/foreign_area.py), 공연(collect_kopis.py)
const extra = { foreign: null, kopis: null, centers: null };
for (const k of Object.keys(extra))
  fetch(`/static/${k}.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (extra[k] = j))
    .catch(() => {});
async function loadNight(a) {
  if (night.area === a) return;
  night = { area: a, data: null, done: false };
  try {
    const r = await fetch(`/static/area/${a}.json`);
    if (r.ok && night.area === a) night.data = await r.json();
  } catch {}
  if (night.area !== a) return;
  night.done = true;
  shopPanel();
}
// 예상 손님을 낼 수 없을 때 그 까닭을 한 줄로 알린다(guests()가 null을 돌려주는 경우와 같은 순서)
function noGuessNote(p) {
  if (!night.done) return "";
  const cat = catOf(profile),
    sub = subOf(profile),
    all = night.data?.kinds?.[cat],
    mine = all?.sub?.[sub?.[0]],
    strict = STRICT.includes(cat),
    noun = sub ? sub[2] || sub[1] : CATS[cat],
    wd = weekdayOf(localDay()),
    k = all && (mine ? { ...all, ...mine } : all);
  // 연장이 걸친 시간대마다, 문 연 가게가 없거나(카카오맵 영업시간) 추정 결제가 없으면 계산할 수 없다
  let closed = false,
    noPay = false;
  for (let h = Math.floor(p.start / 60); k && h * 60 < p.end && !closed && !noPay; h++) {
    const band = BANDS.find((b) => h >= b.from && h < b.to);
    if (!band) continue;
    closed = bandHours(band).every((x) => k.open?.[wd]?.[x] === 0);
    noPay = !closed && k[band.key]?.[wd] === 0;
  }
  // 인구 예측이 아직 없는 시각(아침 등)은 따로 알리지 않는다
  const why = !night.data
    ? "이 동네는 연결된 상권 자료가 없어"
    : cat === "other" || sub?.[0] === "etc"
      ? `상권 자료에 ${sub ? sub[1] : CATS[cat]} 항목이 따로 없어`
      : !all
        ? `이 동네 ${CATS[cat]} 상권 자료가 적어`
        : strict && !mine
          ? `이 동네 상권 자료에 ${noun}${subjectOf(noun)} 적어`
          : strict && !mine.open
            ? `영업시간이 확인된 ${noun}${subjectOf(noun)} 적어`
            : closed
              ? `영업시간이 확인된 ${noun} 중 이 시간대에 여는 곳이 없어`
              : noPay
                ? `상권 자료에 이 시간대 ${noun} 추정 결제가 잡히지 않아`
                : "";
  return why ? `<p class="plan-note">${esc(why)} ${crowdNote(p) ? "예상 손님 대신 동네 인구를 보여 드려요" : "예상 손님 대신 본전 매출을 보여 드려요"}</p>` : "";
}
// 받침이 있으면 '이', 없으면 '가'
const subjectOf = (w) => {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 ? "이" : "가";
};
const BANDS = [
  { from: 17, to: 21, key: "evening", label: "17–21시" },
  { from: 21, to: 24, key: "night", label: "21–24시" },
  { from: 24, to: 30, key: "late", label: "자정–06시" },
];
const weekdayOf = (d) => (new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay() + 6) % 7;
const bandHours = (b) => Array.from({ length: b.to - b.from }, (_, i) => b.from + i);
function usualOf() {
  const out = {};
  for (const u of lastItem?.usual || []) if (u.weeks >= 4 && u.low > 0) out[u.hour] = (u.low + u.high) / 2;
  return out;
}
// 문을 연 가게 한 곳이 한 시간에 받는 평균 결제 건수
function guestRate(k, wd, band) {
  const shares = bandHours(band).map((h) => k.open[wd]?.[h]);
  if (shares.some((x) => x == null)) return null;
  const storeHours = k.stores * shares.reduce((a, b) => a + b, 0);
  return storeHours > 0 ? k[band.key][wd] / storeHours : null;
}
function guests(start, end) {
  const all = night.data?.kinds?.[catOf(profile)],
    sub = subOf(profile);
  // 결제와 점포 수는 세부 업종 것을 쓴다. 문을 연 비율은 세부 업종의 카카오맵 영업시간이 충분하면 그것을, 아니면 같은 묶음 것을 쓴다.
  const mine = all?.sub?.[sub?.[0]];
  // 상점과 문화·여가는 세부 업종마다 영업시간대가 크게 달라(갤러리와 노래방), 그 업종의 결제와 영업시간이 모두 있을 때만 계산한다
  if (!all || (STRICT.includes(catOf(profile)) && !mine?.open)) return null;
  const k = mine ? { ...all, ...mine, name: sub[1], noun: sub[2] || sub[1] } : { ...all, name: CATS[catOf(profile)], noun: CATS[catOf(profile)] };
  if (end <= start) return null;
  const wd = weekdayOf(localDay()),
    usual = usualOf();
  let lo = 0,
    hi = 0,
    mid = 0;
  const parts = [];
  for (let h = Math.floor(start / 60); h * 60 < end; h++) {
    const frac = (Math.min(end, h * 60 + 60) - Math.max(start, h * 60)) / 60,
      band = BANDS.find((b) => h >= b.from && h < b.to),
      range = hourRange[h];
    const rate = band && guestRate(k, wd, band);
    if (!rate) return null;
    // 서울시 인구 예보는 12시간 앞까지만 나온다. 밤 시간 예보가 나오기 전(아침)에는 평소 같은 요일 수준으로 본다.
    if (!range) {
      lo += frac * rate;
      hi += frac * rate;
      mid += frac * rate;
      parts.push({ h, frac, rate, ratio: 1, band, byUsual: false, early: true });
      continue;
    }
    // 평소 같은 요일 관측이 있으면 그 시각의 평소 대비 오늘 배율을 곱한다. 없으면 평소 수준으로 본다.
    const byUsual = bandHours(band).every((x) => usual[x]);
    const ref = bandHours(band)
      .map((x) => (byUsual ? usual[x] : hourly[x]))
      .filter(Boolean);
    const now = (range[0] + range[1]) / 2,
      own = byUsual ? usual[h] : now,
      hourRate = (rate * own) / (ref.reduce((a, b) => a + b, 0) / ref.length),
      ratio = byUsual ? now / own : 1;
    // 하한은 평소만큼 오는 경우, 상한은 오늘 예측 인구가 평소보다 는 만큼 손님도 느는 경우다.
    // 상권 안 분기 자료에서 유동인구와 밤 결제의 탄력성은 0.14였다(analysis/foot_to_pay.py). 비례를 가정하지 않는다.
    lo += frac * hourRate * Math.min(1, ratio);
    hi += frac * hourRate * Math.max(1, ratio);
    mid += (frac * hourRate * (Math.min(1, ratio) + Math.max(1, ratio))) / 2;
    parts.push({ h, frac, rate: hourRate, ratio, band, byUsual });
  }
  return { lo, hi, mid, parts, k, wd };
}
// 손님 n팀이 왔을 때 남는 돈
const netAt = (n, c, len) => Math.round((n * c.ticket * marginOf(c)) / 100) - laborOf(c, len);
// 추천과 예상 남는 돈의 기준점: 범위(평소만큼~인구 배율만큼) 안에서, 지금 실제 결제가 최근 4주 중 많은 편일수록 위쪽을 본다.
// 실시간 상권 현황은 같은 시각 평소 대비가 아니라 최근 4주 중 위치라(LEVEL 주석) 새 배율을 만들지 않고, 범위가 있을 때 위치만 고른다.
const LEVEL_POS = { 한산한: 0, 보통: 0, 바쁜: 0.5, 분주한: 1 };
const baseOf = (g) => {
  const l = liveLevel();
  return g.lo + (g.hi - g.lo) * (l ? LEVEL_POS[l.level] : 0);
};
// 기준점이 아래 끝보다 위에 있는지(범위가 한 값이면 아니다)
const aboveLow = (g) => baseOf(g) - g.lo >= 0.05;
// 실시간 업종 이름은 '일식/중식/양식'처럼 오므로 화면에서는 가운뎃점으로 바꾼다
const tradeName = (t) => esc(String(t.name).replaceAll("/", "·"));
// 범위 설명: 인구가 줄어든 날은 아래 끝이 줄어든 쪽이다
function rangeNote(g, one) {
  if (g.hi - g.lo < 0.05) return `평소만큼 오면 ${one(g.lo)}팀이에요.`;
  const up = g.parts.some((x) => x.ratio > 1.005),
    down = g.parts.some((x) => x.ratio < 0.995);
  if (up && !down) return `평소만큼 오면 ${one(g.lo)}팀, 오늘 인구가 늘어난 만큼 더 오면 ${one(g.hi)}팀이에요.`;
  if (down && !up) return `오늘 인구가 줄어든 만큼 덜 오면 ${one(g.lo)}팀, 평소만큼 오면 ${one(g.hi)}팀이에요.`;
  return `시각마다 평소와 오늘 인구 중 적은 쪽이면 ${one(g.lo)}팀, 많은 쪽이면 ${one(g.hi)}팀이에요.`;
}
const netOf = (g, c, len) => netAt(baseOf(g), c, len);
// 홈에 한 값으로 보일 평균 손님: 손님 수 분포(guestDist)와 같은 기준으로, 기준점을 골랐으면 그 값, 아니면 범위 가운데
const meanOf = (g) => ((liveLevel() && g.hi - g.lo >= 0.05) || g.hi - g.lo < 0.05 ? baseOf(g) : (g.lo + g.hi) / 2);
// 손님 수 분포의 10~90% 구간으로 본 남는 돈
const net80 = (g, c, len) => {
  const d = guestDist(g);
  return `보통 ${wonRange(netAt(d.q(0.1), c, len), netAt(d.q(0.9), c, len))}`;
};
// 추정치라 만 원 단위(만 원 아래는 천 원 단위)로 보여 준다
const won = (v) => {
  const a = Math.abs(v);
  if (a < 500) return "0";
  const t = a >= 10000 ? `${Math.round(a / 10000)}만` : `${Math.round(a / 1000)}천`;
  return (v < 0 ? "−" : "+") + t;
};
// 두 금액을 '약 +2만 원', '−4천~+26만 원', '+2만~5만 원', '본전 수준'처럼 적는다(손실에서 이익으로 걸치면 뒤에도 +를 남긴다)
const wonRange = (lo, hi) => {
  const a = won(lo),
    b = won(hi);
  return a === b ? (a === "0" ? "본전 수준" : `약 ${a} 원`) : `${a}~${a.startsWith("−") || a === "0" ? b : b.replace("+", "")} 원`;
};
const teams = (g) => {
  const a = Math.max(0, Math.round(g.lo)),
    b = Math.max(0, Math.round(g.hi));
  if (b === 0) return "1팀 미만";
  return a === b ? `약 ${a}팀` : `${a}–${b}팀`;
};
// 범위 막대: 평소만큼~인구만큼 범위, 본전 눈금, 지금 카드 결제로 고른 기준점
function gbar(g, beTeams) {
  const top = Math.max(g.hi, beTeams, 1) * 1.25,
    at = (v) => Math.round(Math.min(100, Math.max(0, (v / top) * 100)) * 10) / 10,
    live = liveLevel() && g.hi - g.lo >= 0.05;
  return `<span class="gbar" aria-hidden="true"><i class="seg" style="left:${at(g.lo)}%;width:${Math.round((at(g.hi) - at(g.lo)) * 10) / 10}%"></i><i class="be" style="left:${at(beTeams)}%"></i>${
    live ? `<i class="dot" style="left:${at(baseOf(g))}%"></i>` : ""
  }</span>`;
}
const cwRow = (k, v, s = "") => `<div class="cw-row"><span>${k}${s ? `<small>${s}</small>` : ""}</span><b>${v}</b></div>`;
// 숫자 표: 첫 칸은 이름, 나머지는 오른쪽 정렬 숫자
const cwTable = (head, rows, foot = null) =>
  `<table class="cw-table">${head ? `<thead><tr>${head.map((x) => `<th>${x}</th>`).join("")}</tr></thead>` : ""}<tbody>${rows
    .map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join("")}</tr>`)
    .join("")}</tbody>${foot ? `<tfoot><tr>${foot.map((x) => `<td>${x}</td>`).join("")}</tr></tfoot>` : ""}</table>`;
// 평소 결제 추정 오차: 세부 업종을 서울 상권에서 한 분기씩 나머지 세 분기로 맞혀 본 21~24시 상대 오차 중앙값(analysis/baseline_by_trade.py).
// 세부 업종 자료가 없으면 업종 전체 중앙값을 쓴다.
const ERR_ALL = 17.3;
function errOf(g) {
  const sub = subOf(profile),
    c = g.k.name === sub?.[1] && tradeCheck?.[sub[0]];
  return c ? { pct: c.week[g.wd], trdar: c.trdar, name: sub[2] || sub[1] } : { pct: ERR_ALL, trdar: 0, name: "" };
}
// 손님 수 분포: 평소 결제 수준이 업종 추정 오차만큼 흔들리고(로그정규, 오차 중앙값 = 0.6745σ), 그 수준에서 손님이 무작위로 온다(포아송)고 본다.
// 지금 카드 결제로 범위 안 위치를 골랐으면 그 기준점에서, 아니면 범위(평소만큼~인구 배율만큼) 안을 고르게 섞는다.
function guestDist(g) {
  const sigma = Math.log1p(errOf(g).pct / 100) / 0.6745,
    pick = (liveLevel() && g.hi - g.lo >= 0.05) || g.hi - g.lo < 0.05,
    lams = pick ? [baseOf(g)] : [0, 0.25, 0.5, 0.75, 1].map((t) => g.lo + (g.hi - g.lo) * t),
    zs = Array.from({ length: 13 }, (_, i) => -3 + i * 0.5),
    zw = zs.map((z) => Math.exp((-z * z) / 2)),
    zsum = zw.reduce((a, b) => a + b, 0);
  const top = Math.ceil(Math.max(...lams) * Math.exp(3 * sigma) * 1.5 + 12);
  const pmf = new Float64Array(top + 1);
  for (const lam of lams)
    zs.forEach((z, i) => {
      const mu = Math.max(1e-9, lam * Math.exp(sigma * z)),
        w = zw[i] / zsum / lams.length;
      let lp = -mu;
      for (let n = 0; n <= top; n++) {
        if (n) lp += Math.log(mu / n);
        pmf[n] += w * Math.exp(lp);
      }
    });
  const cdf = [];
  pmf.reduce((a, v, n) => (cdf[n] = a + v), 0);
  const q = (x) => Math.max(0, cdf.findIndex((v) => v >= x));
  return { pmf, q, over: (n) => 1 - (n > 0 ? cdf[Math.min(n, top) - 1] : 0), sigma, mixed: lams.length > 1 };
}
const chance = (p) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
// 손님 수별 가능성 막대: 본전 이상은 노란색. 막대가 많으면 본전 팀 수가 칸 경계에 오도록 묶는다.
function histBars(d, beTeams) {
  const end = Math.max(beTeams + 1, d.q(0.995)),
    w = Math.max(1, Math.ceil((end + 1) / 18)),
    starts = [];
  if (beTeams % w) starts.push(0);
  for (let x = beTeams % w; x <= end; x += w) starts.push(x);
  const bins = starts.map((s, i) => {
    const e = Math.min(end, (starts[i + 1] ?? end + 1) - 1);
    let p = 0;
    for (let n = s; n <= e; n++) p += d.pmf[n] || 0;
    return { s, e, p };
  });
  const max = Math.max(...bins.map((b) => b.p)),
    step = Math.ceil(bins.length / 7);
  return `<div class="cw-hist" style="--n:${bins.length}" role="img" aria-label="손님 수별 가능성, 본전 ${beTeams}팀 이상 올 확률 ${chance(d.over(beTeams))}">${bins
    .map((b) => `<i class="${b.s >= beTeams ? "on" : ""}" style="height:${Math.max(2, Math.round((b.p / max) * 100))}%"></i>`)
    .join("")}${bins
    .map((b, i) => `<span>${i % step === 0 || b.s === beTeams ? b.s : ""}</span>`)
    .join("")}</div>`;
}
function guestWhy() {
  const p = plan(),
    g = guests(p.start, p.end);
  if (!g) return;
  const c = tonight(),
    be = breakEven(c, p.len),
    beTeams = Math.ceil(be / c.ticket),
    day = WEEK[(g.wd + 1) % 7] + "요일",
    d = night.data,
    pct = (x) => Math.round(x * 100) + "%",
    one = (x) => Math.round(x * 10) / 10,
    noun = esc(g.k.noun),
    dist = guestDist(g),
    err = errOf(g),
    q10 = dist.q(0.1),
    q90 = dist.q(0.9);
  // 세부 업종의 카카오맵 영업시간이 충분하면 그 업종 것을, 아니면 같은 묶음 것을 쓴다(guests()와 같은 기준)
  const openName = esc(night.data.kinds[catOf(profile)].sub?.[subOf(profile)?.[0]]?.open ? g.k.noun : CATS[catOf(profile)]);
  const bands = [...new Set(g.parts.map((x) => x.band))];
  const known = g.k.kakao.known[g.wd];
  const live = liveLevel(),
    mid = live && g.hi - g.lo >= 0.05,
    byUsual = g.parts.every((x) => x.byUsual);
  const range = (a, b) => (a.toFixed(1) === b.toFixed(1) ? a.toFixed(1) : `${a.toFixed(1)}–${b.toFixed(1)}`);
  const hourName = (x) => `${hhmm(Math.max(p.start, x.h * 60))}–${hhmm(Math.min(p.end, x.h * 60 + 60))}`;
  const hourRows = g.parts.map((x) => [
    hourName(x),
    `${x.rate.toFixed(1)}팀`,
    x.early ? "예보 전" : `${(byUsual ? x.ratio : 1).toFixed(2)}배`,
    `${range(x.frac * x.rate * Math.min(1, x.ratio), x.frac * x.rate * Math.max(1, x.ratio))}팀`,
  ]);
  const openRows = bands.flatMap((b) => bandHours(b).map((h) => [`${h % 24}시`, pct(g.k.open[g.wd][h]), `${money(Math.round(g.k.stores * g.k.open[g.wd][h]))}곳`]));
  const why = mid
    ? `지금 이 상권 ${live.trade ? tradeName(live.trade) : ""} 카드 결제가 최근 4주 중 ${LEVEL[live.level]} 수준이라 평균 ${one(baseOf(g))}팀으로 잡았어요.`.replace("상권  ", "상권 ")
    : rangeNote(g, one);
  const lo80 = netAt(q10, c, p.len),
    hi80 = netAt(q90, c, p.len);
  sheet(
    "예상 손님 계산",
    `<div class="calc">
    <p class="cw-when">${clock(p.start)}–${clock(p.end)} · ${span(p.len)} 연장</p>
    <p class="cw-big"><b>${teams(g)}</b><span><i class="be-mark"></i>본전 ${beTeams}팀</span></p>
    <div class="cw-odds"><span>본전(${beTeams}팀) 이상 올 확률</span><b>${chance(dist.over(beTeams))}</b></div>
    ${histBars(dist, beTeams)}
    <p class="cw-cap"><span><i class="on"></i>본전 이상</span><span><i></i>본전 미만</span><span>가로: 손님 팀 수</span></p>
    <p class="cw-note">${why} 밤마다 손님 수가 달라 10번 중 8번은 ${q10 === q90 ? `${q10}팀` : `${q10}~${q90}팀`}이 오고, 남는 돈은 ${wonRange(lo80, hi80)}이에요.</p>
    <h4 class="calc-sub">시각별 예상 손님<small>평소 ${day} 기준</small></h4>
    ${cwTable(["시각", "1곳 평소 손님", "오늘 인구", "예상 손님"], hourRows, g.parts.length > 1 ? ["합계", "", "", `${range(g.lo, g.hi)}팀`] : null)}
    <p class="cw-foot">1곳 평소 손님은 상권 결제 건수를 영업 중인 ${noun} 수로 나눈 값이에요. 결제 1건을 손님 1팀으로 봤어요.${
      byUsual
        ? ` 오늘 인구는 ${globalThis.HOUR_TRY ? "연등회 날" : "오늘"} 예측 인구가 평소 ${day} 같은 시각의 몇 배인지 나타내요.`
        : ` 평소 ${day} 인구 자료가 4주 치 쌓이기 전이라 오늘 인구는 평소와 같다고 봤어요.`
    }${earlyNote(g) ? " " + earlyNote(g) : ""}</p>
    ${
      globalThis.HOUR_TRY
        ? // 체험판의 인구 배율은 자체 예측 모델 값이라, 그 모델을 과거 1년 종로 자료로 되짚어 본 결과를 함께 보인다(review/forecast-recheck-2026-12-16.md)
          cwRow("밤 10시 인구 예측 오차", "5.4%", "저녁 7시 반 예보의 오차 중앙값") +
          cwRow("붐빈 밤 미리 알림", "61번 중 56번", "인구가 평소보다 20% 넘게 많았던 밤 61번 중 56번을 저녁 7시 반 예보로 미리 알렸어요. 알림 77번 중 56번이 맞았어요. 둘 다 2025년 11월~2026년 10월 종로 자료로 되짚어 봤어요.")
        : ""
    }
    <h4 class="calc-sub">상권 자료<small>${esc(d.trdar.map((t) => t.name).join("·"))}, ${d.year}년</small></h4>
    ${cwRow(noun, `${money(Math.round(g.k.stores))}곳`)}
    ${bands.map((b) => cwRow(`평소 ${day} ${b.label} 결제`, `${money(Math.round(g.k[b.key][g.wd]))}건`, `상권 전체 ${b.to - b.from}시간 합계`)).join("")}
    ${cwTable(["시각", `${openName} 영업 비율`, `영업 중인 ${noun}`], openRows)}
    <p class="cw-foot">${
      d.pooled
        ? `이 동네 영업시간 정보가 아직 없어, 서울 ${g.k.kakao.areas}개 동네 ${openName} ${money(known)}곳의 카카오맵 영업시간으로 영업 비율을 계산했어요.`
        : `영업 비율은 카카오맵 영업시간을 확인한 ${openName} ${money(known)}곳${g.k.kakao.areas ? `(서울 ${g.k.kakao.areas}개 동네)` : ""} 기준이에요.`
    }</p>
    <h4 class="calc-sub">본전 계산</h4>
    ${cwTable(
      null,
      [
        ["1팀 객단가", `${money(c.ticket)}원`],
        ["재료비", `${c.food}%`],
        ...(c.off ? [["오늘 밤 할인", `${c.off}%`]] : []),
        [`인건비 ${c.staff}명 × ${span(p.len)}`, `${money(laborOf(c, p.len))}원`],
        ["본전 매출", `${money(be)}원`],
      ],
      ["본전 손님", `${beTeams}팀`],
    )}
    <p class="cw-foot">본전 매출은 인건비를 ${c.off ? "정가 매출 중 재료비와 할인을 빼고 남는" : "매출에서 재료비를 뺀"} 비율(${marginOf(c)}%)로 나눈 값이고, 본전 손님은 그 매출을 1팀 객단가로 나눠 올림했어요.${c.off ? " 할인은 연장 시간 손님 모두가 받는다고 보고, 할인으로 늘어날 손님 수는 계산에 넣지 않았어요." : ""} ${btn("budget", "비용 고치기", "link cw-link")}</p>
    <h4 class="calc-sub">확률에 넣은 오차</h4>
    ${cwRow("평소 밤 결제 추정 오차", `${err.pct}%`, err.trdar ? `서울 ${money(err.trdar)}개 상권 ${esc(err.name)} 기준, 2025년 한 분기를 나머지 세 분기로 맞혀 본 오차 중앙값` : "서울 상권 업종 전체 기준, 2025년 한 분기를 나머지 세 분기로 맞혀 본 오차 중앙값")}
    <p class="cw-foot">같은 조건이어도 손님 수는 밤마다 달라요. ${
      dist.mixed ? "평소만큼 오는 경우부터 늘어난 인구만큼 오는 경우까지 고르게 두고, " : `평균 ${one(baseOf(g))}팀을 기준으로 `
    }평소 결제 추정 오차와 밤마다 손님이 몰리거나 뜸한 정도를 함께 넣어 확률을 냈어요. 이 상권 같은 업종 가게의 평균 기준이에요.</p>
    ${signalRows(g, p)}
    ${btn("sources", `데이터 출처${icon("next", 14)}`, "link cw-src")}
    </div>`,
  );
}
// 서울시 실시간 상권 현황: 그 장소(업종)의 최근 4주 결제 금액 평균값을 최저 0%~최고 100%로 줄 세워, 지금 결제가 30% 이하면 한산,
// 60% 이하 보통, 90% 이하 바쁨, 그 위는 분주로 매긴다(실시간 도시데이터 매뉴얼 38~39쪽). 같은 시각 평소와 견준 값이 아니라
// 저녁처럼 원래 붐비는 시각은 바쁨·분주로 나오기 쉽다. 그래서 화면에는 최근 4주 중 위치로 적는다.
const LEVEL = { 한산한: "하위 30%", 보통: "중간", 바쁜: "상위 10~40%", 분주한: "상위 10%" };
// 상권분석서비스 세부 업종 → 실시간 상권 현황 업종(RSB_MID_CTGR)
const LIVE_TRADE = {
  한식음식점: "한식",
  중식음식점: "일식/중식/양식",
  일식음식점: "일식/중식/양식",
  양식음식점: "일식/중식/양식",
  "커피-음료": "제과/커피/패스트푸드",
  제과점: "제과/커피/패스트푸드",
  패스트푸드점: "제과/커피/패스트푸드",
};
function liveLevel() {
  const it = lastItem;
  if (globalThis.HOUR_TRY || !it?.commercial_level || !LEVEL[it.commercial_level] || (it.code && it.code !== night.area)) return null;
  const name = LIVE_TRADE[subOf(profile)?.[0]],
    trade = name && (it.food || []).find((x) => x.name === name && LEVEL[x.level]);
  return { area: it.commercial_level, trade: trade || null, level: trade ? trade.level : it.commercial_level };
}
const AGE_NAMES = { 10: "10대", 20: "20대", 30: "30대", 40: "40대", 50: "50대", 60: "60대 이상" };
const topAges = (a) =>
  Object.entries(AGE_NAMES)
    .map(([k, name]) => [name, +a[k] || 0])
    .sort((x, y) => y[1] - x[1])
    .slice(0, 2)
    .map(([name, v]) => `${name} ${Math.round(v)}%`)
    .join(" · ");
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
// 오늘 밤 참고할 동네 상황: 지금 카드 결제, 손님 연령대, 방문객, 외국인, 근처 공연·행사, 날씨. 자료가 있는 줄만 보여 준다.
// 출처는 '데이터 출처' 시트 한곳에 모은다.
function signalRows(g, p) {
  const it = lastItem || {},
    area = night.area,
    rows = [];
  const live = liveLevel();
  if (live) {
    if (live.trade) rows.push(cwRow(`지금 ${tradeName(live.trade)} 카드 결제`, LEVEL[live.trade.level], "최근 4주 이 동네 같은 업종 결제 금액 중 위치"));
    rows.push(cwRow("지금 동네 카드 결제", LEVEL[it.commercial_level], "최근 4주 이 동네 결제 금액 중 위치"));
  }
  const spend = it.demographics?.spending?.ages,
    who = g.k.who;
  if (spend && Object.values(spend).some((v) => +v > 0)) rows.push(cwRow("지금 결제하는 연령대", topAges(spend), "이 동네 카드 결제 금액 기준"));
  if (who) rows.push(cwRow(`평소 ${esc(g.k.noun)} 손님`, topAges(who.ages), `남성 ${Math.round(who.male)}% · 여성 ${Math.round(who.female)}%, 하루 전체 결제 건수 기준`));
  if (it.non_resident_rate != null) rows.push(cwRow("외부 방문객", `지금 인구의 ${Math.round(it.non_resident_rate)}%`, "거주·근무 인구를 뺀 비율"));
  const f = extra.foreign,
    fd = f && (globalThis.HOUR_TRY && f.demo?.area === area ? f.demo : null),
    fa = f?.areas?.[area];
  if (fd || fa) {
    const n = fd ? fd.n : fa.fri_sat_22,
      share = (fd ? fd.share : fa.share) * 100,
      top = (fd ? fd.top : fa.top) || [],
      m = f.meta.months,
      dong = (fd || fa).dong,
      when = fd ? `${+fd.date.slice(5, 7)}월 ${+fd.date.slice(8, 10)}일 밤 10시` : `금·토 밤 10시 평균(${m[0].slice(0, 4)}년 ${+m[0].slice(5)}~${+m.at(-1).slice(5)}월)`;
    rows.push(
      cwRow("단기 체류 외국인", `${money(Math.round(n))}명`, `${dong ? esc(dong) + " " : ""}${when}${Number.isFinite(share) ? `, 동 전체 인구의 ${Math.round(share)}%` : ""}${top.length ? ` · ${top.slice(0, 3).map((x) => esc(x[0])).join("·")} 순` : ""}`),
    );
  }
  // 근처 공연(KOPIS)과 행사: 동네 중심 1km 안 공연장에서, 연장 시작 2시간 전부터 연장 끝 사이에 끝나는 회차를 늦게 끝나는 순으로
  const c0 = extra.centers?.[area],
    km = (x) => (c0 ? Math.hypot((x.lat - c0[0]) * 111.32, (x.lon - c0[1]) * 111.32 * Math.cos((c0[0] * Math.PI) / 180)) : 9);
  const shows = (extra.kopis?.shows || [])
    .filter((x) => x.date === localDay() && x.end && km(x) <= 1)
    .map((x) => ({ ...x, endMin: +x.end.slice(0, 2) * 60 + +x.end.slice(3, 5) + (x.end.includes("+1") ? 1440 : 0) }))
    .filter((x) => x.endMin >= p.start - 120 && x.endMin <= p.end)
    .sort((a, b) => b.endMin - a.endMin)
    .slice(0, 3);
  const items = [...(it.events || []).filter((e) => e.end).slice(0, 2).map((e) => [e.name, `${esc(e.end)} 끝`]), ...shows.map((x) => [x.name, `${hhmm(x.endMin)} 끝`])];
  if (items.length) rows.push(`<div class="cw-list"><span>근처 공연·행사</span>${items.map(([n, t]) => `<div class="cw-ev"><span>${esc(n)}</span><b>${t}</b></div>`).join("")}</div>`);
  if (it.temp != null) rows.push(cwRow("날씨", `${it.temp}℃`, it.pcp_msg ? esc(it.pcp_msg) : ""));
  const t = (it.cmrcl_time || it.observed || "").slice(11, 16);
  return rows.length ? `<h4 class="calc-sub">오늘 밤 동네 상황${t ? `<small>${t} 기준</small>` : ""}</h4>${rows.join("")}` : "";
}
// 화면에는 시각만 두고, 출처는 이곳 한 곳에 모은다.
// 지금 화면 위쪽에 보이는 동네 사진의 출처(위키미디어 공용 작가·이용 조건)
function photoCredit(item) {
  const file = ($("hero")?.querySelector("img")?.dataset.src || "").match(/\/place\/([\w-]+)\.webp$/)?.[1];
  const c = file && placeCredits[file];
  if (!c) return "";
  const lic = c.license === "KOGL Type 1" ? "공공누리 제1유형" : c.license;
  return item("동네 배경 사진", `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.author)} · 위키미디어 공용</a>`, esc(lic));
}
function sources() {
  const d = night.data;
  const item = (what, who, note = "") => `<li><b>${what}</b><span>${who}</span>${note ? `<small>${note}</small>` : ""}</li>`;
  sheet(
    "데이터 출처",
    `<ul class="src-list">
    ${item("실시간·예측 인구, 카드 결제, 날씨", "서울시 실시간 도시데이터", "카드 결제는 신한카드 내국인 기준")}
    ${item("시간대별 결제·점포 수", "서울시 상권분석서비스", d ? `추정매출·점포, ${d.year}년` : "추정매출·점포")}
    ${item("업종별 손님 연령·성별", "서울시 상권분석서비스", d ? `하루 전체 추정매출, ${d.year}년` : "하루 전체 추정매출")}
    ${item("가게별 영업시간", "카카오맵 장소 정보", d?.collected ? `${d.collected.slice(0, 4)}년 ${+d.collected.slice(5, 7)}월 ${+d.collected.slice(8, 10)}일 기준` : "")}
    ${item("단기체류 외국인", "서울시 생활인구", "출처: 서울특별시·KT, 서울시 통신데이터")}
    ${item("주변 행사", "서울시 문화행사 정보")}
    ${item("주변 공연", "KOPIS 공연예술통합전산망", "출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)")}
    ${item("가게 건물 위치", "서울시 일반음식점 인허가 정보")}
    ${photoCredit(item)}
    </ul>`,
  );
}
function notify(text, warn = false) {
  const n = $("notice");
  n.textContent = text;
  n.classList.toggle("warn", warn);
  n.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => n.classList.remove("show"), 3200);
}
let closing = 0;
function sheet(title, html, { sub = "", day = false, step = 0 } = {}) {
  const d = $("sheet");
  clearTimeout(closing);
  forecastBack();
  d.className = day ? "day" : "";
  d.innerHTML = `<div class="sheet-grab"></div>
  ${step ? `<div class="steps-label">${step} / 3</div><div class="steps">${[1, 2, 3].map((i) => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div>` : ""}
  <div class="sheet-head"><div><h2 id="sheet-title">${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div>${btn("close", icon("close", 18), "btn-icon", 'aria-label="닫기"')}</div>
  ${html}<div role="alert" class="sheet-error" id="sheet-error"></div>`;
  d.setAttribute("aria-labelledby", "sheet-title");
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
function closeSheet() {
  const d = $("sheet");
  if (!d.open) return;
  d.classList.add("closing");
  closing = setTimeout(() => {
    d.close();
    d.classList.remove("closing");
  }, 200);
}
$("sheet").addEventListener("click", (e) => {
  const d = $("sheet");
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeSheet();
});
$("sheet").addEventListener("close", () => {
  fromHub = false;
  forecastBack();
  if (onboarding && !$("root").querySelector(".page")) location.reload();
});
function fail(msg) {
  haptic(30);
  if ($("sheet").open && $("sheet-error")) $("sheet-error").textContent = msg;
  else notify(msg, true);
}
async function api(path, body, auth = false) {
  const headers = auth && identity ? { "X-Store-Key": identity } : {};
  if (body) headers["Content-Type"] = "application/json";
  const r = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) {
    const e = new Error("Request failed");
    e.status = r.status;
    throw e;
  }
  return r.json();
}

/* ---------- 화면 뼈대 ---------- */
function meButton() {
  return profile
    ? btn("myshop", `<img class="av" src="${esc(shopPhoto({ ...profile, photo: ownPhoto(profile) }))}" alt=""><span>${esc(profile.name)}</span>`, "me", 'aria-label="내 가게"')
    : btn("profile", "가게 등록", "me empty");
}
function shell() {
  $("root").innerHTML = `
  <header class="top" id="top">${wordmark("/merchant", 'aria-label="한 시간 더 홈"')}<span class="sp"></span>
    <nav aria-label="주요 메뉴"><a href="/merchant" aria-current="page">오늘 밤</a><a href="${mapHref(area)}" id="nav-map">손님 지도</a>${btn("settle-tab", "매출 기록")}</nav>
    <span id="me">${meButton()}</span></header>
  <main class="page">
    <div class="col-main">
      <section class="hero" id="hero"></section>
      <section class="sec" id="forecast" aria-label="동네 예보"></section>
      <section class="sec" id="events" hidden></section>
    </div>
    <div class="col-side"><section class="panel" id="shop" aria-label="내 가게"></section></div>
  </main>
  <div class="dock" id="dock"></div>
  <nav class="tabs" aria-label="하단 메뉴">
    <a href="/merchant" aria-current="page">${icon("moon", 22, 1.8)}오늘 밤</a>
    <a href="${mapHref(area)}" id="tab-map">${icon("pin", 22, 1.8)}손님 지도</a>
    ${btn("settle-tab", `${icon("receipt", 22, 1.8)}매출 기록`)}
    ${btn("myshop", `${icon("store", 22, 1.8)}내 가게`)}
  </nav>`;
  const top = $("top");
  addEventListener("scroll", () => top?.classList.toggle("scrolled", scrollY > 8), { passive: true });
  renderHero();
}
const nowMinute = () => {
  const d = new Date(Date.now() + 32400000),
    m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m < DAY_SHIFT ? m + 1440 : m;
};
const ownShop = () => club?.shops?.find((s) => s.mine) || null;
// 아침에 어젯밤 매출 기록이 첫 할 일인지(shopPanel이 정한다)
let morningFirst = false;
function heroTitle() {
  const c = club,
    own = ownShop(),
    p = plan();
  if (!profile) return "오늘 밤,<br><em>한 시간 더</em> 열까요?";
  if (morningFirst) return "어젯밤 연장 영업,<br><em>얼마나 팔았나요?</em>";
  const mine = c?.mine || "none",
    now = c?.minute ?? nowMinute();
  if (mine === "closed") return "오늘 밤 영업을<br>마쳤어요";
  if (mine === "regular" && own) return now >= own.last ? "오늘 영업이<br>끝났어요" : `오늘은 평소대로<br><em>${clock(own.end)}까지</em> 열어요`;
  if (mine === "confirmed" && own)
    return now >= own.end ? "오늘 연장 영업이<br>끝났어요" : `오늘은 <em>${clock(own.end)}까지</em><br>${own.mode !== "solo" && c.confirmed ? "이웃과 같이 열어요" : "열어요"}`;
  if (mine === "waiting") return `이웃 <em>${Math.max(1, 3 - extended(c.shops).length)}곳</em>만 더<br>모이면 열어요`;
  if (p.none) return now >= p.start ? "오늘 영업이<br>끝났어요" : `오늘 영업시간을<br><em>손님 지도</em>에 올릴까요?`;
  if (now >= p.last) return "오늘 연장 신청이<br>마감됐어요";
  if (mine === "expired") return `세 곳이 안 모였어요.<br><em>혼자라도</em> 열까요?`;
  return `오늘 밤,<br><em>${clock(p.end)}까지</em> 열까요?`;
}
// 동네 배경 사진: 그 동네 사진(위키미디어 공용·공공누리, 출처는 credits.json)이 있으면 그것을, 없으면 장소 종류별 사진을 쓴다.
// 서울시 주요 장소 번호는 종류별로 이어져 있다(001~007 관광특구, 008~012 고궁·문화유산, 013~056 인구밀집지역, 058~082 발달상권, 그 뒤는 공원·광장 등이고 예외는 EXTRA_KIND).
let placePhotos = null,
  placeCredits = {};
fetch("/static/art/place/credits.json")
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    placePhotos = {};
    placeCredits = d || {};
    for (const [file, v] of Object.entries(d || {})) for (const code of v.codes || []) if (code) placePhotos[code] = file;
    renderHero();
  })
  .catch(() => {});
const EXTRA_KIND = {
  POI064: "heritage", POI088: "heritage", POI130: "heritage", POI131: "heritage",
  POI084: "station", POI086: "station", POI109: "station", POI117: "station", POI118: "station", POI119: "station",
  POI083: "tour", POI114: "street", POI115: "street", POI116: "street", POI121: "street", POI122: "street",
};
function placeKind(code) {
  const n = +String(code).slice(3);
  if (EXTRA_KIND[code]) return EXTRA_KIND[code];
  return n <= 7 ? "tour" : n <= 12 ? "heritage" : n <= 56 ? "station" : n <= 82 ? "street" : "park";
}
function heroPhoto(events) {
  if (globalThis.HOUR_TRY && events.length) return "/static/art/photo/event-lantern.webp";
  const own = placePhotos?.[area];
  if (own) return `/static/art/place/${own}.webp`;
  const kind = placeKind(area);
  return kind && placePhotos ? `/static/art/place/cat-${kind}.webp` : "/static/art/evening-photo.webp";
}
function renderHero() {
  const host = $("hero");
  if (!host) return;
  const events = (lastItem?.events || []).filter((e) => e.name);
  const pic = heroPhoto(events);
  const weather =
    lastItem && Number.isFinite(lastItem.temp)
      ? `<span>${Math.round(lastItem.temp)}°${lastItem.precpt_type && lastItem.precpt_type !== "없음" ? " · " + esc(lastItem.precpt_type) : ""}</span>`
      : "";
  const img = host.querySelector("img");
  if (!img || img.dataset.src !== pic) {
    host.innerHTML = `<img alt="" data-src="${pic}" src="${pic}">`;
    const im = host.querySelector("img");
    const ok = () => im.classList.add("ready");
    im.addEventListener("load", ok, { once: true });
    im.addEventListener("error", () => {
      if (!im.src.endsWith("evening-photo.webp")) im.src = "/static/art/evening-photo.webp";
    });
    if (im.complete && im.naturalWidth) ok();
  }
  host.querySelectorAll(":scope > :not(img)").forEach((n) => n.remove());
  host.insertAdjacentHTML(
    "beforeend",
    // 가게를 등록한 뒤에는 동네를 보여 주기만 한다. 바꾸는 일은 '내 가게'에서 한다.
    `${profile ? `<span class="place">${icon("pin", 16)}${esc(places[area] || "")}</span>` : btn("choose", `${icon("pin", 16)}${esc(places[area] || "동네 선택")}${icon("down", 16)}`, "place", 'aria-label="동네 바꾸기"')}
    <h1 id="hero-title">${heroTitle()}</h1>
    <div class="meta"><span>${dayLabel(localDay())}</span>${weather}${events.length ? `<span>주변 행사 ${events.length}개</span>` : ""}</div>`,
  );
}

/* ---------- 동네 예보 ---------- */
const manRange = (low, high) =>
  high >= 10000
    ? { n: `${(low / 10000).toFixed(1)}–${(high / 10000).toFixed(1)}`, u: "만 명" }
    : { n: `${money(low)}–${money(high)}`, u: "명" };
const lvClass = (lv) => "lv-" + String(lv || "").replaceAll(" ", "");
function chart(points, sel) {
  const W = 320,
    H = 92,
    px = 14;
  const peak = Math.max(1, ...points.map((p) => p.high));
  const xs = points.map((_, i) => px + (i * (W - px * 2)) / Math.max(1, points.length - 1));
  const ys = points.map((p) => H - 6 - (((p.low + p.high) / 2) / peak) * (H - 22));
  let d = `M${xs[0]},${ys[0]}`;
  for (let i = 1; i < xs.length; i++) {
    const cx = (xs[i - 1] + xs[i]) / 2;
    d += ` C${cx},${ys[i - 1]} ${cx},${ys[i]} ${xs[i]},${ys[i]}`;
  }
  const t22 = points.findIndex((p) => p.t22);
  return `<div class="chart">
  <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="시간별 예상 인구 곡선">
    <defs>
      <linearGradient id="fc-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FE9C00" stop-opacity=".32"/><stop offset="1" stop-color="#FE9C00" stop-opacity="0"/></linearGradient>
      <linearGradient id="fc-stroke" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6F7A93"/><stop offset=".6" stop-color="#FE9C00"/><stop offset="1" stop-color="#FF4800"/></linearGradient>
    </defs>
    <path class="area" d="${d} L${xs.at(-1)},${H} L${xs[0]},${H} Z"/>
    ${t22 >= 0 ? `<line class="guide" x1="${xs[t22]}" x2="${xs[t22]}" y1="4" y2="${H}"/>` : ""}
    <path class="line draw" d="${d}"/>
    ${points.map((p, i) => `<circle class="pt${p.t22 ? " t22" : ""}${i === sel ? " on" : ""}" data-i="${i}" cx="${xs[i]}" cy="${ys[i]}" r="${p.t22 ? 5.5 : 4}"/>`).join("")}
  </svg>
  <div class="hours">${points
    .map((p, i) => btn("hour", p.label, p.t22 ? "tonight" : "", `data-i="${i}" aria-pressed="${i === sel}"`))
    .join("")}</div>
  <div class="readout" aria-live="polite"><span id="ro-l"></span><b id="ro-v"></b></div>
  <p class="ro-shops" id="ro-shops" aria-live="polite"></p>
  </div>`;
}
let points = [];
// 이 동네에서 고른 시각에 손님이 이용할 수 있는 가게 수. 손님 지도와 같은 /api/streets를 같은 규칙으로 센다.
let areaStreets = { state: "loading", area: "", shops: [] },
  pickedHour = -1;
const isExtShop = (p) => p.mode === "solo" || p.mode === "group";
const usableAt = (p, at) => (isExtShop(p) || !Number.isInteger(p.start) ? at < p.last : p.start <= at && at < p.last);
async function loadAreaShops(selected) {
  try {
    const s = await api("streets");
    areaStreets = {
      state: "ok",
      area: selected,
      shops: (s.streets || []).filter((x) => x.area === selected).flatMap((x) => x.shops || []),
    };
  } catch {
    areaStreets = { state: "fail", area: selected, shops: [] };
  }
  drawShopsLine();
  shopPanel();
}
function shopsAt(at, label) {
  if (areaStreets.area !== area || areaStreets.state === "loading") return "가게 수 확인 중";
  if (areaStreets.state === "fail") return "이 동네 가게 수를 불러오지 못했어요";
  const open = areaStreets.shops.filter((p) => usableAt(p, at));
  const at_ = /(\d|시)$/.test(label) ? label + "에" : label;
  return open.length ? `${at_} 이용 가능 <b>${open.length}곳</b> · 그중 연장 <b>${open.filter(isExtShop).length}곳</b>` : `${at_} 이용 가능한 가게 없음`;
}
function drawShopsLine() {
  const el = $("ro-shops"),
    p = points[pickedHour];
  if (!el || !p) return;
  el.innerHTML = shopsAt(p.at ?? club?.minute ?? nowMinute(), p.label === "지금" ? "지금" : p.label);
}
function pickHour(i) {
  const p = points[i];
  if (!p) return;
  pickedHour = i;
  document.querySelectorAll(".chart .hours button").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.i === i)));
  document.querySelectorAll(".chart .pt").forEach((c) => c.classList.toggle("on", +c.dataset.i === i));
  $("ro-l").innerHTML = `${p.label === "지금" ? "지금" : p.label} · <span class="level ${lvClass(p.level)}">${esc(p.level)}</span>`;
  $("ro-v").textContent = `${money(p.low)}~${money(p.high)}명`;
  drawShopsLine();
}
// 성별·연령 비율(%)을 막대로 보여 준다. 값이 없는 항목은 그리지 않는다.
function mixView(d, title, source) {
  const pct = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
  const m = pct(d.male),
    f = pct(d.female);
  const ages = Object.entries(d.ages || {})
    .filter(([, v]) => Number.isFinite(v))
    .sort(([a], [b]) => a - b);
  const top = Math.max(1, ...ages.map(([, v]) => v));
  const lastAge = ages.at(-1)?.[0];
  const ageName = (k) => (+k === 0 ? "10세 미만" : k === lastAge && +k >= 60 ? `${k}대 이상` : `${k}대`);
  return `<div class="fc-label">${title}</div>
  ${m != null && f != null ? `<div class="mix-sex"><div class="bar"><i style="width:${m}%"></i></div><div class="lg"><span>남성 <b>${m}%</b></span><span>여성 <b>${f}%</b></span></div></div>` : ""}
  ${ages.length ? `<div class="mix-ages">${ages.map(([k, v]) => `<div class="r"><span>${ageName(k)}</span><span class="b"><i style="width:${(v / top) * 100}%"></i></span><b>${pct(v)}%</b></div>`).join("")}</div>` : ""}
  <div class="src"><span>${source}</span></div>`;
}
let requestNumber = 0;
async function readPlace() {
  const rid = ++requestNumber,
    selected = area;
  let host = $("forecast");
  if (!host) return;
  if (!host.querySelector(".fc-label") || host.dataset.area !== selected)
    host.innerHTML = `<span class="skel" style="width:46%;height:18px"></span><span class="skel" style="width:70%;height:52px;margin-top:12px"></span><span class="skel" style="width:58%;height:14px;margin-top:12px"></span><span class="skel" style="width:100%;height:120px;margin-top:20px;border-radius:14px"></span>`;
  host.dataset.area = selected;
  let item;
  if (areaStreets.area !== selected) areaStreets = { state: "loading", area: selected, shops: [] };
  loadAreaShops(selected);
  loadNight(selected);
  try {
    item = await api("city/" + selected);
  } catch {}
  if (rid !== requestNumber) return;
  // 응답을 기다리는 동안 화면이 다시 그려졌으면 새로 생긴 영역에 그린다
  host = $("forecast");
  if (!host) return;
  host.dataset.area = selected;
  if (!item?.observed || item.status === "unavailable") {
    crowdSum = null;
    host.innerHTML = `<div class="empty"><b>지금은 동네 인구를 불러오지 못했어요</b>${btn("refresh", `${icon("redo", 18)}다시 불러오기`, "btn btn-secondary")}</div>`;
    return;
  }
  lastItem = item;
  renderHero();
  const t = item.observed,
    saved = item.status !== "current" || Date.now() - Date.parse(t) > 900000;
  const obsLabel = t.slice(11, 16);
  const today = localDay();
  const slots = (item.fcst || []).filter(
    (x) => x.time > t.slice(0, 16).replace("T", " ") && nightHour(x.time, today) != null && Number.isFinite(x.low) && Number.isFinite(x.high),
  );
  const mid = (x) => (x.low + x.high) / 2;
  const startHour = Math.floor(startOf() / 60);
  hourly = {};
  hourRange = {};
  for (const x of item.fcst || []) {
    const h = nightHour(x.time, today);
    if (h == null || !Number.isFinite(x.low) || !Number.isFinite(x.high)) continue;
    hourly[h] = mid(x);
    hourRange[h] = [x.low, x.high];
  }
  const obsHour = nightHour(t.slice(0, 16).replace("T", " "), today);
  if (obsHour != null) {
    hourly[obsHour] ??= mid(item);
    hourRange[obsHour] ??= [item.low, item.high];
  }
  points = [
    { label: "지금", low: item.low, high: item.high, level: item.level },
    ...slots.slice(0, 6).map((x) => {
      const h = nightHour(x.time, today);
      return { label: (h % 24) + "시", at: h * 60, low: x.low, high: x.high, level: x.level, t22: h === startHour };
    }),
  ];
  const fStart = slots.find((x) => nightHour(x.time, today) === startHour) || (startHour === 22 && item.forecast_22?.time?.startsWith(today) ? item.forecast_22 : null);
  const main = fStart || { low: item.low, high: item.high, level: item.level };
  const r = manRange(main.low, main.high);
  // 평소 값은 같은 장소의 최근 4주 같은 요일·시각 관측이 있을 때만 쓴다.
  const usual = Array.isArray(item.usual) ? item.usual.find((u) => u.hour === startHour && u.weeks >= 4 && u.low > 0) : null;
  const base = usual || item;
  const pct = fStart ? Math.round(((mid(fStart) - mid(base)) / mid(base)) * 100) : 0;
  const who = usual ? `평소 ${WEEK[new Date(Date.parse(today + "T00:00:00Z")).getUTCDay()]}요일 ${startHour % 24}시` : `지금(${obsLabel})`;
  const cmp = !fStart ? `${obsLabel} 기준이에요` : Math.abs(pct) < 5 ? `${who}${usual ? "와" : "과"} <b>비슷해요</b>` : `${who}보다 <b>${Math.abs(pct)}% ${pct > 0 ? "많아요" : "적어요"}</b>`;
  const shortWho = usual ? `평소 ${WEEK[new Date(Date.parse(today + "T00:00:00Z")).getUTCDay()]}요일` : who;
  const shortCmp = !fStart ? `${obsLabel} 기준이에요` : Math.abs(pct) < 5 ? `${shortWho}과 비슷해요` : `${shortWho}보다 ${Math.abs(pct)}% ${pct > 0 ? "많아요" : "적어요"}`;
  crowdSum = { label: fStart ? `${startHour % 24}시 예상 인구` : "지금 동네 인구", value: r.n + r.u, cmp: shortCmp };
  const sel = Math.max(0, points.findIndex((p) => p.t22));
  // 값이 하나도 없는 구성은 탭을 만들지 않는다
  const filled = (x) => x && (Number.isFinite(x.male) || Object.values(x.ages || {}).some(Number.isFinite)) ? x : null;
  const demo = { population: filled(item.demographics?.population), spending: filled(item.demographics?.spending) };
  const tabs = [["flow", "인구 흐름"], ...(demo.population ? [["pop", "인구 구성"]] : []), ...(demo.spending ? [["spend", "소비 구성"]] : [])];
  host.innerHTML = `${tabs.length > 1 ? `<div class="fc-tabs" role="tablist">${tabs.map(([k, v], i) => btn("fc-tab", v, "", `role="tab" data-k="${k}" aria-selected="${i === 0}"`)).join("")}</div>` : ""}
  <div class="fc-pane" data-pane="flow"><div class="fc-label">${fStart ? `오늘 밤 ${startHour % 24}시 예상 인구` : "지금 이 동네 인구"}</div>
  <div class="fc-big"><span class="n">${r.n}</span><span class="u">${r.u}</span><span class="level ${lvClass(main.level)}">${esc(main.level)}</span></div>
  <p class="fc-cmp">${cmp}</p>
  ${points.length > 2 ? chart(points, sel) : ""}
  <div class="src"><span>${saved ? `${obsLabel} 마지막 확인` : `실시간 · ${obsLabel} 기준`}</span></div></div>
  ${demo.population ? `<div class="fc-pane" data-pane="pop" hidden>${mixView(demo.population, "지금 이 동네에 있는 사람", `${obsLabel} 기준 생활인구`)}</div>` : ""}
  ${demo.spending ? `<div class="fc-pane" data-pane="spend" hidden>${mixView(demo.spending, "이 동네에서 결제한 사람", "신한카드 내국인 결제 기준")}</div>` : ""}`;
  if (points.length > 2) pickHour(sel);
  renderEvents(item.events || []);
  shopPanel();
}
// 서울시 행사 자료에 섞인 전각 쉼표와 겹친 공백을 화면에서만 정리한다
const tidy = (t) => String(t || "").replace(/，\s*/g, ", ").replace(/\s{2,}/g, " ").trim();
function renderEvents(list) {
  const host = $("events");
  if (!host) return;
  const seen = new Set();
  const events = list.filter((e) => e.name && !seen.has(e.name + "|" + e.place) && seen.add(e.name + "|" + e.place)).slice(0, 4);
  host.hidden = !events.length;
  if (!events.length) return;
  host.innerHTML = `<div class="sec-head"><h2>주변 행사</h2></div><div class="events">${events
    .map((e) => {
      const end = String(e.period || "").match(/(\d{4})-(\d{2})-(\d{2})\s*$/);
      const until = end ? (end[0].trim() === localDay() ? "오늘까지" : `${+end[2]}월 ${+end[3]}일까지`) : "";
      return `<a class="event${end ? "" : " noday"}" ${e.url ? `href="${esc(e.url)}" target="_blank" rel="noopener"` : ""}>${end ? `<span class="cal"><small>${+end[2]}월</small><b>${+end[3]}</b></span>` : ""}<span class="t"><b>${esc(tidy(e.name))}</b><span>${[esc(tidy(e.place)), until].filter(Boolean).join(" · ")}</span></span></a>`;
    })
    .join("")}</div>`;
}

/* ---------- 연장 비용 ---------- */
// 한 팀 결제액의 기본값: 같은 세부 업종의 상권 밤 결제 평균, 없으면 이 동네 실시간 카드 결제 평균
function areaTicket() {
  const sub = subOf(profile),
    own = night.data?.kinds?.[catOf(profile)]?.sub?.[sub?.[0]]?.ticket_night;
  if (own) return { won: Math.round(own / 100) * 100, note: `${night.data.trdar.map((t) => t.name).join("·")} 상권 ${sub[1]} 21–24시 결제 1건 평균` };
  const it = lastItem;
  if (!it || !it.payment_cnt || !it.payment_min) return null;
  return { won: Math.round((it.payment_min + it.payment_max) / 2 / it.payment_cnt / 100) * 100, note: "이 동네 카드 결제 평균" };
}
function budget() {
  const tk = areaTicket();
  const c = { ...DEFAULT_COST, ...(tk ? { ticket: tk.won } : {}), ...(cost || {}) };
  const p = plan(),
    rec = recommend(p.start);
  sheet(
    onboarding ? "연장 비용과 마감 시각" : "연장 비용",
    `<form id="f-budget" class="form" novalidate>
   <label class="field">근무 인원<div class="stepper">${btn("step", icon("minus", 20), "", 'data-d="-1" aria-label="한 명 빼기"')}<input type="number" name="staff" value="${c.staff}" min="1" max="30" inputmode="numeric" aria-label="근무 인원">${btn("step", icon("plus", 20), "", 'data-d="1" aria-label="한 명 더하기"')}</div></label>
   ${moneyField("wage", "1인당 시급", c.wage, 1000000)}
   <div class="grid-2">
   ${field("food", "재료비 비율", "number", c.food, 'min="0" max="95" inputmode="numeric"', "%")}
   ${moneyField("ticket", "한 팀 평균 결제액", c.ticket, 10000000)}
   </div>
   ${tk ? `<p class="form-note">참고: ${esc(tk.note)} ${money(tk.won)}원</p>` : ""}
   ${moneyField("usual", `<span>평소 한 시간 매출 <small class="opt-tag">선택</small></span>`, c.usual, 100000000, 'placeholder="모르면 비워 두세요" data-min="0"', false)}
   <div class="cmp-title">평소 ${clock(p.start)} 마감에서 더 열면</div>
   <div class="compare" id="cmp" role="radiogroup" aria-label="연장 마감 시각"></div>
   <label class="field">${lastLabel(profile)}<select name="last" id="last-sel"></select></label>
   <div class="actions">${submit(onboarding ? "등록 마치기" : "저장")}</div></form>`,
    {
      step: onboarding ? 3 : 0,
    },
  );
  const f = $("f-budget");
  moneyInputs(f);
  const parse = () => {
    const v = Object.fromEntries(["staff", "wage", "food", "ticket", "usual"].map((k) => [k, num(f.elements[k].value)]));
    if (!(v.usual > 0)) delete v.usual;
    return v;
  };
  let sel = p.len,
    lastPick = p.last;
  const draw = () => {
    const v = { ...parse(), off: offerNow().discount },
      ok = f.checkValidity();
    $("cmp").innerHTML = lensFor(p.start)
      .map((len) => {
        const um = ok && v.usual ? usualMargin(v, len) : null;
        return `<label class="cmp-row${len === sel ? " on" : ""}"><input type="radio" name="len" value="${len}" ${len === sel ? "checked" : ""}>
        <span class="t"><b>${clock(p.start + len)}</b><small>${spanShort(len)} 더${rec?.len === len ? " · 추천" : ""}</small></span>
        <span class="be"><small>본전 매출</small><b>${ok ? money(breakEven(v, len)) + "원" : "–"}</b></span>
        ${v.usual ? `<span class="um ${um >= 0 ? "plus" : "minus"}"><small>평소만큼 팔면</small><b>${um != null ? signed(um) + "원" : "–"}</b></span>` : ""}</label>`;
      })
      .join("");
    const end = p.start + sel;
    if (!(lastPick > p.start && lastPick <= end)) lastPick = end - (sel >= 60 ? 30 : 10);
    $("last-sel").innerHTML = lastChoices(p.start, end)
      .map((t) => `<option value="${t}" ${t === lastPick ? "selected" : ""}>${clock(t)}</option>`)
      .join("");
  };
  f.oninput = (e) => {
    if (e?.target?.name === "len") sel = Number(e.target.value);
    if (e?.target?.name === "last") lastPick = Number(e.target.value);
    else draw();
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    if (!f.checkValidity()) return fail("입력값을 확인해 주세요.");
    cost = parse();
    store.save("cost", cost);
    savePlan(sel, lastPick);
    haptic();
    if (onboarding) {
      onboarding = "";
      closeSheet();
      shell();
      readPlace();
      shopPanel();
      notify("가게 등록을 마쳤어요");
      return;
    }
    if (fromHub) {
      shopPanel();
      shopHome();
      return notify("연장 비용을 저장했어요");
    }
    finish();
  };
  draw();
}
function finish() {
  closeSheet();
  shopPanel();
  loadAreaShops(area);
}
function changeClub(next) {
  code = next;
  store.save("club", code);
  history.replaceState(null, "", location.pathname + location.search + (code ? "#" + code : ""));
  stale = false;
  club = null;
}

/* ---------- 내 가게: 연장 계획, 내 상태, 같은 거리 가게 ---------- */
const shopState = (s) => (s.mode === "regular" ? "평소 영업" : s.mode === "solo" ? "오늘 연장" : s.status === "confirmed" ? "같이 연장" : "세 곳 모으는 중");
const extended = (list) => (list || []).filter((s) => s.mode === "solo" || s.mode === "group");
// 초대 링크로 들어왔지만 아직 신청하지 않은 가게에게, 누가 몇 시에 열기로 했고 언제까지 모여야 하는지 알려 준다
function inviteCard(c) {
  const others = (c?.shops || []).filter((s) => !s.mine);
  if (!others.length || !["none", "expired", "regular"].includes(c.mine)) return "";
  const names = others.slice(0, 2).map((s) => `${esc(s.name)} ${clock(s.start)}–${clock(s.end)}${s.mode === "regular" ? "" : " 연장"}`).join(", ") + (others.length > 2 ? ` 외 ${others.length - 2}곳` : "");
  const waiting = others.filter((s) => s.mode === "group" && s.status === "waiting" && c.minute < s.deadline);
  const until = waiting.length ? Math.min(...waiting.map((s) => s.deadline)) : null;
  const note = c.confirmed
    ? "세 곳이 같이 열기로 했어요."
    : until != null
      ? `${clock(until)}까지 세 곳이 모이면 확정돼요.`
      : "";
  const p = profile ? plan() : null;
  const apart = p && !p.none && extended(others).length && !extended(others).some((s) => p.start < s.end && s.start < p.end);
  return `<div class="invite-card"><b>${esc(c.title)}에서 같이 열자고 초대했어요</b><p>${names}</p>${note ? `<p>${note}</p>` : ""}${apart ? `<p class="warn">고른 시간(${clock(p.start)}–${clock(p.end)})이 이웃 가게와 겹치지 않아요.</p>` : ""}</div>`;
}
function shopRow(s, minute) {
  const done = s.last <= minute;
  return `<div class="shop${done ? " closed" : ""}"><img src="${esc(shopPhoto(s))}" alt="" loading="lazy"><div><div class="nm">${esc(s.name)}${s.mine ? '<span class="mine">내 가게</span>' : ""}</div><div class="mn">${CATS[catOf(s)]} · ${esc(s.menu)} · ${shopState(s)}</div></div>
  <div class="lo">${done ? `${lastLabel(s)} 지남` : `~${clock(s.end ?? 1380)}`}<small>${done ? "" : `${lastLabel(s)} ${clock(s.last)}`}</small></div></div>`;
}
function setDock(primary, hint = "") {
  const dock = $("dock");
  if (!dock) return;
  dock.innerHTML = primary ? `<div>${primary}${hint ? `<p class="hint">${hint}</p>` : ""}</div>` : "";
}
// 카드 안의 두 연장 버튼이 화면에 보이는 동안에는 같은 버튼을 아래 고정 영역에 겹쳐 띄우지 않는다
let modesSeen;
function watchModes() {
  modesSeen?.disconnect();
  const modes = document.querySelector("#shop .modes"),
    dock = $("dock");
  dock?.classList.remove("away");
  if (!modes || !dock || !("IntersectionObserver" in window)) return;
  modesSeen = new IntersectionObserver(([e]) => dock.classList.toggle("away", e.isIntersecting), { rootMargin: "0px 0px -140px 0px" });
  modesSeen.observe(modes);
}
function crowdNote(p) {
  const h = Math.floor((p.end - 1) / 60),
    base = hourly[Math.floor(p.start / 60) - 1],
    v = hourly[h];
  if (!v || !base) return "";
  return `${h % 24}시 예상 ${v >= 10000 ? (v / 10000).toFixed(1) + "만" : money(Math.round(v))}명 · ${(Math.floor(p.start / 60) - 1) % 24}시 대비 ${Math.round((v / base) * 100)}%`;
}
// 밤 시간 인구 예보가 아직 없어 평소 수준으로 계산한 시각이 있으면, 예보가 언제 나오는지 알린다
const hourWord = (h) => {
  const x = h % 24;
  return x === 0 ? "자정" : x < 6 ? `새벽 ${x}시` : x < 12 ? `오전 ${x}시` : x === 12 ? "낮 12시" : x < 18 ? `오후 ${x - 12}시` : x < 21 ? `저녁 ${x - 12}시` : `밤 ${x - 12}시`;
};
function earlyNote(g) {
  const first = g?.parts?.find((x) => x.early);
  if (!first) return "";
  return `${hourWord(first.h)} 인구 예보는 ${hourWord(first.h - 12)}쯤 나와요. 지금은 평소 ${WEEK[(g.wd + 1) % 7]}요일 기준이에요.`;
}
// 홈의 예상 손님 요약: 범위와 본전을 막대 하나로 보여 주고, 누르면 계산 근거를 연다
function guestSum(g, p, beTeams) {
  return btn(
    "why",
    `<span class="gs-head"><span>예상 손님<small>${clock(p.start)}–${clock(p.end)}</small></span><b>${teams(g)}</b></span>
    ${gbar(g, beTeams)}
    <span class="gs-foot"><span><i class="be-mark"></i>본전 ${beTeams}팀 이상 올 확률 <b>${chance(guestDist(g).over(beTeams))}</b></span><span class="gs-more">계산 보기${icon("next", 14)}</span></span>`,
    `gsum ${baseOf(g) >= beTeams ? "plus" : "minus"}`,
  );
}
// 휴대폰 홈에는 동네 인구 예보를 한 줄로만 둔다. 누르면 예보 그래프와 주변 행사를 시트로 연다(넓은 화면은 본문에 그대로 보인다).
let crowdSum = null;
function crowdRow() {
  if (!crowdSum) return "";
  return `<div class="row crowd-row">${btn("crowd", `<span>${crowdSum.label}<small>${crowdSum.cmp}</small></span><b>${crowdSum.value}${icon("next", 16)}</b>`, "row-tap")}</div>`;
}
function forecastSheet() {
  sheet("동네 인구", `<div id="fc-slot"></div>`, { sub: esc(places[area] || "") });
  const slot = $("fc-slot");
  for (const id of ["forecast", "events"]) {
    const n = $(id);
    if (n && slot) {
      n.classList.add("in-sheet");
      slot.append(n);
    }
  }
}
// 시트를 닫거나 다른 시트로 바꿀 때 예보를 본문 자리로 되돌린다
function forecastBack() {
  const hero = $("hero"),
    nodes = ["forecast", "events"].map($).filter((n) => n?.classList.contains("in-sheet"));
  if (!hero || !nodes.length) return;
  for (const n of nodes) n.classList.remove("in-sheet");
  hero.after(...nodes);
}
function planCard(now, quiet = false) {
  const p = plan(),
    k = tonight(),
    rec = recommend(p.start);
  const isRegular = club?.mine === "regular";
  if (p.none)
    return `<div class="plan"><div class="plan-head"><h3>오늘 영업</h3>${btn("myshop", `${clock(openOf())}–${clock(p.start)}`, "link")}</div>
    <div class="modes">${isRegular || now >= p.start ? "" : btn("regular", `<b>평소 영업시간만 올리기</b><small>평소 영업 ${clock(openOf())}–${clock(p.start)}</small>`, "mode-btn primary")}</div></div>`;
  const opts = lensFor(p.start)
    .map(
      (len) =>
        `<button type="button" class="opt${len === p.len ? " on" : ""}" data-tap="len" data-len="${len}" aria-pressed="${len === p.len}"><b>${clock(p.start + len)}</b><small>${spanShort(len)} 더</small>${rec?.len === len ? "<i>추천</i>" : ""}</button>`,
    )
    .join("");
  const be = breakEven(k, p.len),
    us = usualSales(k, p.len),
    um = usualMargin(k, p.len),
    crowd = crowdNote(p),
    g = guests(p.start, p.end),
    beTeams = Math.ceil(be / k.ticket),
    open = now < p.last;
  return `<div class="plan">
    <div class="plan-head"><h3>오늘 밤 연장</h3>${btn("profile", `평소 ${clock(p.start)} 마감`, "link")}</div>
    <div class="opts" role="group" aria-label="연장 마감 시각">${opts}</div>
    ${
      g
        ? `${guestSum(g, p, beTeams)}${earlyNote(g) ? `<p class="plan-note">${earlyNote(g)}</p>` : ""}<div class="rows">
      <div class="row net-row ${netAt(meanOf(g), k, p.len) >= 0 ? "plus" : "minus"}"><span>예상 남는 돈<small>${net80(g, k, p.len)}</small></span><b>${wonRange(netAt(meanOf(g), k, p.len), netAt(meanOf(g), k, p.len))}</b></div>
      ${offerRow()}
      ${crowdRow()}
    </div>`
        : `${noGuessNote(p)}<div class="rows">
      ${crowd ? `<div class="row">${btn("crowd", `<span>동네 인구</span><b class="soft">${crowd}</b>`, "row-tap")}</div>` : ""}
      <div class="row"><span>본전 매출<small>손님 ${money(beTeams)}팀 정도</small></span><b>${money(be)}원</b></div>
      ${us != null ? `<div class="row net-row ${um >= 0 ? "plus" : "minus"}"><span>평소만큼 팔면 남는 돈<small>한 시간 ${money(k.usual)}원 기준</small></span><b>${signed(um)}원</b></div>` : ""}
      ${offerRow()}
    </div>`
    }
    ${btn("budget", `${!g && us == null ? "평소 매출로 남는 돈 보기" : "비용 설정"}${icon("next", 16)}`, "link more")}
    <div class="modes">${btn("solo", open ? `${clock(p.end)}까지 연장하기${icon("next", 18)}` : `${lastLabel(profile)} 시각이 지났어요`, `btn ${quiet ? "btn-secondary" : "btn-primary"} btn-block`, open ? "" : "disabled")}</div>
  </div>`;
}
function statusCard(c, own) {
  if (c.mine === "closed" || !own) return `<div class="mystat off"><span class="tag">오늘 휴점</span><h3>오늘 밤 영업을 마쳤어요</h3><p>손님 지도에서 내렸어요.</p></div>`;
  const times = `<div class="span-big"><b>${clock(own.start)}</b>${icon("next", 18)}<b class="em">${clock(own.end)}</b></div>`;
  if (c.mine === "regular")
    return `<div class="mystat ok"><span class="tag">평소 영업시간 표시 중</span>${times}
      <p>${lastLabel(own)} ${clock(own.last)} · ${c.minute >= own.last ? "오늘 영업이 끝났어요" : "손님 지도에 보이고 있어요"}</p></div>`;
  if (c.mine === "confirmed")
    return `<div class="mystat ok"><span class="tag">${own.mode === "solo" ? "바로 연장 확정" : "같이 연장 확정"}</span>${times}
      <p>${lastLabel(own)} ${clock(own.last)} · ${c.minute >= own.end ? "오늘 연장 영업이 끝났어요" : "손님 지도에 보이고 있어요"}</p>${
        own.visits ? `<p class="visits">오늘 방문 인증 <b>${money(own.visits)}명</b></p>` : ""
      }</div>`;
  const n = Math.min(3, extended(c.shops).length || 1);
  return `<div class="mystat wait"><span class="tag">세 곳 모으는 중</span>${times}
    <div class="meter" aria-hidden="true">${[0, 1, 2].map((i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</div>
    <p>${clock(own.deadline)}까지 세 곳이 모이지 않으면 취소돼요.</p></div>`;
}
function neighbors(c) {
  const list = c.shops || [];
  if (!list.length || (list.length === 1 && list[0].mine)) return "";
  const ext = extended(list).length;
  return `<div class="alley"><div class="alley-head"><div><h3>초대로 함께한 가게</h3>${ext ? `<p>그중 오늘 연장 ${ext}곳</p>` : ""}</div><span class="count"><b>${list.length}</b>곳</span></div>
  <div class="shops">${list.map((s) => shopRow(s, c.minute)).join("")}</div></div>`;
}
// 이웃 가게: 홈에는 한 줄만 두고, 누르면 초대 소식과 함께하는 가게 목록을 시트로 연다
function alleyRow(c) {
  const list = c?.shops || [],
    others = list.filter((s) => !s.mine),
    street = c?.title && c.title !== profile?.name ? c.title : "";
  const invited = others.length && ["none", "expired", "regular"].includes(c.mine),
    ext = extended(list).length,
    pics = others
      .slice(0, 3)
      .map((s) => `<img src="${esc(shopPhoto(s))}" alt="">`)
      .join("");
  const sub = invited ? `이웃 ${others.length}곳이 같이 열자고 했어요` : others.length ? `함께하는 가게 ${list.length}곳 · 오늘 연장 ${ext}곳` : "이웃 가게를 초대해 같이 열어 보세요";
  return btn("alley", `${pics ? `<span class="al-pics">${pics}</span>` : ""}<span class="al-t"><b>${esc(street || "이웃 가게")}</b><small${invited ? ' class="em"' : ""}>${sub}</small></span>${icon("next", 16)}`, "alley-row");
}
function alleySheet() {
  const c = club;
  if (!c) return;
  const street = c.title && c.title !== profile?.name ? c.title : "이웃 가게";
  sheet(
    esc(street),
    `${inviteCard(c)}${neighbors(c)}<div class="actions">${btn("share", `${icon("share", 18)}이웃 가게 초대하기`, "btn btn-secondary btn-block")}</div>`,
    { sub: `${esc(places[c.area || area] || "")} · ${c.day.slice(5).replace("-", ".")} ${clock(c.minute)}` },
  );
}
const mapHref = (a) => `/map?area=${a}&from=merchant`;
function shopPanel() {
  const host = $("shop");
  if (!host) return;
  $("me") && ($("me").innerHTML = meButton());
  morningFirst = false;
  const title = $("hero-title");
  if (title) title.innerHTML = heroTitle();
  for (const id of ["nav-map", "tab-map"]) $(id)?.setAttribute("href", mapHref(club?.area || area));
  if (!identity) {
    host.innerHTML = `<div class="empty"><b>이 기기에 저장 공간이 필요해요</b><p>브라우저 설정에서 사이트 데이터 저장을 허용해 주세요.</p></div>`;
    setDock("");
    return;
  }
  const head = (h, sub, side = "") => `<div class="panel-title"><h2>${h}</h2>${side}</div>${sub ? `<p class="panel-sub">${sub}</p>` : ""}`;
  if (code && !club) {
    host.innerHTML = stale
      ? `${head(esc(profile?.name || "내 가게"))}<div class="empty"><b>가게 정보를 불러오지 못했어요</b><p>연결을 확인한 뒤 다시 시도해 주세요.</p>${btn("reload", "다시 연결", "btn btn-secondary")}${btn("unlink", "다른 초대 링크로 바꾸기", "link")}</div>`
      : `<span class="skel" style="width:50%;height:24px"></span><span class="skel" style="width:70%;height:14px;margin-top:10px"></span><span class="skel" style="width:100%;height:64px;margin-top:20px"></span><span class="skel" style="width:100%;height:140px;margin-top:12px"></span>`;
    setDock("");
    return;
  }
  // 가게를 등록하기 전(동네 둘러보기)에는 휴대폰에서도 동네 인구와 행사를 본문에 펼쳐 보인다.
  document.body.classList.toggle("browse", !profile && !code);
  if (!profile) {
    const invited = inviteCard(club);
    host.innerHTML = invited
      ? `${head("내 가게")}${invited}<div class="actions">${btn("profile", "가게 등록하고 참여하기", "btn btn-primary btn-block")}</div>${neighbors(club)}`
      : `${head("내 가게")}<div class="empty"><b>가게를 등록해 주세요</b>${btn("profile", "가게 등록하기", "btn btn-primary")}</div>`;
    setDock("");
    return;
  }
  const c = club,
    now = c?.minute ?? nowMinute(),
    mine = c?.mine || "none",
    own = ownShop();
  const joined = ["confirmed", "waiting", "closed"].includes(mine);
  const regular = mine === "regular";
  let primary = "",
    hint = "";
  const more = [];
  let body;
  if (joined) {
    // 연장을 정한 뒤에도 오늘 밤 동네 인구는 한 줄로 열어 볼 수 있게 둔다
    const rows = mine === "closed" ? "" : ownOfferRow(c, own, now) + crowdRow();
    body = `${statusCard(c, own)}${rows ? `<div class="plan"><div class="rows">${rows}</div></div>` : ""}`;
    // 방문 인증은 연장 시작 30분 전부터 연장이 끝나고 30분 뒤까지 된다(worker/src/clubs.js). 주문 뒤에 인증하는 손님도 있어 마지막 주문 뒤에도 QR을 둔다.
    // QR은 연장을 정하면 바로 받는다. 인증 시간 전에도 카운터에 미리 띄워 둘 수 있다.
    if (mine === "confirmed" && own?.checkin && !stale && now < own.end + 30) {
      primary = btn("openqr", `${icon("qr", 18)}방문 인증 QR 보기`, "btn btn-primary btn-block");
    }
    if (mine === "waiting") {
      primary = btn("share", `${icon("share", 18)}이웃 가게 초대하기`, "btn btn-primary btn-block");
      hint = `${clock(own?.deadline ?? 1260)}까지 세 곳이 모여야 해요`;
      if (own?.checkin && !stale) more.push(btn("openqr", `${icon("qr", 18)}방문 인증 QR 보기`, "btn btn-secondary btn-block"));
      if (own && now < own.last) more.push(btn("switch-solo", "바로 연장으로 바꾸기", "btn btn-secondary btn-block"));
      more.push(btn("leave", "연장 신청 취소", "link"));
    }
    // 확정한 연장은 마감을 더 늦출 수만 있다(서버 규칙). 다음 날 04:00까지.
    if (mine === "confirmed" && own && !stale && now < own.end && own.end + 30 <= LAST_END) more.push(btn("extend-more", `${icon("plus", 18)}더 연장하기`, "btn btn-secondary btn-block"));
    if (mine === "confirmed" && now < (own?.end ?? 0)) more.push(btn("shutdown", "오늘 휴점하기", "link"));
  } else if (regular) {
    const p = plan();
    body = `${statusCard(c, own)}${p.none ? "" : planCard(now)}`;
    if (!p.none && now < p.last) {
      primary = btn("solo", `${clock(p.end)}까지 연장하기${icon("next", 18)}`, "btn btn-primary btn-block");
    }
    more.push(btn("leave", "손님 지도에서 내리기", "link"));
  } else {
    // 홈은 연장 판단만 보여 준다. 초대 소식과 이웃 가게는 카드 아래 한 줄(alleyRow)에서 연다.
    // 아침에 어젯밤 기록이 남아 있으면 오늘 연장 버튼은 보조 버튼으로 둔다
    const morning = c?.previous?.eligible && !c.previous.report && now >= 540 && now < 900;
    body = `${mine === "expired" ? `<div class="status expired"><i class="dot off"></i>세 곳이 안 모여 같이 열기는 취소됐어요</div>` : ""}${planCard(now, morning)}`;
    const p = plan();
    if (p.none) {
      if (now < p.start) {
        primary = btn("regular", `평소 영업시간만 올리기${icon("next", 18)}`, "btn btn-primary btn-block");
      }
    } else if (now < p.last) {
      primary = btn("solo", `${clock(p.end)}까지 연장하기${icon("next", 18)}`, "btn btn-primary btn-block");
    }
  }
  const pending = c?.previous?.eligible && now >= 540;
  if (pending) {
    // 아침에 아직 기록하지 않았다면 어젯밤 매출 기록을 가장 앞에 둔다. 오늘 연장 버튼은 카드 안에 그대로 있다.
    const first = !c.previous.report && (!primary || (!joined && !regular && now < 900));
    const s = btn("settle", `${icon("receipt", 18)}${c.previous.report ? "어젯밤 매출 기록 보기" : "어젯밤 매출 기록하기"}`, "btn btn-block " + (first ? "btn-primary" : "btn-secondary"));
    if (!first) more.unshift(s);
    else {
      primary = s;
      // 아침에 어젯밤 기록이 첫 할 일이면 제목과 첫 버튼도 그 일로 바꾼다
      morningFirst = true;
      if (title) title.innerHTML = heroTitle();
      const prev = c.previous;
      body = `<div class="modes morning-cta"><p>${clock(prev.start)}–${clock(prev.end)} 매출을 적으면 남은 돈을 바로 계산해요.</p>${s}</div>${body}`;
    }
  }
  if (stale) more.unshift(btn("reload", "다시 연결", "btn btn-secondary btn-block"));
  // 이웃 초대와 이웃 가게 목록은 카드 아래 한 줄에서 시트로 연다. 홈은 연장 결정에만 쓴다.
  host.innerHTML = `${stale ? `<p class="panel-sub">연결 끊김</p>` : ""}
  ${body}
  ${joined && primary ? `<div class="actions"><span class="inline-cta">${primary}</span></div>` : ""}
  ${c ? alleyRow(c) : ""}
  ${more.length ? `<div class="actions">${more.join("")}</div>` : ""}`;
  setDock(primary, hint);
  watchModes();
  if (shopPanel.lastMine && shopPanel.lastMine !== "confirmed" && mine === "confirmed") haptic([20, 60, 30]);
  shopPanel.lastMine = mine;
}

/* ---------- 연장 신청 ---------- */
// 연장 확인: 연장 방식(바로 / 세 곳이 모이면)과 마지막 주문 시각은 여기서 고른다. 홈에는 연장 판단만 둔다.
/* ---------- 오늘 밤 혜택 ---------- */
// 혜택 한 줄. 누르면 혜택 시트를 열고, back이면 저장한 뒤 지금 보던 시트(확정 창, 더 연장하기 창)로 돌아온다.
let offerBack = null;
function offerRow(o = offerNow(), { tap = true, back = null } = {}) {
  const text = offerText(o);
  const inner = `<span>오늘 밤 혜택${text ? `<small>${text}</small>` : ""}</span><b>${text ? "" : "없음"}${tap ? icon("next", 16) : ""}</b>`;
  if (back) offerBack = back;
  return `<div class="row offer-row${text ? " on" : ""}">${tap ? btn("offer", inner, "row-tap", back ? 'data-back="1"' : "") : inner}</div>`;
}
// 신청·확정한 연장의 혜택은 서버 규칙대로 세부 수정이 되는 동안만 바꿀 수 있다(바로 연장은 마지막 주문 전, 같이 연장은 시작 1시간 전).
const offerOpen = (c, own, now) => !stale && ["confirmed", "waiting"].includes(c?.mine) && !!own && now < (own.mode === "group" ? own.start - 60 : own.last);
const ownOffer = (own) => ({ discount: own?.discount || 0, perk: own?.perk || "" });
function ownOfferRow(c, own, now) {
  if (!own || !["solo", "group"].includes(own.mode)) return "";
  const o = ownOffer(own),
    open = offerOpen(c, own, now);
  return open || o.discount || o.perk ? offerRow(o, { tap: open }) : "";
}
function offerSheet(back = null) {
  const c = club,
    own = ownShop(),
    joined = !back && own && ["confirmed", "waiting"].includes(c?.mine),
    o = joined ? ownOffer(own) : offerNow(),
    p = plan(),
    start = joined ? own.start : p.start,
    len = joined ? own.end - own.start : p.len,
    base = { ...(cost || DEFAULT_COST), off: 0 },
    g = len > 0 ? guests(start, start + len) : null,
    QUICK = [0, 5, 10, 15, 20];
  const pick = (v) => `<button type="button" class="seg-opt" data-off="${v}" aria-pressed="${o.discount === v}">${v ? v + "%" : "없음"}</button>`;
  sheet(
    "오늘 밤 혜택",
    `<form id="f-offer" class="form" novalidate>
    <p class="form-note">할인율은 남는 돈 계산에 반영돼요.</p>
    <div class="field">할인율
      <div class="seg seg-5" role="group" aria-label="할인율 고르기">${QUICK.map(pick).join("")}</div>
      <span class="unit"><input type="number" name="discount" value="${o.discount || ""}" min="0" max="${OFFER_MAX}" step="1" inputmode="numeric" placeholder="직접 입력 (1–${OFFER_MAX})" aria-label="할인율 직접 입력"><b>%</b></span>
    </div>
    <label class="field"><span>혜택 문구 <small class="opt-tag">선택</small></span><input type="text" name="perk" value="${esc(o.perk)}" maxlength="${PERK_MAX}" placeholder="예: 인증하면 음료 한 잔" autocomplete="off"></label>
    ${len > 0 ? `<div class="cmp-title">${clock(start)}–${clock(start + len)} 연장 기준</div><div class="rows" id="off-sum"></div>` : ""}
    <div class="actions">${submit("저장")}</div></form>`,
    { sub: esc(profile?.name || "") },
  );
  const f = $("f-offer");
  // 비우면 할인 없음, 0~50 사이 정수만 받는다. 재료비와 더해 100%가 넘으면 손님이 올수록 손해라 막는다.
  const readOff = () => {
    const raw = f.elements.discount.value.trim();
    if (!raw) return 0;
    const v = Number(raw);
    return Number.isInteger(v) && v >= 0 && v <= OFFER_MAX ? v : null;
  };
  const draw = () => {
    const d = readOff();
    for (const b of f.querySelectorAll("[data-off]")) b.setAttribute("aria-pressed", String(d === Number(b.dataset.off)));
    const host = $("off-sum");
    if (!host || d == null) return;
    const k = { ...base, off: d },
      beOf = (x) => Math.ceil(breakEven(x, len) / x.ticket),
      net = (x) => netAt(meanOf(g), x, len);
    host.innerHTML = `<div class="row"><span>본전 손님${d ? `<small>할인 없으면 ${beOf(base)}팀</small>` : ""}</span><b>${beOf(k)}팀</b></div>${
      g ? `<div class="row"><span>예상 남는 돈${d ? `<small>할인 없으면 ${wonRange(net(base), net(base))}</small>` : ""}</span><b>${wonRange(net(k), net(k))}</b></div>` : ""
    }`;
  };
  f.querySelector(".seg-5").onclick = (e) => {
    const b = e.target.closest("[data-off]");
    if (!b) return;
    f.elements.discount.value = Number(b.dataset.off) || "";
    haptic(8);
    draw();
  };
  f.oninput = draw;
  draw();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = readOff();
    if (d == null) return fail(`할인율은 ${OFFER_MAX} 이하의 숫자로 적어 주세요.`);
    if (d && base.food + d >= 100) return fail(`재료비(${base.food}%)와 할인율을 합쳐 100%보다 작아야 해요.`);
    const next = { discount: d, perk: f.elements.perk.value.trim().replace(/\s+/g, " ").slice(0, PERK_MAX) };
    if (joined) {
      if (changing) return;
      changing = true;
      const sub = f.querySelector("button[type=submit]");
      if (sub) sub.disabled = true;
      try {
        club = await api(
          "clubs/" + code,
          { kind: "join", mode: own.mode, start: own.start, end: own.end, last: own.last, name: profile.name, menu: profile.menu, address: profile.address, category: catOf(profile), day: c.day, ...offerBody(next) },
          true,
        );
        stale = false;
      } catch (err) {
        return fail(err.status === 409 ? "지금은 혜택을 바꿀 수 없어요. 화면을 새로 고쳐 확인해 주세요." : "연결이 끊겨 저장하지 못했어요. 다시 시도해 주세요.");
      } finally {
        changing = false;
        if (sub) sub.disabled = false;
      }
    }
    store.save("offer", next);
    haptic();
    if (back) return back();
    finish();
    renderHero();
    const none = !next.discount && !next.perk;
    notify(none ? (joined ? "혜택을 지웠어요. 손님 지도에서도 바로 빠져요" : "혜택을 지웠어요") : joined ? "혜택을 바꿨어요. 손님 지도에도 바로 보여요" : "혜택을 저장했어요. 연장하면 손님 지도에 함께 보여요");
  };
}
function confirmApply(mode) {
  if (!profile) return profileForm(false);
  if (mode === "regular") return confirmRegular();
  const p = plan(),
    k = tonight(),
    now = club?.minute ?? nowMinute(),
    deadline = p.start - 60,
    soloOpen = now < p.last,
    groupOpen = now < deadline;
  if (mode === "group" && !groupOpen) mode = "solo";
  const needTitle = mode === "group" && !code;
  const pick = (m, label, open) => `<button type="button" class="seg-opt" data-tap="${m}" aria-pressed="${mode === m}" ${open ? "" : "disabled"}>${label}</button>`;
  sheet(
    `${clock(p.end)}까지 연장할까요?`,
    `<form id="f-apply" class="form">
    <div class="check-shop"><img src="${esc(shopPhoto({ ...profile, photo: ownPhoto(profile) }))}" alt=""><div><b>${esc(profile.name)}</b><small>${esc(profile.menu)} · ${esc(profile.address)}</small></div></div>
    <div class="seg" role="group" aria-label="연장 방식">${pick("solo", "바로 연장", soloOpen)}${pick("group", "세 곳이 모이면", groupOpen)}</div>
    <p class="form-note">${
      mode === "solo"
        ? "확정한 뒤에는 시간을 더 늘릴 수만 있어요."
        : `${clock(deadline)}까지 우리 가게를 포함해 세 곳이 모이지 않으면 취소돼요.`
    }</p>
    <div class="rows">
      <div class="row"><span>연장</span><b>${clock(p.start)} – ${clock(p.end)} · ${span(p.len)}</b></div>
      <label class="row last-row"><span>${lastLabel(profile)}</span><select data-plan="last">${lastChoices(p.start, p.end)
        .map((t) => `<option value="${t}" ${t === p.last ? "selected" : ""}>${clock(t)}</option>`)
        .join("")}</select></label>
      ${offerRow(offerNow(), { back: () => confirmApply(mode) })}
      <div class="row"><span>본전 매출</span><b>${money(breakEven(k, p.len))}원</b></div>
    </div>
    ${needTitle ? field("title", "손님에게 보일 거리 이름", "text", "", 'placeholder="예: 연무장길 맛집 거리" maxlength="24"') : ""}
    <div class="actions">${submit(mode === "solo" ? "바로 연장 확정" : "신청하고 이웃 초대하기")}${
      club?.mine !== "regular" && now < p.start ? btn("regular", "연장 없이 평소 영업시간만 올리기", "link") : ""
    }</div></form>`,
    { sub: esc(places[club?.area || area] || "") },
  );
  $("f-apply").onsubmit = (e) => {
    e.preventDefault();
    apply(mode, e.target.elements.title?.value.trim());
  };
}
// 확정한 연장의 마감을 더 늦춘다. 시작 시각과 연장 방식은 그대로 두고, 방문 인증 QR도 이어진다.
function extendMore(end) {
  const c = club,
    own = ownShop();
  if (!own || c?.mine !== "confirmed") return;
  const k = tonight(),
    now = c.minute ?? nowMinute(),
    ends = [];
  for (let t = own.end + 30; t <= LAST_END && t - own.end <= 120; t += 30) ends.push(t);
  if (!ends.length) return;
  end = ends.includes(end) ? end : ends[Math.min(1, ends.length - 1)];
  const add = end - own.end,
    g = guests(own.end, end),
    lastDefault = Math.max(end - (own.end - own.last), now + 10, own.last),
    lasts = lastChoices(Math.max(own.last, now + 9) - 1, end).filter((t) => t >= own.last && t > now);
  const pick = (t) => `<button type="button" class="seg-opt" data-tap="extend-more" data-end="${t}" aria-pressed="${t === end}">${clock(t)}</button>`;
  sheet(
    `${clock(end)}까지 더 열까요?`,
    `<form id="f-extend" class="form">
    <div class="seg" role="group" aria-label="새 마감 시각">${ends.map(pick).join("")}</div>
    <div class="rows">
      <div class="row"><span>현재 연장</span><b>${clock(own.start)} – ${clock(own.end)}</b></div>
      <div class="row"><span>더 여는 시간</span><b>${clock(own.end)} – ${clock(end)} · ${span(add)}</b></div>
      ${g ? `<div class="row"><span>추가 예상 손님</span><b>${teams(g)}</b></div><div class="row"><span>추가 예상 남는 돈</span><b>${wonRange(netAt(meanOf(g), k, add), netAt(meanOf(g), k, add))}</b></div>` : ""}
      <div class="row"><span>추가 본전 매출</span><b>${money(breakEven(k, add))}원</b></div>
      ${offerRow(offerNow(), { back: () => extendMore(end) })}
      <label class="row last-row"><span>${lastLabel(profile)}</span><select name="last">${lasts
        .map((t) => `<option value="${t}" ${t === (lasts.includes(lastDefault) ? lastDefault : lasts[0]) ? "selected" : ""}>${clock(t)}</option>`)
        .join("")}</select></label>
    </div>
    <p class="form-note">방문 인증은 ${clock(end + 30)}까지 돼요.</p>
    <div class="actions">${submit(`${clock(end)}까지 연장하기`)}</div></form>`,
    { sub: esc(profile.name) },
  );
  $("f-extend").onsubmit = async (e) => {
    e.preventDefault();
    if (changing) return;
    changing = true;
    const sub = e.target.querySelector("button[type=submit]");
    if (sub) sub.disabled = true;
    try {
      const res = await api(
        "clubs/" + code,
        { kind: "join", mode: own.mode, start: own.start, end, last: Number(e.target.elements.last.value), name: profile.name, menu: profile.menu, address: profile.address, category: catOf(profile), day: c.day, ...offerBody() },
        true,
      );
      haptic();
      club = res;
      stale = false;
      keepEstimate(c.day, own.start, end);
      finish();
      renderHero();
      toTop();
      notify(`${clock(end)}까지 연장했어요. 손님 지도에도 바로 보여요`);
    } catch (err) {
      fail(err.status === 409 ? "지금은 더 연장할 수 없어요. 화면을 새로 고쳐 확인해 주세요." : "연결이 끊겨 연장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      changing = false;
      if (sub) sub.disabled = false;
    }
  };
}
// 연장 없이 오늘 평소 영업시간만 손님 지도에 올린다. 연장 실적·QR·정산에는 들어가지 않는다.
function confirmRegular() {
  const open = openOf(),
    close = startOf();
  const lasts = [];
  for (let t = close; t > open && t >= close - 90; t -= 10) lasts.push(t);
  sheet(
    `오늘 ${clock(open)}–${clock(close)} 영업을<br>손님 지도에 올릴까요?`,
    `<form id="f-apply" class="form">
    <div class="check-shop"><img src="${esc(shopPhoto({ ...profile, photo: ownPhoto(profile) }))}" alt=""><div><b>${esc(profile.name)}</b><small>${CATS[catOf(profile)]} · ${esc(profile.menu)} · ${esc(profile.address)}</small></div></div>
    <label class="field">${lastLabel(profile)}<select name="last">${lasts.map((t) => `<option value="${t}" ${t === close ? "selected" : ""}>${clock(t)}</option>`).join("")}</select></label>
    <div class="actions">${submit("손님 지도에 올리기")}${btn("myshop", "가게 정보 고치기", "link")}</div></form>`,
    { sub: esc(places[club?.area || area] || "") },
  );
  $("f-apply").onsubmit = (e) => {
    e.preventDefault();
    apply("regular", "", Number(e.target.elements.last.value));
  };
}
async function apply(mode, title, regularLast) {
  if (changing) return;
  changing = true;
  ++seq;
  const sub = $("sheet").querySelector("button[type=submit]");
  if (sub) sub.disabled = true;
  try {
    if (!code) {
      const made = await api("clubs", { area, title: title || profile.name }, true);
      changeClub(made.code);
    }
    const day = club?.day || (await api("clubs/" + code, null, true)).day;
    const p = plan(),
      photo = ownPhoto(profile);
    const times = mode === "regular" ? { start: openOf(), end: p.start, last: regularLast || p.start } : { start: p.start, end: p.end, last: p.last };
    const res = await api(
      "clubs/" + code,
      { kind: "join", mode, ...times, name: profile.name, menu: profile.menu, address: profile.address, category: catOf(profile), ...(photo ? { photo } : {}), day, ...(mode === "regular" ? {} : offerBody()) },
      true,
    );
    haptic();
    club = res;
    stale = false;
    if (mode !== "regular") {
      store.save("cost." + code + "." + day, { ...(cost || DEFAULT_COST) });
      keepEstimate(day, p.start, p.end);
    }
    finish();
    renderHero();
    toTop();
    notify(mode === "regular" ? "오늘 영업시간을 손님 지도에 올렸어요" : res.mine === "confirmed" ? (mode === "solo" ? "확정됐어요. 손님 지도에 바로 보여요" : "세 곳이 모여 확정됐어요") : "신청했어요. 이웃 가게를 초대해 주세요");
    if (mode === "group" && res.mine === "waiting") share();
  } catch (e) {
    fail(
      e.status === 409
        ? `지금은 이 시간으로 신청할 수 없어요. 마감 시각과 ${lastLabel(profile)} 시각을 다시 확인해 주세요.`
        : e.status === 422
          ? "가게 정보를 확인해 주세요. 주소는 '서울 성동구 아차산로 103'처럼 적어 주세요."
          : "저장하지 못했어요. 연결을 확인해 주세요.",
    );
  } finally {
    changing = false;
    if (sub) sub.disabled = false;
    readClub();
  }
}

/* ---------- 시트: 동네, 가게, 이웃 초대 ---------- */
function choose() {
  const rows = Object.entries(places).filter(([key]) => !ready || ready.includes(key) || key === area);
  sheet(
    onboarding === "store" ? "가게가 있는 동네를 골라 주세요" : onboarding ? "둘러볼 동네를 골라 주세요" : "동네 선택",
    `<label class="search">${icon("search", 20)}<input id="q" placeholder="상권이나 역 이름" type="search" aria-label="동네 검색" autocomplete="off" enterkeyhint="search"></label><div id="matches"></div>`,
    { step: onboarding === "store" ? 1 : 0 },
  );
  const update = () => {
    const q = $("q").value.trim().replaceAll(" ", "").toLowerCase();
    $("matches").innerHTML =
      rows
        .filter(([, name]) => name.toLowerCase().replaceAll(" ", "").includes(q))
        .sort(([a, x], [b, y]) => (a === area ? -1 : b === area ? 1 : x.localeCompare(y, "ko")))
        .map(([key, name]) => btn("pick", `<span>${esc(name)}</span>${area === key ? icon("check", 18) : ""}`, "choice", `data-key="${key}" aria-current="${area === key}"`))
        .join("") || `<div class="empty"><b>찾는 동네가 없어요</b><p>역 이름이나 상권 이름으로 다시 찾아보세요.</p></div>`;
  };
  $("q").oninput = update;
  update();
  if (matchMedia("(min-width: 720px)").matches) $("q").focus();
}
// 내 가게: 가게 정보, 동네, 평소 마감, 연장 비용을 한곳에서 보고 고친다. 여기서 연 시트는 저장한 뒤 이 화면으로 돌아온다.
let fromHub = false;
function shopHome() {
  if (!profile) {
    onboarding = "";
    return profileForm(false);
  }
  fromHub = false;
  const p = profile,
    k = { ...DEFAULT_COST, ...(cost || {}) },
    joined = ["confirmed", "waiting"].includes(club?.mine);
  const row = (tap, label, value) => btn(tap, `<span class="k">${label}</span><span class="v">${value}</span>${icon("next", 16)}`, "set-row", 'data-hub="1"');
  sheet(
    "내 가게",
    `<div class="mine-card"><img src="${esc(shopPhoto({ ...p, photo: ownPhoto(p) }))}" alt=""><div><b>${esc(p.name)}</b><small>${subOf(p)?.[1] || CATS[catOf(p)]} · ${esc(p.menu)}</small><small>${esc(p.address)}</small></div></div>
   <div class="set-list">
     ${row("profile", "가게 정보", "사진 · 이름 · 주소")}
     ${row("choose", "동네", esc(places[area] || "고르기"))}
     ${row("profile", "평소 영업시간", `${clock(openOf())}–${clock(startOf())}`)}
     ${row("budget", "연장 비용", `${k.staff}명 · 시급 ${money(k.wage)}원 · 재료비 ${k.food}%`)}
     ${row("budget", "평소 한 시간 매출", k.usual ? money(k.usual) + "원" : "넣지 않음")}
     ${joined ? "" : row("invite", "초대 링크로 참여", "링크 넣기")}
     <div class="set-row theme-row"><span class="k">화면 테마</span><span class="seg" role="group" aria-label="화면 테마">${themeOpt("dark", "다크")}${themeOpt("light", "라이트")}</span></div>
     ${row("sources", "데이터 출처", "")}
   </div>
`,
    {},
  );
}
// 화면 테마: 사장님 앱만 다크(기본)와 라이트를 고른다. 체험판과 실서비스가 같은 값을 쓰고, boot.js가 첫 화면 전에 읽는다.
const THEME = "seoul.v1.theme";
const themeNow = () => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
const themeOpt = (t, label) => btn("theme", label, "seg-opt", `data-v="${t}" aria-pressed="${themeNow() === t}"`);
function setTheme(t) {
  const light = t === "light";
  if (light) document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#FFFFFF" : "#0A1020");
  try {
    localStorage.setItem(THEME, JSON.stringify(light ? "light" : "dark"));
  } catch {}
  for (const o of document.querySelectorAll(".seg-opt[data-tap=theme]")) o.setAttribute("aria-pressed", String(o.dataset.v === themeNow()));
}
// 체험판 무대(휴대폰 바깥)나 다른 탭에서 테마를 바꾸면 이 화면도 따라간다
addEventListener("storage", (e) => {
  if (e.key !== THEME) return;
  try {
    const t = JSON.parse(e.newValue);
    if (t !== themeNow()) setTheme(t);
  } catch {}
});
// 기기에 보관한 원본(WebP·JPEG data URL)만 내 가게 사진으로 쓴다. 서버가 돌려주는 주소는 당일에 만료된다.
function ownPhoto(p) {
  return devicePhoto(p?.photo);
}
let pendingPhoto;
/* 가게 이름 검색: 이 동네에서 모은 카카오맵 가게 자료(static/shops)에서 찾아 이름·주소·업종·메뉴·영업시간을 채운다 */
const shopCache = {};
const shopsOf = (a) =>
  (shopCache[a] ||= fetch(`/static/shops/${encodeURIComponent(a)}.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => d?.shops || [])
    .catch(() => []));
// 카카오맵 업종 이름 → 상권분석서비스 세부 업종(build_night.py의 KAKAO_SUB와 같은 표)
const KAKAO_SUB = { 노래방: "노래방", 코인노래방: "노래방", PC방: "PC방", "게임방,PC방": "PC방", 당구장: "당구장", "당구장,포켓볼": "당구장", 당구: "당구장", 골프연습장: "골프연습장", 스크린골프장: "골프연습장", 의류판매: "일반의류", 화장품: "화장품", 신발: "신발", 가방: "가방", "문구,사무용품": "문구", 서점: "서적", 도서: "서적" };
const FOOD_SUB = [
  [/패스트푸드|햄버거/, "패스트푸드점"],
  [/중식|중국/, "중식음식점"],
  [/일식|초밥|돈까스|우동|라멘|일본/, "일식음식점"],
  [/양식|이탈리안|피자|프랑스|스테이크|멕시칸|브런치/, "양식음식점"],
  [/분식|떡볶이|김밥/, "분식전문점"],
  [/치킨/, "치킨전문점"],
];
function kakaoTrade(x) {
  const words = [...(x.cat || []), x.type || "", x.menu || ""].join(" ");
  if (x.kind === "shop" || x.kind === "culture") return [x.kind, [...(x.cat || [])].reverse().map((n) => KAKAO_SUB[n]).find(Boolean) || "etc"];
  if (/제과|베이커리|도넛|아이스크림|디저트|간식/.test(words)) return ["cafe", "제과점"];
  if (x.kind === "cafe") return ["cafe", "커피-음료"];
  if (x.kind === "bar") return ["bar", "호프-간이주점"];
  return ["food", FOOD_SUB.find(([re]) => re.test(words))?.[1] || "한식음식점"];
}
// 요일별 영업시간에서 가장 흔한 여는·닫는 시각을 고른다(자정 넘어 닫으면 24:00)
function usualHours(h) {
  const days = Object.values(h || {}).filter((d) => Array.isArray(d) && d.length === 2);
  if (!days.length) return null;
  const mode = (xs) => [...xs.reduce((m, v) => m.set(v, (m.get(v) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1])[0][0];
  const near = (t, list) => list.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
  const close = mode(days.map(([o, c]) => (c <= o ? c + 1440 : c)));
  return { open: near(mode(days.map(([o]) => o)), OPENS), start: near(Math.min(close, STARTS.at(-1)), STARTS) };
}
function profileForm() {
  const p = profile || {};
  const start = STARTS.includes(p.start) ? p.start : 1320,
    open = OPENS.includes(p.open) ? p.open : 660,
    cat = catOf(p);
  pendingPhoto = undefined;
  const saved = ownPhoto(p);
  const preview = saved || (p.menu ? shopPhoto({ category: cat, menu: p.menu }) : "");
  const findable = !shopsReady || shopsReady.includes(area);
  sheet(
    onboarding ? "가게 정보를 알려 주세요" : "가게 정보",
    `${
      findable
        ? `<div class="shop-find"><label class="search">${icon("search", 20)}<input id="shop-q" type="search" placeholder="가게 이름으로 찾기" aria-label="가게 이름으로 찾기" autocomplete="off" enterkeyhint="search"></label><div id="shop-hits"></div><p class="form-note" id="shop-note" hidden></p></div>`
        : ""
    }<form id="f-store" class="form">
   <div class="photo-pick"><span class="pv${preview ? " has" : ""}" id="pv" style="${preview ? `background-image:url('${esc(preview)}')` : ""}">${preview ? "" : icon("plus", 22)}</span>
     <div><label class="btn btn-secondary" style="--h:40px;font-size:14px">사진 올리기<input type="file" accept="image/*" id="photo"></label></div></div>
   ${field("name", "가게 이름", "text", p.name, 'maxlength="24" pattern=".*\\S.*" autocomplete="organization"')}
   ${field("address", "도로명 주소", "text", p.address, 'maxlength="60" pattern=".*\\S.*" placeholder="서울 성동구 아차산로 103" autocomplete="street-address"')}
   <label class="field">업종<select name="category">${Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${cat === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
   <label class="field" id="sub-field">세부 업종<select name="trade" id="sub-sel"></select></label>
   <label class="field"><span id="item-label">${itemLabel(p)}</span><input type="text" name="menu" value="${esc(p.menu || "")}" maxlength="28" pattern=".*\\S.*" placeholder="예: 된장찌개" required></label>
   <div class="grid-2">
   <label class="field">평소 여는 시각<select name="open">${OPENS.map((t) => `<option value="${t}" ${open === t ? "selected" : ""}>${clock(t)}</option>`).join("")}</select></label>
   <label class="field">평소 마감 시각<select name="start">${STARTS.map((t) => `<option value="${t}" ${start === t ? "selected" : ""}>${t > 1440 ? "다음 날 " : ""}${clock(t)}</option>`).join("")}</select></label>
   </div>
   <div class="actions">${submit(onboarding ? "다음" : "저장")}</div></form>`,
    { step: onboarding ? 2 : 0 },
  );
  $("photo").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      pendingPhoto = await squarePhoto(file);
      const pv = $("pv");
      pv.classList.add("has");
      pv.innerHTML = "";
      pv.style.backgroundImage = `url('${pendingPhoto}')`;
    } catch {
      fail("사진을 줄이지 못했어요. 다른 사진을 골라 주세요.");
    }
  };
  // 세부 업종은 음식점·카페에서만 고른다. 숨긴 칸은 꺼서 저장하지 않는다.
  const drawSub = (k, picked) => {
    const list = SUBS[k] && SUBS[k].length > 1 ? SUBS[k] : null;
    $("sub-field").hidden = !list;
    $("sub-sel").disabled = !list;
    $("sub-sel").innerHTML = list ? list.map(([v, n]) => `<option value="${v}" ${v === picked ? "selected" : ""}>${n}</option>`).join("") : "";
  };
  drawSub(cat, subOf(p)?.[0]);
  if ($("shop-q")) {
    const list = shopsOf(area),
      norm = (t) => String(t || "").replaceAll(" ", "").toLowerCase();
    let hits = [];
    $("shop-q").addEventListener("input", async (e) => {
      const q = norm(e.target.value),
        all = await list;
      if (q !== norm($("shop-q").value)) return;
      hits = q ? all.filter((x) => norm(x.name).includes(q)).slice(0, 6) : [];
      $("shop-note").hidden = !(q && !hits.length && all.length);
      $("shop-note").textContent = "이 동네 자료에 없는 가게예요. 아래에 직접 적어 주세요.";
      $("shop-hits").innerHTML = hits
        .map((x, i) => `<button type="button" class="choice" data-hit="${i}"><span>${esc(x.name)}<small>${esc([x.type, x.address].filter(Boolean).join(" · "))}</small></span></button>`)
        .join("");
    });
    $("shop-hits").addEventListener("click", (e) => {
      const x = hits[+e.target.closest("[data-hit]")?.dataset.hit];
      if (!x) return;
      const f = $("f-store").elements,
        [k, trade] = kakaoTrade(x),
        h = usualHours(x.hours);
      f.name.value = x.name.slice(0, 24);
      f.address.value = (x.address || "").slice(0, 60);
      f.category.value = k;
      f.category.dispatchEvent(new Event("change"));
      drawSub(k, trade);
      if (x.menu && x.menu !== x.type && x.menu !== CATS[k]) {
        f.menu.value = x.menu.slice(0, 28);
        f.menu.dispatchEvent(new Event("input"));
      }
      if (h) {
        f.open.value = h.open;
        f.start.value = h.start;
      }
      $("shop-hits").innerHTML = "";
      $("shop-q").value = "";
      $("shop-note").hidden = false;
      $("shop-note").textContent = h ? "카카오맵에 올라온 정보로 채웠어요. 다른 곳이 있으면 고쳐 주세요." : "카카오맵에 올라온 정보로 채웠어요. 영업시간은 직접 골라 주세요.";
    });
  }
  $("f-store").elements.category.onchange = (e) => {
    drawSub(e.target.value);
    const k = e.target.value;
    $("item-label").textContent = itemLabel({ category: k });
    $("f-store").elements.menu.placeholder = { cafe: "예: 핸드드립", bar: "예: 하이볼", shop: "예: 수제 향초", culture: "예: 야간 도슨트", other: "예: 사진 인화" }[k] || "예: 된장찌개";
  };
  $("f-store").elements.menu.addEventListener("input", (e) => {
    if (pendingPhoto || saved) return;
    const pv = $("pv");
    pv.classList.add("has");
    pv.innerHTML = "";
    pv.style.backgroundImage = `url('${shopPhoto({ category: $("f-store").elements.category.value, menu: e.target.value })}')`;
  });
  $("f-store").onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    delete data.photo;
    for (const k of ["name", "address", "menu"]) data[k] = data[k].trim();
    data.start = Number(data.start);
    data.open = Number(data.open);
    if (data.open >= data.start) return fail("여는 시각이 마감 시각보다 빨라야 해요.");
    const photo = pendingPhoto || saved;
    profile = { ...data, ...(photo ? { photo } : {}) };
    store.save("store", profile);
    if (onboarding) budget();
    else {
      shell();
      readPlace();
      shopPanel();
      if (fromHub) shopHome();
      else closeSheet();
      syncListing();
    }
  };
}
// 오늘 손님 지도에 올라간 가게라면 고친 이름·메뉴·주소·업종·사진을 오늘 목록에도 바로 반영한다
async function syncListing() {
  const listed = code && club && ["confirmed", "waiting", "regular"].includes(club.mine);
  if (!listed) return notify("가게 정보를 저장했어요");
  try {
    const photo = ownPhoto(profile);
    club = await api("clubs/" + code, { kind: "update", day: club.day, name: profile.name, menu: profile.menu, address: profile.address, category: catOf(profile), ...(photo ? { photo } : {}) }, true);
    shopPanel();
    loadAreaShops(area);
    notify("저장했어요. 손님 지도에도 바로 바뀌어요");
  } catch (e) {
    notify(e.status === 422 ? "저장했지만 주소 형식이 맞지 않아 손님 지도에는 반영하지 못했어요." : "이 기기에는 저장했어요. 손님 지도에는 다음 신청부터 반영돼요.", true);
  }
}
function inviteForm(create) {
  if (create) {
    sheet("이웃 가게 초대하기", `<form id="f-create" class="form">
   ${field("title", "손님에게 보일 거리 이름", "text", "", 'placeholder="예: 연무장길 맛집 거리" maxlength="24"')}
   <div class="actions">${submit("초대 링크 만들기")}</div></form>`, { sub: esc(places[area] || "") });
    $("f-create").onsubmit = (e) => {
      e.preventDefault();
      shareAfter = true;
      mutate({ title: e.target.elements.title.value.trim(), area }, true);
    };
  } else {
    sheet("초대 링크로 참여", `<form id="f-invite" class="form">
   ${field("invite", "초대 링크", "text", "", 'placeholder="받은 링크를 붙여 넣어 주세요" maxlength="512"')}
   <div class="actions">${submit("참여하기")}</div></form>`, {});
    $("f-invite").onsubmit = async (e) => {
      e.preventDefault();
      const link = e.target.elements.invite.value.trim().split("#").pop();
      if (!validCode(link)) return fail("초대 링크를 확인해 주세요.");
      try {
        const group = await api("clubs/" + link, null, true);
        changeClub(link);
        club = group;
        area = group.area;
        finish();
        readPlace();
      } catch {
        fail("초대 링크를 찾지 못했어요. 링크를 다시 확인해 주세요.");
      }
    };
  }
}
async function share() {
  const url = location.origin + "/merchant#" + code;
  const title = club?.title || "우리 거리";
  sheet("이웃 가게 초대", `<div class="form">
   <div class="search" style="color:var(--ink-2)">${icon("link", 18)}<input id="invite-url" aria-label="초대 링크" readonly value="${esc(url)}"></div>
   <div class="actions">${navigator.share ? btn("native-share", `${icon("share", 18)}공유하기`, "btn btn-primary btn-block") : ""}${btn("copy", "링크 복사", navigator.share ? "btn btn-secondary btn-block" : "btn btn-primary btn-block")}</div>
</div>`, { sub: esc(title) });
}
const md = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
// 연장한 밤의 예상 손님 범위를 기기에 남겨, 다음 날 아침 기록과 견준다
function keepEstimate(day, start, end) {
  const g = guests(start, end);
  if (g) store.save("est." + code + "." + day, { lo: Math.round(g.lo * 10) / 10, hi: Math.round(g.hi * 10) / 10, start, end });
}
function estimateRow(est, count) {
  if (!est) return "";
  const range = teams(est); // 연장을 정할 때 본 표기(3–5팀)와 같게
  const verdict = count == null ? "결제 건수를 넣으면 비교해요" : count < est.lo ? "예상보다 적었어요" : count > est.hi ? "예상보다 많았어요" : "예상 범위 안이었어요";
  return `<div class="row est-row"><span>전날 예상 손님<small id="r-est">${verdict}</small></span><b>${range}</b></div>`;
}
function signoff() {
  const prev = club.previous;
  const est = store.read("est." + code + "." + prev.day);
  const saved = store.read("cost." + code + "." + prev.day) || cost;
  const start = prev.start ?? 1320,
    end = prev.end ?? 1380,
    len = Math.max(10, end - start);
  const when = `${md(prev.day)} ${clock(start)}–${clock(end)} · ${prev.mode === "solo" ? "바로 연장" : "이웃과 같이"}`;
  if (prev.report) {
    const r = prev.report;
    sheet(`어젯밤 연장 영업,<br><span class="morning-title"><em>${r.margin >= 0 ? "본전을 넘겼어요" : "기록을 마쳤어요"}</em></span>`, `<div class="rows">
      ${estimateRow(est, r.count)}
      <div class="row"><span>결제</span><b>${money(r.count)}건</b></div>
      <div class="row"><span>매출</span><b>${money(r.sales)}원</b></div></div>
      <div class="net${r.margin >= 0 ? " plus" : ""}"><span class="k">연장해서 남은 돈<small>인건비·재료비를 뺀 금액</small></span><span class="v">${r.margin >= 0 ? "+" + money(r.margin) : "−" + money(-r.margin)}<small>원</small></span></div>
      <div class="actions" style="margin-top:18px">${btn("close", "확인", "btn btn-dark btn-block")}</div>`, { day: true, sub: when });
    return;
  }
  if (!saved) return budget();
  const gain = (sum) => Math.floor((sum * (100 - saved.food)) / 100) - laborOf(saved, len);
  sheet(`어젯밤 연장 영업,<br><span class="morning-title"><em>얼마나 팔았나요?</em></span>`, `<form id="f-report" class="form">
  <div class="grid-2">
  ${field("count", "결제 건수", "number", "", 'min="0" max="10000" inputmode="numeric" placeholder="0"', "건")}
  ${moneyField("sum", "매출 합계", 0, 100000000, 'placeholder="0" data-min="0"', false)}
  </div>
  <div class="rows">
    ${estimateRow(est, null)}
    <div class="row"><span>재료비 ${saved.food}%</span><b id="r-food">0원</b></div>
    <div class="row"><span>인건비 ${saved.staff}명 · ${span(len)}</span><b>−${money(laborOf(saved, len))}원</b></div>
  </div>
  <div class="net" id="r-net"><span class="k">연장해서 남은 돈<small id="r-note">매출을 넣으면 계산돼요</small></span><span class="v"><span id="r-v">–</span><small>원</small></span></div>
  <div class="actions">${submit("기록 저장", "btn btn-dark btn-block")}</div></form>`, { day: true, sub: when });
  const form = $("f-report");
  moneyInputs(form);
  function calc() {
    const s = num(form.elements.sum.value),
      count = Number(form.elements.count.value);
    const g = gain(s);
    $("r-food").textContent = s ? "−" + money(Math.ceil((s * saved.food) / 100)) + "원" : "0원";
    const filled = form.elements.sum.value !== "";
    $("r-v").textContent = filled ? (g >= 0 ? "+" + money(g) : "−" + money(-g)) : "–";
    $("r-net").classList.toggle("plus", filled && g >= 0);
    if (est && $("r-est")) $("r-est").textContent = form.elements.count.value === "" ? "결제 건수를 넣으면 비교해요" : count < est.lo ? "예상보다 적었어요" : count > est.hi ? "예상보다 많았어요" : "예상 범위 안이에요";
    $("r-note").textContent = !filled && form.elements.count.value === "" ? "매출을 넣으면 계산돼요" : !form.checkValidity() ? "입력값을 확인해 주세요" : !!s !== !!count ? "건수와 매출을 함께 넣어 주세요" : filled ? (g >= 0 ? "본전을 넘겼어요" : "본전에 못 미쳤어요") : "매출을 넣으면 계산돼요";
    return { kind: "report", day: prev.day, count, sales: s, margin: g };
  }
  form.oninput = calc;
  calc();
  form.onsubmit = (e) => {
    e.preventDefault();
    const result = calc();
    if (!form.checkValidity()) return fail("입력값을 확인해 주세요.");
    if (!!result.sales === !!result.count) mutate(result);
    else fail("건수와 매출을 함께 넣어 주세요.");
  };
}
function settleTab() {
  if (club?.previous?.eligible) return signoff();
  sheet("매출 기록", `<div class="empty"><b>기록할 연장 영업이 없어요</b><p>연장 시간 매출은 다음 날 아침에 적어요.</p></div>`, {});
}

/* ---------- 서버 동기화 ---------- */
let seq = 0;
async function readClub() {
  if (!code || changing || loading || document.hidden) return;
  const id = ++seq,
    requested = code;
  loading = true;
  try {
    const data = await api("clubs/" + requested, null, true);
    if (seq !== id || requested !== code) return;
    if (!club) {
      area = data.area;
      readPlace();
    }
    if (JSON.stringify(data) !== JSON.stringify(club) || stale) {
      if (club?.mine === "waiting" && data.mine === "confirmed") notify("세 곳이 모여 확정됐어요");
      else if (club?.mine === "waiting" && data.mine === "expired") notify("세 곳이 안 모여 같이 열기는 취소됐어요", true);
      else if (club && !club.confirmed && data.confirmed) notify("세 곳이 모여 손님 지도에 같이 여는 거리로 올라갔어요");
      else if (club && data.count > club.count) notify(`같은 거리 가게가 늘었어요 · ${data.count}곳`);
      club = data;
      store.save("club", requested);
      stale = false;
      shopPanel();
      renderHero();
      if (shareAfter) {
        shareAfter = false;
        share();
      }
    }
  } catch (e) {
    if (id === seq && code === requested) {
      // 지워졌거나 잘못된 거리 코드는 붙잡고 있지 않는다. 연결만 풀고 내 가게 화면으로 돌아간다.
      if (e.status === 404) {
        changeClub("");
        notify("초대 링크를 찾을 수 없어 연결을 해제했어요", true);
        renderHero();
        readPlace();
        return;
      }
      stale = true;
      shopPanel();
    }
  } finally {
    loading = false;
  }
}
// 상태가 바뀐 뒤에는 바뀐 결과가 보이도록 맨 위로 돌아간다.
const toTop = () => scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
async function mutate(payload, create = false) {
  if (changing) return;
  changing = true;
  ++seq;
  const sub = $("sheet").querySelector("button[type=submit]");
  if (sub) sub.disabled = true;
  try {
    const res = await api(create ? "clubs" : "clubs/" + code, payload, true);
    haptic();
    if (create) {
      changeClub(res.code);
      closeSheet();
      notify("초대 링크를 만들었어요");
    } else {
      const was = club?.mine;
      club = res;
      stale = false;
      if (payload.kind === "join" && cost) store.save("cost." + code + "." + payload.day, cost);
      if (payload.kind === "join" && payload.start != null) keepEstimate(payload.day, payload.start, payload.end);
      finish();
      renderHero();
      if (payload.kind !== "report") toTop();
      notify(
        {
          shutdown: "오늘은 휴점으로 바꿨어요",
          leave: was === "regular" ? "손님 지도에서 내렸어요" : "연장 신청을 취소했어요",
          report: "어젯밤 매출을 저장했어요",
        }[payload.kind],
      );
    }
  } catch (e) {
    fail(
      e.status === 409
        ? "모집 상태가 바뀌었어요. 화면을 다시 확인해 주세요."
        : e.status === 422
          ? "가게 정보를 확인해 주세요. 주소는 '서울 성동구 아차산로 103'처럼 적어 주세요."
          : "저장하지 못했어요. 연결을 확인해 주세요.",
    );
  } finally {
    changing = false;
    if (sub) sub.disabled = false;
    readClub();
  }
}

/* ---------- 입력 ---------- */
document.addEventListener("change", (e) => {
  const sel = e.target.closest?.("select[data-plan=last]");
  if (!sel) return;
  savePlan(plan().len, Number(sel.value));
  shopPanel();
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-tap]");
  if (!b || changing) return;
  if (b.dataset.hub) fromHub = true;
  switch (b.dataset.tap) {
    case "myshop":
      shopHome();
      break;
    case "hour":
      pickHour(+b.dataset.i);
      break;
    case "choose":
      choose();
      break;
    case "pick": {
      area = b.dataset.key;
      store.save("area", area);
      if (onboarding === "store") {
        profileForm(false);
        return;
      }
      if (onboarding) {
        onboarding = "";
        closeSheet();
        shell();
        shopPanel();
        readPlace();
        return;
      }
      for (const id of ["nav-map", "tab-map"]) $(id)?.setAttribute("href", mapHref(area));
      if (fromHub) shopHome();
      else closeSheet();
      renderHero();
      readPlace();
      shopPanel();
      break;
    }
    case "step": {
      const input = b.parentElement.querySelector("input");
      input.value = Math.min(30, Math.max(1, Number(input.value || 1) + Number(b.dataset.d)));
      input.form.oninput?.();
      haptic(8);
      break;
    }
    case "why":
      guestWhy();
      break;
    case "crowd":
      forecastSheet();
      break;
    case "offer":
      offerSheet(b.dataset.back === "1" ? offerBack : null);
      break;
    case "alley":
      alleySheet();
      break;
    case "sources":
      sources();
      break;
    case "theme":
      setTheme(b.dataset.v);
      break;
    case "budget":
      budget();
      break;
    case "refresh":
      readPlace();
      break;
    case "profile":
      profileForm(false);
      break;
    case "start":
      if (!profile) {
        onboarding = "";
        profileForm(false);
        return notify("가게 정보를 먼저 알려 주세요");
      }
      inviteForm(true);
      break;
    case "invite":
      inviteForm(false);
      break;
    case "share":
      share();
      break;
    case "native-share":
      try {
        await navigator.share({ title: "한 시간 더 · " + (club?.title || "같이 열기 초대"), text: "오늘 밤 같이 늦게까지 열어요", url: $("invite-url").value });
      } catch {}
      break;
    case "qr-send":
      if (navigator.share) {
        try {
          await navigator.share({ title: "방문 인증 QR · " + (profile?.name || "한 시간 더"), url: b.dataset.url });
        } catch {}
      } else {
        try {
          await navigator.clipboard.writeText(b.dataset.url);
          notify("QR 화면 링크를 복사했어요. 태블릿에서 열어 주세요");
          haptic();
        } catch {
          fail("링크를 복사하지 못했어요. 'QR 화면 따로 열기'로 화면을 연 뒤 주소를 보내 주세요.");
        }
      }
      break;
    case "copy":
      try {
        await navigator.clipboard.writeText($("invite-url").value);
        notify("초대 링크를 복사했어요");
        haptic();
      } catch {
        $("invite-url").select();
        fail("링크를 길게 눌러 복사해 주세요.");
      }
      break;
    case "len": {
      const p = plan(),
        len = Number(b.dataset.len),
        end = p.start + len;
      const keep = p.last - p.start <= len ? p.last : end - (len >= 60 ? 30 : 10);
      savePlan(len, Math.min(keep, end));
      haptic(8);
      shopPanel();
      renderHero();
      break;
    }
    case "solo":
      confirmApply("solo");
      break;
    case "switch-solo":
      confirmApply("solo");
      break;
    case "extend-more":
      extendMore(Number(b.dataset.end) || 0);
      break;
    case "group":
      confirmApply("group");
      break;
    case "regular":
      confirmApply("regular");
      break;
    case "fc-tab":
      for (const x of document.querySelectorAll("#forecast [data-tap=fc-tab]")) x.setAttribute("aria-selected", String(x === b));
      for (const x of document.querySelectorAll("#forecast .fc-pane")) x.hidden = x.dataset.pane !== b.dataset.k;
      break;
    case "leave":
      mutate({ kind: "leave", day: club.day });
      break;
    case "shutdown":
      sheet("오늘 임시 휴점", `<p class="form-note" style="font-size:15px;color:var(--ink-2)">손님 지도에서 바로 내려가고, 오늘은 다시 신청할 수 없어요.</p><div class="actions" style="margin-top:20px">${btn("confirm-shutdown", "오늘 휴점하기", "btn btn-primary btn-block")}${btn("close", "계속 열기", "btn btn-secondary btn-block")}</div>`);
      break;
    case "confirm-shutdown":
      mutate({ kind: "shutdown", day: club.day });
      break;
    case "openqr": {
      const s = club.shops.find((x) => x.mine);
      if (s?.checkin && /^[a-f0-9]{32}$/.test(s.checkin))
      {
        // 카운터 태블릿이나 다른 휴대폰에는 QR만 크게 띄우는 화면(board.js) 링크를 보낸다. 체험판은 같은 브라우저의 예시 자료로 연다.
        const board = `/map?board=${s.checkin}${globalThis.HOUR_TRY ? "&try=1" : ""}`;
        sheet(
          "방문 인증 QR",
          `<div class="qr-card"><img id="qr-img" alt="방문 인증 QR"><h3>${esc(s.name)}</h3><p>인증 시간 ${hhmm((s.start ?? 1320) - 30)}–${hhmm((s.end ?? s.last) + 30)}</p>${club.mine === "waiting" ? "<p>연장이 확정되면 손님이 인증할 수 있어요.</p>" : ""}</div>
          <div class="actions qr-actions"><a class="btn btn-secondary btn-block" href="${board}" target="_blank" rel="noopener">${icon("qr", 18)}QR 화면 따로 열기</a>${globalThis.HOUR_TRY ? "" : btn("qr-send", `${icon("share", 18)}QR 화면 링크 공유`, "link", `data-url="${esc(location.origin + board)}"`)}</div>`,
          { day: true },
        );
        fetch("/api/visit-qr/" + s.checkin, { cache: "no-store" })
          .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
          .then((b) => $("qr-img") && ($("qr-img").src = URL.createObjectURL(b)))
          .catch(() => fail("QR을 불러오지 못했어요. 연결을 확인해 주세요."));
      }
      break;
    }
    case "settle":
      signoff();
      break;
    case "settle-tab":
      settleTab();
      break;
    case "close":
      closeSheet();
      break;
    case "reload":
      readClub();
      break;
    case "unlink":
      changeClub("");
      shopPanel();
      renderHero();
      break;
  }
});

async function init() {
  try {
    const list = (name) => fetch(`/static/area/${name}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    [places, ready, shopsReady] = await Promise.all([api("places"), list("estimate"), list("index")]);
    if (!Object.hasOwn(places, area) || (ready && !ready.includes(area) && !code && !profile)) area = "POI068";
    if (!code && !profile && !store.read("area")) {
      welcome($("root"), (mode) => {
        onboarding = mode;
        choose();
      });
      return;
    }
    shell();
    if (!code) readPlace();
    else await readClub();
    if (!club && code) readPlace();
    shopPanel();
    // 손님 지도에 띄운 사장님 하단 메뉴에서 온 경우: 매출 기록이나 내 가게를 바로 연다
    const open = location.hash.slice(1);
    if (open === "settle" || open === "myshop") {
      history.replaceState(null, "", location.pathname + location.search);
      if (open === "settle") settleTab();
      else shopHome();
    }
  } catch {
    $("root").innerHTML = `<div class="boot-error">${icon("wifi", 28)}<b>동네 정보를 받지 못했어요</b><p style="color:var(--ink-2)">연결을 확인한 뒤 다시 시도해 주세요.</p><a class="btn btn-secondary" href="">다시 시도</a></div>`;
  }
}
await init();
setInterval(readClub, 4000);
addEventListener("hour:refresh", () => readClub());
setInterval(() => {
  if (!document.hidden && $("forecast")) readPlace();
}, 300000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && $("forecast")) {
    readClub();
    readPlace();
  }
});
addEventListener("online", () => {
  readClub();
  if ($("forecast")) readPlace();
});
window.addEventListener("hashchange", () => location.reload());
