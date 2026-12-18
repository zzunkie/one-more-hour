// 자치구 상권 보고서 (/district). 실제 API만 읽는다: /api/places, /api/streets, /api/club-stats.
// 호스트가 body.className="local-report"와 #root를 제공하고 이 모듈을 동적 import한다.

const CSS_HREF = new URL("./local-report.css", import.meta.url).href;
const DAY_MS = 86400000;
// 밤 날짜는 KST 06:00에 바뀌고, 시각은 그 날짜 0시부터 지난 분(360~1799)이다. 연장은 다음 날 06:00(1800)까지 열 수 있다.
const DAY_END = 1800;
const JOINT = 3; // 공동연장 최소 점포 수
export const RANGES = [
  { key: "7d", label: "7일", days: 7 },
  { key: "4w", label: "4주", days: 28 },
  { key: "8w", label: "8주", days: 56 },
];
export const METRICS = [
  { key: "orders", label: "연장 시간 결제", unit: "건" },
  { key: "visits", label: "QR 방문", unit: "명" },
  { key: "operated", label: "연장 영업 가게", unit: "곳" },
  { key: "sales", label: "연장 매출", unit: "원" },
];

/* ---------- 순수 계산 (테스트 대상) ---------- */

export function shiftDay(day, n) {
  return new Date(Date.parse(day + "T00:00:00Z") + n * DAY_MS).toISOString().slice(0, 10);
}

export function windowOf(today, days, offset = 0) {
  // 완료된 밤만: 어제부터 거꾸로 days일
  const end = shiftDay(today, -1 - offset * days);
  return { start: shiftDay(end, -(days - 1)), end };
}

export function dates(w) {
  const out = [];
  for (let d = w.start; d <= w.end; d = shiftDay(d, 1)) out.push(d);
  return out;
}

const int = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

export function summarize(rows) {
  const s = {
    rows: rows.length, streets: new Set(), jointDays: new Set(), joined: 0, operated: 0,
    visits: 0, reported: 0, orders: 0, covered: 0, sales: 0, salesRows: 0, hiddenRows: 0,
  };
  for (const r of rows) {
    s.streets.add(r.area + "\u0000" + r.title);
    if (r.confirmed === true && int(r.operated) >= JOINT) s.jointDays.add(r.day);
    s.joined += int(r.joined);
    s.operated += int(r.operated);
    s.visits += int(r.visits);
    s.reported += int(r.reported);
    s.orders += int(r.orders);
    s.covered += int(r.covered);
    if (Number.isInteger(r.sales)) { s.sales += r.sales; s.salesRows += 1; }
    else if (int(r.reported) > 0) s.hiddenRows += 1;
  }
  return {
    ...s,
    streets: s.streets.size,
    jointDays: s.jointDays.size,
    sales: s.salesRows ? s.sales : null,
    coverRate: s.reported ? s.covered / s.reported : null,
    // 18시 이후 매출 비중: 계약에 전일 매출이 없어 계산하지 않는다.
    eveningShare: null,
  };
}

export function inWindow(rows, w, area) {
  return rows.filter((r) => r.day >= w.start && r.day <= w.end && (!area || r.area === area));
}

export function series(rows, w, metric) {
  const by = new Map(dates(w).map((d) => [d, null]));
  for (const r of rows) {
    if (!by.has(r.day)) continue;
    const cur = by.get(r.day) || { value: 0, joint: false, rows: 0, hidden: false };
    const v = r[metric];
    if (metric === "sales" && !Number.isInteger(v)) cur.hidden = cur.hidden || int(r.reported) > 0;
    else cur.value += int(v);
    cur.joint = cur.joint || (r.confirmed === true && int(r.operated) >= JOINT);
    cur.rows += 1;
    by.set(r.day, cur);
  }
  return [...by].map(([day, p]) => ({ day, ...(p || { value: null, joint: false, rows: 0, hidden: false }) }));
}

export function change(cur, prev) {
  if (cur == null || prev == null) return null;
  if (prev === 0) return cur === 0 ? 0 : null;
  return (cur - prev) / prev;
}

export function liveShops(streets, minute, area) {
  if (!Array.isArray(streets) || minute >= DAY_END) return [];
  return streets
    .filter((s) => !area || s.area === area)
    .map((s) => ({ ...s, shops: (s.shops || []).filter((p) => Number.isInteger(p.last) && p.last > minute && (p.mode !== "regular" || !(p.start > minute))) }))
    .filter((s) => s.shops.length);
}

