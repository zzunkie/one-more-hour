import bundle from "./bundle.json";

const { data, scenarios, defaultScenarios, placeByArea } = bundle;
const AFTERNOON = 990,
  EVENING = 1170,
  DEADLINE = 1260,
  OPEN = 1320,
  CLOSE = 1380,
  MORNING = 1980;
const LIMIT = 3;
export const id = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
export const validId = (value) =>
  typeof value === "string" && /^[0-9a-f]{16}$/.test(value);
export const validArea = (value) =>
  typeof value === "string" && Object.hasOwn(data, value);

export class Invalid extends Error {
  constructor(status = 422) {
    super(
      status === 409
        ? "상태가 바뀌었어요. 현재 화면을 확인해 주세요."
        : "입력값을 확인해 주세요.",
    );
    this.status = status;
  }
}
export function check(ok, status) {
  if (!ok) throw new Invalid(status);
}
const requireState = (ok) => check(ok, 409);
const integer = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const short = (s, length) => typeof s === "string" && [...s].length <= length;
const object = (v) => v && typeof v === "object" && !Array.isArray(v);
const kinds = new Set(
  "area scenario clock rehearse repeat new advance realtime play pause join leave shutdown visit report".split(
    " ",
  ),
);
const fields = new Set(
  "kind area run shop scenario minute costs sales count visitor".split(" "),
);

export function action(input, qr) {
  check(
    object(input) && validArea(input.area) && typeof input.run === "string",
  );
  if (qr) {
    const { area, run, shop, visitor } = input;
    check(
      validId(run) &&
        typeof visitor === "string" &&
        /^[a-zA-Z0-9-]{12,64}$/.test(visitor),
    );
    input = {
      kind: "visit",
      area,
      run,
      visitor,
      shop:
        typeof shop === "string" && /^\d+$/.test(shop) ? Number(shop) : shop,
    };
  }
  check(
    Object.keys(input).every((k) => fields.has(k)) && kinds.has(input.kind),
  );
  const a = {
    shop: 0,
    scenario: "",
    minute: 0,
    sales: 0,
    count: 0,
    visitor: "",
    ...input,
  };
  check(
    integer(a.shop, 0, 3) &&
      short(a.scenario, 40) &&
      Number.isInteger(a.minute) &&
      integer(a.sales, 0, 100000000) &&
      integer(a.count, 0, 10000) &&
      short(a.visitor, 64),
  );
  if (a.costs != null) {
    const c = a.costs;
    check(
      object(c) &&
        Object.keys(c).length === 5 &&
        integer(c.people, 1, 30) &&
        integer(c.wage, 1, 1000000) &&
        integer(c.food, 0, 95) &&
        Number.isFinite(c.usual) &&
        c.usual >= 0 &&
        c.usual <= 10000 &&
        integer(c.ticket, 1, 10000000),
    );
  }
  if (a.kind === "realtime")
    return { ...a, kind: "scenario", scenario: "live" };
  return a;
}

function fresh(minute = EVENING, scenario = null) {
  return {
    scenario,
    run: id(),
    minute,
    play: null,
    joined: minute === EVENING ? [1, 2] : [],
    confirmed: false,
    closed: [],
    visits: [],
    via_qr: 0,
    via_laptop: 0,
    reports: {},
    costs: {},
    expired: false,
  };
}
const defaults = ({ ticket, usual }) => ({
  people: 3,
  wage: 16050,
  food: 40,
  ticket,
  usual,
});
const nights = () => ({ jongno: fresh(), seongsu: fresh() });
export const live = (state) => state?.nights.jongno.scenario === "live";
function expire(n) {
  Object.assign(n, { at_deadline: n.joined.length, joined: [], expired: true });
}
function advance(n, minute) {
  if (n.minute < EVENING && minute >= EVENING) {
    for (const i of [1, 2])
      if (!n.joined.includes(i) && !n.closed.includes(i)) n.joined.push(i);
    n.confirmed = n.joined.length >= LIMIT;
  }
  if (n.minute < DEADLINE && minute >= DEADLINE && !n.confirmed) {
    expire(n);
    n.costs = {};
  }
  n.minute = minute;
  if (minute >= DEADLINE) n.play = null;
}

