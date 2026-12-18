// 체험 모드: 예시 가게와 예시 인구로, 공개 서버와 같은 골목 규칙(worker/src/clubs.js)을
// 이 브라우저 안에서 돌린다. 실제 손님 지도와 기록에는 아무것도 보내지 않는다.
import { clubFetch, clubPaths, clubRoom } from "/static/try-engine.js?v=a1";

const DB = "hour.try.db",
  CLOCK = "hour.try.clock",
  SEEDED = "hour.try.seed";
const SEED_VERSION = "5";
export const AREA = "POI116",
  DAY = "2026-05-16";
export const START = Date.parse(DAY + "T19:30:00+09:00");
const NEXT = "2026-05-17";
export const EVENT = { name: "연등회 연등행렬", place: "종각사거리", area: AREA, period: DAY + " ~ " + DAY, end: "22:00" };

const RealDate = Date;
const realNow = () => RealDate.now();
const realFetch = globalThis.fetch.bind(globalThis);
const channel = new BroadcastChannel("hour.try");

/* ---------- 시계: 체험 시각에서 실제 시간만큼 흘러간다 ---------- */
function readClock() {
  try {
    const c = JSON.parse(localStorage.getItem(CLOCK));
    if (c && Number.isFinite(c.base) && Number.isFinite(c.real)) return c;
  } catch {}
  return null;
}
export function now() {
  const c = readClock();
  return c ? c.base + (realNow() - c.real) : START;
}
function setClock(ms) {
  localStorage.setItem(CLOCK, JSON.stringify({ base: ms, real: realNow() }));
}
class TryDate extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(now());
  }
  static now() {
    return now();
  }
}
globalThis.Date = TryDate;

/* ---------- 저장소: Durable Object의 kv와 같은 모양 ---------- */
function b64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const encode = (_, v) => (v instanceof Uint8Array ? { $bytes: b64(v) } : v);
const decode = (_, v) =>
  v && typeof v === "object" && typeof v.$bytes === "string" && Object.keys(v).length === 1
    ? Uint8Array.from(atob(v.$bytes), (c) => c.charCodeAt(0))
    : v;
function load() {
  try {
    return new Map(JSON.parse(localStorage.getItem(DB) || "[]", decode));
  } catch {
    return new Map();
  }
}
function save(db) {
  try {
    localStorage.setItem(DB, JSON.stringify([...db], encode));
  } catch {}
}
function storage(db) {
  const copy = (v) => (v === undefined ? undefined : structuredClone(v));
  return {
    kv: {
      get: (k) => copy(db.get(k)),
      put: (k, v) => void db.set(k, copy(v)),
      delete: (k) => db.delete(k),
      list: ({ prefix = "" } = {}) =>
        [...db.keys()]
          .filter((k) => k.startsWith(prefix))
          .sort()
          .map((k) => [k, copy(db.get(k))]),
    },
    transactionSync(fn) {
      const before = new Map([...db].map(([k, v]) => [k, structuredClone(v)]));
      try {
        return fn();
      } catch (e) {
        db.clear();
        for (const [k, v] of before) db.set(k, v);
        throw e;
      }
    },
  };
}

/* ---------- 요청 처리 ---------- */
const photoUrl = (db, id) => {
  const bytes = db.get("photo:" + id)?.bytes;
  if (!(bytes instanceof Uint8Array)) return "/static/art/photo/store-1.webp";
  return `data:${bytes[0] === 255 ? "image/jpeg" : "image/webp"};base64,${b64(bytes)}`;
};
async function club(request, url) {
  // 바꾸기 전 상태를 남겨 두었다가, 실제로 무언가 바뀌었을 때만 되돌리기 목록에 넣는다
  const before = request.method === "POST" ? snapshot() : null;
  const db = load();
  const env = { ROOM_DO: { getByName: () => ({ club: async (msg) => clubRoom(storage(db), msg, now()) }) } };
  const res = await clubFetch(request, env, url);
  save(db);
  if (request.method === "POST" && res.ok) {
    if (before && localStorage.getItem(DB) !== before.keys[DB]) remember(before);
    channel.postMessage("changed");
    queueMicrotask(() => dispatchEvent(new Event("hour:refresh")));
  }
  if (!(res.headers.get("Content-Type") || "").includes("json")) return res;
  // 손님 화면의 <img>는 이 엔진을 거치지 않으므로 올린 사진은 바로 data URL로 넘긴다.
  const text = (await res.text()).replace(/\/api\/shop-photo\/([0-9a-f]{32})/g, (_, id) => photoUrl(db, id));
  return new Response(text, { status: res.status, headers: res.headers });
}