const PARTNER_FIELDS = ["street_id", "area", "street", "shop_id", "name", "menu", "address", "last", "start", "end", "mode"];

export function partnerRows(streets, places) {
  const out = [];
  for (const s of streets)
    for (const p of s.shops)
      out.push({
        street_id: String(s.id), area: places[s.area] || s.area, street: s.title,
        shop_id: String(p.id), name: p.name, menu: p.menu, address: p.address, last: hhmm(p.last),
        start: hhmm(p.start), end: hhmm(p.end), mode: ["solo", "group", "regular"].includes(p.mode) ? p.mode : "",
      });
  return out;
}

export function toCSV(rows) {
  const cell = (v) => {
    let t = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // 수식 주입 방지
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  return "﻿" + [PARTNER_FIELDS.join(","), ...rows.map((r) => PARTNER_FIELDS.map((k) => cell(r[k])).join(","))].join("\r\n") + "\r\n";
}

export function hhmm(m) {
  if (!Number.isInteger(m)) return "";
  // 밤 날짜 기준 분(0~1800)을 받아 자정을 넘긴 분은 접어 쓴다(1530 = 01:30). 자정 종료(1440)는 24:00으로 쓴다.
  if (m === 1440) return "24:00";
  return String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}
// 밤 날짜와 그 기준 분을 실제 달력 날짜·시각으로(토요일 00:30은 금요일 밤의 1470분)
export function wallClock(day, minute) {
  return minute >= 1440 ? { day: shiftDay(day, 1), minute: minute - 1440 } : { day, minute };
}

/* ---------- 포맷 ---------- */

const NF = new Intl.NumberFormat("ko-KR");
const num = (v) => (v == null ? "-" : NF.format(v));
function won(v, full = false) {
  if (v == null) return "-";
  if (full || v < 10000) return NF.format(v) + "원";
  if (v < 100000000) return NF.format(Math.round(v / 10000)) + "만원";
  return (v / 100000000).toFixed(v < 1e9 ? 2 : 1).replace(/\.?0+$/, "") + "억원";
}
const pct = (v) => (v == null ? "-" : Math.round(v * 100) + "%");
const md = (d) => +d.slice(5, 7) + "." + +d.slice(8, 10);
const WEEK = "일월화수목금토";
const wd = (d) => WEEK[new Date(d + "T00:00:00Z").getUTCDay()];
function fmt(metric, v, full) {
  return metric === "sales" ? won(v, full) : num(v) + (v == null ? "" : METRICS.find((m) => m.key === metric).unit);
}

/* ---------- DOM ---------- */

const SVGNS = "http://www.w3.org/2000/svg";
function h(tag, attrs = {}, ...kids) {
  const el = tag.startsWith("svg:") ? document.createElementNS(SVGNS, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.setAttribute("class", v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

async function getJSON(url, signal) {
  const res = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store", signal });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
}

/* ---------- 앱 ---------- */

export function mount(root) {
  const params = new URLSearchParams(location.search);
  const st = {
    range: RANGES.some((r) => r.key === params.get("range")) ? params.get("range") : "4w",
    area: params.get("area") || "",
    metric: METRICS.some((m) => m.key === params.get("metric")) ? params.get("metric") : "orders",
    focus: null, // 선택한 날짜
    detail: false,
    help: false,
    places: {}, streets: null, stats: null, error: null, loading: true,
  };

  function save() {
    const q = new URLSearchParams(location.search);
    q.set("range", st.range);
    st.area ? q.set("area", st.area) : q.delete("area");
    q.set("metric", st.metric);
    history.replaceState(null, "", location.pathname + "?" + q + location.hash);
  }

  async function load() {
    st.loading = true; st.error = null; render();
    try {
      const [places, streets, stats] = await Promise.all([
        getJSON("/api/places"), getJSON("/api/streets"), getJSON("/api/club-stats"),
      ]);
      st.places = places && typeof places === "object" ? places : {};
      st.streets = streets;
      st.stats = stats;
      if (st.area && !st.places[st.area]) st.area = "";
    } catch (e) {
      st.error = e;
    }
    st.loading = false;
    render();
  }

  function set(patch) {
    Object.assign(st, patch);
    save();
    render();
  }

  const areaName = (code) => st.places[code] || code;
  // 지역 목록에는 보고서 자료(골목 통계, 오늘 연 거리)가 있는 지역만 둔다. 이름은 모든 지역 코드로 찾는다.
  const areas = () => {
    const seen = new Set([...(st.stats?.days || []), ...(st.streets?.streets || [])].map((r) => r.area));
    if (st.area) seen.add(st.area);
    return Object.keys(st.places).filter((c) => seen.has(c));
  };

  /* --- 헤더와 필터 --- */
  function header() {
    return h("header", { class: "lr-top" },
      h("div", { class: "lr-brand" },
        h("img", { class: "lr-mark", src: "/static/art/mark-96.webp", alt: "", width: 34, height: 34 }),
        h("img", { src: "/static/art/wordmark.svg", alt: "한 시간 더", width: 110, height: 26 }),
        h("span", { class: "lr-sep", "aria-hidden": "true" }),
        h("h1", {}, "자치구 상권 보고서")),
      h("div", { class: "lr-actions" },
        h("button", { class: "lr-ghost", type: "button", onclick: () => window.print(), title: "인쇄 (P)" }, "A4 인쇄"),
        h("button", { class: "lr-ghost lr-key", type: "button", "aria-label": "단축키", onclick: () => set({ help: !st.help }) }, "?")));
  }

  function filters() {
    const seg = h("div", { class: "lr-seg", role: "radiogroup", "aria-label": "기간" },
      RANGES.map((r, i) => h("button", {
        type: "button", role: "radio", "aria-checked": String(st.range === r.key),
        title: `${r.label} (${i + 1})`, onclick: () => set({ range: r.key, focus: null }),
      }, r.label)));
    const sel = h("select", { "aria-label": "지역", onchange: (e) => set({ area: e.target.value, focus: null }) },
      h("option", { value: "" }, "전체 지역"),
      areas().map((c) => h("option", { value: c, selected: c === st.area }, st.places[c])));
    let w = null;
    if (st.stats?.day) {
      w = windowOf(st.stats.day, RANGES.find((r) => r.key === st.range).days);
    }
    return h("div", { class: "lr-filters" },
      h("div", { class: "lr-period" },
        h("strong", {}, st.area ? areaName(st.area) : "전체 지역", globalThis.HOUR_TRY && h("span", { class: "lr-try" }, "체험판 예시 데이터")),
        w && h("span", {}, `${w.start.replaceAll("-", ".")} – ${w.end.replaceAll("-", ".")}`)),
      h("div", { class: "lr-controls" }, seg, h("label", { class: "lr-select" }, sel)));
  }

  /* --- 요약 지표 --- */
  const recordRate = (c) => (c?.operated ? c.reported / c.operated : null);
  function kpis(cur, prev, w) {
    const total = dates(w).length;
    const items = [
      { label: "같이 연 날", value: num(cur.jointDays), sub: `/ ${total}일`, d: change(cur.jointDays, prev?.jointDays), key: null },
      { label: "연장 시간 결제", value: num(cur.orders), sub: "건", d: change(cur.orders, prev?.orders), key: "orders" },
      { label: "연장 매출", value: cur.sales == null ? (cur.hiddenRows ? "비공개" : "-") : won(cur.sales), sub: cur.hiddenRows ? `기록 3곳 미만 ${cur.hiddenRows}건 제외` : "", d: cur.hiddenRows || prev?.hiddenRows ? null : change(cur.sales, prev?.sales), key: "sales" },
      { label: "QR 방문", value: num(cur.visits), sub: "명", d: change(cur.visits, prev?.visits), key: "visits" },
      { label: "본전 넘긴 가게", value: pct(cur.coverRate), sub: cur.reported ? `기록 ${num(cur.reported)}건 중 ${num(cur.covered)}건` : "", d: null, pp: cur.coverRate != null && prev?.coverRate != null ? cur.coverRate - prev.coverRate : null, key: null },
      // 18시 이후 매출 비중(eveningShare)은 시간대별 매출이 없어 계산하지 않는다. 그 자리에 매출 기록률을 둔다.
      { label: "매출 기록률", value: pct(recordRate(cur)), sub: cur.operated ? `연장 ${num(cur.operated)}건 중 기록 ${num(cur.reported)}건` : "", d: null, pp: recordRate(cur) != null && prev && recordRate(prev) != null ? recordRate(cur) - recordRate(prev) : null, key: null },
    ];
    return h("section", { class: "lr-kpis", "aria-label": "요약" },
      items.map((k) => {
        const body = [
          h("span", { class: "lr-kpi-label" }, k.label),
          h("span", { class: "lr-kpi-value" }, h("b", {}, k.value), k.sub && h("small", {}, k.sub)),
          k.pp != null ? points(k.pp) : delta(k.d, prev),
        ];
        return k.key
          ? h("button", { type: "button", class: "lr-kpi" + (st.metric === k.key ? " is-on" : ""), "aria-pressed": String(st.metric === k.key), onclick: () => set({ metric: k.key }) }, body)
          : h("div", { class: "lr-kpi" + (k.muted ? " is-muted" : "") }, body);
      }));
  }

  function delta(d, prev) {
    if (!prev) return h("span", { class: "lr-delta is-none" }, "");
    if (d == null) return h("span", { class: "lr-delta is-none" }, "");
    const up = d > 0.0005, down = d < -0.0005;
    return h("span", { class: "lr-delta " + (up ? "is-up" : down ? "is-down" : "") },
      (up ? "▲ " : down ? "▼ " : "") + Math.abs(Math.round(d * 1000) / 10) + "%", h("span", {}, " 직전 기간 대비"));
  }

  function points(pp) {
    const v = Math.round(pp * 1000) / 10;
    return h("span", { class: "lr-delta " + (v > 0 ? "is-up" : v < 0 ? "is-down" : "") },
      (v > 0 ? "▲ " : v < 0 ? "▼ " : "") + Math.abs(v) + "%p", h("span", {}, " 직전 기간 대비"));
  }

  /* --- 추세 차트 --- */
  function trend(rows, prevRows, w, pw) {
    const m = METRICS.find((x) => x.key === st.metric);
    const pts = series(rows, w, m.key);
    const prevPts = pw ? series(prevRows, pw, m.key) : null;
    const max = Math.max(1, ...pts.map((p) => p.value || 0), ...(prevPts || []).map((p) => p.value || 0));
    const W = Math.round(Math.min(1240, Math.max(320, root.clientWidth || 960))), H = W < 600 ? 210 : 260, L = 4, R = W < 600 ? 50 : 60, T = 14, B = 28;
    const iw = W - L - R, ih = H - T - B;
    const n = pts.length, slot = iw / n, bw = Math.max(2, Math.min(28, slot * 0.62));
    const y = (v) => T + ih - (v / max) * ih;
    const nice = niceTicks(max);
    const svg = h("svg:svg", { viewBox: `0 0 ${W} ${H}`, class: "lr-chart", role: "img", "aria-label": `${m.label} 일별 추세` });
    for (const t of nice) {
      svg.append(h("svg:line", { x1: L, x2: W - R, y1: y(t), y2: y(t), class: "lr-grid" }));
      svg.append(h("svg:text", { x: W - R + 8, y: y(t) + 4, class: "lr-tick" }, m.key === "sales" ? won(t) : num(t)));
    }
    if (prevPts) {
      const d = prevPts.map((p, i) => (p.value == null ? null : [L + slot * i + slot / 2, y(p.value)]));
      let path = "", pen = false;
      for (const q of d) { if (!q) { pen = false; continue; } path += (pen ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); pen = true; }
      if (path) svg.append(h("svg:path", { d: path, class: "lr-prev" }));
    }
    const every = [1, 2, 7, 14].find((k) => slot * k >= 44) || 14;
    pts.forEach((p, i) => {
      const x = L + slot * i + (slot - bw) / 2;
      const g = h("svg:g", {
        class: "lr-bar" + (p.joint ? " is-joint" : "") + (st.focus === p.day ? " is-focus" : "") + (p.value == null ? " is-empty" : ""),
        tabindex: "-1", "data-day": p.day,
      });
      g.append(h("svg:rect", { x: L + slot * i, y: T, width: slot, height: ih, class: "lr-hit" }));
      if (p.value != null) {
        const hh = Math.max(p.value ? 2 : 1, (p.value / max) * ih);
        g.append(h("svg:rect", { x, y: T + ih - hh, width: bw, height: hh, rx: Math.min(3, bw / 3), class: "lr-fill" }));
      } else {
        g.append(h("svg:rect", { x, y: T + ih - 1, width: bw, height: 1, class: "lr-void" }));
      }
      if (p.hidden) g.append(h("svg:circle", { cx: x + bw / 2, cy: T + ih - 8, r: 2.5, class: "lr-lock" }));
      if ((n - 1 - i) % every === 0)
        g.append(h("svg:text", { x: L + slot * i + slot / 2, y: H - 10, class: "lr-axis", "text-anchor": "middle" }, md(p.day)));
      svg.append(g);
    });
    svg.append(h("svg:line", { x1: L, x2: W - R, y1: T + ih, y2: T + ih, class: "lr-base" }));

    const tip = h("div", { class: "lr-tip", hidden: true });
    const wrap = h("div", { class: "lr-plot" }, svg, tip);
    const show = (day) => {
      const i = pts.findIndex((p) => p.day === day);
      if (i < 0) { tip.hidden = true; return; }
      const p = pts[i], q = prevPts?.[i];
      tip.replaceChildren(
        h("strong", {}, `${md(p.day)} (${wd(p.day)})`),
        h("span", {}, p.value == null ? "운영 기록 없음" : fmt(m.key, p.value, true) + (p.hidden ? " · 일부 비공개" : "")),
        p.joint ? h("span", { class: "lr-tip-joint" }, "같이 연 날") : null,
        q && q.value != null ? h("span", { class: "lr-tip-prev" }, `직전 ${md(q.day)} ${fmt(m.key, q.value, true)}`) : null);
      tip.hidden = false;
      const left = ((L + slot * i + slot / 2) / W) * 100;
      tip.style.left = `clamp(0px, calc(${left}% - 70px), calc(100% - 150px))`;
    };
    wrap.addEventListener("pointermove", (e) => { const d = e.target.closest?.("[data-day]")?.dataset.day; d ? show(d) : (tip.hidden = !st.focus, st.focus && show(st.focus)); });
    wrap.addEventListener("pointerleave", () => (st.focus ? show(st.focus) : (tip.hidden = true)));
    wrap.addEventListener("click", (e) => { const d = e.target.closest?.("[data-day]")?.dataset.day; if (d) set({ focus: st.focus === d ? null : d, detail: true }); });
    svg.setAttribute("tabindex", "0");
    svg.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Enter" && e.key !== "Escape") return;
      e.preventDefault();
      if (e.key === "Escape") return set({ focus: null });
      if (e.key === "Enter") return set({ detail: true });
      const i = Math.max(0, pts.findIndex((p) => p.day === st.focus));
      const j = st.focus ? Math.min(n - 1, Math.max(0, i + (e.key === "ArrowRight" ? 1 : -1))) : n - 1;
      set({ focus: pts[j].day });
      root.querySelector(".lr-chart")?.focus();
    });
    if (st.focus) queueMicrotask(() => show(st.focus));

    const tabs = h("div", { class: "lr-tabs", role: "tablist", "aria-label": "지표" },
      METRICS.map((x) => h("button", { type: "button", role: "tab", "aria-selected": String(x.key === st.metric), onclick: () => set({ metric: x.key }) }, x.label)));
    return h("section", { class: "lr-panel lr-trend" },
      h("div", { class: "lr-panel-head" },
        h("h2", {}, "일별 추세"), tabs),
      wrap,
      h("div", { class: "lr-legend" },
        h("span", { class: "lr-sw is-joint" }, "3곳 이상 같이 연 날"),
        h("span", { class: "lr-sw" }, "그 외 운영일"),
        prevPts && h("span", { class: "lr-sw is-prev" }, "직전 기간")));
  }

  /* --- 지역 비교 --- */
  function regions(allRows, w, pw) {
    const m = METRICS.find((x) => x.key === st.metric);
    const list = areas().map((code) => {
      const c = summarize(inWindow(allRows, w, code));
      const p = pw ? summarize(inWindow(allRows, pw, code)) : null;
      const v = m.key === "operated" ? c.operated : c[m.key];
      return { code, c, v, d: p ? change(v, m.key === "operated" ? p.operated : p[m.key]) : null };
    }).filter((r) => r.c.rows > 0).sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
    if (!list.length) return null;
    const max = Math.max(1, ...list.map((r) => r.v || 0));
    return h("section", { class: "lr-panel lr-regions" },
      h("div", { class: "lr-panel-head" }, h("h2", {}, "지역별 " + m.label)),
      h("ol", {}, list.map((r) => h("li", {},
        h("button", { type: "button", class: r.code === st.area ? "is-on" : "", onclick: () => set({ area: st.area === r.code ? "" : r.code, focus: null }) },
          h("span", { class: "lr-rname" }, areaName(r.code)),
          h("span", { class: "lr-rval" }, r.v == null ? "비공개" : fmt(m.key, r.v)),
          h("span", { class: "lr-rbar" }, h("i", { style: `width:${((r.v || 0) / max) * 100}%` })),
          h("span", { class: "lr-rsub" }, `거리 ${r.c.streets} · 같이 연 날 ${r.c.jointDays}일`, r.d != null ? h("em", { class: r.d > 0 ? "is-up" : r.d < 0 ? "is-down" : "" }, (r.d > 0 ? " ▲" : r.d < 0 ? " ▼" : " ") + Math.abs(Math.round(r.d * 100)) + "%") : null))))));
  }

  /* --- 전환 흐름 --- */
  function funnel(cur) {
    if (!cur.joined) return null;
    const steps = [
      ["참여 신청", cur.joined],
      ["연장 영업", cur.operated],
      ["매출 기록", cur.reported],
      ["본전 넘긴 가게", cur.covered],
    ];
    return h("section", { class: "lr-panel lr-funnel" },
      h("div", { class: "lr-panel-head" }, h("h2", {}, "단계별 가게 수", h("small", {}, "각 단계 비율은 참여 신청 대비"))),
      h("ol", {}, steps.map(([label, v], i) => h("li", {},
        h("span", { class: "lr-fl" }, label),
        h("span", { class: "lr-fbar" }, h("i", { style: `width:${(v / cur.joined) * 100}%` })),
        h("span", { class: "lr-fv" }, num(v)),
        h("span", { class: "lr-fp" }, i ? pct(v / cur.joined) : "")))));
  }

  /* --- 오늘 골목 + 파트너 내보내기 --- */
  function today() {
    const minute = st.streets?.minute;
    const live = liveShops(st.streets?.streets, minute ?? DAY_END, st.area);
    const ended = (st.streets?.streets || []).some((s) => !st.area || s.area === st.area);
    const shops = live.reduce((a, s) => a + s.shops.length, 0);
    const rows = partnerRows(live, st.places);
    const stamp = (st.streets?.day || "") + (Number.isInteger(minute) ? "-" + hhmm(minute).replace(":", "") : "");
    const tag = st.area || "all";
    const exp = (kind) => {
      if (!rows.length) return;
      if (kind === "csv") download(`partner-shops-${tag}-${stamp}.csv`, "text/csv;charset=utf-8", toCSV(rows));
      else download(`partner-shops-${tag}-${stamp}.json`, "application/json", JSON.stringify({ day: st.streets.day, minute, shops: rows }, null, 2));
    };
    return h("section", { class: "lr-panel lr-today" },
      h("div", { class: "lr-panel-head" },
        h("h2", {}, "오늘 영업 중인 곳", Number.isInteger(minute) && h("small", {}, hhmm(minute) + " 기준")),
        h("div", { class: "lr-export" },
          h("button", { type: "button", class: "lr-ghost", disabled: !rows.length, onclick: () => exp("csv"), title: "가게 목록 CSV (E)" }, "CSV"),
          h("button", { type: "button", class: "lr-ghost", disabled: !rows.length, onclick: () => exp("json") }, "JSON"))),
      live.length
        ? h("div", {},
            h("p", { class: "lr-today-sum" }, "가게 ", h("b", {}, num(shops)), "곳 영업 중 · 그중 연장 ", h("b", {}, num(live.reduce((a, s) => a + s.shops.filter((p) => p.mode === "solo" || p.mode === "group").length, 0))), "곳 · 같이 여는 거리 ", h("b", {}, num(live.filter((s) => s.groupConfirmed).length)), "곳"),
            h("ul", { class: "lr-streets" }, live.map((s) => {
              const until = Math.max(...s.shops.map((p) => (Number.isInteger(p.end) ? p.end : p.last)));
              return h("li", {},
                h("div", {}, h("strong", {}, s.title), h("span", {}, areaName(s.area) + (s.groupConfirmed ? " · 같이 여는 거리" : ""))),
                h("div", { class: "lr-st-meta" }, h("b", {}, s.shops.length > 1 ? s.shops.length + "곳" : s.shops[0]?.mode === "regular" ? "평소 영업" : "연장"), h("span", {}, "~" + hhmm(until))));
            })))
        : h("p", { class: "lr-empty-line" }, ended ? "오늘 영업이 끝났어요." : "지금 영업 중인 가게가 없어요."));
  }

  /* --- 상세 --- */
  function detail(rows) {
    const list = (st.focus ? rows.filter((r) => r.day === st.focus) : rows)
      .slice().sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : int(b.orders) - int(a.orders)));
    const head = h("div", { class: "lr-panel-head" },
      h("h2", {}, "상세", st.focus && h("small", {}, `${md(st.focus)} (${wd(st.focus)})`)),
      h("div", { class: "lr-export" },
        st.focus && h("button", { type: "button", class: "lr-ghost", onclick: () => set({ focus: null }) }, "전체 기간"),
        h("button", { type: "button", class: "lr-ghost", "aria-expanded": String(st.detail), onclick: () => set({ detail: !st.detail }), title: "상세 (D)" }, st.detail ? "접기" : `펼치기 ${list.length}`)));
    if (!st.detail) return h("section", { class: "lr-panel lr-detail is-closed" }, head);
    return h("section", { class: "lr-panel lr-detail" }, head,
      list.length
        ? h("div", { class: "lr-table" }, h("table", {},
            h("thead", {}, h("tr", {}, ["날짜", "거리", "지역", "참여", "확정", "연장 가게", "QR 방문", "매출 기록", "결제", "연장 매출", "본전"].map((t) => h("th", { scope: "col" }, t)))),
            h("tbody", {}, list.map((r) => h("tr", {},
              h("td", {}, `${md(r.day)} ${wd(r.day)}`),
              h("th", { scope: "row" }, r.title),
              h("td", {}, areaName(r.area)),
              h("td", {}, num(int(r.joined))),
              h("td", {}, r.confirmed ? h("span", { class: "lr-dot" }, "확정") : "-"),
              h("td", { class: int(r.operated) >= JOINT ? "is-joint" : "" }, num(int(r.operated))),
              h("td", {}, num(int(r.visits))),
              h("td", {}, num(int(r.reported))),
              h("td", {}, num(int(r.orders))),
              h("td", {}, Number.isInteger(r.sales) ? won(r.sales, true) : int(r.reported) ? "비공개" : "-"),
              h("td", {}, num(int(r.covered))))))))
        : h("p", { class: "lr-empty-line" }, "이 날짜에는 운영 기록이 없어요."));
  }

  function helpSheet() {
    if (!st.help) return null;
    const keys = [["1 · 2 · 3", "기간 7일 · 4주 · 8주"], ["[ · ]", "이전 · 다음 지역"], ["M", "지표 전환"], ["← →", "차트 날짜 이동"], ["D", "상세 펼치기"], ["E", "가게 목록 CSV"], ["P", "A4 인쇄"], ["Esc", "선택 해제"]];
    return h("div", { class: "lr-help", role: "dialog", "aria-label": "단축키" },
      h("dl", {}, keys.map(([k, v]) => [h("dt", {}, h("kbd", {}, k)), h("dd", {}, v)])),
      h("button", { type: "button", class: "lr-ghost", onclick: () => set({ help: false }) }, "닫기"));
  }

  function empty(title, body) {
    return h("section", { class: "lr-empty" }, h("h2", {}, title), body && h("p", {}, body));
  }

  function render() {
    const active = document.activeElement;
    const restore = active && root.contains(active) ? { cls: active.className?.baseVal ?? active.className, text: active.textContent } : null;
    const page = h("div", { class: "lr" });
    page.append(header(), filters(), helpSheet() || "");
    if (st.loading && !st.stats) {
      page.append(h("div", { class: "lr-skeleton", "aria-busy": "true", "aria-label": "불러오는 중" }, h("i"), h("i"), h("i")));
    } else if (st.error) {
      page.append(h("section", { class: "lr-empty" }, h("h2", {}, "보고서를 불러오지 못했어요."), h("button", { type: "button", class: "lr-primary", onclick: load }, "다시 시도")));
    } else {
      const all = Array.isArray(st.stats?.days) ? st.stats.days : [];
      const r = RANGES.find((x) => x.key === st.range);
      const w = windowOf(st.stats.day, r.days);
      const pw = r.days * 2 <= 56 ? windowOf(st.stats.day, r.days, 1) : null;
      const rows = inWindow(all, w, st.area);
      const prevRows = pw ? inWindow(all, pw, st.area) : [];
      const cur = summarize(rows);
      const prev = pw && prevRows.length ? summarize(prevRows) : null;
      const main = h("main", { class: "lr-body" });
      if (!rows.length) {
        main.append(h("div", { class: "lr-grid2" },
          all.length || globalThis.HOUR_TRY
            ? empty("이 기간에는 운영 기록이 없어요.", all.length ? "기간이나 지역을 바꿔 보세요." : null)
            : h("section", { class: "lr-empty" },
              h("h2", {}, "아직 쌓인 운영 기록이 없어요."),
              h("p", {}, "운영 기록은 가게들이 연장 영업을 시작하면 날마다 쌓여요. 그 전에는 체험판의 예시 기록으로 보고서를 미리 볼 수 있어요."),
              h("a", { class: "lr-primary", href: "/district?try=1" }, "체험판 예시 데이터 보기")),
          today()));
      } else {
        main.append(kpis(cur, prev, w), trend(rows, prevRows, w, prev ? pw : null),
          h("div", { class: "lr-grid3" }, regions(all, w, prev ? pw : null) || "", funnel(cur) || "", today()),
          detail(rows));
      }
      page.append(main);
      const asOf = wallClock(st.stats.day, st.stats.minute);
      const foot = h("footer", { class: "lr-foot" },
        h("span", {}, `${asOf.day.replaceAll("-", ".")} ${hhmm(asOf.minute)} KST 집계`),
        h("span", {}, "연장 매출은 3곳 이상 기록된 거리만 합산"));
      page.append(foot);
    }
    root.replaceChildren(page);
    if (restore) {
      const twin = [...root.querySelectorAll("button, select, svg[tabindex]")].find((el) => (el.className?.baseVal ?? el.className) === restore.cls && el.textContent === restore.text);
      twin?.focus({ preventScroll: true });
    }
  }

  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.("input, select, textarea, [contenteditable]")) return;
    const k = e.key;
    if (k >= "1" && k <= "3") set({ range: RANGES[+k - 1].key, focus: null });
    else if (k === "[" || k === "]") {
      const list = ["", ...areas()];
      const j = (list.indexOf(st.area) + (k === "]" ? 1 : list.length - 1)) % list.length;
      set({ area: list[j], focus: null });
    } else if (k === "m" || k === "M") set({ metric: METRICS[(METRICS.findIndex((m) => m.key === st.metric) + 1) % METRICS.length].key });
    else if (k === "d" || k === "D") set({ detail: !st.detail });
    else if (k === "p" || k === "P") window.print();
    else if (k === "e" || k === "E") root.querySelector(".lr-today .lr-export button:not(:disabled)")?.click();
    else if (k === "?") set({ help: !st.help });
    else if (k === "Escape") set({ focus: null, help: false });
    else return;
    e.preventDefault();
  }

  document.addEventListener("keydown", onKey);
  let width = root.clientWidth, pending = 0;
  const ro = new ResizeObserver(() => {
    if (Math.abs(root.clientWidth - width) < 24) return;
    width = root.clientWidth;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => st.stats && render());
  });
  ro.observe(root);
  const timer = setInterval(() => { if (!document.hidden && !st.loading) load(); }, 5 * 60 * 1000);
  load();
  return () => { document.removeEventListener("keydown", onKey); clearInterval(timer); ro.disconnect(); };
}

function niceTicks(max) {
  const raw = max / 3;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 3, 5, 10].map((m) => m * p).find((s) => s >= raw) || p * 10;
  const out = [];
  for (let v = step; v <= max * 1.001; v += step) out.push(v);
  return out.length ? out : [max];
}

function ensureCSS() {
  if (document.querySelector(`link[data-local-report]`)) return;
  document.head.append(h("link", { rel: "stylesheet", href: CSS_HREF, "data-local-report": "1" }));
}

const host = document.querySelector("#root");
if (host && document.body.classList.contains("local-report")) {
  ensureCSS();
  mount(host);
}
