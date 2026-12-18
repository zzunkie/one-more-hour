// node --test test/clubs.test.js  (local DO mock, fixed server clock, no network)
import assert from "node:assert/strict";
import test from "node:test";
import { clock, clubFetch, clubRoom } from "../src/clubs.js";

const DAY = "2026-12-18",
  NEXT = "2026-12-19";
const KEYS = [1, 2, 3, 4, 5].map((i) => i.toString(16).repeat(32));
const at = (day, hhmm) => Date.parse(`${day}T${hhmm}:00+09:00`);

function world() {
  const rooms = new Map(),
    names = [];
  const w = { time: at(DAY, "18:00"), names };
  w.env = {
    ROOM_DO: {
      getByName(name) {
        names.push(name);
        if (!rooms.has(name)) {
          const map = new Map();
          rooms.set(name, {
            kv: {
              get: (k) => structuredClone(map.get(k)),
              put: (k, v) => map.set(k, structuredClone(v)),
              delete: (k) => map.delete(k),
              list: ({ prefix }) =>
                [...map]
                  .filter(([k]) => k.startsWith(prefix))
                  .map(([k, v]) => [k, structuredClone(v)]),
            },
            transactionSync: (fn) => fn(),
          });
        }
        const storage = rooms.get(name);
        return {
          club: async (msg) => clubRoom(storage, structuredClone(msg), w.time),
        };
      },
    },
  };
  w.raw = async (method, path, body) => {
    const req = new Request("http://x" + path, {
      method,
      body: body && JSON.stringify(body),
    });
    return clubFetch(req, w.env, new URL(req.url));
  };
  w.call = async (method, path, body, key, raw) => {
    const headers = { "Content-Type": "application/json" };
    if (key) headers["X-Store-Key"] = key;
    const req = new Request("http://x" + path, {
      method,
      headers,
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const res = await clubFetch(req, w.env, new URL(req.url));
    return { status: res.status, body: await res.json() };
  };
  return w;
}

async function setup() {
  const w = world();
  const r = await w.call("POST", "/api/clubs", {
    area: "POI004",
    title: " 해방촌  골목",
  });
  assert.equal(r.status, 200);
  w.code = r.body.code;
  w.post = async (i, body, status = 200) => {
    const r = await w.call("POST", "/api/clubs/" + w.code, body, KEYS[i]);
    assert.equal(r.status, status, JSON.stringify(r.body));
    return r.body;
  };
  w.get = async (i) =>
    (await w.call("GET", "/api/clubs/" + w.code, undefined, KEYS[i])).body;
  w.join = (i, status = 200, kw = {}) =>
    w.post(
      i,
      {
        kind: "join",
        name: `가게${i}`,
        menu: "국밥",
        address: `서울 용산구 ${i}길`,
        last: 1350,
        day: DAY,
        ...kw,
      },
      status,
    );
  return w;
}

test("create, separate DO key, validation", async () => {
  const w = await setup();
  assert.match(w.code, /^[0-9a-f]{16}$/);
  assert.equal(w.names[0], "clubs");
  const g = await w.get();
  assert.deepEqual(
    [g.title, g.area, g.mine, g.previous],
    ["해방촌 골목", "POI004", "none", null],
  );
  for (const bad of [
    { area: "POI999", title: "x" },
    { area: "POI004", title: "" },
    { area: "POI004", title: "x", e: 1 },
  ])
    assert.equal((await w.call("POST", "/api/clubs", bad)).status, 422);
  assert.equal(
    (await w.call("GET", "/api/clubs/" + "0".repeat(16))).status,
    404,
  );
  assert.equal(
    (await w.call("GET", "/api/clubs/" + w.code, undefined, "A".repeat(32)))
      .status,
    422,
  );
  assert.equal(
    (await w.call("POST", "/api/clubs/" + w.code, { kind: "leave", day: DAY }))
      .status,
    403,
  );
  for (const kw of [
    { last: 1320 },
    { last: 1381 },
    { last: true },
    { name: " " },
    { menu: "a\nb" },
    { extra: 1 },
  ])
    await w.join(0, 422, kw);
  assert.equal(
    (await w.call("POST", "/api/clubs/" + w.code, undefined, KEYS[0], "{"))
      .status,
    422,
  );
  assert.equal(
    (
      await w.call(
        "POST",
        "/api/clubs/" + w.code,
        undefined,
        KEYS[0],
        "x".repeat(5000),
      )
    ).status,
    413,
  );
  const evil = new Request("http://x/api/clubs", {
    method: "POST",
    headers: { Origin: "http://evil" },
    body: "{}",
  });
  assert.equal((await clubFetch(evil, w.env, new URL(evil.url))).status, 403);
});

test("confirm, privacy, 22:00 eligibility and next-morning settlement", async () => {
  const w = await setup();
  await w.join(0, 409, { day: NEXT });
  let s = await w.join(0);
  assert.deepEqual([s.mine, s.count, s.confirmed], ["waiting", 1, false]);
  await w.join(1, 409, { name: " 가게0 ", address: "서울 용산구 0길" });
  await w.join(1);
  await w.post(1, { kind: "leave", day: DAY });
  await w.join(1);
  s = await w.join(2);
  assert.deepEqual([s.mine, s.count, s.confirmed], ["confirmed", 3, true]);
  await w.post(2, { kind: "leave", day: DAY }, 409);
  await w.join(3);
  const pub = await w.get();
  assert.deepEqual(
    pub.shops.map((x) => x.name),
    ["가게0", "가게1", "가게2", "가게3"],
  );
  assert.deepEqual(Object.keys(pub.shops[0]).sort(), [
    "address",
    "category",
    "deadline",
    "end",
    "last",
    "menu",
    "mine",
    "mode",
    "name",
    "regularEnd",
    "start",
    "status",
  ]);
  assert.ok(!JSON.stringify(pub).includes(KEYS[0]));
  await w.post(3, { kind: "shutdown", day: DAY });
  w.time = at(DAY, "21:00");
  await w.join(4, 409);
  w.time = at(DAY, "22:30");
  s = await w.post(2, { kind: "shutdown", day: DAY });
  assert.deepEqual([s.mine, s.confirmed, s.expired], ["closed", false, false]);
  const report = {
    kind: "report",
    day: DAY,
    count: 12,
    sales: 300000,
    margin: 90000,
  };
  w.time = at(NEXT, "08:59");
  assert.deepEqual((await w.get(0)).previous, {
    day: DAY,
    eligible: false,
    report: null,
    mode: "group",
    start: 1320,
    end: 1380,
  });
  await w.post(0, report, 409);
  w.time = at(NEXT, "09:00");
  assert.equal((await w.get(2)).previous.eligible, true);
  assert.equal((await w.get(3)).previous.eligible, false);
  await w.post(3, report, 409);
  await w.post(4, report, 409);
  await w.post(0, { ...report, margin: 300001 }, 422);
  s = await w.post(0, report);
  assert.deepEqual(s.previous.report, {
    sales: 300000,
    count: 12,
    margin: 90000,
  });
  assert.deepEqual([s.day, s.count, s.mine], [NEXT, 0, "none"]);
  await w.post(0, report, 409);
  assert.equal((await w.get(1)).previous.report, null);
  assert.equal((await w.get()).previous, null);
});

test("temporary close below 3, 21:00 cancel", async () => {
  const w = await setup();
  await w.join(0);
  await w.join(1);
  await w.join(2);
  await w.post(2, { kind: "shutdown", day: DAY });
  let s = await w.get(0);
  assert.deepEqual([s.confirmed, s.count, s.mine], [false, 2, "waiting"]);
  await w.post(0, { kind: "leave", day: DAY });
  await w.join(2, 409);
  w.time = at(DAY, "21:00");
  s = await w.get(1);
  assert.deepEqual([s.expired, s.mine], [true, "expired"]);
  await w.post(1, { kind: "leave", day: DAY }, 409);
  w.time = at(NEXT, "10:00");
  assert.equal((await w.get(1)).previous.eligible, false);
});

test("streets, QR visit check-in and 8-week district stats", async () => {
  const w = await setup();
  const V = ["a", "b", "c"].map((c) => c.repeat(32));
  const streets = async () => (await w.call("GET", "/api/streets")).body;
  const go = async (tok, visitor, status = 200, reason) => {
    const r = await w.call("POST", "/api/visit-code/" + tok, { visitor });
    assert.equal(r.status, status, JSON.stringify(r.body));
    assert.equal(r.body.reason, reason);
    return r.body;
  };
  assert.deepEqual((await streets()).streets, []);
  await w.join(0);
  await w.join(1);
  // An application gets its QR right away; check-ins wait for confirmation
  const pre = (await w.get(0)).shops[0].checkin;
  assert.equal(
    (await w.call("GET", "/api/visit-code/" + pre)).body.state,
    "waiting",
  );
  await go(pre, "d".repeat(32), 409, "closed");
  const s = await w.join(2);
  const tok = s.shops[2].checkin;
  assert.match(tok, /^[0-9a-f]{32}$/);
  assert.deepEqual(
    s.shops.map((x) => "checkin" in x),
    [false, false, true],
  );
  assert.ok(!JSON.stringify(await w.get()).includes("checkin"));
  const tok0 = (await w.get(0)).shops[0].checkin;
  assert.equal(tok0, pre);
  const st = await streets();
  assert.deepEqual([st.day, st.minute], [DAY, 1080]);
  const [street] = st.streets;
  assert.deepEqual(Object.keys(street).sort(), [
    "area",
    "groupConfirmed",
    "id",
    "shops",
    "title",
  ]);
  assert.match(street.id, /^[0-9a-f]{16,}$/);
  assert.deepEqual(Object.keys(street.shops[0]).sort(), [
    "address",
    "category",
    "end",
    "id",
    "last",
    "menu",
    "mode",
    "name",
    "regularEnd",
    "start",
  ]);
  assert.deepEqual(
    [street.shops[0].category, street.shops[0].regularEnd],
    ["food", null],
  );
  for (const secret of [w.code, tok, tok0, ...KEYS])
    assert.ok(!JSON.stringify(st).includes(secret));
  assert.deepEqual((await w.call("GET", "/api/visit-code/" + tok)).body, {
    name: "가게2",
    menu: "국밥",
    category: "food",
    day: DAY,
    last: 1350,
    start: 1320,
    end: 1380,
    minute: 1080,
    from: 1290,
    until: 1410,
    state: "early",
  });
  assert.equal(
    (await w.call("GET", "/api/visit-code/" + "0".repeat(32))).status,
    404,
  );
  assert.equal((await w.call("GET", "/api/visit-code/xyz")).status, 404);
  const qr = await w.raw("GET", "/api/visit-qr/" + tok);
  assert.equal(qr.status, 200);
  assert.equal(qr.headers.get("Content-Type"), "image/svg+xml");
  assert.match(await qr.text(), /<svg/);
  assert.equal(
    (await w.raw("GET", "/api/visit-qr/" + "0".repeat(32))).status,
    404,
  );
  await go(tok, V[0], 409, "early"); // window opens 30 min before 22:00
  w.time = at(DAY, "21:30");
  assert.equal(
    (await w.call("GET", "/api/visit-code/" + tok)).body.state,
    "open",
  );
  w.time = at(DAY, "22:10");
  await go(tok, "A".repeat(32), 422);
  assert.equal(
    (await w.call("POST", "/api/visit-code/" + tok, { visitor: V[0], x: 1 }))
      .status,
    422,
  );
  assert.deepEqual(await go(tok, V[0]), { ok: true });
  assert.deepEqual(await go(tok, V[0]), { ok: true, again: true });
  await go(tok, V[1]);
  await go(tok0, V[0]);
  await w.post(0, { kind: "shutdown", day: DAY });
  await go(tok0, V[2], 409, "closed");
  assert.equal(
    (await w.call("GET", "/api/visit-code/" + tok0)).body.state,
    "closed",
  );
  w.time = at(DAY, "22:30");
  await go(tok, V[2], 409, "closed"); // shop 0 left after 22:00: group broken
  w.time = at(DAY, "23:00");
  assert.deepEqual((await streets()).streets, []);
  w.time = at(DAY, "23:30"); // 30 min after the 23:00 end
  await go(tok, V[2], 409, "late");
  await go(tok0, V[2], 409, "late");
  w.time = at(NEXT, "22:10");
  await go(tok, V[2], 409, "late");
  w.time = at(NEXT, "09:00");
  const r = {
    kind: "report",
    day: DAY,
    count: 10,
    sales: 200000,
    margin: 1000,
  };
  await w.post(0, r);
  await w.post(1, { ...r, margin: -5 });
  const stats = async () => (await w.call("GET", "/api/club-stats")).body;
  assert.deepEqual((await stats()).days[0], {
    day: DAY,
    area: "POI004",
    title: "해방촌 골목",
    joined: 3,
    confirmed: true,
    operated: 3,
    solo: 0,
    groupOperated: 3,
    visits: 3,
    reported: 2,
    orders: 20,
    sales: null,
    covered: 1,
  });
  await w.post(2, r);
  const row = (await stats()).days[0];
  assert.deepEqual([row.sales, row.covered], [600000, 2]);
  assert.ok(!JSON.stringify(await stats()).includes("가게"));
  w.time = at("2027-02-11", "09:00");
  assert.equal((await stats()).days.length, 1);
  w.time = at("2027-02-12", "09:00");
  assert.deepEqual((await stats()).days, []);
});

test("temporary close below 3 stops street, check-in and visits", async () => {
  const w = await setup();
  await w.join(0);
  await w.join(1);
  await w.join(2);
  const tok = (await w.get(1)).shops[1].checkin;
  await w.post(2, { kind: "shutdown", day: DAY });
  assert.equal((await w.get(1)).shops[1].checkin, tok); // waiting again
  assert.deepEqual((await w.call("GET", "/api/streets")).body.streets, []);
  w.time = at(DAY, "22:10");
  const r = await w.call("POST", "/api/visit-code/" + tok, {
    visitor: "a".repeat(32),
  });
  assert.deepEqual([r.status, r.body.reason], [409, "closed"]);
  const s = (await w.call("GET", "/api/club-stats")).body.days[0];
  assert.deepEqual([s.confirmed, s.operated, s.visits], [true, 0, 0]);
});

test("exact permit address and menu picture expire on shutdown", async () => {
  const w = await setup();
  const data =
    "data:image/webp;base64,UklGRiwAAABXRUJQVlA4TCAAAAAv38F3AAdQzvpH/wNCgsT/461E9D/jP//5z3/+85//Fw==";
  await w.join(0, 422, { photo: "data:image/webp;base64,YWJj" });
  await w.join(0, 413, {
    photo: "data:image/webp;base64," + "A".repeat(81924),
  });
  const res = await w.join(0, 200, {
    photo: data,
    address: "서울특별시 성동구 아차산로 103 (성수동)",
  });
  const url = res.shops[0].photo;
  const image = async () =>
    clubFetch(
      new Request("https://x" + url),
      w.env,
      new URL("https://x" + url),
    );
  const pic = await image();
  assert.equal(pic.headers.get("Content-Type"), "image/webp");
  assert.equal(
    Buffer.from(await pic.arrayBuffer()).toString("base64"),
    data.split(",")[1],
  );
  await w.join(1);
  await w.join(2);
  const [shop, other] = (await w.call("GET", "/api/streets")).body.streets[0]
    .shops;
  assert.ok(
    Math.abs(shop.lat - 37.545) < 0.001 &&
      Math.abs(shop.lng - 127.0558) < 0.001,
  );
  assert.equal(shop.photo, url);
  assert.equal(other.lat, undefined);
  assert.equal(other.photo, undefined);
  await w.post(0, { kind: "shutdown", day: DAY });
  assert.equal((await image()).status, 404);
});

test("mode/start/end validation and defaults", async () => {
  const w = await setup();
  for (const kw of [
    { mode: "x" },
    { start: -1 },
    { start: 1800 },
    { start: 1320, end: 1801 },
    { start: 1350, last: 1350, end: 1400 },
    { start: 1320, end: 1340, last: 1350 },
    { start: 1320.5 },
    { end: "1380" },
  ])
    await w.join(0, 422, kw);
  const s = await w.join(0, 200, { start: 1380, end: 1440, last: 1430 });
  assert.deepEqual(s.shops[0], {
    ...s.shops[0],
    mode: "group",
    start: 1380,
    end: 1440,
    status: "waiting",
    deadline: 1320,
  });
  assert.equal(
    (await w.join(1, 200, { mode: "solo", start: 1260, end: 1290, last: 1290 }))
      .shops[1].deadline,
    1290,
  );
  // Past midnight: until 06:00 the next morning (1800).
  const late = await w.join(2, 200, { start: 1500, end: 1800, last: 1790 });
  assert.deepEqual(
    [late.shops[2].start, late.shops[2].end, late.shops[2].deadline],
    [1500, 1800, 1440],
  );
});

test("solo: immediate, after group deadline, from expired, late check-in, map", async () => {
  const w = await setup();
  const V = "a".repeat(32);
  await w.join(0);
  w.time = at(DAY, "21:30");
  assert.equal((await w.get(0)).mine, "expired");
  assert.equal((await w.get(0)).count, 0);
  await w.post(0, { kind: "leave", day: DAY }, 409);
  await w.join(0, 409); // expired group cannot re-apply as group
  w.time = at(DAY, "22:20");
  let s = await w.join(0, 200, { mode: "solo" });
  assert.deepEqual(
    [s.mine, s.count, s.confirmed, s.expired],
    ["confirmed", 1, false, false],
  );
  const tok = s.shops[0].checkin;
  assert.match(tok, /^[0-9a-f]{32}$/);
  await w.join(0, 409, { mode: "solo", end: 1370 }); // never shorter
  await w.join(0, 409); // nor mode
  const st = (await w.call("GET", "/api/streets")).body.streets;
  assert.deepEqual(
    [st.length, st[0].groupConfirmed, st[0].shops[0].mode],
    [1, false, "solo"],
  );
  await w.join(1, 409, { mode: "solo", last: 1340 }); // after last
  w.time = at(DAY, "21:49");
  assert.equal(
    (await w.call("POST", "/api/visit-code/" + tok, { visitor: V })).status,
    409,
  ); // more than 30 min before it really joined
  w.time = at(DAY, "22:20");
  assert.equal(
    (await w.call("POST", "/api/visit-code/" + tok, { visitor: V })).status,
    200,
  );
  w.time = at(NEXT, "09:00");
  const p = (await w.get(0)).previous;
  assert.deepEqual([p.eligible, p.mode], [true, "solo"]);
  const row = (await w.call("GET", "/api/club-stats")).body.days[0];
  assert.deepEqual(
    [row.confirmed, row.operated, row.solo, row.groupOperated, row.visits],
    [false, 1, 1, 0, 1],
  );
});

test("check-in window: 30 min early, 30 min after an end past midnight", async () => {
  const w = await setup();
  const s = await w.join(0, 200, {
    mode: "solo",
    start: 1380,
    end: 1440,
    last: 1430,
  }); // 23:00-24:00
  const tok = s.shops[0].checkin;
  const go = async (visitor) => {
    const r = await w.call("POST", "/api/visit-code/" + tok, { visitor });
    return [r.status, r.body.reason];
  };
  const info = async () => (await w.call("GET", "/api/visit-code/" + tok)).body;
  assert.deepEqual([(await info()).from, (await info()).until], [1350, 1470]);
  w.time = at(DAY, "22:29");
  assert.deepEqual(await go("a".repeat(32)), [409, "early"]);
  w.time = at(DAY, "22:30");
  assert.deepEqual(await go("a".repeat(32)), [200, undefined]);
  w.time = at(DAY, "23:55"); // last order 23:50 passed: guests still eating
  assert.deepEqual(await go("a".repeat(32)), [200, undefined]);
  w.time = at(NEXT, "00:29"); // 24:00 end passed, next KST day
  assert.deepEqual([(await info()).day, (await info()).state], [DAY, "open"]);
  assert.deepEqual(await go("b".repeat(32)), [200, undefined]);
  w.time = at(NEXT, "00:30");
  assert.equal((await info()).state, "late");
  assert.deepEqual(await go("c".repeat(32)), [409, "late"]);
  w.time = at(NEXT, "09:00");
  const row = (await w.call("GET", "/api/club-stats")).body.days[0];
  assert.equal(row.visits, 2);
});

test("group switches to solo before deadline; solo counts toward a real 3-way overlap", async () => {
  const w = await setup();
  await w.join(0);
  await w.join(1);
  let s = await w.join(1, 200, { mode: "solo" });
  assert.deepEqual([s.mine, s.confirmed], ["confirmed", false]);
  s = await w.join(2, 200, {
    mode: "solo",
    start: 1350,
    end: 1410,
    last: 1400,
  }); // overlaps 22:30-23:00
  assert.deepEqual([s.confirmed, (await w.get(0)).mine], [true, "confirmed"]);
  assert.deepEqual(
    (await w.call("GET", "/api/streets")).body.streets[0].groupConfirmed,
    true,
  );
});

test("pairwise-only overlap does not confirm; late solo cannot revive lapsed group", async () => {
  const w = await setup();
  await w.join(0, 200, { start: 1200, end: 1260, last: 1250 });
  await w.join(1, 200, { start: 1230, end: 1290, last: 1280 });
  let s = await w.join(2, 200, { start: 1270, end: 1330, last: 1320 }); // A-B, B-C only
  assert.deepEqual([s.confirmed, s.mine], [false, "waiting"]);
  await w.join(3, 200, { start: 1340, end: 1400, last: 1390 }); // groups D/E, deadline 21:20
  s = await w.join(4, 200, { start: 1340, end: 1400, last: 1390 });
  assert.equal(s.confirmed, false); // C ends 22:10, D/E start 22:20
  w.time = at(DAY, "21:20");
  s = await w.post(3, {
    kind: "join",
    name: "가게9",
    menu: "국밥",
    address: "서울 9길",
    last: 1350,
    day: DAY,
    mode: "solo",
  });
  assert.deepEqual([s.mine, s.confirmed], ["confirmed", false]);
  assert.equal((await w.get(4)).mine, "expired");
});

test("closing a supporter pulls only group shops; solo and ran minutes survive", async () => {
  const w = await setup();
  await w.join(0);
  await w.join(1);
  await w.join(2, 200, { mode: "solo" });
  const tok0 = (await w.get(0)).shops[0].checkin;
  const tok2 = (await w.get(2)).shops[2].checkin;
  assert.equal((await w.get(0)).mine, "confirmed");
  await w.post(1, { kind: "shutdown", day: DAY }); // before 22:00: overlap breaks
  assert.equal((await w.get(0)).mine, "waiting");
  const st = (await w.call("GET", "/api/streets")).body.streets[0];
  assert.deepEqual(
    [st.groupConfirmed, st.shops.map((x) => x.mode)],
    [false, ["solo"]],
  );
  w.time = at(DAY, "22:10");
  const r = await w.call("POST", "/api/visit-code/" + tok0, {
    visitor: "a".repeat(32),
  });
  assert.deepEqual([r.status, r.body.reason], [409, "closed"]);
  assert.equal(
    (
      await w.call("POST", "/api/visit-code/" + tok2, {
        visitor: "a".repeat(32),
      })
    ).status,
    200,
  );
});

test("emergency closure ends joint listing but preserves earned settlement", async () => {
  const w = await setup();
  await w.join(0);
  await w.join(1);
  await w.join(2, 200, { end: 1410, last: 1400 });
  w.time = at(DAY, "22:05");
  await w.post(1, { kind: "shutdown", day: DAY });
  assert.deepEqual(
    [(await w.get(0)).mine, (await w.get(2)).mine],
    ["expired", "expired"],
  );
  w.time = at(DAY, "23:10");
  const st = (await w.call("GET", "/api/streets")).body.streets;
  assert.deepEqual(st, []);
  w.time = at(NEXT, "09:00");
  assert.equal((await w.get(1)).previous.eligible, true);
  const row = (await w.call("GET", "/api/club-stats")).body.days[0];
  assert.deepEqual([row.operated, row.groupOperated, row.solo], [3, 3, 0]);
});

test("invite codes are separate even in the same area", async () => {
  const w = await setup();
  const other = (
    await w.call("POST", "/api/clubs", { area: "POI004", title: "다른 골목" })
  ).body.code;
  await w.call(
    "POST",
    "/api/clubs/" + other,
    { kind: "join", name: "x", menu: "y", address: "z", last: 1350, day: DAY },
    KEYS[3],
  );
  await w.join(0);
  const s = await w.join(1);
  assert.deepEqual([s.count, s.confirmed], [2, false]);
});

// Shops' own regular hours: public, but never an extension.
const regular = (w, i, status = 200, kw = {}) =>
  w.join(i, status, {
    mode: "regular",
    category: "cafe",
    start: 1080,
    end: 1260,
    last: 1230,
    ...kw,
  });
const publicStreets = async (w) =>
  (await w.call("GET", "/api/streets")).body.streets;

test("regular alone: public without QR, pledge or stats", async () => {
  const w = await setup();
  await regular(w, 0, 422, { category: "bank" });
  await regular(w, 0, 422, { mode: "night" });
  await w.join(0, 422, { mode: "regular", last: 1230 }); // hours required
  await regular(w, 0, 422, { start: 1300 });
  const s = await regular(w, 0, 200, { menu: "드립 커피" });
  assert.deepEqual([s.mine, s.count, s.confirmed], ["regular", 1, false]);
  const own = s.shops[0];
  assert.deepEqual(
    [own.mode, own.status, own.category, own.regularEnd, own.last],
    ["regular", "regular", "cafe", 1260, 1230],
  );
  assert.ok(!JSON.stringify(s).includes("checkin"));
  const [street] = await publicStreets(w);
  assert.equal(street.groupConfirmed, false);
  const row = street.shops[0];
  assert.deepEqual(
    [row.mode, row.start, row.end, row.last, row.regularEnd, row.status],
    ["regular", 1080, 1260, 1230, 1260, undefined],
  );
  await regular(w, 1);
  await regular(w, 2); // three regular shops: no pledge
  assert.equal((await w.get(0)).confirmed, false);
  assert.equal((await publicStreets(w))[0].groupConfirmed, false);
  await regular(w, 3, 409, { name: "가게0", address: "서울 용산구 0길" });
  w.time = at(DAY, "20:30"); // past last order: off the map
  assert.deepEqual(await publicStreets(w), []);
  assert.equal((await w.get(0)).count, 0);
  await w.post(0, { kind: "shutdown", day: DAY }, 409);
  w.time = at(NEXT, "09:00");
  assert.equal((await w.get(0)).previous.eligible, false);
  await w.post(
    0,
    { kind: "report", day: DAY, count: 1, sales: 1, margin: 0 },
    409,
  );
  const [stat] = (await w.call("GET", "/api/club-stats")).body.days;
  assert.deepEqual([stat.joined, stat.operated, stat.confirmed], [0, 0, false]);
});

test("regular to group keeps hours until three real extensions", async () => {
  const w = await setup();
  await regular(w, 0);
  const s = await w.join(0, 200, { mode: "group", start: 1320, end: 1380 });
  const own = s.shops[0];
  assert.deepEqual(
    [s.mine, own.mode, own.start, own.regularEnd],
    ["waiting", "group", 1260, 1260],
  );
  await w.join(0, 409, { mode: "group", start: 1200, end: 1380, last: 1250 });
  assert.equal((await publicStreets(w))[0].shops[0].mode, "regular");
  await regular(w, 3);
  await w.join(1, 200, { mode: "group", start: 1260, end: 1380 });
  assert.equal((await w.get(0)).mine, "waiting"); // regular not counted
  const c = await w.join(2, 200, { mode: "group", start: 1260, end: 1380 });
  assert.equal(c.confirmed, true);
  assert.equal((await w.get(0)).mine, "confirmed");
  assert.equal((await w.get(3)).mine, "regular");
  const [street] = await publicStreets(w);
  const modes = Object.fromEntries(
    street.shops.map((x) => [x.name, [x.mode, x.start]]),
  );
  assert.deepEqual(modes["가게0"], ["group", 1260]);
  assert.deepEqual(modes["가게3"], ["regular", 1080]);
  await regular(w, 0, 409);
  w.time = at(NEXT, "09:00");
  const [stat] = (await w.call("GET", "/api/club-stats")).body.days;
  assert.deepEqual([stat.joined, stat.operated], [3, 3]);
});

test("group lapse or leave keeps regular; solo switch; shutdown", async () => {
  const w = await setup();
  const hours = { start: 900, end: 1200, last: 1180 };
  await regular(w, 0, 200, hours);
  await w.join(0, 200, { mode: "group", start: 1320, end: 1380 });
  await w.post(0, { kind: "leave", day: DAY });
  let s = await w.get(0);
  assert.deepEqual([s.mine, s.shops[0].mode], ["regular", "regular"]);
  await w.join(0, 200, { mode: "group", start: 1320, end: 1380 });
  w.time = at(DAY, "19:01");
  s = await w.get(0);
  assert.deepEqual([s.mine, s.shops[0].mode], ["expired", "regular"]);
  assert.equal((await publicStreets(w))[0].shops[0].mode, "regular");
  s = await w.join(0, 200, { mode: "solo", start: 1320, end: 1380 });
  assert.deepEqual(
    [s.mine, s.shops[0].start, s.shops[0].mode],
    ["confirmed", 1200, "solo"],
  );
  assert.ok(s.shops[0].checkin);
  assert.equal((await publicStreets(w))[0].shops[0].mode, "solo");
  await w.post(0, { kind: "shutdown", day: DAY });
  assert.deepEqual(await publicStreets(w), []);
  assert.equal((await w.get(0)).mine, "closed");
});

test("regular leave withdraws entry and photo", async () => {
  const w = await setup();
  const photo =
    "data:image/webp;base64," +
    "UklGRiwAAABXRUJQVlA4TCAAAAAv38F3AAdQzvpH/wNCgsT/461E9D/jP//5z3/+85//Fw==";
  const url = (await regular(w, 0, 200, { photo })).shops[0].photo;
  assert.match(url, /^\/api\/shop-photo\/[0-9a-f]{32}$/);
  await w.post(0, { kind: "leave", day: DAY });
  assert.equal((await w.get(0)).mine, "none");
  assert.deepEqual(await publicStreets(w), []);
});

test("owner can update public details without changing registered hours", async () => {
  const w = await setup();
  const before = await w.join(1, 200, { mode: "solo", end: 1410 });
  const cmd = {
    kind: "update",
    day: DAY,
    name: "한옥",
    address: "서울 종로구 돈화문로11길 15",
    menu: "커피",
    category: "cafe",
    photo: null,
  };
  await w.post(2, cmd, 409);
  await w.post(1, { ...cmd, mode: "regular" }, 422);
  w.time = at(DAY, "21:05");
  const after = await w.post(1, cmd);
  for (const k of ["checkin", "status", "mode", "start", "end", "last"])
    assert.equal(after.shops[0][k], before.shops[0][k]);
  const pub = (await w.call("GET", "/api/streets")).body.streets[0].shops[0];
  assert.equal(pub.name, "한옥");
  assert.equal(pub.category, "cafe");
  assert.ok(pub.lat > 37);
});

test("night clock: the night's date turns at 06:00 KST", () => {
  const t = (day, hhmm) => clock(at(day, hhmm));
  assert.deepEqual(
    [t(NEXT, "00:30").day, t(NEXT, "00:30").minute, t(NEXT, "00:30").previous],
    [DAY, 1470, "2026-12-17"],
  );
  assert.deepEqual(
    [t(NEXT, "05:59").day, t(NEXT, "05:59").minute],
    [DAY, 1799],
  );
  assert.deepEqual(
    [t(NEXT, "06:00").day, t(NEXT, "06:00").minute],
    [NEXT, 360],
  );
  assert.deepEqual([t(DAY, "23:59").day, t(DAY, "23:59").minute], [DAY, 1439]);
});

test("extension past midnight: map, check-in, 06:00 rollover, morning report", async () => {
  const w = await setup();
  w.time = at(DAY, "23:00");
  const s = await w.join(0, 200, {
    mode: "solo",
    start: 1440,
    end: 1560,
    last: 1530,
  });
  const tok = s.shops[0].checkin;
  const go = async (visitor) =>
    (await w.call("POST", "/api/visit-code/" + tok, { visitor })).status;
  w.time = at(NEXT, "00:30"); // still the night of DAY
  const st = (await w.call("GET", "/api/streets")).body;
  assert.deepEqual(
    [st.day, st.minute, st.streets[0].shops[0].end],
    [DAY, 1470, 1560],
  );
  assert.equal((await w.get(0)).mine, "confirmed");
  assert.equal(await go("a".repeat(32)), 200);
  w.time = at(NEXT, "02:29"); // 02:00 end + 30
  assert.deepEqual((await w.call("GET", "/api/streets")).body.streets, []);
  assert.equal(await go("b".repeat(32)), 200);
  w.time = at(NEXT, "02:30");
  assert.equal(await go("c".repeat(32)), 409);
  w.time = at(NEXT, "08:59");
  const p = (await w.get(0)).previous;
  assert.deepEqual([p.day, p.eligible, p.end], [DAY, false, 1560]);
  await w.post(
    0,
    { kind: "report", day: DAY, count: 4, sales: 80000, margin: 20000 },
    409,
  );
  w.time = at(NEXT, "09:00");
  assert.equal((await w.get(0)).previous.eligible, true);
  await w.post(0, {
    kind: "report",
    day: DAY,
    count: 4,
    sales: 80000,
    margin: 20000,
  });
  const row = (await w.call("GET", "/api/club-stats")).body.days[0];
  assert.deepEqual(
    [row.day, row.operated, row.visits, row.orders],
    [DAY, 1, 2, 4],
  );
});

test("an extension still running at 06:00 checks in until its end + 30", async () => {
  const w = await setup();
  w.time = at(DAY, "23:00");
  const s = await w.join(0, 200, {
    mode: "solo",
    start: 1380,
    end: 1800,
    last: 1770,
  });
  const tok = s.shops[0].checkin;
  w.time = at(NEXT, "06:29");
  const r = await w.call("POST", "/api/visit-code/" + tok, {
    visitor: "a".repeat(32),
  });
  assert.equal(r.status, 200);
  w.time = at(NEXT, "06:30");
  const late = await w.call("POST", "/api/visit-code/" + tok, {
    visitor: "b".repeat(32),
  });
  assert.deepEqual([late.status, late.body.reason], [409, "late"]);
});

test("더 연장하기: a confirmed extension ends later, keeping status and QR", async () => {
  const w = await setup();
  for (const i of [0, 1, 2]) await w.join(i); // group 22:00-23:00, last 22:30
  const before = await w.get(0);
  assert.equal(before.confirmed, true);
  const tok = before.shops[0].checkin;
  w.time = at(DAY, "22:40"); // past the group deadline, before its end
  await w.join(0, 409, { end: 1370 }); // never shorter
  await w.join(0, 409, { end: 1440, last: 1340 }); // last order never earlier
  await w.join(0, 409, { mode: "solo", end: 1440, last: 1430 }); // same mode
  await w.join(0, 409, { start: 1330, end: 1440, last: 1430 }); // same start
  await w.join(0, 409, { end: 1440, last: 1360 }); // last already passed
  const s = await w.join(0, 200, { end: 1500, last: 1470 }); // to 01:00
  const own = s.shops.find((x) => x.mine);
  assert.deepEqual(
    [s.confirmed, own.status, own.end, own.last, own.checkin],
    [true, "confirmed", 1500, 1470, tok],
  );
  w.time = at(DAY, "23:00");
  await w.join(1, 409, { end: 1440, last: 1430 }); // its own end reached
  w.time = at(NEXT, "00:50");
  const st = (await w.call("GET", "/api/streets")).body.streets[0].shops;
  assert.deepEqual(
    st.map((x) => x.end),
    [1500],
  );
  w.time = at(NEXT, "01:29");
  const info = (await w.call("GET", "/api/visit-code/" + tok)).body;
  assert.deepEqual([info.until, info.state], [1530, "open"]);
});

test("더 연장하기 from regular hours keeps the start at the regular end", async () => {
  const w = await setup();
  await regular(w, 0, 200, { start: 1080, end: 1320, last: 1300 });
  w.time = at(DAY, "21:00");
  let s = await w.join(0, 200, {
    mode: "solo",
    start: 1080,
    end: 1380,
    last: 1370,
  });
  assert.deepEqual([s.shops[0].start, s.shops[0].status], [1320, "confirmed"]);
  w.time = at(DAY, "22:50");
  s = await w.join(0, 200, {
    mode: "solo",
    start: 1080,
    end: 1560,
    last: 1530,
  });
  assert.deepEqual(
    [s.shops[0].start, s.shops[0].end, s.shops[0].regularEnd],
    [1320, 1560, 1320],
  );
});

test("tonight's offer: discount and perk are separate, extension only", async () => {
  const w = await setup();
  for (const kw of [
    { discount: 51 },
    { discount: -1 },
    { discount: "10" },
    { discount: 10.5 },
    { perk: "가".repeat(21) },
    { perk: "음료\n한 잔" },
    { perk: 3 },
  ])
    await w.join(0, 422, { mode: "solo", ...kw });
  const perk = "인증하면 음료 한 잔";
  let s = await w.join(0, 200, {
    mode: "solo",
    discount: 10,
    perk: "  인증하면   음료 한 잔 ",
  });
  assert.deepEqual([s.shops[0].discount, s.shops[0].perk], [10, perk]);
  const tok = s.shops[0].checkin;
  const street = async () =>
    (await w.call("GET", "/api/streets")).body.streets[0].shops[0];
  const visit = async () =>
    (await w.call("GET", "/api/visit-code/" + tok)).body;
  assert.deepEqual(
    [(await street()).discount, (await street()).perk],
    [10, perk],
  );
  assert.deepEqual(
    [(await visit()).discount, (await visit()).perk],
    [10, perk],
  );
  // Each join overwrites: only a perk now, then nothing at all.
  s = await w.join(0, 200, { mode: "solo", perk: "디저트 무료" });
  assert.deepEqual(
    [s.shops[0].discount, s.shops[0].perk],
    [undefined, "디저트 무료"],
  );
  s = await w.join(0, 200, { mode: "solo", discount: 0, perk: "  " });
  assert.ok(!("discount" in s.shops[0]) && !("perk" in s.shops[0]));
  assert.ok(!("perk" in (await street())) && !("discount" in (await visit())));
  // 더 연장하기 carries the offer too.
  s = await w.join(0, 200, { mode: "solo", end: 1440, discount: 20 });
  assert.deepEqual([s.shops[0].end, s.shops[0].discount], [1440, 20]);
  // Regular hours never carry an offer.
  s = await regular(w, 1, 200, { discount: 10, perk: "쿠폰" });
  const reg = s.shops.find((x) => x.mode === "regular");
  assert.ok(!("discount" in reg) && !("perk" in reg));
  await regular(w, 1, 422, { discount: 60 });
});