let names = null;
async function placeName(code) {
  names ||= realFetch("/api/places")
    .then((r) => r.json())
    .catch(() => ({}));
  return (await names)[code] || "익선동";
}
// 영상 시연과 같은 예시 인구. 연등행렬이 끝나는 22시에 가장 붐빈다.
const LIFT = 1.864;
const kst = (ms) => new RealDate(ms + 9 * 3600e3).toISOString().slice(0, 19) + "+09:00";
async function city(code) {
  const at = (h, low, level, d = DAY) => ({ time: `${d} ${String(h).padStart(2, "0")}:00`, low, high: low + 500, level });
  // 자정 넘긴 새벽(다음 날 00~02시)도 예보에 둔다. 실제 서울시 예보도 12시간 앞까지 온다.
  const fcst = [at(20, 9000, "보통"), at(21, 11000, "약간 붐빔"), at(22, 12000, "붐빔"), at(23, 9000, "보통"), at(0, 7000, "보통", NEXT), at(1, 5000, "여유", NEXT), at(2, 3500, "여유", NEXT)];
  // 관측 시각은 체험 시계를 따라 10분 단위로 맞추고, 그 시각의 인구는 위 예보에서 가져온다.
  const t = Math.floor(Math.max(START, now()) / 600e3) * 600e3;
  const hourKey = kst(t).slice(0, 13).replace("T", " "),
    day = kst(t).slice(0, 10) === DAY;
  const cur = [...fcst].reverse().find((f) => f.time.slice(0, 13) <= hourKey) || { low: 8000, high: 8500, level: "보통" };
  const observed = kst(t);
  // 평소 같은 요일 값: 예선에서 검증한 연등회 밤 예보(평소 같은 요일 22시의 1.864배)로 되돌린 값
  const usual = fcst.slice(1, 4).map((f) => ({ hour: +f.time.slice(11, 13), weeks: 4, low: Math.round(f.low / LIFT), high: Math.round(f.high / LIFT) }));
  return {
    code,
    place: await placeName(code),
    level: cur.level,
    observed,
    fetched: observed,
    low: cur.low,
    high: cur.high,
    demographics: { population: {}, spending: {} },
    fcst,
    forecast_22: fcst[2],
    forecast_23: fcst[3],
    events: code === AREA && day ? [EVENT] : [],
    usual: code === AREA ? usual : [],
    status: "current",
  };
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin === location.origin) {
    if (clubPaths.test(url.pathname)) return club(request, url);
    const place = url.pathname.match(/^\/api\/city\/([^/]+)$/);
    if (place) return Response.json(await city(decodeURIComponent(place[1])));
    if (url.pathname === "/static/events.json") return Response.json([EVENT]);
  }
  return realFetch(input, init);
};

