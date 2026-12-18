// 손님용 첫 화면 · 행사/지역 탐색 · 늦게까지 여는 가게 지도 · 길찾기
import { wordmark, foodPhoto, shopPhoto, haptic, icon as glyph } from "./brand.js?v=a1";
// 서울시 행사 자료에 섞인 전각 쉼표와 겹친 공백을 화면에서만 정리한다
const tidy = (t) => String(t || "").replace(/，\s*/g, ", ").replace(/\s{2,}/g, " ").trim();
const css = document.createElement("link");
css.rel = "stylesheet";
css.href = "/static/nearby.css?v=a1";
document.head.append(css);
// 손님이 고르고 보는 동네는 상권 자료와 카카오맵 가게 자료가 둘 다 있는 곳(build_night.py가 만드는 목록)과,
// 그 밖이라도 오늘 밤 연장한 가게가 있는 곳(extAreas). 목록을 못 받으면 121곳 그대로.
const servedReady = fetch("/static/area/index.json", { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : null))
  .catch(() => null);
await new Promise((r) => {
  css.onload = r;
  css.onerror = r;
});

const root = document.getElementById("root");
const notice = document.getElementById("notice");
const PHOTO = "/static/art/photo/event-lantern.webp";

const T = {
  ko: {
    title: "한 시간 더",
    h1: "오늘 밤,<br><em>한 시간 더</em><br>어디서 보낼까요?",
    lede: "행사가 끝난 뒤에도 영업 중인 가게와 마지막 주문 시각을 알려 드려요.",
    events: "행사로 찾기",
    eventsSub: (n) => (n ? `오늘 열린 축제·행사 ${n}개` : "서울 곳곳의 축제와 행사"),
    near: "내 주변에서 찾기",
    nearSub: "가까운 동네부터 보여 드려요",
    pick: "지역 직접 고르기",
    liveStrip: (n, a) => `${a} · 가게 ${n}곳`,
    evTitle: "어떤 행사에 가세요?",
    evSub: "",
    evSearch: "행사 이름이나 지역 검색",
    today: "오늘 진행 중",
    soon: "곧 열려요",
    found: "검색 결과",
    endsToday: "오늘 마지막 날",
    endsAt: (h) => `오늘 ${h}에 끝나요`,
    evUntil: (d) => `${d}까지`,
    evFrom: (d) => `${d} 시작`,
    noEv: "이 검색어로 찾은 행사가 없어요",
    noEvSub: "지역 이름(예: 종로, 성수, 이태원)으로 다시 찾아보세요.",
    noEvToday: "오늘 진행 중인 행사가 없어요",
    noEvTodaySub: "대신 가까운 지역에서 늦게 여는 가게를 찾아보세요.",
    nearTitle: "내 주변 동네",
    nearSub2: "",
    locate: "내 위치로 찾기",
    locating: "위치를 확인하는 중…",
    locateNote: "",
    denied: "위치를 쓸 수 없어 지역 목록을 보여 드려요",
    noArea: "찾는 지역이 없어요",
    moved: "고른 동네는 준비 중이라 가까운 동네를 보여 드려요",
    nearest: "가까운 순",
    pickTitle: "어느 동네로 갈까요?",
    pickSub: (n) => `서울 ${n}곳`,
    pickSearch: "동네나 역 이름으로 찾기",
    otherArea: "다른 동네 찾기",
    popular: "많이 찾는 곳",
    all: "전체 지역",
    streetOpen: "영업 중",
    extTag: "오늘 연장",
    extSub: (n) => (n ? ` · 그중 오늘 연장 ${n}곳` : ""),
    extLine: (n) => `그중 오늘 연장 ${n}곳`,
    notYet: (h) => `${h}에 열어요`,
    // 자정을 넘긴 연장(end > 1440)은 "오늘"이 아니라 "새벽"으로 쓴다
    extUntil: (h, r, late) => `${late ? "새벽" : "오늘"} ${h}까지 연장${r ? ` · 평소 ${r} 마감` : ""}`,
    extTo: (h) => `${h}까지 연장`,
    cats: { food: "음식점", cafe: "카페", bar: "술집", shop: "상점", culture: "문화·여가", other: "기타" },
    lastBy: { culture: "입장 마감", shop: "마감", other: "마감" },
    crowd: { 여유: "여유", 보통: "보통", "약간 붐빔": "약간 붐빔", 붐빔: "붐빔" },
    crowdNA: "실시간 혼잡도 준비 중",
    observed: (t) => `${t} 기준`,
    saved: (t) => `${t} 마지막 확인`,
    people: (a, b) => `약 ${a}–${b}명`,
    areaRoute: "이 지역 길찾기",
    share: "링크 복사",
    copied: "링크를 복사했어요",
    streets: "이용 가능한 가게",
    lastOrder: "마지막 주문",
    left: (m) => (m < 60 ? `${m}분 남음` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ""} 남음`),
    route: "길찾기",
    route2: "카카오맵",
    noStreet: "이 동네에 오늘 등록된 가게가 아직 없어요",
    noStreetSub: "다른 동네도 둘러보세요.",
    closed: "오늘 이 동네 영업이 모두 끝났어요",
    closedSub: "",
    otherStreets: "지금 영업 중인 가게가 있는 다른 동네",
    evHere: "이 동네 행사",
    shops: (n) => `이용 가능 ${n}곳`,
    back: "뒤로",
    home: "처음으로",
    foot: "혼잡도: 서울시 실시간 도시데이터 · 행사: 서울시 문화행사 정보 · 영업시간: 카카오맵",
    moreOpen: "그 밖에 영업 중인 가게",
    allOpen: "영업 중인 가게",
    showAll: (n) => `${n}곳 모두 보기`,
    km: "km",
    m: "m",
    openNow: "이용 가능한 가게",
    together: "같이 늦게까지 열어요",
    eachLast: "가게마다 마지막 주문 시각이 달라요",
    until: (h) => `${h}까지 영업`,
    allDay: "24시간 영업",
    groupStreet: "같이 여는 거리",
    arrive: "도착 시각",
    arriveNow: "지금 도착",
    arriveAt: (h) => `${h} 도착`,
    tooLate: "도착 전에 마감",
    mapLabel: "지도",
    allCats: "전체",
    offers: "혜택 가게",
    off: (n) => `${n}% 할인`,
    catLabel: "업종",
    noCat: "이 업종은 영업 중인 곳이 없어요",
    sheetToggle: "목록 펼치기·접기",
    evN: (n) => `행사 ${n}`,
  },
  en: {
    title: "One More Hour",
    h1: "Tonight,<br>where will you spend<br><em>one more hour?</em>",
    lede: "See which places stay open after the festival, and when they take last orders.",
    events: "Start from an event",
    eventsSub: (n) => (n ? `${n} event${n > 1 ? "s" : ""} today` : "Festivals and events across Seoul"),
    near: "Near me",
    nearSub: "Closest neighborhoods first",
    pick: "Choose a neighborhood",
    liveStrip: (n, a) => `${a} · ${n} place${n > 1 ? "s" : ""}`,
    evTitle: "Which event are you heading to?",
    evSub: "",
    evSearch: "Search events or areas",
    today: "Happening today",
    soon: "Coming up",
    found: "Results",
    endsToday: "Ends today",
    endsAt: (h) => `Ends at ${h} today`,
    evUntil: (d) => `Until ${d}`,
    evFrom: (d) => `Starts ${d}`,
    noEv: "No events match that search",
    noEvSub: "Try an area name such as Jongno, Seongsu or Itaewon. Korean names work best.",
    noEvToday: "No events today",
    noEvTodaySub: "Find places open late nearby instead.",
    nearTitle: "Neighborhoods near you",
    nearSub2: "",
    locate: "Use my location",
    locating: "Finding your location…",
    locateNote: "",
    denied: "Location unavailable. Pick a neighborhood instead.",
    noArea: "No matching neighborhoods",
    moved: "That area isn't available yet, so here's the closest one",
    nearest: "Closest first",
    pickTitle: "Which neighborhood?",
    pickSub: (n) => `${n} areas across Seoul`,
    pickSearch: "Search by area or station",
    otherArea: "Find another area",
    popular: "Popular",
    all: "All areas",
    streetOpen: "Open now",
    extTag: "Open late tonight",
    extSub: (n) => (n ? ` · ${n} open late tonight` : ""),
    extLine: (n) => `${n} open late tonight`,
    notYet: (h) => `Opens ${h}`,
    extUntil: (h, r) => `Open late until ${h}${r ? ` · usually closes ${r}` : ""}`,
    extTo: (h) => `Open late until ${h}`,
    cats: { food: "Restaurant", cafe: "Cafe", bar: "Bar", shop: "Shop", culture: "Culture", other: "Other" },
    lastBy: { culture: "Last entry", shop: "Closes", other: "Closes" },
    crowd: { 여유: "Quiet", 보통: "Moderate", "약간 붐빔": "Busy", 붐빔: "Crowded" },
    crowdNA: "Live crowd data coming soon",
    observed: (t) => `as of ${t}`,
    saved: (t) => `last checked ${t}`,
    people: (a, b) => `about ${a}–${b} people`,
    areaRoute: "Directions here",
    share: "Copy link",
    copied: "Link copied",
    streets: "Order now",
    lastOrder: "Last order",
    left: (m) => (m < 60 ? `${m} min left` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""} left`),
    route: "Directions",
    route2: "Kakao Map",
    noStreet: "No places listed here yet",
    noStreetSub: "Try another neighborhood.",
    closed: "Everything here has closed for tonight",
    closedSub: "",
    otherStreets: "Open elsewhere now",
    evHere: "Events here",
    shops: (n) => `${n} place${n > 1 ? "s" : ""}`,
    back: "Back",
    home: "Home",
    foot: "Crowds: Seoul real-time city data · Events: Seoul cultural events · Hours: Kakao Map",
    moreOpen: "Also open",
    allOpen: "Open",
    showAll: (n) => `Show all ${n}`,
    km: "km",
    m: "m",
    openNow: "Open now",
    together: "open late together",
    eachLast: "Last orders differ by place",
    until: (h) => `Open until ${h}`,
    allDay: "Open 24 hours",
    groupStreet: "Street open late",
    arrive: "Arrival time",
    arriveNow: "Arriving now",
    arriveAt: (h) => `Arrive ${h}`,
    tooLate: "Closes before you arrive",
    mapLabel: "map",
    allCats: "All",
    offers: "Offers",
    off: (n) => `${n}% off`,
    catLabel: "Category",
    noCat: "Nothing open in this category",
    sheetToggle: "Expand or collapse the list",
    evN: (n) => `${n} event${n > 1 ? "s" : ""}`,
  },
};
const POPULAR = ["POI006", "POI004", "POI007", "POI003", "POI002", "POI001", "POI005", "POI008"];
// 사장님 앱 하단 메뉴의 "손님 지도"로 들어온 경우(?from=merchant): 사장님 앱 하단 메뉴를 그대로 두고, 뒤로 가면 사장님 앱으로 돌아간다.
// 화면을 옮겨도 go()가 주소의 area만 바꾸므로 from=merchant는 주소에 남는다.
const fromMerchant = new URLSearchParams(location.search).get("from") === "merchant";
let ownArea = new URLSearchParams(location.search).get("area");

