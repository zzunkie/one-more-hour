// Match city.py's place-specific allowlist. Never persist upstream bodies or errors.
const TTL = 300000,
  MAX_BYTES = 4000000;
const levels = ["여유", "보통", "약간 붐빔", "붐빔"];
const rows = (v) =>
  (Array.isArray(v) ? v : [v]).filter(
    (x) => x && typeof x === "object" && !Array.isArray(x),
  );
const first = (v) => rows(v)[0] ?? {};
const clean = (v, max = 120) =>
  typeof v === "string" && v.length <= max && !/[\x00-\x1f]/.test(v)
    ? v.trim()
    : "";
const iso = (time) =>
  new Date(time + 32400000).toISOString().replace(/(\.000)?Z$/, "+09:00");
const day = (time) => iso(time).slice(0, 10);
function valid(ok) {
  if (!ok) throw new Error("Invalid observation");
}
function number(v, max = 1e13, min = 0, decimal = false) {
  if (v == null || v === "" || v === "-") return null;
  valid(
    ["string", "number"].includes(typeof v) &&
      (decimal ? /^-?\d{1,14}(?:\.\d{1,6})?$/ : /^-?\d{1,14}$/).test(v),
  );
  valid(+v >= min && +v <= max);
  return +v;
}
function bounds(row, prefix, population = false) {
  const [low, high] = ["MIN", "MAX"].map((k) =>
    number(row[prefix + k], population ? 1e7 : 1e13),
  );
  if (low == null || high == null) {
    valid(!population);
    return [null, null];
  }
  valid(low <= high);
  return [low, high];
}
function timestamp(v) {
  const s = clean(v);
  valid(/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s));
  const ms = Date.parse(s.replace(" ", "T") + ":00+09:00");
  valid(iso(ms).slice(0, 16).replace("T", " ") === s);
  return ms;
}
function commerce(row, now) {
  const [payment_min, payment_max] = bounds(row, "AREA_SH_PAYMENT_AMT_");
  const food = [];
  for (const r of rows(row.CMRCL_RSB)) {
    const name = clean(r.RSB_MID_CTGR, 50);
    if (
      !name ||
      !(
        clean(r.RSB_LRG_CTGR).includes("음식") ||
        [
          "한식",
          "일식/중식/양식",
          "카페",
          "제과/커피/패스트푸드",
          "기타요식",
        ].includes(name)
      )
    )
      continue;
    const [min, max] = bounds(r, "RSB_SH_PAYMENT_AMT_");
    food.push({
      name,
      level: clean(r.RSB_PAYMENT_LVL, 20),
      cnt: number(r.RSB_SH_PAYMENT_CNT, 1e8),
      min,
      max,
    });
  }
  food.sort((a, b) => b.cnt - a.cnt);
  let cmrcl_time = clean(row.CMRCL_TIME);
  if (cmrcl_time) {
    const ms = timestamp(
      cmrcl_time.replace(
        /^(\d{4})(\d\d)(\d\d) (\d\d)(\d\d)$/,
        "$1-$2-$3 $4:$5",
      ),
    );
    valid(ms <= now + TTL);
    cmrcl_time = iso(ms);
  }
  return {
    commercial_level: clean(row.AREA_CMRCL_LVL, 20),
    payment_cnt: number(row.AREA_SH_PAYMENT_CNT, 1e8),
    payment_min,
    payment_max,
    cmrcl_time,
    food: food.slice(0, 5),
  };
}
function events(value, now) {
  const result = [];
  for (const r of rows(value)) {
    const name = clean(r.EVENT_NM, 250),
      period = clean(r.EVENT_PERIOD);
    const end = period.match(/\d{4}-\d\d-\d\d/g)?.at(-1);
    if (!name || (end && end < day(now))) continue;
    let url = clean(r.URL, 1024);
    const parsed = URL.parse(url);
    if (
      !parsed ||
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password
    )
      url = "";
    result.push({ name, period, place: clean(r.EVENT_PLACE), url });
    if (result.length === 5) break;
  }
  return result;
}
function composition(row, spending = false) {
  const result = {},
    ages = {};
  function ratio(key) {
    try {
      return number(row?.[key], 100, 0, true);
    } catch {
      return null;
    }
  }
  for (const k of ["male", "female"]) {
    const col = spending
      ? "CMRCL_" + k.toUpperCase() + "_RATE"
      : k.toUpperCase() + "_PPLTN_RATE";
    const v = ratio(col);
    if (v != null) result[k] = v;
  }
  for (let a = spending ? 10 : 0; a <= (spending ? 60 : 70); a += 10) {
    const v = ratio(spending ? "CMRCL_" + a + "_RATE" : "PPLTN_RATE_" + a);
    if (v != null) ages[a] = v;
  }
  if (Object.keys(ages).length) result.ages = ages;
  return result;
}