/* ---------- 예시 가게 ---------- */
const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const NEIGHBORS = [
  { name: "종로전집", menu: "해물파전", address: "서울 종로구 돈화문로11길 17", category: "food", mode: "group", start: 1320, end: 1380, last: 1360, discount: 10 },
  { name: "골목우동", menu: "유부우동", address: "서울 종로구 돈화문로11길 16", category: "food", mode: "group", start: 1320, end: 1380, last: 1340, perk: "인증하면 유부 토핑 추가" },
  { name: "익선다방", menu: "핸드드립", address: "서울 종로구 돈화문로11길 12", category: "cafe", mode: "regular", start: 690, end: 1410, last: 1410 },
];
// 체험하는 사장님의 가게. 무대에서 업종을 고를 수 있고, 모두 지어낸 예시 가게다.
// 주소는 이웃 예시 가게와 겹치지 않게, 같은 골목에서 좌표를 찾을 수 있는 번지(roads.json)로 둔다.
// start는 평소 마감, plan은 연장 길이(len)와 연장 마감보다 몇 분 앞서 주문·입장을 받지 않는지(before)다.
// 앱은 평소 마감 24:00까지, 연장도 24:00까지만 다루므로 술집과 노래방은 23시 마감으로 둔다.
// 상점은 영업 종료가 곧 연장 마감이라 before를 0으로 둔다.
const PICK = "hour.pick";
export const SHOPS = [
  {
    id: "food",
    label: "한식당",
    store: { name: "달빛식당", menu: "된장찌개", address: "서울 종로구 돈화문로11길 15", category: "food", trade: "한식음식점", open: 660, start: 1320 },
    cost: { staff: 3, wage: 16050, food: 40, ticket: 74257, usual: 90000 },
    plan: { len: 60, before: 30 },
  },
  {
    id: "cafe",
    label: "카페",
    store: { name: "등불커피", menu: "핸드드립", address: "서울 종로구 돈화문로11길 18", category: "cafe", trade: "커피-음료", open: 600, start: 1320 },
    cost: { staff: 1, wage: 16050, food: 30, ticket: 14000, usual: 42000 },
    plan: { len: 60, before: 30 },
  },
  {
    id: "bar",
    label: "술집",
    store: { name: "익선호프", menu: "생맥주", address: "서울 종로구 돈화문로11길 21", category: "bar", trade: "호프-간이주점", open: 1020, start: 1380 },
    cost: { staff: 2, wage: 16050, food: 35, ticket: 45000, usual: 180000 },
    plan: { len: 60, before: 30 },
  },
  {
    id: "shop",
    label: "상점",
    store: { name: "익선소품", menu: "수제 엽서", address: "서울 종로구 돈화문로11길 20", category: "shop", trade: "문구", open: 660, start: 1260 },
    cost: { staff: 1, wage: 16050, food: 45, ticket: 25000, usual: 30000 },
    plan: { len: 120, before: 0 },
  },
  {
    id: "culture",
    label: "노래방",
    store: { name: "별빛노래방", menu: "1시간 이용", address: "서울 종로구 돈화문로11길 23", category: "culture", trade: "노래방", open: 780, start: 1380 },
    cost: { staff: 1, wage: 16050, food: 15, ticket: 25000, usual: 50000 },
    plan: { len: 60, before: 30 },
  },
];
// 고른 업종은 reset()이 지우는 체험 기록 밖에 둔다
export const pick = () => {
  try {
    const id = localStorage.getItem(PICK);
    return SHOPS.some((s) => s.id === id) ? id : SHOPS[0].id;
  } catch {
    return SHOPS[0].id;
  }
};
export const shop = () => SHOPS.find((s) => s.id === pick());
export const OWNER = SHOPS[0].store;