let lang = (() => {
  // 체험 무대처럼 언어를 정해 여는 경우(?lang=ko)
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "ko" || q === "en") return q;
  try {
    const v = localStorage.getItem("nb-lang");
    if (v === "ko" || v === "en") return v;
  } catch {}
  return (navigator.language || "ko").toLowerCase().startsWith("ko") ? "ko" : "en";
})();
const t = (k, ...a) => {
  const v = T[lang][k];
  return typeof v === "function" ? v(...a) : v;
};

const data = { places: {}, events: [], centers: {}, streets: null, streetsAt: 0, city: {}, kakao: {} };
let geo = null;
let photoOk = null;

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const enc = encodeURIComponent;
const name = (code) => data.places[code] || "";
const isCode = (c) => /^POI\d{3}$/.test(c || "");
// 이름 조회(data.places)는 121곳 그대로 두고, 고르거나 보여 주는 동네만 이 목록으로 거른다.
let served = null;
// 사장님 앱은 102개 동네에서 연장할 수 있다. 카카오맵 가게 자료가 없는 동네도 연장 가게가 있는 동안은 손님에게 보인다.
let extAreas = new Set();
const hasShops = (c) => isCode(c) && (!served || served.has(c));
const isServed = (c) => hasShops(c) || extAreas.has(c);
const areaCodes = () => Object.keys(data.places).filter(isServed);

const icon = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  arrow: '<svg class="nb-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  locate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  route: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-8-8 18-2-8z"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1"/><path d="M14 10a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/></svg>',
};