const day = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
const archive = (kv, nights) => kv.put(nights.jongno.date, nights);
function enterLive(kv, state, now) {
  const date = day(now);
  state.nights =
    kv.get(date) ??
    Object.fromEntries(
      Object.keys(data).map((k) => [k, { ...fresh(0, "live"), date }]),
    );
  for (const n of Object.values(state.nights)) delete n.override;
  state.previous = kv.get(day(now - 86400000)) ?? null;
}
function tick(kv, state, now) {
  if (live(state)) {
    if (state.nights.jongno.date !== day(now)) {
      archive(kv, state.nights);
      enterLive(kv, state, now);
    }
    const minute = (Math.floor(now / 60000) + 540) % 1440;
    for (const n of Object.values(state.nights))
      n.minute = n.override ?? minute;
    for (const n of Object.values(state.previous ?? {}))
      n.minute = minute + 1440;
  } else {
    for (const [area, n] of Object.entries(state.nights)) {
      if (!Object.hasOwn(scenarios[area], n.scenario))
        n.scenario = defaultScenarios[area];
      if (n.play)
        advance(
          n,
          Math.min(
            DEADLINE,
            Math.max(n.minute, Math.floor((now / 1000 - n.play) * 5)),
          ),
        );
    }
  }
}
function mutate(kv, state, a, now, qr) {
  const active = live(state);
  const { area, kind, shop: i, minute, scenario } = a;
  const previous =
    kind === "report" && active && state.previous?.[area].run === a.run;
  const n = (previous ? state.previous : state.nights)[area];
  requireState(a.run === n.run);
  const shop = data[area].shops[i],
    t = n.minute,
    joined = n.joined;
  if (
    active &&
    (kind === "rehearse" || (kind === "scenario" && scenario !== "live"))
  ) {
    archive(kv, state.nights);
    delete state.previous;
    state.nights = nights();
  }
  switch (kind) {
    case "scenario":
      state.area = area;
      if (scenario === "live") {
        if (!active) enterLive(kv, state, now);
      } else {
        requireState(Object.hasOwn(scenarios[area], scenario));
        state.nights[area] = fresh(EVENING, scenario);
      }
      break;
    case "clock":
      requireState(active);
      delete n.override;
      break;
    case "area":
      state.area = area;
      break;
    case "rehearse":
      requireState([AFTERNOON, EVENING].includes(minute));
      state.area = "jongno";
      state.nights = {
        jongno: { ...fresh(minute), quick: minute === EVENING },
        seongsu: fresh(),
      };
      break;
    case "repeat":
      requireState(
        state.area === area &&
          area === "jongno" &&
          n.quick &&
          t === EVENING &&
          n.confirmed &&
          !n.play &&
          !n.visits.length &&
          !Object.keys(n.reports).length,
      );
      state.nights.jongno = { ...fresh(), quick: true };
      break;
    case "new":
      requireState(!active && [AFTERNOON, EVENING].includes(minute));
      state.area = area;
      state.nights[area] = fresh(minute, n.scenario);
      break;
    case "advance":
      if (active) {
        requireState(integer(minute, 0, 1439) || minute === MORNING);
        n.override = minute;
      } else {
        requireState(
          [EVENING, DEADLINE, OPEN, 1350, CLOSE, MORNING].includes(minute) &&
            minute > t,
        );
        n.play = null;
        advance(n, minute);
      }
      break;
    case "play":
      requireState(!active && t < DEADLINE && !n.play);
      n.play = now / 1000 - t / 5;
      break;
    case "pause":
      n.play = null;
      break;
    case "join":
      requireState(
        t < DEADLINE && !joined.includes(i) && !n.closed.includes(i),
      );
      joined.push(i);
      n.costs[i] = a.costs ?? defaults(shop);
      n.confirmed = joined.length >= LIMIT;
      break;
    case "leave":
      requireState(t < DEADLINE && !n.confirmed && joined.includes(i));
      joined.splice(joined.indexOf(i), 1);
      delete n.costs[i];
      break;
    case "shutdown":
      requireState(n.confirmed && joined.includes(i) && t < CLOSE);
      joined.splice(joined.indexOf(i), 1);
      n.closed.push(i);
      n.confirmed = joined.length >= LIMIT;
      if (!n.confirmed && t >= DEADLINE)
        Object.assign(n, { joined: [], expired: true });
      break;
    case "visit":
      requireState(
        n.confirmed &&
          joined.includes(i) &&
          t >= OPEN &&
          t < shop.last &&
          a.visitor,
      );
      if (!n.visits.includes(a.visitor)) {
        n.visits.push(a.visitor);
        n[qr ? "via_qr" : "via_laptop"]++;
      }
      break;
    case "report": {
      requireState(
        t >= MORNING &&
          n.confirmed &&
          joined.includes(i) &&
          !!a.count === !!a.sales,
      );
      const c = n.costs[i] ?? defaults(shop);
      const margin =
        Math.floor((a.sales * (100 - c.food)) / 100) - c.people * c.wage;
      n.reports[i] = { count: a.count, sales: a.sales, margin };
      if (previous) archive(kv, state.previous);
    }
  }
}

