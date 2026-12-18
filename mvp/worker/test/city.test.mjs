// Offline checks for the per-place citydata lookup. Run: node --test worker/test/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { baseline, CityCache, validCode } from "../src/city.js";

const poi = JSON.parse(
  readFileSync(new URL("../../places.json", import.meta.url), "utf8"),
);
const bundle = JSON.parse(
  readFileSync(new URL("../src/bundle.json", import.meta.url), "utf8"),
);
const SAMPLE = "광화문·덕수궁";
const KEY = "TESTKEY1234567890";
const NOW = Date.parse("2026-12-18T20:10:00+09:00");
const MIN = 60000;
const kst = (ms) =>
  new Date(ms + 32400000).toISOString().slice(0, 16).replace("T", " ");

function payload(place, observed) {
  return {
    CITYDATA: {
      AREA_NM: place,
      LIVE_PPLTN_STTS: [
        {
          AREA_NM: place,
          AREA_CONGEST_LVL: "보통",
          AREA_PPLTN_MIN: "4000",
          AREA_PPLTN_MAX: "4500",
          PPLTN_TIME: kst(observed),
          NON_RESNT_PPLTN_RATE: "64.5",
          FCST_PPLTN: [21, 22, 23].map((h) => ({
            FCST_TIME: `2026-12-18 ${h}:00`,
            FCST_CONGEST_LVL: "여유",
            FCST_PPLTN_MIN: "3000",
            FCST_PPLTN_MAX: "3500",
          })),
        },
      ],
      WEATHER_STTS: [{ TEMP: "-2.5", PCP_MSG: "비 소식 없음" }],
      EVENT_STTS: [
        {
          EVENT_NM: "겨울 빛축제",
          EVENT_PERIOD: "2026-12-01~2026-12-31",
          EVENT_PLACE: "광장",
          URL: "https://example.org/e",
        },
        { EVENT_NM: "지난 행사", EVENT_PERIOD: "2026-11-01~2026-11-02" },
      ],
    },
  };
}

function setup(responder) {
  const store = new Map();
  const kv = {
    get: (k) => store.get(k),
    put: (k, v) => store.set(k, structuredClone(v)),
  };
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push(String(url));
    assert.equal(opts.redirect, "manual");
    return responder(String(url));
  };
  return {
    cache: new CityCache(kv, { poi, sample: SAMPLE, places: [] }),
    calls,
  };
}
const ok =
  (observed = NOW) =>
  (url) => {
    const place = decodeURIComponent(url.split("/").at(-1));
    return new Response(JSON.stringify(payload(place, observed)));
  };

test("places.json and bundle carry the same 121 POI codes", () => {
  assert.equal(Object.keys(poi).length, 121);
  assert.deepEqual(bundle.poi, poi);
  assert.ok(Object.keys(poi).every((c) => /^POI\d{3}$/.test(c)));
});

test("validCode rejects bad prefixes, unknown codes and injection", () => {
  assert.ok(validCode(poi, "POI004"));
  for (const c of [
    "POI999",
    "poi004",
    "POI04",
    "POI0041",
    "XYZ004",
    "POI004/x",
    "__proto__",
    "hasOwnProperty",
    "",
  ])
    assert.equal(validCode(poi, c), false, c);
});

test("lookup fetches only the requested place and normalizes fields", async () => {
  const { cache, calls } = setup(ok());
  const r = await cache.place(KEY, "POI004", NOW);
  assert.equal(calls.length, 1);
  assert.ok(
    calls[0].endsWith("/json/citydata/1/5/" + encodeURIComponent(poi.POI004)),
  );
  assert.equal(r.code, "POI004");
  assert.equal(r.place, poi.POI004);
  assert.equal(r.status, "current");
  assert.equal(r.observed, "2026-12-18T20:10:00+09:00");
  assert.deepEqual(r.fcst[0], {
    time: "2026-12-18 21:00",
    level: "여유",
    low: 3000,
    high: 3500,
  });
  assert.equal(r.low, 4000);
  assert.equal(r.high, 4500);
  assert.equal(r.temp, -2.5);
  assert.deepEqual(
    r.events.map((e) => e.name),
    ["겨울 빛축제"],
  );
  assert.equal(r.events[0].place, "광장");
  assert.ok(!("failed" in r));
  assert.ok(!JSON.stringify(r).includes(KEY));
});

test("unknown code returns null without any upstream call", async () => {
  const { cache, calls } = setup(ok());
  assert.equal(await cache.place(KEY, "POI999", NOW), null);
  assert.equal(calls.length, 0);
});

test("no credential: unavailable and no call, except the public sample", async () => {
  const { cache, calls } = setup(ok());
  const r = await cache.place("", "POI004", NOW);
  assert.equal(r.status, "unavailable");
  assert.equal(calls.length, 0);
  const code = Object.keys(poi).find((c) => poi[c] === SAMPLE);
  const s = await cache.place("", code, NOW);
  assert.equal(s.status, "current");
  assert.ok(calls[0].includes("/sample/json/citydata/"));
});