async function call(path, body, key) {
  const url = new URL("/api/" + path, location.origin);
  const headers = { "Content-Type": "application/json", ...(key ? { "X-Store-Key": key } : {}) };
  const res = await club(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }), url);
  if (!res.ok) throw new Error("seed " + path + " " + res.status);
  return res.json();
}
// 자치구 리포트가 비어 보이지 않도록, 연등회 전 4주 동안 이웃 가게들이 같이 연 예시 기록을 같은 골목 규칙으로 쌓는다.
// 체험하는 내 가게는 이날 처음 연장하는 가게라 넣지 않는다. 숫자는 예시다.
const PAST = [
  { day: "2026-04-24", shops: [[3, 132000], [2, 61000], [4, 150000]] },
  { day: "2026-04-25", shops: [[5, 214000], [4, 129000], [6, 228000]] },
  { day: "2026-05-01", shops: [[2, 88000], [1, 24000]] },
  { day: "2026-05-02", shops: [[6, 247000], [3, 102000], [5, 196000]] },
  { day: "2026-05-08", shops: [[4, 171000], [2, 70000], [3, 118000]] },
  { day: "2026-05-09", shops: [[5, 233000], [4, 140000], [7, 262000]] },
];
const REGULARS = [NEIGHBORS[0], NEIGHBORS[1], { name: "서순라포차", menu: "골뱅이무침", address: "서울 종로구 돈화문로11길 12", category: "bar", mode: "group", start: 1320, end: 1380, last: 1360 }];
async function seedPast(code, keys) {
  const at = (day, minute) => Date.parse(day + "T00:00:00+09:00") + minute * 60e3;
  for (const night of PAST) {
    setClock(at(night.day, 19 * 60));
    for (const [i, s] of REGULARS.entries()) await call("clubs/" + code, { kind: "join", day: night.day, ...s }, keys[i]);
    // 가장 이른 마지막 주문(22:20) 전에 인증한다
    setClock(at(night.day, 22 * 60 + 10));
    for (const [i, [teams]] of night.shops.entries()) {
      const url = new URL("/api/clubs/" + code, location.origin);
      const view = await (await club(new Request(url, { headers: { "X-Store-Key": keys[i] } }), url)).json();
      const token = view.shops?.find((x) => x.mine)?.checkin;
      // 손님 몇 명은 가게 QR로 방문을 인증했다
      for (let v = 0; token && v < Math.ceil(teams / 2); v++) await call("visit-code/" + token, { visitor: hex(16) });
    }
    setClock(at(night.day, 1440 + 10 * 60));
    // 기록은 두 곳만 남긴 밤도 있다. 비용은 2명 1시간(32,100원)과 재료비 40%로 본다.
    for (const [i, [count, sales]] of night.shops.entries())
      if (i < 2 || night.shops.length > 2) await call("clubs/" + code, { kind: "report", day: night.day, count, sales, margin: Math.round(sales * 0.6) - 32100 }, keys[i]);
  }
}
// kind를 주면 그 업종의 예시 가게로 바꿔 처음부터 시작하고, 없으면 지금 고른 업종으로 시작한다.
export async function reset(kind) {
  if (SHOPS.some((s) => s.id === kind)) localStorage.setItem(PICK, kind);
  const mine = shop();
  for (const k of Object.keys(localStorage)) if (k.startsWith("seoul.try.") || k.startsWith("hour.try.")) localStorage.removeItem(k);
  const keys = REGULARS.map(() => hex(16));
  setClock(Date.parse(PAST[0].day + "T18:00:00+09:00"));
  const street = await call("clubs", { title: "익선동 골목", area: AREA }, hex(16));
  // 예시 기록이 어긋나도 체험판은 열려야 한다
  await seedPast(street.code, keys).catch(() => {});
  setClock(START);
  // 종로전집·골목우동은 지난 기록과 같은 가게다
  for (const [i, s] of NEIGHBORS.entries()) await call("clubs/" + street.code, { kind: "join", day: DAY, ...s }, i < 2 ? keys[i] : hex(16));
  const put = (k, v) => localStorage.setItem("seoul.try." + k, JSON.stringify(v));
  put("store", mine.store);
  put("cost", mine.cost);
  put("plan", mine.plan);
  put("area", AREA);
  put("club", street.code);
  put("owner", hex(16));
  localStorage.setItem(SEEDED, SEED_VERSION);
  // 예시 가게를 채운 과정은 되돌릴 단계가 아니다
  localStorage.removeItem(HISTORY);
  channel.postMessage("reset");
}
export function jump(ms) {
  if (Math.abs(ms - now()) > 60e3) remember(snapshot());
  setClock(ms);
  channel.postMessage("clock");
}
/* ---------- 되돌리기: 연장 신청, 방문 인증, 시각 넘기기를 한 단계씩 되돌린다 ---------- */
const HISTORY = "hour.try.history";
const tryKeys = () => Object.keys(localStorage).filter((k) => (k.startsWith("seoul.try.") || k.startsWith("hour.try.")) && k !== HISTORY && k !== CLOCK);
function snapshot() {
  return { at: now(), keys: Object.fromEntries(tryKeys().map((k) => [k, localStorage.getItem(k)])) };
}
function history() {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY) || "[]");
    return Array.isArray(h) ? h : [];
  } catch {
    return [];
  }
}
function remember(snap) {
  // 사진을 올리면 저장 공간이 빨리 차서, 넘치면 오래된 단계부터 버린다
  const list = [...history(), snap].slice(-12);
  while (list.length) {
    try {
      localStorage.setItem(HISTORY, JSON.stringify(list));
      return;
    } catch {
      list.shift();
    }
  }
}
export const canUndo = () => history().length > 0;
export function undo() {
  const list = history(),
    snap = list.pop();
  if (!snap) return false;
  for (const k of tryKeys()) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(snap.keys)) localStorage.setItem(k, v);
  localStorage.setItem(HISTORY, JSON.stringify(list));
  setClock(snap.at);
  channel.postMessage("reset");
  return true;
}
export const owner = () => ({
  code: JSON.parse(localStorage.getItem("seoul.try.club") || "null"),
  key: JSON.parse(localStorage.getItem("seoul.try.owner") || "null"),
});

if (localStorage.getItem(SEEDED) !== SEED_VERSION) await reset();
// 다른 화면(무대, 사장님, 손님)에서 바꾼 내용을 바로 반영한다.
channel.onmessage = (e) => {
  if (e.data === "changed") dispatchEvent(new Event("hour:refresh"));
  // 무대 안의 화면은 무대가 다시 연다. 따로 연 탭만 스스로 새로 고친다.
  if ((e.data === "clock" || e.data === "reset") && window === top && !globalThis.HOUR_TRY?.stage) location.reload();
};
globalThis.HOUR_TRY = { now, reset, jump, undo, canUndo, AREA, DAY, START, OWNER, SHOPS, pick, shop, stage: false };