export function parse(payload, place, now) {
  const data = payload?.CITYDATA;
  valid(data?.AREA_NM === place);
  const row = first(data.LIVE_PPLTN_STTS);
  const level = row.AREA_CONGEST_LVL,
    observed = timestamp(row.PPLTN_TIME);
  valid(
    (row.AREA_NM === undefined || row.AREA_NM === place) &&
      levels.includes(level) &&
      observed <= now + TTL,
  );
  const [low, high] = bounds(row, "AREA_PPLTN_", true);
  const hourly = new Map();
  for (const f of rows(row.FCST_PPLTN)) {
    const dt = timestamp(f.FCST_TIME);
    if (dt <= observed || dt > observed + 172800000 || dt % 3600000) continue;
    const level = f.FCST_CONGEST_LVL || null;
    valid(!level || levels.includes(level));
    const [low, high] = bounds(f, "FCST_PPLTN_", true);
    hourly.set(dt, {
      time: iso(dt).slice(0, 16).replace("T", " "),
      level,
      low,
      high,
    });
  }
  const weather = first(data.WEATHER_STTS);
  return {
    place,
    level,
    observed: iso(observed),
    fetched: iso(now),
    low,
    high,
    demographics: {
      population: composition(row),
      spending: composition(first(data.LIVE_CMRCL_STTS), true),
    },
    non_resident_rate: number(row.NON_RESNT_PPLTN_RATE, 100, 0, true),
    fcst: [...hourly.keys()].sort((a, b) => a - b).map((t) => hourly.get(t)),
    ...commerce(first(data.LIVE_CMRCL_STTS), now),
    events: events(data.EVENT_STTS, now),
    temp: number(weather.TEMP, 65, -65, true),
    precpt_type: clean(weather.PRECPT_TYPE),
    pcp_msg: clean(weather.PCP_MSG, 240),
    pm25_index: clean(weather.PM25_INDEX, 20),
  };
}
async function request(place, key, now) {
  const response = await fetch(
    "http://openapi.seoul.go.kr:8088/" +
      key +
      "/json/citydata/1/5/" +
      encodeURIComponent(place),
    {
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    },
  );
  valid(response.status === 200);
  let size = 0,
    raw = "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    valid(size <= MAX_BYTES);
    raw += decoder.decode(chunk, { stream: true });
  }
  const item = parse(JSON.parse(raw + decoder.decode()), place, now);
  valid(key === "sample" || !JSON.stringify(item).includes(key));
  return item;
}