test("repeat calls within 5 minutes reuse the stored reading", async () => {
  const { cache, calls } = setup(ok());
  await cache.place(KEY, "POI004", NOW);
  await cache.place(KEY, "POI004", NOW + 4 * MIN);
  assert.equal(calls.length, 1);
  await Promise.all([
    cache.place(KEY, "POI005", NOW),
    cache.place(KEY, "POI005", NOW),
  ]);
  assert.equal(calls.length, 2);
});

test("observation older than 15 minutes is saved, not current", async () => {
  const { cache } = setup(ok(NOW - 16 * MIN));
  const r = await cache.place(KEY, "POI004", NOW);
  assert.equal(r.status, "saved");
});

test("failure keeps the last good reading as saved and starts a cooldown", async () => {
  let fail = false;
  const { cache, calls } = setup((url) =>
    fail
      ? new Response("<html>err " + KEY + "</html>", { status: 500 })
      : ok()(url),
  );
  await cache.place(KEY, "POI004", NOW);
  fail = true;
  const r = await cache.place(KEY, "POI004", NOW + 6 * MIN);
  assert.equal(calls.length, 2);
  assert.equal(r.status, "saved");
  assert.equal(r.observed, "2026-12-18T20:10:00+09:00");
  assert.ok(!JSON.stringify(r).includes(KEY));
  const again = await cache.place(KEY, "POI004", NOW + 7 * MIN);
  assert.equal(calls.length, 2, "failed attempt also cools down");
  assert.equal(again.status, "saved");
});

test("failure with nothing stored is unavailable; thrown fetch is contained", async () => {
  const { cache } = setup(() => {
    throw new Error("network " + KEY);
  });
  const r = await cache.place(KEY, "POI004", NOW);
  assert.deepEqual(r, {
    code: "POI004",
    place: poi.POI004,
    status: "unavailable",
  });
});

test("wrong AREA_NM or a body echoing the key is rejected", async () => {
  const { cache } = setup(
    () => new Response(JSON.stringify(payload("다른 장소", NOW))),
  );
  assert.equal((await cache.place(KEY, "POI004", NOW)).status, "unavailable");
  const echo = setup((url) => {
    const body = payload(poi.POI006, NOW);
    body.CITYDATA.WEATHER_STTS[0].PCP_MSG = KEY;
    return new Response(JSON.stringify(body));
  });
  assert.equal(
    (await echo.cache.place(KEY, "POI006", NOW)).status,
    "unavailable",
  );
});

test("burst budget caps upstream calls at 20 per minute across places", async () => {
  const { cache, calls } = setup(ok());
  const codes = Object.keys(poi)
    .filter((c) => poi[c] !== SAMPLE)
    .slice(0, 25);
  for (const c of codes) await cache.place(KEY, c, NOW);
  assert.equal(calls.length, 20);
  const late = await cache.place(KEY, codes[24], NOW + (61 * MIN) / 60);
  assert.equal(calls.length, 21);
  assert.equal(late.status, "current");
});

test("usual requires four matching KST weekdays, ignores other hours", () => {
  const now = Date.parse("2026-12-18T19:30:00+09:00");
  const map = {
    "2026-11-20T22": [0, 100, 200],
    "2026-11-27T22": [5, 200, 300],
    "2026-12-04T22": [0, 300, 400],
    "2026-12-11T21": [0, 9000, 11000],
  };
  assert.deepEqual(baseline(map, now), []);
  map["2026-12-11T22"] = [0, 400, 500];
  assert.deepEqual(baseline(map, now), [
    { hour: 22, low: 250, high: 350, weeks: 4 },
  ]);
});
test("visitor age and gender are distinct from local card-user records", async () => {
  const { parse } = await import("../src/city.js");
  const item = payload(SAMPLE, NOW);
  Object.assign(item.CITYDATA.LIVE_PPLTN_STTS[0], {
    MALE_PPLTN_RATE: "43.2",
    FEMALE_PPLTN_RATE: "56.8",
    PPLTN_RATE_0: "0.0",
    PPLTN_RATE_20: "35.4",
    PPLTN_RATE_30: "*",
    PPLTN_RATE_40: "101.1",
  });
  item.CITYDATA.LIVE_CMRCL_STTS = {
    CMRCL_20_RATE: 32.6,
    CMRCL_FEMALE_RATE: 62.4,
  };
  const d = parse(item, SAMPLE, NOW).demographics;
  assert.deepEqual(d.population, {
    male: 43.2,
    female: 56.8,
    ages: { 0: 0, 20: 35.4 },
  });
  assert.deepEqual(d.spending, { female: 62.4, ages: { 20: 32.6 } });
});