// ---------- time (KST) ----------
// 밤 날짜는 KST 06:00에 바뀐다(서버와 같은 규칙). day는 밤 날짜, minute은 그 날짜 0시부터 지난 분(360~1799)이라
// 토요일 00:30은 금요일 밤의 1470분이다. 행사 기간처럼 달력으로 보는 것은 date(KST 달력 날짜)를 쓴다.
function kst() {
  const now = Date.now() + 9 * 36e5,
    night = new Date(now - 6 * 36e5);
  return {
    day: night.toISOString().slice(0, 10),
    minute: night.getUTCHours() * 60 + night.getUTCMinutes() + 360,
    date: new Date(now).toISOString().slice(0, 10),
  };
}
// 자정을 넘긴 분은 24시를 접어 쓴다(1530 = 01:30). 자정에 끝나는 영업은 00:00이 아니라 24:00으로 쓴다
// (24시간 가게가 다음 날 자정까지 여는 2880도 24:00).
const hhmm = (m) => (m > 0 && m % 1440 === 0 ? "24:00" : `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
const dayNum = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;

function period(p) {
  const s = String(p || "");
  const full = [...s.matchAll(/(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g)].map(
    (m) => `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`,
  );
  if (!full.length) return null;
  let end = full[1] || full[0];
  if (full.length === 1) {
    const tail = s.slice(s.indexOf("~") + 1).match(/^\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
    if (s.includes("~") && tail) end = `${full[0].slice(0, 4)}-${tail[1].padStart(2, "0")}-${tail[2].padStart(2, "0")}`;
  }
  return { start: full[0], end: end < full[0] ? full[0] : end };
}

// ---------- data ----------
const getJSON = (u) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));

async function loadStreets() {
  try {
    const s = await getJSON("/api/streets");
    if (s && Array.isArray(s.streets)) {
      data.streets = s;
      data.streetsAt = Date.now();
      extAreas = new Set(liveStreets().map((x) => x.area).filter(isCode));
    }
  } catch {
    data.streets = data.streets || null;
  }
}
function liveStreets(area) {
  const s = data.streets;
  if (!s || !Array.isArray(s.streets)) return [];
  const today = kst();
  if (s.day && s.day !== today.day && Date.now() - data.streetsAt > 36e5) return [];
  const now = Number.isInteger(s.minute) ? s.minute + Math.floor((Date.now() - data.streetsAt) / 6e4) : today.minute;
  return s.streets
    .filter((x) => !area || x.area === area)
    .map((x) => ({
      ...x,
      now,
      shops: (x.shops || []).filter((p) => Number.isInteger(p.last) && p.last > now).sort((a, b) => a.last - b.last),
    }))
    .filter((x) => x.shops.length);
}
// 평소 영업은 문을 연 뒤부터 마지막 이용 시각 전까지, 연장은 마지막 주문 전까지 이용할 수 있다.
const isExt = (p) => p.mode === "solo" || p.mode === "group";
const avail = (p, at) => (isExt(p) || !Number.isInteger(p.start) ? at < p.last : p.start <= at && at < p.last);
// 도착 시각에 이용할 수 있는 가게를 먼저, 그 안에서는 마지막 이용 시각이 이른 순서로 둔다. 목록 번호와 지도 핀 번호가 같아야 한다.
function areaShops(code, at) {
  return liveStreets(code)
    .flatMap((s) => s.shops.map((p) => ({ ...p, street: s.title, group: !!s.groupConfirmed && isExt(p) })))
    .sort((a, b) => avail(b, at) - avail(a, at) || a.last - b.last)
    // 같은 가게(이름·주소)를 여러 휴대폰에서 따로 등록해도 손님 지도에는 한 번만 보인다
    .filter(
      (
        (seen) => (p) =>
          !seen.has((p.key = `${String(p.name).replace(/\s/g, "")}|${String(p.address || "").replace(/\s/g, "")}`)) && seen.add(p.key)
      )(new Set()),
    );
}
const catName = (p) => T[lang].cats[p.category] || T[lang].cats.food;
// 업종 필터: 연장 가게는 category(없으면 음식점으로 보여 주므로 food), 카카오 가게는 kind로 거른다.
const catOf = (p) => (T.ko.cats[p.category] ? p.category : "food");
const inCat = (c) => !state.cat || c === state.cat;
// 오늘 밤 혜택(연장 가게만): 할인율과 사장님이 적은 문구는 따로 오고, 한 줄로 이어 쓴다. "혜택" 칩은 이 가게들만 남긴다.
const OFFER = "offer";
const hasOffer = (p) => isExt(p) && (p.discount > 0 || !!p.perk);
const offerText = (p) => (hasOffer(p) ? [p.discount > 0 ? t("off", p.discount) : "", p.perk || ""].filter(Boolean).join(" · ") : "");
const offerLine = (p) => (hasOffer(p) ? `<span class="offer" style="color:var(--yellow);font-weight:700;font-size:13px;word-break:keep-all;overflow-wrap:anywhere">${esc(offerText(p))}</span>` : "");
const shopIn = (p) => (state.cat === OFFER ? hasOffer(p) : inCat(catOf(p)));
function arriveAt(code) {
  const now = liveStreets(code)[0]?.now ?? kst().minute;
  const offset = state.arrive || 0;
  return { now, arrive: offset ? Math.ceil(now / 5) * 5 + offset : now };
}
// 목록과 지도 핀은 같은 걸러진 목록을 쓴다. 번호도 걸러진 순서를 따른다.
const shownShops = (code, arrive) => areaShops(code, arrive).filter(shopIn);
const lastName = (p) => T[lang].lastBy[p.category] || t("lastOrder");
function streetsClosed() {
  const s = data.streets;
  if (!s) return false;
  const now = Number.isInteger(s.minute) ? s.minute + Math.floor((Date.now() - data.streetsAt) / 6e4) : kst().minute;
  return s.streets.length > 0 && !liveStreets().length;
}

function eventsFor(q) {
  const today = kst().date;
  const td = dayNum(today);
  const query = (q || "").trim().toLowerCase().replace(/\s+/g, "");
  const out = { today: [], soon: [] };
  for (const e of data.events) {
    if (!e || !e.name || !isServed(e.area)) continue;
    const hay = `${e.name}${e.place || ""}${name(e.area)}`.toLowerCase().replace(/\s+/g, "");
    if (query && !hay.includes(query)) continue;
    const p = period(e.period);
    const item = { ...e, p };
    if (!p) {
      if (query) out.today.push(item);
      continue;
    }
    if (p.start <= today && p.end >= today) {
      item.left = dayNum(p.end) - td;
      out.today.push(item);
    } else if (p.start > today && (dayNum(p.start) - td <= 30 || query)) {
      item.wait = dayNum(p.start) - td;
      out.soon.push(item);
    }
  }
  out.today.sort((a, b) => (a.left ?? 999) - (b.left ?? 999));
  out.soon.sort((a, b) => a.wait - b.wait);
  return out;
}

// ---------- shell ----------
function langToggle() {
  return `<div class="nb-lang" role="group" aria-label="Language">
    <button type="button" data-lang="ko" aria-pressed="${lang === "ko"}">한</button>
    <button type="button" data-lang="en" aria-pressed="${lang === "en"}">EN</button></div>`;
}
function topbar(back = true) {
  return `<div class="nb-top">
    ${back ? `<button class="nb-back" type="button" data-back aria-label="${t("back")}">${icon.back}</button>` : ""}
    ${wordmark("/map", 'data-home')}
    <span class="nb-sp"></span>${langToggle()}</div>`;
}
function ownerTabs() {
  return `<nav class="nb-tabs" aria-label="하단 메뉴">
    <a href="/merchant">${glyph("moon", 22, 1.8)}오늘 밤</a>
    <a href="/map?${isCode(ownArea) ? `area=${ownArea}&` : ""}from=merchant" aria-current="page" data-own-map>${glyph("pin", 22, 1.8)}손님 지도</a>
    <a href="/merchant#settle">${glyph("receipt", 22, 1.8)}매출 기록</a>
    <a href="/merchant#myshop">${glyph("store", 22, 1.8)}내 가게</a></nav>`;
}
function photo() {
  return photoOk === false ? "" : `<img class="nb-photo" src="${PHOTO}" alt="" decoding="async" fetchpriority="high">`;
}
function wirePhoto(box) {
  const img = box.querySelector(".nb-photo");
  if (!img) return box.classList.add("nophoto");
  const ok = () => {
    photoOk = true;
    requestAnimationFrame(() => box.classList.add("ready"));
  };
  const bad = () => {
    photoOk = false;
    box.classList.add("nophoto");
  };
  if (img.complete) (img.naturalWidth ? ok : bad)();
  else {
    img.addEventListener("load", ok, { once: true });
    img.addEventListener("error", bad, { once: true });
  }
}
function toast(msg) {
  if (!notice) return;
  notice.textContent = msg;
  notice.classList.add("show");
  clearTimeout(toast.h);
  toast.h = setTimeout(() => notice.classList.remove("show"), 2600);
}
function distance(a, b) {
  const r = Math.PI / 180;
  const dl = (b[0] - a[0]) * r;
  const dn = (b[1] - a[1]) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const kmText = (d) =>
  d < 1 ? `${Math.round(d * 100) * 10}<small>${t("m")}</small>` : `${d < 10 ? d.toFixed(1) : Math.round(d)}<small>${t("km")}</small>`;

// ---------- routing ----------
let state = { view: "home" };
function go(next, replace = false) {
  state = next;
  const url = new URL(location.href);
  url.searchParams.delete("area");
  if (next.view === "area") url.searchParams.set("area", next.area);
  history[replace ? "replaceState" : "pushState"]({ nb: next }, "", url.pathname + url.search);
  render();
  window.scrollTo(0, 0);
}
addEventListener("popstate", (e) => {
  state = e.state?.nb || initial();
  render();
});
function initial() {
  const a = new URLSearchParams(location.search).get("area");
  return isCode(a) ? { view: "area", area: a, entry: true } : { view: "home" };
}

// ---------- views ----------
function home() {
  const live = liveStreets().filter((s) => isServed(s.area));
  const todayN = eventsFor("").today.length;
  const areas = [...new Set(live.map((s) => s.area))];
  const strip = live.length
    ? `<button class="nb-live" type="button" data-area="${esc(areas[0])}"><span>${esc(
        t("liveStrip", live.filter((x) => x.area === areas[0]).reduce((n, x) => n + x.shops.length, 0), name(areas[0]) || "서울"),
      )}</span>${icon.arrow}</button>`
    : "";
  return `<section class="nb-hero">${photo()}${topbar(false)}
    <div class="nb-hero-body">
      <h1>${t("h1")}</h1>
      <p class="nb-lede">${esc(t("lede"))}</p>
      <div class="nb-choices">
        <button class="nb-find" type="button" data-find>${icon.search}<span>${esc(t("pickSearch"))}</span></button>
        <button class="nb-choice primary" type="button" data-go="events">
          <span><b>${esc(t("events"))}</b><small>${esc(t("eventsSub", todayN))}</small></span>${icon.arrow}
        </button>
        <button class="nb-choice" type="button" data-go="near">
          <span><b>${esc(t("near"))}</b><small>${esc(t("nearSub"))}</small></span>${icon.arrow}
        </button>
      </div>
      ${strip}
    </div></section>`;
}

const evDate = (d) =>
  lang === "ko" ? `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일` : `${new Date(d + "T00:00:00").toLocaleString("en", { month: "short" })} ${+d.slice(8, 10)}`;
function evCard(e) {
  const p = e.p;
  // 끝나는 날짜(오늘 끝나면 끝나는 시각)와 시작 날짜를 그대로 적는다.
  const when =
    e.left === 0
      ? `<span class="nb-tag hot">${esc(e.end ? t("endsAt", e.end) : t("endsToday"))}</span>`
      : e.left != null
        ? `<span class="nb-tag">${esc(t("evUntil", evDate(p.end)))}</span>`
        : e.wait != null
          ? `<span class="nb-tag">${esc(t("evFrom", evDate(p.start)))}</span>`
          : "";
  const near = e.area ? liveStreets(e.area).reduce((n, x) => n + x.shops.length, 0) : 0;
  const alley = near ? `<span class="nb-tag hot">${esc(t("shops", near))}</span>` : "";
  return `<button class="nb-ev" type="button" data-area="${esc(e.area)}" data-ev="${esc(e.name)}">
    <span class="nb-ev-t"><b>${esc(tidy(e.name))}</b><span>${esc([tidy(e.place), name(e.area)].filter(Boolean).join(" · "))}</span>
      ${when || alley ? `<span class="nb-tags">${when}${alley}</span>` : ""}</span>${icon.arrow}</button>`;
}
function eventsList(q) {
  const r = eventsFor(q);
  if (!r.today.length && !r.soon.length) {
    return empty(q ? t("noEv") : t("noEvToday"), q ? t("noEvSub") : t("noEvTodaySub"), q ? "" : `<button class="nb-btn seoul" type="button" data-go="near">${icon.locate}${esc(t("near"))}</button>`);
  }
  let h = "";
  if (r.today.length) h += `<div class="nb-sec">${esc(q ? t("found") : t("today"))} <span class="num">${r.today.length}</span></div><div class="nb-list two">${r.today.slice(0, 60).map(evCard).join("")}</div>`;
  if (r.soon.length) h += `<div class="nb-sec">${esc(t("soon"))} <span class="num">${r.soon.length}</span></div><div class="nb-list two">${r.soon.slice(0, 30).map(evCard).join("")}</div>`;
  return h;
}
function events() {
  return `<section class="nb-page">${topbar()}<div class="nb-wrap">
    <h1 class="nb-title">${esc(t("evTitle"))}</h1>${t("evSub") ? `<p class="nb-sub">${esc(t("evSub"))}</p>` : ""}
    <label class="nb-search">${icon.search}<input type="search" data-q="events" placeholder="${esc(t("evSearch"))}" value="${esc(state.q || "")}" autocomplete="off" enterkeyhint="search" aria-label="${esc(t("evSearch"))}"></label>
    <div data-results>${eventsList(state.q)}</div>
    <p class="nb-foot">${esc(t("foot"))}</p></div></section>`;
}

function empty(title, sub, extra = "") {
  return `<div class="nb-empty"><b>${esc(title)}</b>${sub ? `<p>${esc(sub)}</p>` : ""}${extra}</div>`;
}
function areaRow(code, d) {
  const live = liveStreets(code);
  const n = live.reduce((a, x) => a + x.shops.length, 0);
  const tag = live.some((x) => x.groupConfirmed) ? t("groupStreet") : live.some((x) => x.shops.some(isExt)) ? t("extTag") : n ? t("shops", n) : "";
  return `<button class="nb-area" type="button" data-area="${esc(code)}">
    <span><b>${esc(name(code))}</b>${tag ? `<span class="nb-tag hot">${esc(tag)}</span>` : ""}</span>
    ${d != null ? `<span class="km num">${kmText(d)}</span>` : icon.arrow}</button>`;
}
function near() {
  let body;
  if (geo) {
    const rows = Object.entries(data.centers)
      .filter(([c, p]) => data.places[c] && isServed(c) && Array.isArray(p))
      .map(([c, p]) => [c, distance(geo, p)])
      .sort((a, b) => a[1] - b[1])
      .slice(0, 8);
    body = `<div class="nb-sec">${esc(t("nearest"))}</div><div class="nb-list">${rows.map(([c, d]) => areaRow(c, d)).join("")}</div>`;
  } else {
    body = `<div class="nb-locate"><button class="nb-btn seoul" type="button" data-locate>${icon.locate}${esc(t("locate"))}</button>${t("locateNote") ? `<p>${esc(t("locateNote"))}</p>` : ""}</div>
      <div class="nb-sec">${esc(t("popular"))}</div><div class="nb-chips">${popularChips()}</div>`;
  }
  return `<section class="nb-page">${topbar()}<div class="nb-wrap">
    <h1 class="nb-title">${esc(t("nearTitle"))}</h1>${t("nearSub2") ? `<p class="nb-sub">${esc(t("nearSub2"))}</p>` : ""}${body}
    <button class="nb-pick" type="button" data-go="pick" style="color:var(--nb-dim)">${esc(t("pick"))} →</button></div></section>`;
}
function popularChips() {
  return POPULAR.filter((c) => data.places[c] && isServed(c))
    .map((c) => `<button class="nb-chip" type="button" data-area="${c}">${esc(name(c).replace(/\s*관광특구$/, ""))}</button>`)
    .join("");
}
function pickList(q) {
  const query = (q || "").trim().replace(/\s+/g, "").toLowerCase();
  const codes = areaCodes()
    .filter((c) => !query || name(c).replace(/\s+/g, "").toLowerCase().includes(query))
    .sort((a, b) => (liveStreets(b).length > 0) - (liveStreets(a).length > 0) || name(a).localeCompare(name(b), "ko"));
  if (!codes.length) return empty(t("noArea"), "");
  return `<div class="nb-sec">${esc(query ? t("found") : t("all"))} <span class="num">${codes.length}</span></div><div class="nb-list two">${codes.map((c) => areaRow(c)).join("")}</div>`;
}
function pick() {
  return `<section class="nb-page">${topbar()}<div class="nb-wrap">
    <h1 class="nb-title">${esc(t("pickTitle"))}</h1><p class="nb-sub">${esc(t("pickSub", areaCodes().length))}</p>
    <label class="nb-search">${icon.search}<input type="search" data-q="pick" placeholder="${esc(t("pickSearch"))}" value="${esc(state.q || "")}" autocomplete="off" aria-label="${esc(t("pickSearch"))}"></label>
    ${state.q ? "" : `<div class="nb-chips" style="margin-bottom:6px">${popularChips()}</div>`}
    <div data-results>${pickList(state.q)}</div></div></section>`;
}

const LV = { 여유: "var(--nb-ok)", 보통: "var(--nb-mid)", "약간 붐빔": "var(--nb-busy)", 붐빔: "var(--nb-full)" };
function compact(n) {
  if (!Number.isFinite(n)) return "";
  if (lang === "ko") return n >= 10000 ? `${(n / 10000).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, "")}만` : n.toLocaleString("ko");
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, "")}k` : String(n);
}
function crowd(code) {
  const c = data.city[code];
  if (c === undefined) return `<div class="nb-crowd"><span class="nb-skel"></span></div>`;
  const lv = c && c.level;
  if (!c || !lv || !T[lang].crowd[lv] || c.status === "unavailable" || c.status === "empty") {
    return `<div class="nb-crowd"><span class="nb-level"><i></i>${esc(t("crowdNA"))}</span></div>`;
  }
  let when = "";
  if (c.observed) {
    const d = new Date(c.observed);
    if (!isNaN(d)) {
      const s = d.toLocaleTimeString("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" });
      when = c.status === "saved" ? t("saved", s) : t("observed", s);
    }
  }
  const ppl = Number.isFinite(c.low) && Number.isFinite(c.high) ? t("people", compact(c.low), compact(c.high)) : "";
  return `<div class="nb-crowd"><span class="nb-level" style="--lv:${LV[lv]}"><i></i>${esc(T[lang].crowd[lv])}</span>
    ${ppl ? `<span class="num">${esc(ppl)}</span>` : ""}${when ? `<span class="num">${esc(when)}</span>` : ""}</div>`;
}
function routeLink(p) {
  const q = enc(`${p.name} ${p.address || ""}`.trim());
  const has = Number.isFinite(p.lat) && Number.isFinite(p.lng);
  if (lang === "en") return has ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}` : `https://www.google.com/maps/search/?api=1&query=${q}`;
  return has ? `https://map.kakao.com/link/to/${enc(p.name)},${p.lat},${p.lng}` : `https://map.kakao.com/link/search/${q}`;
}
function shopRow(p, n, arrive) {
  const left = p.last - arrive;
  const late = !avail(p, arrive);
  const before = late && left > 0;
  return `<article class="nb-shop${late ? " late" : ""}" data-shop="${esc(p.id ?? n)}">
    <span class="nb-thumb"><img src="${esc(shopPhoto(p))}" alt="" loading="lazy"><i>${n}</i></span>
    <div class="nb-shop-t"><b>${esc(p.name)}</b>${p.menu ? `<span class="menu">${esc(p.menu)}</span>` : ""}${offerLine(p)}<span class="until">${esc(catName(p))} · ${isExt(p) ? esc(t("extUntil", hhmm(p.end), Number.isInteger(p.regularEnd) ? hhmm(p.regularEnd) : "", p.end > 1440)) : Number.isInteger(p.end) ? esc(t("until", hhmm(p.end))) : ""}${isExt(p) ? `<i>${esc(t(p.group ? "groupStreet" : "extTag"))}</i>` : ""}</span>${p.address ? `<span class="addr">${esc(p.address)}</span>` : ""}</div>
    <div class="nb-last${!late && left <= 15 ? " soon" : ""}"><small>${esc(lastName(p))}</small><b class="num">${hhmm(p.last)}</b><span>${before ? esc(t("notYet", hhmm(p.start))) : late ? esc(t("tooLate")) : esc(t("left", left))}</span></div>
    <a class="nb-go" href="${routeLink(p)}" target="_blank" rel="noopener" aria-label="${esc(t("route"))} · ${esc(p.name)}">${icon.route}</a>
  </article>`;
}
// 동네 반경 안 가게의 카카오맵 영업시간. 앱에 등록한 가게와 이름이 같으면 뺀다.
async function loadKakao(code) {
  if (data.kakao[code] !== undefined || !hasShops(code)) return;
  data.kakao[code] = null;
  try {
    data.kakao[code] = await getJSON(`/static/shops/${enc(code)}.json`);
  } catch {}
  if (data.kakao[code] && state.view === "area" && state.area === code) render(true);
}
// 카카오 영업시간은 요일(0=월)별 [여는 분, 닫는 분]이고 닫는 분은 1440을 넘을 수 있다(1740 = 다음 날 05:00).
// at은 밤 날짜 기준 분이라 그날 요일의 영업시간에 바로 견주고, 전날 영업이 이어지거나(아침) 다음 날 영업이
// 새벽에 시작하는 경우(at >= 1440)도 본다. 돌려주는 닫는 시각도 밤 날짜 기준 분이다.
function nightWeekday() {
  const day = kst().day;
  return (new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10))).getUTCDay() + 6) % 7;
}
function kakaoClose(p, wd, at) {
  for (const k of [0, -1, 1]) {
    const h = p.hours[(wd + k + 7) % 7],
      m = at - 1440 * k;
    if (h && h[0] <= m && m < h[1]) return h[1] + 1440 * k;
  }
  return null;
}
function kakaoOpen(code, at, skip) {
  const d = data.kakao[code];
  if (!d) return [];
  const wd = nightWeekday();
  const names = new Set(skip.map((p) => String(p.name).replace(/\s/g, "")));
  return d.shops
    .map((p) => {
      const close = kakaoClose(p, wd, at);
      // 0시부터 24시까지로 적힌 가게는 24시간 영업이다. 닫는 시각만 적으면 새벽에 "24:00까지"로 잘못 읽힌다.
      const allDay = close != null && close % 1440 === 0 && Object.values(p.hours || {}).some((h) => h && h[0] === 0 && h[1] - h[0] >= 1440);
      return close == null ? null : { ...p, close, allDay };
    })
    .filter((p) => p && !names.has(String(p.name).replace(/\s/g, "")))
    .sort((a, b) => b.close - a.close || a.name.localeCompare(b.name, "ko"));
}
const kakaoKind = { food: "food", bar: "bar", cafe: "cafe", shop: "shop", culture: "culture" };
const kakaoCat = (p) => kakaoKind[p.kind] || "other";
// "전체"와 지금 목록에 있는 업종만 칩으로 둔다. 고른 업종은 목록에서 사라져도 칩을 남겨 되돌릴 수 있게 한다.
// "혜택" 칩은 혜택 있는 연장 가게가 있을 때만 "전체" 바로 뒤에 둔다.
function catChips(present, offers) {
  const have = new Set(present);
  const keys = Object.keys(T[lang].cats).filter((k) => have.has(k) || k === state.cat);
  const perk = offers || state.cat === OFFER;
  if (keys.length + (perk ? 1 : 0) < 2 && !state.cat) return "";
  const chip = (k, label) => `<button class="nb-chip" type="button" data-cat="${k}" aria-pressed="${(state.cat || "") === k}">${esc(label)}</button>`;
  return `<div class="nb-cats" role="group" aria-label="${esc(t("catLabel"))}">${chip("", t("allCats"))}${perk ? chip(OFFER, t("offers")) : ""}${keys.map((k) => chip(k, T[lang].cats[k])).join("")}</div>`;
}
function kakaoRow(p) {
  const pic = p.img || shopPhoto({ category: kakaoKind[p.kind] || "food", menu: p.menu });
  // 줄을 누르면 지도에서 그 가게 점을 보여 준다(data-kakao).
  return `<article class="nb-other" data-kakao="${esc(p.id)}">
    <span class="nb-thumb sm"><img src="${esc(pic)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>
    <div class="nb-shop-t"><b>${esc(p.name)}</b><span class="until">${esc(p.type || "")}${p.type ? " · " : ""}${esc(p.allDay ? t("allDay") : t("until", hhmm(p.close)))}</span></div>
    <a class="nb-go" href="https://place.map.kakao.com/${esc(p.id)}" target="_blank" rel="noopener" aria-label="${esc(p.name)}">${icon.route}</a>
  </article>`;
}
// 도착 시각은 지금부터 6시간 안에서, 그 시각에 문 연 가게가 있을 때만 고를 수 있다(밤 날짜가 끝나는 06:00 전까지).
const ARRIVE = [0, 10, 20, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360];
function arriveOptions(now, openAt) {
  const base = Math.ceil(now / 5) * 5;
  return ARRIVE.filter((d) => !d || d === state.arrive || (base + d < 1800 && openAt(base + d)))
    .map((d) => {
      const m = d === 0 ? now : base + d;
      return `<option value="${d}" ${state.arrive === d || (!state.arrive && d === 0) ? "selected" : ""}>${d === 0 ? esc(t("arriveNow")) : esc(t("arriveAt", hhmm(m)))}</option>`;
    })
    .join("");
}
function dedupe(list) {
  const seen = new Set();
  return list.filter((e) => {
    const k = String(e?.name || "").replace(/[\s　,，.·]/g, "");
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
function todayEvents(code) {
  const today = kst().date;
  return dedupe([...(data.city[code]?.events || []), ...data.events.filter((e) => e.area === code)])
    .map((e) => ({ ...e, p: period(e.period), area: code }))
    .filter((e) => !e.p || (e.p.start <= today && e.p.end >= today));
}
function area() {
  const code = state.area;
  const others = liveStreets().filter((s) => s.area !== code);
  const otherAreas = [...new Set(others.map((s) => s.area))].filter((c) => data.places[c] && isServed(c));
  const nm = name(code) || code;
  const today = kst().date;
  const evs = todayEvents(code).map((e) => ({ ...e, left: e.p ? dayNum(e.p.end) - dayNum(today) : undefined }));
  const { now, arrive } = arriveAt(code);
  const all = areaShops(code, arrive);
  const allExtra = kakaoOpen(code, arrive, all);
  const shops = all.filter(shopIn);
  const extra = allExtra.filter((p) => inCat(kakaoCat(p)));
  const chips = catChips([...all.map(catOf), ...allExtra.map(kakaoCat)], all.some(hasOffer));
  const open = shops.filter((p) => avail(p, arrive)).length;
  const ext = shops.filter((p) => avail(p, arrive) && isExt(p)).length;
  const unit = lang === "ko" ? "곳" : "";
  const kakao = data.kakao[code]?.shops || [],
    wd = nightWeekday();
  const openAt = (m) => all.some((p) => avail(p, m)) || kakao.some((p) => kakaoClose(p, wd, m) != null);
  const select = `<label class="nb-arrive"><span class="sr">${esc(t("arrive"))}</span><select data-arrive>${arriveOptions(now, openAt)}</select></label>`;
  const extraHead = (top) =>
    `<div class="nb-sheet-head${top ? "" : " nb-other-head"}"><div><h2>${esc(t(all.length ? "moreOpen" : "allOpen"))} <b class="num">${extra.length}</b>${unit}</h2></div>${top ? select : ""}</div>`;
  const extraRows = extra.length
    ? `<div class="nb-others">${extra.slice(0, state.allOthers ? extra.length : 6).map(kakaoRow).join("")}</div>
      ${extra.length > 6 && !state.allOthers ? `<button class="nb-btn nb-more" type="button" data-all-others>${esc(t("showAll", extra.length))}</button>` : ""}`
    : "";
  const none = !shops.length && !extra.length ? `<p class="nb-none">${esc(t("noCat"))}</p>` : "";
  // 시트 머리(제목 줄, 도착 시각, 업종 칩)는 고정하고 그 아래 목록만 스크롤한다.
  let head = "",
    list;
  if (all.length) {
    head = `<div class="nb-sheet-head">
        <div><h2>${esc(t("openNow"))} <b class="num">${open}</b>${unit}</h2>
        ${ext ? `<p>${esc(t("extLine", ext))}</p>` : ""}</div>${select}
      </div>${chips}`;
    list = (shops.length ? `<div class="nb-shops">${shops.map((p, i) => shopRow(p, i + 1, arrive)).join("")}</div>` : none) + (extra.length ? extraHead(false) + extraRows : "");
  } else if (allExtra.length) {
    head = extraHead(true) + chips;
    list = extraRows || none;
  } else if (data.streets && streetsClosed()) list = empty(t("closed"), t("closedSub"));
  else list = empty(t("noStreet"), t("noStreetSub"), otherAreas.length ? "" : `<button class="nb-btn" type="button" data-go="events">${esc(t("events"))}</button>`);
  return `<section class="nb-area-view">
    <div class="nb-mapwrap"><div id="nb-map" class="nb-map" aria-label="${esc(nm)} ${esc(t("mapLabel"))}"></div>
      <div class="nb-mapbar">${topbar()}</div>
      <div class="nb-place"><h1><button class="nb-place-name" type="button" data-find="area" aria-label="${esc(nm)} · ${esc(t("otherArea"))}">${esc(nm)}${glyph("down", 24, 2.6)}</button></h1>${crowd(code)}</div>
    </div>
    <div class="nb-sheet">
      <div class="nb-sheet-top"><button class="nb-grab" type="button" data-grab aria-label="${esc(t("sheetToggle"))}"></button>${head}</div>
      <div class="nb-sheet-body" data-area="${esc(code)}">
      ${list}
      ${otherAreas.length && !all.length ? `<div class="nb-sec">${esc(t("otherStreets"))}</div><div class="nb-list">${otherAreas.map((c) => areaRow(c)).join("")}</div>` : ""}
      <div class="nb-actions">
        <button class="nb-btn" type="button" data-share>${icon.link}${esc(t("share"))}</button>
      </div>
      ${evs.length ? `<div class="nb-sec">${esc(t("evHere"))} <span class="num">${evs.length}</span></div><div class="nb-list">${evs.slice(0, 8).map(evCard).join("")}</div>` : ""}
      <p class="nb-foot">${esc(t("foot"))}</p>
    </div></div></section>`;
}

/* ---------- 지도 (Leaflet + CARTO 다크 타일, 앱 안에 내장) ---------- */
// build_map.py가 만든 오프라인 골목 지도: 중심에서 경도 1° = 140000, 위도 1° = 176500 (1000×1000)
const OFFLINE = [
  { src: "/static/map/jongno.svg", lat: 37.57238, lon: 126.98952 },
  { src: "/static/map/seongsu.svg", lat: 37.546674, lon: 127.052927 },
].map((o) => ({ ...o, b: [[o.lat - 500 / 176500, o.lon - 500 / 140000], [o.lat + 500 / 176500, o.lon + 500 / 140000]] }));
let map = null;
let respot = null;
// 지도 위 층: 연장 가게 핀, 카카오맵으로 본 문 연 가게 점, 점을 누르면 뜨는 이름표.
// 같은 동네를 다시 그릴 때(업종·도착 시각·언어·자료 갱신)는 지도를 그대로 두고 이 층만 바꾼다.
let mapView = null;
// 문 연 가게 점: 연장 가게 핀(노란 번호)보다 작고 조용하게. 고른 점은 크게, 노란 테두리로.
// 저녁에는 한 동네에 400곳 넘게 열려 있으므로 지도를 멀리 볼수록, 점이 많을수록 작게 그린다(지름 6~12px).
const DOT = { weight: 1, color: "#0A1020", opacity: 0.7, fillColor: "#D9CDB4", fillOpacity: 0.55 };
const DOT_ON = { weight: 2.5, color: "#FE9C00", opacity: 1, fillColor: "#FFFFFF", fillOpacity: 1 };
const dotR = (z) => (z >= 18 ? 5 : z >= 17 ? 4 : z >= 16 ? 3.5 : 3) + (mapView?.few ? 1 : 0);
const dotStyle = (on) => ({ ...(on ? DOT_ON : DOT), ...(mapView?.few && !on ? { fillOpacity: 0.7 } : {}), radius: dotR(map?.getZoom()) + (on ? 3 : 0) });
const hover = matchMedia("(hover: hover)");
// 화면을 연달아 그려도 Leaflet은 한 번만 받는다(두 번 받으면 window.L이 바뀌어 지도와 층이 서로 다른 사본을 쓴다).
let leafletP = null;
function leaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletP ||= new Promise((ok, bad) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/static/vendor/leaflet/leaflet.css";
    document.head.append(link);
    const sc = document.createElement("script");
    sc.src = "/static/vendor/leaflet/leaflet.js";
    sc.onload = () => ok(window.L);
    sc.onerror = (e) => {
      leafletP = null;
      bad(e);
    };
    document.head.append(sc);
  });
  return leafletP;
}
async function drawMap() {
  const el = root.querySelector("#nb-map");
  if (!el) return;
  let Lf;
  try {
    Lf = await leaflet();
  } catch {
    return el.classList.add("nomap");
  }
  if (!el.isConnected) return;
  // render()가 같은 동네의 지도를 옮겨 붙였으면 핀과 점만 다시 그린다.
  if (map && map.getContainer() === el && mapView?.area === state.area) map.invalidateSize();
  else buildMap(Lf, el);
  drawLayers();
}
function buildMap(Lf, el) {
  map?.remove();
  const code = state.area;
  // 동네 화면은 이제 페이지가 스크롤되지 않으므로 휠로 지도를 확대·축소한다.
  map = Lf.map(el, { zoomControl: false, attributionControl: true, scrollWheelZoom: true, preferCanvas: false });
  // 가게 점은 수백 개라 캔버스 한 장에 그린다. 손가락으로 누를 때는 점 둘레를 넉넉히 잡는다.
  const v = (mapView = {
    Lf,
    area: code,
    offline: new Set(),
    pins: null,
    dots: null,
    canvas: Lf.canvas({ padding: 0.3, tolerance: hover.matches ? 3 : 8 }),
    byId: new Map(),
    tip: Lf.tooltip({ direction: "top", offset: [0, -9], className: "nb-tip", opacity: 1 }),
    tipId: null,
    pinId: null,
    fitKey: "",
    moved: false,
    fitting: false,
  });
  // OpenStreetMap 타일 서버는 Referer가 없는 요청에 '접근 차단' 그림을 돌려준다. 페이지는 no-referrer이므로
  // 타일 요청에만 사이트 주소(경로 없이)를 보낸다.
  const tiles = Lf.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "© OpenStreetMap",
    referrerPolicy: "strict-origin-when-cross-origin",
  }).addTo(map);
  // 외부 지도 타일이 막혀도 종로·성수는 미리 그려 둔 골목 지도를 바탕으로 깐다(타일 아래 층, drawLayers가 깐다).
  map.createPane("offline").style.zIndex = 150;
  // 바탕 지도가 없는 동네에서 타일이 하나도 오지 않으면 빈 지도와 핀만 남기지 않고 목록을 먼저 보여 준다.
  let got = 0,
    lost = 0;
  tiles.on("tileload", () => got++);
  tiles.on("tileerror", () => {
    if (++lost >= 4 && !got && !v.offline.size && !el.closest(".nb-mapwrap")?.classList.contains("tiles-off")) {
      el.closest(".nb-mapwrap")?.classList.add("tiles-off");
      placeSheet();
    }
  });
  // 다른 동네 이름표는 가게 핀 아래 층에 둔다.
  map.createPane("areas").style.zIndex = 590;
  const spots = Lf.layerGroup().addTo(map);
  respot = () => drawSpots(Lf, spots);
  map.on("moveend", respot);
  if (geo) Lf.marker(geo, { icon: Lf.divIcon({ className: "nb-me", iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false }).addTo(map);
  v.pins = Lf.layerGroup().addTo(map);
  v.dots = Lf.layerGroup().addTo(map);
  // 손님이 지도를 끌거나 확대한 뒤에는 업종·도착 시각을 바꿔도 지도를 다시 맞추지 않는다.
  map.on("movestart", () => {
    if (!v.fitting) v.moved = true;
  });
  map.on("click", () => closeTip());
  map.on("zoomend", () => {
    for (const [id, d] of v.byId) if (!d.pin) d.mk.setStyle(dotStyle(id === v.tipId));
  });
}
// 지도 아래쪽에서 동네 이름과 목록(휴대폰은 시트)이 덮는 높이
function mapCover(h) {
  const cover = narrow.matches ? (root.querySelector(".nb-sheet")?.offsetHeight || 0) + 96 : Math.round(h * 0.46);
  return Math.min(cover, h - 160);
}
function drawLayers() {
  const v = mapView;
  if (!map || !v) return;
  const { Lf } = v;
  const code = state.area;
  const center = data.centers[code];
  const { arrive } = arriveAt(code);
  const shops = shownShops(code, arrive);
  // 목록의 "그 밖에 문 연 가게"와 같은 가게: 도착 시각에 열려 있고, 고른 업종에 맞는 곳
  const dots = kakaoOpen(code, arrive, areaShops(code, arrive)).filter((p) => inCat(kakaoCat(p)) && Number.isFinite(p.lat) && Number.isFinite(p.lon));
  // 동네 중심이나 핀이 미리 그려 둔 골목 지도 범위 안이면 그 지도를 한 번만 깐다.
  for (const o of OFFLINE) {
    if (v.offline.has(o.src)) continue;
    const ins = [center, ...shops.map((p) => [p.lat, p.lng])].some((x) => x && x[0] > o.b[0][0] && x[0] < o.b[1][0] && x[1] > o.b[0][1] && x[1] < o.b[1][1]);
    if (!ins) continue;
    v.offline.add(o.src);
    Lf.imageOverlay(o.src, o.b, { pane: "offline", interactive: false }).addTo(map);
  }
  v.pins.clearLayers();
  v.dots.clearLayers();
  v.byId.clear();
  // 번호 핀과 가게 점은 같은 이름표를 쓴다. 마우스를 올리면 띄우고, 누르면 고정한다(휴대폰은 누를 때 뜬다).
  const tipOn = (mk, id) => {
    if (!hover.matches) return;
    mk.on("mouseover", () => showTip(id));
    mk.on("mouseout", () => (v.pinId ? showTip(v.pinId) : closeTip()));
  };
  const pts = [];
  shops.forEach((p, i) => {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
    const late = !avail(p, arrive);
    const id = "pin:" + (p.id ?? i);
    const mk = Lf.marker([p.lat, p.lng], {
      icon: Lf.divIcon({ className: "nb-pin" + (late ? " late" : ""), html: `<span>${i + 1}</span>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
      zIndexOffset: late ? -100 : 100 - i,
    }).addTo(v.pins);
    mk.getElement()?.setAttribute("aria-label", `${i + 1}. ${p.name}`);
    mk.on("click", () => {
      showTip(id, true);
      revealDot(id, 170);
      focusShop(i);
    });
    tipOn(mk, id);
    v.byId.set(id, { p, mk, pin: true });
    pts.push([p.lat, p.lng]);
  });
  v.few = dots.length < 150;
  for (const p of dots) {
    const id = String(p.id);
    const mk = Lf.circleMarker([p.lat, p.lon], { ...dotStyle(false), renderer: v.canvas, bubblingMouseEvents: false }).addTo(v.dots);
    mk.on("click", () => pickDot(id));
    tipOn(mk, id);
    v.byId.set(id, { p, mk });
  }
  // 눌러 둔 이름표는 그 가게가 아직 목록에 있으면 남기고(언어가 바뀌었으면 글만 바꾼다), 빠졌으면 닫는다.
  if (v.pinId && v.byId.has(v.pinId)) showTip(v.pinId, true);
  else closeTip();
  // 지도 아래쪽은 동네 이름과 목록이 덮으므로 핀과 점은 보이는 위쪽에 펼친다. 휴대폰에서는 시트가 지도 위에 얹힌다.
  // 연장 가게가 있으면 핀에 맞추고, 없으면 동네 중심과 그 둘레(1.2km 안) 가게 점에 맞춘다. 멀리 떨어진 점 하나 때문에 서울 전체로 물러나지 않게 한다.
  const near = center ? dots.filter((p) => distance(center, [p.lat, p.lon]) <= 1.2).map((p) => [p.lat, p.lon]) : [];
  const key = pts.length ? `pins:${pts.join(";")}` : near.length ? "dots" : center ? "center" : "seoul";
  // 맞추는 이동은 애니메이션 없이 한다(애니메이션 확대는 다음 프레임에 movestart가 나서 손님이 옮긴 것으로 잘못 본다).
  if (key !== v.fitKey && !v.moved) {
    v.fitKey = key;
    v.fitting = true;
    const box = map.getContainer();
    const h = box.clientHeight || 400;
    const bottom = mapCover(h);
    const pad = { paddingTopLeft: [44, 72], paddingBottomRight: [44, bottom], animate: false };
    if (pts.length) map.fitBounds(Lf.latLngBounds(pts), { ...pad, maxZoom: 18 });
    else if (near.length) {
      map.fitBounds(Lf.latLngBounds([center, ...near]), { ...pad, maxZoom: 17 });
      // 휴대폰에서 시트를 반쯤 올리면 보이는 지도가 낮아 15까지 물러나는데, 그러면 점이 너무 작다. 보이는 곳 가운데를 두고 16까지 당긴다.
      if (map.getZoom() < 16) map.setZoomAround(Lf.point(box.clientWidth / 2, (72 + h - bottom) / 2), 16, { animate: false });
    } else if (center) {
      map.setView(center, 16, { animate: false });
      if (narrow.matches) map.panBy([0, Math.round(Math.min(root.querySelector(".nb-sheet")?.offsetHeight || 0, h - 160) / 2)], { animate: false });
    } else map.setView([37.5665, 126.978], 13);
    v.fitting = false;
  }
  // 핀도 가게 점도 없을 때만 동네 범위를 둥글게 표시한다.
  if (key === "center" && center) Lf.circle(center, { radius: 260, color: "#FE9C00", weight: 1, opacity: 0.6, fillColor: "#FE9C00", fillOpacity: 0.1, interactive: false }).addTo(v.pins);
  respot?.();
}
function tipHtml(d) {
  const p = d.p;
  if (d.pin) {
    const until = !Number.isInteger(p.end) ? "" : isExt(p) ? t("extTo", hhmm(p.end)) : t("until", hhmm(p.end));
    return `<b>${esc(p.name)}</b><span>${esc(catName(p))}${until ? ` · ${esc(until)}` : ""}</span>${hasOffer(p) ? `<span style="color:var(--yellow);max-width:240px;overflow:hidden;text-overflow:ellipsis">${esc(offerText(p))}</span>` : ""}`;
  }
  const kind = lang === "ko" ? p.type : T.en.cats[kakaoCat(p)];
  return `<b>${esc(p.name)}</b><span>${kind ? `${esc(kind)} · ` : ""}${esc(p.allDay ? t("allDay") : t("until", hhmm(p.close)))}</span>`;
}
// 가게 점만 고르면 크게 그린다. 번호 핀은 모양을 그대로 둔다.
function lightDot(d, on) {
  if (!d || d.pin) return;
  d.mk.setStyle(dotStyle(on));
  if (on) d.mk.bringToFront();
}
// 점에 이름과 마감 시각을 띄운다. 누른 점(pin)은 마우스가 다른 점을 지나간 뒤에도 다시 띄운다.
function showTip(id, pin = false) {
  const v = mapView;
  const d = v?.byId.get(id);
  if (!d || !map) return;
  if (v.tipId && v.tipId !== id) lightDot(v.byId.get(v.tipId), false);
  v.tipId = id;
  if (pin) v.pinId = id;
  lightDot(d, true);
  // 이름표는 점이나 핀 바로 위에 띄운다(핀은 지름 34px).
  v.tip.options.offset = d.pin ? [0, -19] : [0, -9];
  v.tip.setLatLng(d.mk.getLatLng()).setContent(tipHtml(d));
  if (!map.hasLayer(v.tip)) v.tip.addTo(map);
}
function closeTip() {
  const v = mapView;
  if (!v) return;
  if (v.tipId) lightDot(v.byId.get(v.tipId), false);
  v.tipId = null;
  v.pinId = null;
  if (map?.hasLayer(v.tip)) map.removeLayer(v.tip);
}
// 점이 위쪽 버튼이나 아래쪽 동네 이름·시트에 가려 있으면 보이는 곳으로 지도를 옮긴다.
// 번호 핀은 이름표가 더 높아서(혜택 줄까지) 위쪽 여백을 더 둔다.
function revealDot(id, top = 130) {
  const d = mapView?.byId.get(id);
  if (!d || !map) return;
  const box = map.getContainer();
  const w = box.clientWidth,
    h = box.clientHeight;
  const bottom = Math.max(top + 40, h - mapCover(h));
  const pt = map.latLngToContainerPoint(d.mk.getLatLng());
  if (pt.y >= top && pt.y <= bottom && pt.x >= 40 && pt.x <= w - 40) return;
  map.panBy([pt.x - w / 2, pt.y - (top + bottom) / 2]);
}
// 지도에서 점을 누르면: 이름표를 띄우고, 목록에서 그 가게 줄을 찾아 보여 준다(접혀 있던 목록은 모두 펼친다).
function pickDot(id) {
  showTip(id, true);
  revealDot(id);
  const find = () => [...root.querySelectorAll(".nb-other[data-kakao]")].find((r) => r.dataset.kakao === id);
  let row = find();
  if (!row && !state.allOthers) {
    state.allOthers = true;
    render(true);
    row = find();
  }
  focusRow(row);
}
// 목록에서 가게 줄을 누르면: 지도에서 그 점을 보여 준다. 휴대폰에서 시트가 다 올라와 있으면 반쯤 내린다.
function showDot(id, row) {
  if (!mapView?.byId.has(id)) return;
  haptic();
  const wait = narrow.matches && stage === "full";
  if (wait) setStage("half");
  showTip(id, true);
  setTimeout(() => revealDot(id), wait ? 360 : 0);
  row.classList.remove("flash");
  void row.offsetWidth;
  row.classList.add("flash");
}
// 지도를 옮기거나 확대하면 화면 안의 동네를 이름표로 그린다. 누르면 그 동네로 가고, 겹치는 이름표는 점으로 줄인다.
const shortName = (c) => name(c).replace(/\s*관광특구$/, "");
function drawSpots(Lf, layer) {
  if (!map || !map._loaded) return;
  layer.clearLayers();
  const seen = map.getBounds().pad(0.1);
  const codes = areaCodes().filter((c) => Array.isArray(data.centers[c]) && seen.contains(data.centers[c]));
  const evN = Object.fromEntries(codes.map((c) => [c, todayEvents(c).length]));
  const rank = (c) => (c === state.area ? 0 : liveStreets(c).length ? 1 : evN[c] ? 2 : 3);
  codes.sort((a, b) => rank(a) - rank(b));
  // 가게 핀, 지도 위 동네 이름·혼잡도, 뒤로·언어 버튼과 겹치는 이름표는 점으로 줄인다.
  const wrap = map.getContainer().closest(".nb-mapwrap");
  const taken = [...map.getContainer().querySelectorAll(".nb-pin"), ...(wrap?.querySelectorAll(".nb-place h1, .nb-place .nb-crowd > *, .nb-back, .nb-lang") || [])].map((e) => e.getBoundingClientRect());
  const dots = [];
  const overlap = (a) => (q) => a.left < q.right + 4 && q.left < a.right + 4 && a.top < q.bottom + 2 && q.top < a.bottom + 2;
  for (const c of codes) {
    const here = c === state.area;
    const html = `<i></i><b>${esc(shortName(c))}</b>${evN[c] ? `<small>${esc(t("evN", evN[c]))}</small>` : ""}`;
    const mk = Lf.marker(data.centers[c], {
      pane: "areas",
      icon: Lf.divIcon({ className: "nb-spot" + (here ? " here" : ""), html, iconSize: null, iconAnchor: [13, 14] }),
      title: name(c),
      keyboard: !here,
      interactive: !here,
    }).addTo(layer);
    const el = mk.getElement();
    if (!el) continue;
    const box = el.getBoundingClientRect();
    if (!taken.some(overlap(box))) {
      taken.push(box);
      mk.setZIndexOffset(here ? 2000 : 1000);
    } else {
      // 이름표 자리가 없으면 점만 남기고, 점끼리도 겹치면 숨긴다.
      el.classList.add("dot");
      const d = el.getBoundingClientRect();
      if (!here && (taken.some(overlap(d)) || dots.some(overlap(d)))) {
        layer.removeLayer(mk);
        continue;
      }
      dots.push(d);
    }
    if (!here) mk.on("click", () => go({ view: "area", area: c }));
  }
}
const focusShop = (i) => focusRow(root.querySelectorAll(".nb-shop")[i]);
function focusRow(row) {
  if (!row) return;
  haptic();
  // 시트가 접혀 있으면 먼저 반쯤 올린 뒤 그 가게로 목록을 옮긴다.
  const wait = narrow.matches && stage === "peek";
  if (wait) setStage("half");
  setTimeout(() => {
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.classList.remove("flash");
    void row.offsetWidth;
    row.classList.add("flash");
  }, wait ? 340 : 0);
}

async function loadCity(code) {
  if (data.city[code] !== undefined) return;
  try {
    data.city[code] = await getJSON(`/api/city/${enc(code)}`);
  } catch {
    data.city[code] = null;
  }
  if (state.view === "area" && state.area === code) {
    const box = root.querySelector(".nb-place .nb-crowd");
    if (box) box.outerHTML = crowd(code);
    else render(true);
  }
}

// ---------- 하단 시트(휴대폰) ----------
// 머리(손잡이·제목 줄·업종 칩)는 고정하고 목록만 시트 안에서 스크롤한다. 접힘(머리만)·반·펼침 세 단계 중 가까운 곳에 붙는다.
const narrow = matchMedia("(max-width: 959px)");
const STAGES = ["peek", "half", "full"];
let stage = "half";
let sheetArea = null;
let sheetObs = null;
let drag = null;
let pull = null;
let noClickUntil = 0;
function sheetParts() {
  const view = root.querySelector(".nb-area-view");
  return view && { view, sheet: view.querySelector(".nb-sheet"), top: view.querySelector(".nb-sheet-top"), wrap: view.querySelector(".nb-mapwrap") };
}
function stops(p) {
  const H = p.wrap.clientHeight;
  const bar = p.wrap.querySelector(".nb-top")?.offsetHeight || 60;
  const full = Math.max(120, H - bar - 8);
  const peek = Math.min(full, Math.max(72, p.top.offsetHeight));
  const half = Math.min(full, Math.max(peek + 96, Math.round(p.wrap.classList.contains("tiles-off") ? H - 180 : H * 0.5)));
  return { H, bar, peek, half, full };
}
function setVis(p, s, px) {
  p.view.style.setProperty("--sheet-vis", `${Math.round(px)}px`);
  // 시트가 거의 다 올라오면 지도 위 동네 이름을 숨긴다.
  p.view.classList.toggle("sheet-high", s.H - px < s.bar + 110);
}
function placeSheet(still = false) {
  const p = sheetParts();
  if (!p) return;
  if (!narrow.matches) {
    p.view.style.removeProperty("--sheet-vis");
    p.view.classList.remove("sheet-high");
    return;
  }
  if (still) p.view.classList.add("still");
  const s = stops(p);
  setVis(p, s, s[stage]);
  p.sheet.dataset.stage = stage;
  if (still) requestAnimationFrame(() => requestAnimationFrame(() => p.view.classList.remove("still")));
  // 시트가 움직이면 동네 이름 자리가 바뀌므로 지도 이름표를 다시 놓는다.
  else setTimeout(() => respot?.(), 360);
}
function setStage(next) {
  stage = next;
  placeSheet();
}
function startDrag(y) {
  const p = sheetParts();
  return { p, s: stops(p), y0: y, v0: p.sheet.offsetHeight, v: p.sheet.offsetHeight, moves: [] };
}
function dragTo(d, y) {
  d.v = Math.min(d.s.full, Math.max(d.s.peek, d.v0 - (y - d.y0)));
  d.moves.push([performance.now(), y]);
  if (d.moves.length > 5) d.moves.shift();
  setVis(d.p, d.s, d.v);
}
function endDrag(d) {
  d.p.view.classList.remove("dragging");
  const [a, b] = [d.moves[0], d.moves.at(-1)];
  const speed = a && b && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
  let i = STAGES.reduce((best, k, j) => (Math.abs(d.s[k] - d.v) < Math.abs(d.s[STAGES[best]] - d.v) ? j : best), 0);
  // 빠르게 튕기면 그 방향의 다음 단계로 간다.
  if (speed > 0.45) i = Math.max(0, STAGES.findLastIndex((k) => d.s[k] < d.v - 4));
  else if (speed < -0.45) i = STAGES.findIndex((k) => d.s[k] > d.v + 4) === -1 ? 2 : STAGES.findIndex((k) => d.s[k] > d.v + 4);
  noClickUntil = performance.now() + 350;
  setStage(STAGES[i]);
}
// 손잡이와 머리는 포인터(손가락·마우스)로 끈다. 칩 줄을 옆으로 밀면 끌지 않는다.
root.addEventListener("pointerdown", (e) => {
  const top = e.target.closest(".nb-sheet-top");
  if (!top || !narrow.matches || (e.pointerType === "mouse" && e.button !== 0) || e.target.closest(".nb-arrive")) return;
  drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, el: top, on: false };
});
root.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.on) {
    const dx = e.clientX - drag.x0,
      dy = e.clientY - drag.y0;
    if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) return void (drag = null);
    if (Math.abs(dy) < 6) return;
    drag = { ...drag, ...startDrag(drag.y0), on: true };
    drag.el.setPointerCapture?.(e.pointerId);
    drag.p.view.classList.add("dragging");
  }
  dragTo(drag, e.clientY);
});
const dropDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.on) endDrag(drag);
  drag = null;
};
root.addEventListener("pointerup", dropDrag);
root.addEventListener("pointercancel", dropDrag);
// 목록이 맨 위일 때 아래로 끌면 시트가 내려가고, 덜 펼친 시트에서 위로 밀면 먼저 시트가 올라온다. 그 밖에는 목록만 스크롤한다.
root.addEventListener(
  "touchstart",
  (e) => {
    const body = e.target.closest(".nb-sheet-body");
    pull = body && narrow.matches && e.touches.length === 1 ? { body, x0: e.touches[0].clientX, y0: e.touches[0].clientY, on: false } : null;
  },
  { passive: true },
);
root.addEventListener(
  "touchmove",
  (e) => {
    if (!pull) return;
    const y = e.touches[0].clientY;
    if (!pull.on) {
      const dx = e.touches[0].clientX - pull.x0,
        dy = y - pull.y0;
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      const down = dy > 0 && pull.body.scrollTop <= 0 && stage !== "peek";
      const up = dy < 0 && stage !== "full";
      if (Math.abs(dx) > Math.abs(dy) || !(down || up)) return void (pull = null);
      pull = { ...pull, ...startDrag(pull.y0), on: true };
      pull.p.view.classList.add("dragging");
    }
    if (e.cancelable) e.preventDefault();
    dragTo(pull, y);
  },
  { passive: false },
);
const dropPull = () => {
  if (pull?.on) endDrag(pull);
  pull = null;
};
root.addEventListener("touchend", dropPull);
root.addEventListener("touchcancel", dropPull);
// 끌기를 마친 손가락이 칩이나 버튼을 누른 것으로 처리되지 않게 한다.
root.addEventListener(
  "click",
  (e) => {
    if (performance.now() < noClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  true,
);
root.addEventListener(
  "scroll",
  (e) => {
    if (e.target.classList?.contains("nb-sheet-body")) e.target.parentElement.classList.toggle("scrolled", e.target.scrollTop > 2);
  },
  { capture: true, passive: true },
);
narrow.addEventListener("change", () => placeSheet(true));

// ---------- render ----------
function render(soft = false) {
  document.documentElement.lang = lang;
  document.title = state.view === "area" && name(state.area) ? `${name(state.area)} · ${t("title")}` : t("title");
  const v = state.view;
  // 보고 있던 동네의 연장이 끝나 목록에서 빠져도, 같은 화면을 다시 그릴 때는 그 동네에 그대로 둔다(빈 목록 안내가 나온다).
  if (v === "area" && !isServed(state.area) && !(soft && sheetArea === state.area)) state = { view: isCode(state.area) ? "pick" : "home" };
  const html = { home, events, near, pick, area }[state.view]?.() ?? home();
  const focus = soft && document.activeElement?.dataset?.q;
  // 같은 동네를 다시 그릴 때(업종·도착 시각·자료 갱신)는 시트 단계와 목록·칩 스크롤 위치를 그대로 둔다.
  const was = root.querySelector(".nb-sheet-body");
  const keep = soft && was ? { area: was.dataset.area, y: was.scrollTop, x: root.querySelector(".nb-cats")?.scrollLeft || 0 } : null;
  if (state.view !== "area") sheetArea = null;
  else if (state.area !== sheetArea) {
    sheetArea = state.area;
    stage = "half";
  }
  // 같은 동네를 다시 그릴 때는 지도를 새로 만들지 않고 그대로 옮겨 붙인다. 타일을 다시 받지 않고, 손님이 옮기거나 확대한 위치도 남는다.
  const oldMap = soft && state.view === "area" && mapView?.area === state.area ? map?.getContainer() : null;
  const tilesOff = !!oldMap?.parentElement?.classList.contains("tiles-off");
  const box = document.createElement("div");
  box.className = fromMerchant ? "nb with-tabs" : "nb";
  box.innerHTML = html + (fromMerchant ? ownerTabs() : "");
  root.replaceChildren(box);
  const slot = oldMap && box.querySelector("#nb-map");
  if (slot) {
    oldMap.setAttribute("aria-label", slot.getAttribute("aria-label"));
    slot.replaceWith(oldMap);
    if (tilesOff) oldMap.parentElement.classList.add("tiles-off");
  }
  const pic = box.querySelector(".nb-hero, .nb-band");
  if (pic) wirePhoto(pic);
  if (soft && pic) pic.classList.add("ready");
  if (focus) {
    const i = box.querySelector(`[data-q="${focus}"]`);
    i?.focus();
    i?.setSelectionRange(i.value.length, i.value.length);
  }
  sheetObs?.disconnect();
  if (state.view === "area") {
    placeSheet(true);
    const p = sheetParts();
    const body = p?.sheet.querySelector(".nb-sheet-body");
    if (keep && body && keep.area === state.area) {
      body.scrollTop = keep.y;
      const cats = p.top.querySelector(".nb-cats");
      if (cats) cats.scrollLeft = keep.x;
    }
    if (p) {
      sheetObs = new ResizeObserver(() => !drag?.on && !pull?.on && placeSheet(true));
      sheetObs.observe(p.wrap);
      sheetObs.observe(p.top);
    }
    loadCity(state.area);
    loadKakao(state.area);
    drawMap();
  } else {
    map?.remove();
    map = null;
    mapView = null;
  }
}

root.addEventListener("click", (e) => {
  const other = e.target.closest(".nb-other[data-kakao]");
  if (other && !e.target.closest("a")) return showDot(other.dataset.kakao, other);
  const el = e.target.closest("button, a");
  if (!el || !root.contains(el)) return;
  const d = el.dataset;
  if (d.lang) {
    lang = d.lang;
    try {
      localStorage.setItem("nb-lang", lang);
    } catch {}
    return render(true);
  }
  if (d.back !== undefined) {
    if (history.state?.nb && !state.entry && history.length > 1) history.back();
    else if (fromMerchant) location.href = "/merchant";
    else go({ view: "home" });
    return;
  }
  if (d.ownMap !== undefined) {
    e.preventDefault();
    // 하단 메뉴는 뒤로 가기 기록을 쌓지 않는다. 내 동네로 돌아온 뒤 뒤로 가면 사장님 앱으로 간다.
    const own = isCode(ownArea) ? { view: "area", area: ownArea, entry: true } : { view: "home" };
    if (state.view !== own.view || state.area !== own.area) go(own, true);
    return;
  }
  if (d.grab !== undefined) return setStage(stage === "full" ? "peek" : "full");
  // 동네 검색: 첫 화면 검색 칸은 바로 입력할 수 있게, 동네 이름에서 열면 목록부터 보이게 한다.
  if (d.find !== undefined) {
    go({ view: "pick" });
    if (d.find !== "area") root.querySelector('[data-q="pick"]')?.focus();
    return;
  }
  if (d.cat !== undefined) {
    state.cat = d.cat;
    haptic();
    return render(true);
  }
  if (d.home !== undefined) {
    e.preventDefault();
    return go({ view: "home" });
  }
  if (d.go) return go({ view: d.go });
  if (d.area && isCode(d.area)) return go({ view: "area", area: d.area });
  if (d.locate !== undefined) return locate(el);
  if (d.allOthers !== undefined) {
    state.allOthers = true;
    const y = scrollY;
    render(true);
    return scrollTo(0, y);
  }
  if (d.share !== undefined) {
    const url = `${location.origin}/map?area=${state.area}`;
    navigator.clipboard?.writeText(url).then(
      () => toast(t("copied")),
      () => toast(url),
    ) ?? toast(url);
  }
});
root.addEventListener("change", (e) => {
  if (e.target.dataset?.arrive === undefined) return;
  state.arrive = Number(e.target.value) || 0;
  const y = scrollY;
  render(true);
  scrollTo(0, y);
});
root.addEventListener("input", (e) => {
  const q = e.target.dataset?.q;
  if (!q) return;
  state.q = e.target.value;
  history.replaceState({ nb: { ...state } }, "", location.pathname + location.search);
  const out = root.querySelector("[data-results]");
  if (out) out.innerHTML = q === "events" ? eventsList(state.q) : pickList(state.q);
});

function locate(btn) {
  if (!navigator.geolocation) return fallback();
  btn.disabled = true;
  btn.lastChild.textContent = t("locating");
  navigator.geolocation.getCurrentPosition(
    (p) => {
      geo = [p.coords.latitude, p.coords.longitude];
      render(true);
    },
    fallback,
    { enableHighAccuracy: false, timeout: 9000, maximumAge: 300000 },
  );
}
function fallback() {
  toast(t("denied"));
  go({ view: "pick" }, true);
}

// ---------- boot ----------
document.body.classList.toggle("nb-owner", fromMerchant);
const list = await servedReady;
if (Array.isArray(list) && list.some(isCode)) served = new Set(list.filter(isCode));
state = initial();
// 주소로 목록 밖 동네를 열면 가장 가까운 목록 안 동네로 옮기고, 좌표를 모르면 동네 고르기를 보여 준다.
let moved = false;
// 카카오맵 자료가 없는 동네는 오늘 밤 연장한 가게가 있는지 먼저 본다(사장님 앱의 "손님 지도"와 공유 링크).
if (state.view === "area" && !isServed(state.area)) await loadStreets();
if (state.view === "area" && !isServed(state.area)) {
  try {
    data.centers = await getJSON("/static/centers.json");
  } catch {}
  const from = data.centers[state.area];
  const near = Array.isArray(from)
    ? Object.entries(data.centers)
        .filter(([c, p]) => isServed(c) && Array.isArray(p))
        .sort((a, b) => distance(from, a[1]) - distance(from, b[1]))[0]?.[0]
    : null;
  state = near ? { view: "area", area: near, entry: true } : { view: "pick" };
  ownArea = near;
  moved = true;
}
{
  const url = new URL(location.href);
  url.searchParams.delete("area");
  if (state.view === "area") url.searchParams.set("area", state.area);
  history.replaceState({ nb: state }, "", url.pathname + url.search);
}
render();
if (moved) toast(t("moved"));
const [places, evs, centers] = await Promise.allSettled([
  getJSON("/api/places"),
  getJSON("/static/events.json"),
  getJSON("/static/centers.json"),
  loadStreets(),
]);
if (places.status === "fulfilled" && places.value && typeof places.value === "object") data.places = places.value;
if (evs.status === "fulfilled" && Array.isArray(evs.value)) data.events = evs.value;
if (centers.status === "fulfilled" && centers.value && typeof centers.value === "object") data.centers = centers.value;
render(true);
let streetsSeen = JSON.stringify(data.streets?.streets || []);
async function refreshStreets() {
  await loadStreets();
  const now = JSON.stringify(data.streets?.streets || []);
  if (now === streetsSeen || root.querySelector("input:focus, select:focus") || drag?.on || pull?.on) return;
  streetsSeen = now;
  const y = scrollY;
  render(true);
  scrollTo(0, y);
}
setInterval(refreshStreets, 60000);
addEventListener("hour:refresh", refreshStreets);