// Always decorate a copy: clock overrides may hide, but must never erase, applications.
function present(state, city) {
  for (const [area, n] of Object.entries(state.nights)) {
    const { forecasts, ...info } = data[area];
    Object.assign(n, info, { visits: n.visits.length });
    if (city) {
      if (n.minute >= DEADLINE && !n.confirmed && !n.expired) expire(n);
      Object.assign(n, {
        forecast: {},
        event: "오늘 실시간",
        event_en: "Live today",
        city:
          city.places.find(
            (r) =>
              city.configured && r.place === placeByArea[area] && r.observed,
          ) ?? null,
      });
      const prev = state.previous?.[area];
      if (prev) {
        if (!prev.confirmed && !prev.expired) expire(prev);
        Object.assign(prev, info, {
          visits: prev.visits.length,
          forecast: {},
          event: "전날 영업",
          event_en: "Previous night",
        });
      }
    } else {
      const [date, , event, event_en] = scenarios[area][n.scenario];
      Object.assign(n, {
        date,
        event,
        event_en,
        forecast: { ...forecasts[n.scenario] },
      });
      if (n.minute < EVENING) delete n.forecast.p1930;
      if (n.minute < MORNING) delete n.forecast.y;
    }
  }
  delete state.cityRevision;
  return { ...state, city, transport: "poll" };
}

export function snapshot(kv, a, qr, observations, now = Date.now()) {
  const state = kv.get("room") ?? { area: "jongno", nights: nights(), rev: 0 };
  const before = JSON.stringify(state);
  tick(kv, state, now);
  if (a) {
    mutate(kv, state, a, now, qr);
    tick(kv, state, now);
  }
  const city = live(state) ? observations : null;
  state.cityRevision = city
    ? [
        city.configured,
        ...city.places.map((r) => [r.place, r.status, r.fetched]),
      ]
    : null;
  if (JSON.stringify(state) !== before) {
    state.rev++;
    kv.put("room", state);
  }
  return present(structuredClone(state), city);
}

export function openings(state, area) {
  const n = state.nights[area];
  const shops = [];
  if (n.confirmed && n.minute < CLOSE) {
    for (const i of n.joined) {
      const { name, en, menu, dish, lat, lon, last } = n.shops[i];
      if (n.minute < last)
        shops.push({
          name,
          en,
          menu,
          dish,
          lat,
          lon,
          lastOrder:
            Math.floor(last / 60) + ":" + String(last % 60).padStart(2, "0"),
          until: "23:00",
        });
    }
  }
  return { replay: n.scenario !== "live", date: n.date, area, shops };
}