// Keep one observation within the first ten minutes of an hour. Omit incomplete weeks.
const weekMs = 7 * 86400000;
function remember(old, item, now) {
  const cutoff = day(now - 4 * weekMs);
  const h = Object.fromEntries(
    Object.entries(old?.history ?? {}).filter(
      ([k]) => k.slice(0, 10) >= cutoff,
    ),
  );
  for (const r of [old?.item, item]) {
    if (!r || !Number.isFinite(r.low) || !Number.isFinite(r.high)) continue;
    const min = +r.observed.slice(14, 16);
    const k = r.observed.slice(0, 13);
    if (min <= 10 && (!h[k] || h[k][0] >= min)) h[k] = [min, r.low, r.high];
  }
  return h;
}
export function baseline(history = {}, now = Date.now()) {
  const out = [];
  for (let hour = 0; hour < 24; hour++) {
    const obs = [1, 2, 3, 4].map(
      (w) =>
        history[day(now - w * weekMs) + "T" + String(hour).padStart(2, "0")],
    );
    if (obs.every(Boolean)) {
      const mean = (i) => obs.reduce((s, r) => s + r[i], 0) / 4;
      out.push({ hour, low: mean(1), high: mean(2), weeks: 4 });
    }
  }
  return out;
}
// A failed attempt also starts a cooldown. Keep the last good reading per place.
async function refresh(kv, places, key, now) {
  await Promise.all(
    places.map(async (place) => {
      const stored = kv.get(place),
        old = stored?.item;
      try {
        const item = await request(place, key, now);
        valid(!old || item.observed >= old.observed);
        kv.put(place, {
          item,
          history: remember(stored, item, now),
          failed: false,
        });
      } catch {
        kv.put(place, { ...stored, item: old, failed: true });
      }
    }),
  );
}
function reading(kv, place, now) {
  const { item, failed, history } = kv.get(place) ?? {};
  if (!item) return { place, status: failed ? "unavailable" : "empty" };
  const current =
    !failed &&
    now - Date.parse(item.observed) <= 900000 &&
    now - Date.parse(item.fetched) < TTL;
  const at = (hour) =>
    item.fcst.find((f) => f.time === day(now) + " " + hour + ":00") ?? null;
  // Keep city.py's flat fields for the existing views and expose grouped
  // weather, commerce and nighttime forecasts for public API consumers.
  const {
    commercial_level,
    payment_cnt,
    payment_min,
    payment_max,
    cmrcl_time,
    food,
    temp,
    precpt_type,
    pcp_msg,
    pm25_index,
  } = item;
  const night = at(22),
    night23 = at(23);
  return {
    ...item,
    usual: baseline(history, now),
    night,
    night23,
    commercial: {
      commercial_level,
      payment_cnt,
      payment_min,
      payment_max,
      cmrcl_time,
      food,
    },
    weather: { temp, precpt_type, pcp_msg, pm25_index },
    status: current ? "current" : "saved",
    failed,
    forecast_22: night,
    forecast_23: night23,
  };
}
// Individual lookups for the 121 places (city.py place()). Only the requested
// place is fetched; the per-place cooldown covers failures too and a global
// budget caps bursts across places.
const BURST = 20;
const isKey = (secret) => /^[a-zA-Z0-9]{10,100}$/.test(secret || "");
export const validCode = (poi, code) =>
  /^POI\d{3}$/.test(code) && Object.hasOwn(poi ?? {}, code);
function allow(kv, place, now) {
  if (now - (kv.get("try:" + place) ?? -Infinity) < TTL) return false;
  const recent = (kv.get("burst") ?? []).filter((t) => now - t < 60000);
  if (recent.length >= BURST) return false;
  kv.put("try:" + place, now);
  kv.put("burst", [...recent, now]);
  return true;
}
export class CityCache {
  constructor(kv, config) {
    this.kv = kv;
    this.config = config;
    this.inflight = new Map();
  }
  async place(secret, code, now = Date.now()) {
    const { poi, sample } = this.config;
    if (!validCode(poi, code)) return null;
    const place = poi[code];
    const key = isKey(secret) ? secret : place === sample ? "sample" : "";
    if (
      key &&
      !this.inflight.has(place) &&
      reading(this.kv, place, now).status !== "current" &&
      allow(this.kv, place, now)
    )
      this.inflight.set(
        place,
        refresh(this.kv, [place], key, now).finally(() =>
          this.inflight.delete(place),
        ),
      );
    await this.inflight.get(place);
    const { failed, ...item } = reading(this.kv, place, now);
    return {
      code,
      ...item,
      status: item.status === "empty" ? "unavailable" : item.status,
    };
  }
  async get(secret, wait, now = Date.now()) {
    const { places, sample } = this.config;
    const configured = isKey(secret);
    const targets = configured ? places : [sample];
    const timer = configured ? "next" : "nextSample";
    if (!this.pending && now >= (this.kv.get(timer) ?? 0)) {
      this.kv.put(timer, now + TTL);
      this.pending = refresh(
        this.kv,
        targets,
        configured ? secret : "sample",
        now,
      ).finally(() => {
        this.pending = null;
      });
    }
    if (wait) await this.pending;
    const visible = configured ? places : [...places, sample];
    return {
      configured,
      sample,
      places: visible.map((p) => reading(this.kv, p, now)),
    };
  }
}
