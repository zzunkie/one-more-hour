import { showValidation } from "./validation.js?layout=roles-2";
import {
  editRecord,
  fieldRecord,
  settlement,
  watchRecord,
  weekly,
} from "./weekly.js?layout=roles-2";
import { lan, citySummary, cityRow, safe } from "./field.js?layout=roles-2";
import { subscribe } from "./live.js?layout=roles-2";
import { presenter } from "./presenter.js?layout=roles-2";
const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const legacy = query.get("page");
const visit = query.has("visit") && ["/", "/map"].includes(location.pathname);
const V = Number(query.get("visit"));
const route =
  location.pathname.slice(1) ||
  (visit || query.get("en") === "1"
    ? "map"
    : { home: "merchant", report: "merchant", map: "map", board: "district" }[
        legacy
      ] || "show");
let page =
  route === "merchant" ? (legacy === "report" ? "report" : "home") : route;
let en = route === "map" && query.get("en") === "1";
document.body.className =
  (route === "map" ? "visitor" : route) +
  (query.get("embed") === "1" ? " embedded" : "");
let checked = false;
let pan = { x: 0, y: 0 };
let area,
  n,
  state,
  remote,
  selected = 0,
  editing = {},
  toast,
  zoom = 1;
const L = (ko, eng) => (en ? eng : ko);
const num = (n) => n.toLocaleString("en-US");
const clock = (t) =>
  String(Math.floor(t / 60) % 24).padStart(2, "0") +
  ":" +
  String(t % 60).padStart(2, "0");
const pct = (value, base) => ((value / base - 1) * 100).toFixed(1);
const dateLabel = () =>
  new Date(n.date + "T00:00:00Z").toLocaleDateString(L("ko-KR", "en-US"), {
    month: L("long", "short"),
    day: "numeric",
    weekday: L("long", "short"),
    timeZone: "UTC",
  });
const ledgerNight = () =>
  n.minute >= 1980 ? n : (state.previous?.[area] ?? n);
const district = (a) =>
  a === "jongno" ? L("종로3가", "Jongno 3-ga") : L("성수역", "Seongsu");
const shopName = (s) => L(s.name, s.en);
const signs = {
  open: "M14 4h6v6m0-6L10 14M10 5H5v14h14v-5",
  moon: "M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 18q2-2 2-7z",
  locate:
    "M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v4m0 12v4M2 12h4m12 0h4M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  globe:
    "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20",
  right: "M9 5l7 7-7 7",
  lantern:
    "M9 3h6m-6 16h6m-3 0v3M4 11Q4 4 12 4t8 7-8 7-8-7M12 4q-6 7 0 14 6-7 0-14",

  shop: "M3 10v10h18V10M2 10l2-6h16l2 6q-2 4-5 0-2 4-5 0-2 4-5 0-3 4-5 0M9 20v-6h6v6",
  pin: "M20 10q0 5-8 12Q4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  down: "M6 9l6 6 6-6",
  check: "M4 13l5 5L20 6",
  reset: "M3 11a9 9 0 1 1 2 7M3 4v7h7",
  close: "M6 6l12 12M18 6 6 18",
  bill: "M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2zM9 10h6m-6 4h4",
  qr: "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h4v4h-6z",
  play: "M6 4l14 8-14 8z",
  pause: "M8 4v16m8-16v16",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.5",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  tune: "M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z",
  bars: "M4 20V10m8 10V4m8 16v-6",
};
const icon = (name) =>
  `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round"><path d="${signs[name]}"/></svg>`;
const logo = () =>
  `<div class="brand"><img class="wordmark" alt="한 시간 더" src="/static/art/wordmark.svg"></div>`;
function say(msg) {
  clearTimeout(toast);
  $("notice").textContent = msg;
  $("notice").className = "show";
  toast = setTimeout(() => ($("notice").className = ""), 2850);
}
function forecastNotice() {
  const final = n.forecast.p1930 !== undefined;
  const amount = pct(
    final ? n.forecast.p1930 : n.forecast.p1630,
    n.forecast.lag4,
  );
  const msg = L(
    (final ? "19시 30분" : "16시 30분") +
      " 예보 · 평소보다 " +
      Math.abs(amount) +
      (amount < 0 ? "% 적어요." : "% 많아요."),
    (final ? "19:30" : "16:30") + " forecast · " + amount + "% above average",
  );
  const note = document.querySelector(".merchant .note");
  if (!note) return say(msg);
  const original = note.textContent;
  note.classList.add("forecast-alert");
  note.setAttribute("role", "status");
  note.textContent = msg;
  setTimeout(() => {
    note.classList.remove("forecast-alert");
    note.textContent = original;
  }, 3600);
}
function modal(title, body) {
  $("sheet").innerHTML =
    `<div class="line"><h2>${title}</h2><button data-do="close" aria-label="${L("닫기", "Close")}">${icon("close")}</button></div>${body}`;
  $("sheet").showModal();
}
function navigate(to) {
  page = to;
  const url = new URL(location.href);
  if (page === "map") {
    if (en) url.searchParams.set("en", "1");
    else url.searchParams.delete("en");
  } else url.searchParams.set("page", page);
  history.replaceState(null, "", url);
  render();
}
function update(next) {
  if (state && next.rev <= state.rev) return;
  const last = n,
    previous = area;
  state = next;
  area = visit ? (query.get("area") ?? state.area) : state.area;
  n = state.nights[area];
  if (!n) {
    $("root").textContent = L("잘못된 주소입니다.", "Invalid link.");
    return;
  }
  if (remote) return remote.update(state);
  if (previous !== area || last.run !== n.run) {
    $("notice").className = "";
    $("notice").textContent = "";
    selected = 0;
    editing = {};
    zoom = 1;
    pan = { x: 0, y: 0 };
    $("sheet").close();
    yesterday = false;
    if (last && route === "merchant") page = "home";
  }
  if (
    last &&
    previous === area &&
    last.run === n.run &&
    n.play &&
    last.play &&
    n.minute < 1260 &&
    !(last.minute < 1170 && n.minute >= 1170) &&
    last.joined.join() === n.joined.join() &&
    last.closed.join() === n.closed.join() &&
    route !== "district"
  ) {
    const stamp = document.querySelector(".maptitle time");
    if (stamp) stamp.textContent = clock(n.minute);
    return;
  }
  if (
    !visit &&
    last &&
    previous === area &&
    last.run === n.run &&
    n.visits > last.visits &&
    $("phoneBox") &&
    $("sheet").open
  ) {
    $("sheet").close();
    say(L("방문 인증을 확인했어요.", "Check-in received."));
  }
  const lit = last && previous === area && !last.confirmed && n.confirmed;
  if (
    (last?.confirmed && last.joined.join() !== n.joined.join()) ||
    (last && last.minute !== n.minute && last.minute < 1320 !== n.minute < 1320)
  )
    $("sheet").close();
  if (lit) {
    pan = { x: 0, y: 0 };
    zoom = 1;
  }
  render(lit);
  if (visit || route === "district" || last?.run !== n.run) return;
  if (
    n.scenario !== "live" &&
    page === "home" &&
    previous === area &&
    last.minute < 1170 &&
    n.minute >= 1170 &&
    n.minute < 1260
  )
    forecastNotice();
  if (
    last &&
    previous === area &&
    last.run === n.run &&
    last.confirmed &&
    !n.confirmed &&
    !visit
  )
    say(
      L(
        "임시 휴점으로 세 곳 미만이 되어 안내를 중단했어요.",
        "A closure brought the group below three. Listings are paused.",
      ),
    );
  else if (
    last &&
    previous === area &&
    last.run === n.run &&
    !last.expired &&
    n.expired &&
    !visit
  )
    say(
      L(
        "21시까지 세 곳이 모이지 않아 신청이 취소됐어요.",
        "Fewer than three signed up by 21:00. Extensions cancelled.",
      ),
    );
}
async function send(kind, params = {}) {
  const a = params.area || area;
  const request = {
    kind,
    area: a,
    run: state.nights[a].run,
    shop: selected,
    ...params,
  };
  try {
    const r = await fetch("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    if (!r.ok) {
      update(await (await fetch("/api/state")).json());
      say(
        L(
          "신청 상태가 바뀌었어요. 다시 확인해 주세요.",
          "Check the time and current status.",
        ),
      );
      return false;
    }
    publish(await r.json());
    return true;
  } catch {
    say(L("서버에 연결한 뒤 다시 시도해 주세요.", "Reconnect and try again."));
    return false;
  }
}
if (["show", "control"].includes(route)) {
  remote = presenter({
    route,
    icon,
    logo,
    send,
    modal,
    say,
    clock,
    district,
    confirmAction,
    showValidation,
    editRecord,
    L,
  });
}
const publish = subscribe(update, (ok) => {
  if ($("sync")) $("sync").textContent = ok ? "연결됨" : "다시 연결 중";
  if (!ok && !state && !remote)
    $("root").textContent = L("서버에 연결 중입니다.", "Connecting…");
});
const costKey = () =>
  "night.costs." + area + "." + (n.shops[selected]?.name || selected);
const stored = () => {
  if (n.scenario !== "live") return null;
  try {
    return JSON.parse(localStorage.getItem(costKey()) || "null");
  } catch {
    return null;
  }
};
const costs = () => {
  const s = n.shops[selected];
  return (
    n.costs[selected] ||
    editing[selected] ||
    stored() || {
      people: 3,
      wage: 16050,
      food: 40,
      ticket: s.ticket,
      usual: s.usual,
    }
  );
};
function summary(c) {
  let labor = c.people * c.wage,
    target = Math.ceil((labor * 100) / (100 - c.food));
  return { labor, target, orders: Math.ceil(target / c.ticket) };
}
function merchant() {
  const f = n.forecast,
    current = f.p1930 ?? f.p1630,
    s = n.shops[selected];
  const t = n.minute,
    joined = n.joined.includes(selected),
    locked = n.closed.includes(selected),
    c = costs(),
    b = summary(c);
  let action = "join",
    label = "23시까지 같이 열기 신청",
    hint = "21시 마감 · 세 곳이 모이면 바로 확정";
  if (t >= 1380) {
    action = "";
    label = "오늘 영업 종료";
    hint =
      n.confirmed && joined
        ? "다음 날 오전 9시부터 매출을 기록할 수 있어요."
        : "오늘 기록할 늦은 영업이 없어요.";
  } else if (locked) {
    action = "";
    label = "임시 휴점";
    hint = "오늘 지도에서 가게를 내렸어요.";
  } else if (n.expired) {
    action = "";
    label = "같이 열기 취소";
    hint = n.closed.length
      ? "임시 휴점으로 세 곳 미만이 되어 안내를 중단했어요."
      : "21시까지 세 곳이 모이지 않아 평소대로 마감해요.";
  } else if (joined && n.confirmed) {
    action = "";
    label = "23시까지 연장 확정";
    hint = "손님 지도에 가게가 표시돼요.";
  } else if (t >= 1260) {
    action = "";
    label = "신청 마감";
    hint = "오늘 신청은 21시에 마감했어요.";
  } else if (joined) {
    action = "leave";
    label = "신청 취소";
    hint = "3곳이 모이면 확정 · 21시까지 철회할 수 있어요.";
  } else if (n.confirmed) {
    hint = "이미 3곳이 모여 신청 즉시 확정돼요.";
  }
  if (t >= 1980) {
    label = "어젯밤 매출 기록하기";
    hint = "어제 22~23시 결제를 입력해요. 저장 후에도 고칠 수 있어요.";
    action = "sales";
  }
  if (t >= 1980 && (!n.confirmed || !joined)) {
    label = "연장 미참여";
    hint = "이 가게는 어제 연장하지 않았어요.";
    action = "";
  }
  const live = n.scenario === "live";
  const day = "일월화수목금토"[new Date(n.date).getUTCDay()] + "요일";
  const delta = live || !current ? null : pct(current, f.lag4);
  const busy = !live && current >= f.lag4 * 1.15;
  const scale = Math.max(f.p1930 || 0, f.p1630 || 0, f.lag4) * 1.08;
  const w = (v) => ((v / scale) * 100).toFixed(1) + "%";
  const crew = n.joined.map((i) => n.shops[i]);
  const slots = crew.length;
  const tag = live
    ? '<span class="tag live">오늘 실시간</span>'
    : '<span class="tag">지난 행사 재생</span>';
  return `<section class="merchant shop-v2">
    <div class="night">
      <div class="store"><div class="select"><select id="store" aria-label="가게 선택">${n.shops.map((shop, i) => `<option value="${i}" ${selected === i ? "selected" : ""}>${shop.name}</option>`).join("")}</select>${icon("down")}</div><span>평소 22:00 마감</span></div>
      <div class="outlook">${district(area)} · ${dateLabel()}${live && n.city ? " · " + clock(t) : ""} ${tag}</div>
    </div>
    ${
      live
        ? `<div class="forecast live">
      <div class="hero"><span>${n.city?.place || district(area)} 지금 인파</span><strong class="word">${n.city?.level || "관측 없음"}</strong></div>
      <div class="city-summary">${citySummary(n.city, L)}</div>
      <button class="edit" data-do="conditions">주변 소식${icon("right")}</button>
      <p class="note">${n.dong || ""}</p>
    </div>`
        : `<div class="forecast">
      <div class="hero"><span>22시 인파 · 평소 ${day} 대비</span><strong>${delta === null ? "—" : (delta > 0 ? "+" : "") + delta + "<small>%</small>"}</strong>${busy ? '<em class="flag">붐빔 예보</em>' : ""}</div>
      <div class="chart mini" style="--base:${w(f.lag4)}">${[
        ["16:30", f.p1630],
        ["19:30", f.p1930],
      ]
        .map(
          ([label, v], i) =>
            `<div class="bar ${v && i === (f.p1930 ? 1 : 0) ? "hot" : ""}"><span>${label}</span><b><i style="width:${v ? w(v) : 0}"></i></b><em>${v ? num(v) + "명" : "발표 전"}</em></div>`,
        )
        .join("")}<p class="base"><i></i>평소 ${num(f.lag4)}명</p></div>
      <p class="note">${n.event}</p>
    </div>`
    }
    <button class="economy" data-do="cost" aria-label="연장 비용 ${joined ? "보기" : "입력"}">
      <span class="k">22~23시 본전 매출<span class="more">${joined ? "비용 보기" : "비용 입력"}${icon("right")}</span></span>
      <span class="amount"><strong>${num(b.target)}<small>원</small></strong><span>평균 결제액 기준 <b>${num(b.orders)}건</b></span></span>

    </button>
    <div class="crew">
      <div class="k">이웃과 같이 열기<b><span class="count">${n.joined.length}</span>${n.joined.length>3?"곳":"/3"}</b></div>
      <ol>${Array.from({ length: slots }, (_, i) => {
        const x = crew[i];
        const own = x && n.joined[i] === selected;
        const off = x && n.closed.includes(n.joined[i]);
        return `<li class="${x ? "on" : ""} ${own ? "own" : ""} ${off ? "off" : ""}">${x ? `<b>${x.name}</b><span>${off ? "휴점" : own ? "내 가게" : "신청"}</span>` : `<span>${i === 2 && !n.confirmed ? "3번째 · 즉시 확정" : "빈 자리"}</span>`}</li>`;
      }).join("")}</ol>
    </div>
    <div class="decision">
      <button class="cta ${joined && n.confirmed ? "success" : ""}" ${action ? 'data-do="' + action + '"' : "disabled"}>${joined && n.confirmed ? icon("check") : ""}${label}${action === "join" && !n.confirmed ? `<span class="fraction">${n.joined.length}/3</span>` : ""}${action === "join" ? icon("arrow") : ""}</button>
      <p>${hint}${joined && n.confirmed && t < 1380 ? ' <button data-do="shutdown">임시 휴점</button>' : ""}</p>
    </div>
  </section>`;
}
function editCosts() {
  const c = costs(),
    readonly = n.joined.includes(selected);
  const sample = n.shops[selected];
  modal(
    "연장 비용",
    `<form id="costForm" class="shop-form">${[
      ["people", "일하는 인원", "명", 1, 30],
      ["wage", "1인 시급", "원", 1, 1000000],
      ["food", "재료비 비중", "%", 0, 95],
      ["ticket", "평균 결제액", "원", 1, 10000000],
      ["usual", "평소 시간당 결제", "건", 0, 10000],
    ]
      .map(
        ([key, label, unit, min, max]) =>
          `<label><span>${label}</span><span class="field"><input name="${key}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${key === "usual" ? "0.01" : "1"}" required value="${c[key]}" ${readonly ? "readonly" : ""}><i>${unit}</i></span></label>`,
      )
      .join("")}
    <div id="estimate" class="estimate" aria-live="polite"></div>
    <details><summary>기본값 출처</summary>
    <p>2025년 ${n.dong} ${sample.kind} 21~24시 추정 결제 ${num(sample.orders)}건, 점포 ${num(sample.stores)}곳 기준 평균입니다.</p></details>
    ${readonly ? '<p class="lock">신청한 뒤에는 비용을 바꿀 수 없어요.</p>' : `<button class="cta">${n.scenario === "live" ? "이 가게 비용으로 저장" : "적용"}</button>`}</form>`,
  );
  const form = $("costForm");
  function preview() {
    const c = Object.fromEntries(
      [...new FormData(form)].map(([k, v]) => [k, Number(v)]),
    );
    const b = summary(c);
    $("estimate").innerHTML = form.checkValidity()
      ? `<span>본전 매출</span><b>${num(b.target)}원 · ${num(b.orders)}건</b>`
      : "입력한 값을 확인해 주세요.";
  }
  form.oninput = preview;
  preview();
}
// Visitor map: every joined shop keeps a stable number; arrival time only dims.
let arrive = null,
  arriveRun = null;
const arrivalStart = () =>
  Math.max(1320, Math.ceil(Math.min(n.minute, 1375) / 5) * 5);
function arrival() {
  if (arriveRun !== n.run) [arrive, arriveRun] = [null, n.run];
  const start = arrivalStart();
  return arrive === null || arrive < start ? start : arrive;
}
function storeList(ids, at = n.minute) {
  return `<div class="shops">${ids
    .map((i, k) => {
      const s = n.shops[i],
        off = s.last <= at;
      return `<button data-shop="${i}" class="${off ? "off" : ""}"><span class="number">${k + 1}</span><span><strong>${shopName(s)}</strong><small>${L(s.menu, s.dish)}</small></span><span class="last">${clock(s.last)}<small>${off ? L("주문 마감", "Closed") : L("마지막 주문", "Last order")}</small></span>${icon("right")}</button>`;
    })
    .join("")}</div>`;
}
function map(lit) {
  const j = area === "jongno",
    t = n.minute;
  const all = n.confirmed ? [...n.joined].sort((a, b) => a - b) : [];
  const at = arrival();
  const ids = all.filter((i) => n.shops[i].last > at && t < 1380);
  const center = j ? [37.57238, 126.98952] : [37.546674, 127.052927];
  const pos = (s) =>
    `left:${50 + (s.lon - center[1]) * 14000}%;top:${50 - (s.lat - center[0]) * 17650}%`;
  const event = n.city?.events?.[0];
  const banner = event
    ? L(safe(event.name), "Local events · " + n.city.events.length)
    : L(n.event, n.event_en);
  const closed = n.confirmed && (!all.some((i) => n.shops[i].last > t) || t >= 1380);
  const count = n.joined.length;
  const before = t < 1320;
  const pending = !n.confirmed && !n.expired;
  const markers = j ? all : all.length ? [all[0]] : [];
  const state = closed
    ? "closed"
    : n.confirmed
      ? before
        ? "confirmed"
        : "open"
      : n.expired
        ? "cancelled"
        : "pending";
  const [eyebrow, message] = closed
    ? [L("주문 마감", "Orders closed"), L("오늘 마지막 주문 종료", "Last orders ended")]
    : n.confirmed
      ? [
          before
            ? L("22:00–23:00 연장 확정", "Confirmed · 22:00–23:00")
            : L("23시까지 연장 영업", "Extended hours"),
          ids.length
            ? before && at === 1320
              ? L(`22시부터 열린 가게 ${ids.length}곳`, `${ids.length} open from 22:00`)
              : L(`열린 가게 ${ids.length}곳`, `${ids.length} open until 23:00`)
            : L(`${clock(at)} 도착 시 주문 가능한 곳 없음`, `None taking orders at ${clock(at)}`),
        ]
      : n.expired
        ? [L("오늘 연장 없음", "No extension tonight"), L("22시 정상 마감", "Closed at 22:00")]
        : [L("같이 열기 대기", "Pending confirmation"), L(`${count} / 3곳 신청 중`, `${count} of 3 joined`)];
  const times = [];
  for (let m = arrivalStart(); m < 1380; m += 5) times.push(m);
  const picker =
    n.confirmed && !closed
      ? `<label class="arrive"><span>${L("도착 예정", "Arriving")}</span><select id="arrive" aria-label="${L("도착 예정 시각", "Arrival time")}">${times.map((m) => `<option value="${m}" ${m === at ? "selected" : ""}>${clock(m)}</option>`).join("")}</select></label>`
      : "";
  return `<section class="map v2 ${state} ${ids.length === 4 ? "four" : ""} ${ids.length ? "lit" : ""} ${lit ? "ignite" : ""}">
    <div class="stage"><div class="canvas" style="--zoom:${zoom};--streets:url(/static/map/${area}.svg)"><div class="citybase"></div>
      ${j ? `<span style="left:71%;top:51%" class="station">${L("종로3가역 ⑤", "Jongno 3-ga Stn ⑤")}</span><span class="street" style="top:34%;left:44%">${L("익선동", "Ikseon-dong")}</span><span class="street" style="top:65%;left:34%">${L("낙원동", "Nagwon-dong")}</span>` : `<span style="left:38%;top:36%" class="street">${L("성수2가3동", "Seongsu 2-ga 3-dong")}</span><span style="left:68%;top:67%" class="street">${L("성수역 방면 ↘", "To Seongsu Stn ↘")}</span>`}
      ${markers.map((i, k) => `<button class="marker ${j && !ids.includes(i) ? "off" : ""} ${!j && !ids.length ? "off" : ""}" style="--i:${k};${pos(n.shops[i])}" data-shop="${j ? i : "group"}" aria-label="${j ? `${k + 1}. ${shopName(n.shops[i])} · ${L("마지막 주문", "Last order")} ${clock(n.shops[i].last)}` : L("성수역 골목형상점가", "Seongsu Station Market")}"><b>${!j ? ids.length + "×" : k + 1}</b><span>${j ? shopName(n.shops[i]) : L("성수역 골목형상점가", "Seongsu Station Market")}</span></button>`).join("")}
      ${markers.length ? "" : `<div class="anchor" style="left:50%;top:50%"><i></i><span>${j ? L("종로3가 골목", "Jongno alley") : L("성수역 골목형상점가", "Seongsu Station Market")}</span></div>`}
    </div>
    <div class="zooms"><button data-do="plus" aria-label="${L("지도 확대", "Zoom in")}" ${zoom >= 1.3 ? "disabled" : ""}>+</button><button data-do="minus" aria-label="${L("지도 축소", "Zoom out")}" ${zoom <= 0.85 ? "disabled" : ""}>−</button><button data-do="center" aria-label="${L("골목 중심으로", "Recenter")}">${icon("locate")}</button></div>
    <span class="north" aria-hidden="true">N</span>
    <div class="credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div></div>
    <div class="panel"><div class="maptitle"><div><p class="date">${dateLabel()} · <time>${t >= 1980 ? L("다음 날", "Next day") : clock(t)}</time></p>
    <h1>${j ? L("종로3가", "Jongno 3-ga") : L("성수역", "Seongsu")}</h1>
    <p class="event"><span>${banner}</span></p>${n.scenario === "live" ? `<button class="weather" aria-label="${L("주변 소식", "Local updates")}" data-do="conditions">${citySummary(n.city, L, true)} ${icon("right")}</button>` : ""}</div>
    <button class="lang" data-do="lang">${icon("globe")}${en ? "KO" : "EN"}</button></div>
    <div class="tray"><div class="line"><div><p class="eyebrow"><i class="dot"></i>${eyebrow}</p>
    <h3 aria-live="polite">${message}</h3></div>
    ${pending ? `<div class="windows" aria-label="${L(`${count} / 3곳`, `${count} of 3`)}">${[0, 1, 2].map((i) => `<i class="${count > i ? "on" : ""}"></i>`).join("")}</div>` : ""}</div>
    ${picker}
    ${storeList(all, closed ? 9999 : at)}</div></div>
    </section>`;
}
function report(n) {
  const index = n.joined.includes(selected) ? selected : n.joined[0];
  if (n.minute < 1980 || !n.confirmed)
    return `<section class="inner empty ledger-empty"><h1>어젯밤 매출 기록</h1><p>${n.confirmed ? "다음 날 오전 9시부터 결제 내역을 입력할 수 있어요." : "이웃과 같이 열기로 확정한 가게만 기록할 수 있어요."}</p></section>`;
  const r = n.reports[index];
  return `<section class="inner ledger"><p>${district(area)} · ${n.date} 22~23시</p><h1>어젯밤 매출 기록</h1>
    <form id="reportForm" data-run="${n.run}"><label>참여 가게<select id="reportStore" name="shop">${n.joined.map((i) => `<option value="${i}" ${index === i ? "selected" : ""}>${n.shops[i].name}</option>`).join("")}</select></label>
    <label>결제 건수<input type="number" name="count" required min="0" max="10000" value="${r?.count ?? ""}"></label>
    <label>결제 금액 (원)<input type="number" name="sales" required min="0" max="100000000" value="${r?.sales ?? ""}"></label>
    <p class="hint">결제가 없으면 0 · 다음 날에도 고칠 수 있어요.</p>
    <div id="receipt" class="receipt" aria-live="polite"></div>
    <button class="cta">${r ? "기록 수정" : "기록 저장"}</button></form>
    ${r ? `<div class="saved"><span>${icon("check")} 저장 완료</span></div>` : ""}</section>`;
}
function receipt() {
  const n = ledgerNight();
  const form = $("reportForm");
  if (!form) return;
  const i = Number(form.elements.shop.value);
  const s = n.shops[i];
  const c = n.costs[i] ?? {
    people: 3,
    wage: 16050,
    food: 40,
    ticket: s.ticket,
  };
  const field = form.elements.sales;
  const amount = field.valueAsNumber;
  if (!field.validity.valid || !Number.isFinite(amount)) {
    $("receipt").textContent =
      "결제 금액을 입력하면 인건비와 재료비를 뺀 금액이 나와요.";
    return;
  }
  const labor = c.people * c.wage;
  const materials = Math.ceil((amount * c.food) / 100);
  const net = amount - labor - materials;
  $("receipt").innerHTML =
    `<div><span>인건비 · ${c.people}명</span><b>−${num(labor)}원</b></div>
    <div><span>재료비 · ${c.food}%</span><b>−${num(materials)}원</b></div>
    <div class="net ${net < 0 ? "negative" : ""}"><span>비용을 뺀 금액</span><strong>${num(net)}원</strong></div>`;
}
document.addEventListener("input", (event) => {
  if (event.target.closest("#reportForm")) {
    $("reportForm").dataset.dirty = "true";
    receipt();
  }
});
let yesterday = false;
function board() {
  const nights = yesterday && state.previous ? state.previous : state.nights;

  return `<header class="admin"><div class="brand">${logo()}<span>상권 운영</span></div><div class="tools"><button data-do="weekly">${icon("bill")}주간 보고서</button></div></header>
  <main class="district"><h1>상권 현황</h1>${state.previous ? `<button class="edit" data-do="day">${yesterday ? "오늘 현황" : "어제 영업과 매출 기록"}${icon("right")}</button>` : ""}${fieldRecord()}
    <div class="columns">${Object.entries(nights)
      .map(([a, x]) => {
        const summary = settlement(x),
          f = x.forecast;
        const figures = [
          [
            "같이 열기",
            x.confirmed
              ? summary.total + "곳 확정"
              : x.expired
                ? x.at_deadline != null
                  ? x.at_deadline + "곳 신청 · 미달 취소"
                  : "취소"
                : x.joined.length + "곳 신청 중",
          ],
          ["방문 인증", "QR " + x.via_qr + "건 · 노트북 " + x.via_laptop + "건"],
          [
            "매출 기록",
            x.confirmed
              ? summary.reported + " / " + x.joined.length + "곳"
              : "해당 없음",
          ],
          [
            summary.reported
              ? "제출 " + summary.reported + "곳 결제"
              : "연장 시간 결제",
            summary.reported
              ? summary.count + "건 · " + num(summary.sales) + "원"
              : x.expired
                ? "해당 없음"
                : "집계 전",
          ],
          [
            summary.reported
              ? "기록한 " + summary.reported + "곳 중 본전 넘김"
              : "본전 넘긴 가게",
            summary.reported
              ? summary.covered + " / " + summary.reported + "곳"
              : x.expired
                ? "해당 없음"
                : "기록 전",
          ],
          ...(x.scenario === "live"
            ? nights === state.previous
              ? []
              : [
                  [
                    "서울시 인구 관측",
                    x.city
                      ? x.city.place +
                        " · " +
                        x.city.level +
                        (x.city.status === "saved" ? " (저장본)" : "")
                      : "자료 없음",
                  ],
                  [
                    "22시 인구 전망",
                    x.city?.forecast_22
                      ? num(x.city.forecast_22.low) +
                        "~" +
                        num(x.city.forecast_22.high) +
                        "명"
                      : "자료 없음",
                  ],
                ]
            : [
                ["22시 방문 예보", f.p1930 ? num(f.p1930) + "명" : "발표 전"],
                ["22시 사후 추정 인구", f.y ? num(f.y) + "명" : "다음 날 공개"],
              ]),
        ];
        return `<article class="${a} ${a === area ? "current" : ""} ${x.confirmed ? "is-confirmed" : x.expired ? "is-cancelled" : "is-pending"}"><h2>${district(a)}<time>${x.date.replaceAll("-", ".")} · ${(x.minute >= 1440 ? "다음 날 " : "") + clock(x.minute)}</time></h2><p>${x.event}</p>${figures.map(([key, v], k) => `<div class="line ${k === 3 ? "group" : ""}"><span>${key}</span><b>${v}</b></div>`).join("")}</article>`;
      })
      .join("")}</div></main>`;
}
const visitLogo = () =>
  en
    ? '<div class="brand">One More Hour</div>'
    : logo();
function visitPage() {
  if (checked)
    return `<section class="inner empty">${visitLogo()}<h1>${L("방문 인증 완료", "Checked in")}</h1></section>`;
  const s = n.shops[V],
    valid =
      s &&
      n.run === query.get("run") &&
      n.confirmed &&
      n.joined.includes(V) &&
      n.minute >= 1320 &&
      n.minute < s.last;
  return `<section class="inner empty">${visitLogo()}<h1>${s ? shopName(s) : ""}</h1><p>${L("방문 인증", "Check in")}</p>${valid ? `<button class="cta" data-do="visit">${L("방문 인증하기", "Check in")}</button>` : `<p>${L("연장 영업 중 마지막 주문 전까지만 인증할 수 있어요.", "Check in during extended hours before the last order.")}</p>`}</section>`;
}
function render(lit = false) {
  document.documentElement.lang = en ? "en" : "ko";
  document.title = L("한 시간 더", "One More Hour") + " · " + district(area);
  const focused = document.activeElement;
  const values =
    page === "report" && $("reportForm")
      ? [...new FormData($("reportForm"))]
      : [];
  const preserve =
    page === "report" &&
    $("reportForm")?.dataset.dirty === "true" &&
    $("reportForm")?.dataset.run === ledgerNight().run;
  $("root").innerHTML = visit
    ? visitPage()
    : page === "map"
      ? map(lit)
      : page === "district"
        ? board()
        : `<div class="app-shell"><header>${logo()}<a class="city-link" href="/merchant?seoul=1">오늘 서울 ${icon("right")}</a></header>
    <main>${page === "home" ? merchant() : report(ledgerNight())}</main>
    <nav aria-label="사장님 메뉴">${[
      ["home", "moon", "오늘 밤"],
      ["report", "bill", "매출 기록"],
    ]
      .map(
        ([id, symbol, name]) =>
          `<button data-page="${id}" aria-current="${id === page ? "page" : "false"}">${icon(symbol)}${name}</button>`,
      )
      .join("")}</nav></div>`;
  if (preserve && $("reportForm") && values[0][1] === $("reportStore").value) {
    for (const [name, value] of values)
      $("reportForm").elements[name].value = value;
    $("reportForm").dataset.dirty = "true";
    if (focused.tagName === "INPUT")
      $("reportForm").elements[focused.name]?.focus();
  }

  receipt();
  positionMap();
  if (parent !== window) parent.postMessage("ready", location.origin);
}
function detail(i) {
  const s = n.shops[i];
  modal(
    shopName(s),
    `<div class="shopDetail"><div>${L("대표 메뉴", "Menu")}<b>${L(s.menu, s.dish)}</b></div><div>${L("마지막 주문", "Last order")}<b>${clock(s.last)}</b></div><div>${L("영업 종료", "Closes")}<b>23:00</b></div></div>
    <p>${L("22시부터 마지막 주문 전까지 방문 인증이 가능합니다.", "Check in from 22:00 until last order.")}</p>
    <div id="phoneBox"></div>
    <a class="cta" target="_blank" href="/map?visit=${i}&run=${n.run}&area=${area}&en=${Number(en)}">${icon("qr")}${L("방문 인증 열기", "Check in")}</a>`,
  );
  phoneBox(i);
}
async function phoneBox(i) {
  const box = $("phoneBox");
  if (!box) return;
  box.dataset.id = i;
  box.querySelector("figure")?.remove();
  const service = await lan(L);
  if (!service || !box.isConnected) return;
  const fig = document.createElement("figure");
  fig.innerHTML = `<img class="qr" alt="QR" src="/api/qr/${i}?run=${n.run}&area=${area}&en=${Number(en)}"><figcaption>${service.public ? L("QR 체크인 사용 가능", "QR check-in ready") : L("같은 Wi-Fi에서 스캔하세요.", "Scan on the same Wi-Fi.")}</figcaption>`;
  box.prepend(fig);
  fig.querySelector("img").onerror = () => {
    fig.remove();
    lan(L);
  };
}
function confirmAction(title, body, label, fn) {
  modal(title, `<p>${body}</p><button class="cta" id="confirm"></button>`);
  $("confirm").textContent = label;
  $("confirm").onclick = () => {
    $("sheet").close();
    fn();
  };
}
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  const d = btn.dataset;
  if (d.page) return navigate(d.page);
  if (d.shop === "group") {
    return modal(
      L("성수역 골목형상점가", "Seongsu Station Market"),
      storeList(
        [...n.joined].sort((a, b) => a - b),
        n.minute >= 1380 ? 9999 : arrival(),
      ),
    );
  }
  if (d.shop) return detail(+d.shop);
  switch (d.do) {
    case "conditions":
      return modal(
        L("주변 소식", "Local updates"),
        n.city
          ? cityRow(n.city, L)
          : `<p>${L("아직 이 지역의 관측 자료가 없어요.", "Local observations are unavailable.")}</p>`,
      );
    case "day":
      yesterday = !yesterday;
      return render();
    case "validation":
      return showValidation(modal);
    case "weekly":
      return weekly(
        yesterday && state.previous ? state.previous : state.nights,
      );
    case "close":
      return $("sheet").close();
    case "sales":
      return navigate("report");
    case "cost":
      return editCosts();
    case "lang":
      en = !en;
      return navigate("map");
    case "join":
      return send("join", { costs: costs() });
    case "shutdown":
      return confirmAction(
        "오늘 연장 영업을 중단할까요?",
        "세 곳 미만이 되면 손님 안내가 멈춰요. 오늘은 다시 신청할 수 없어요.",
        "휴점하기",
        () => send("shutdown"),
      );
    case "visit": {
      let visitor =
        localStorage.getItem("nightVisitor") ||
        Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
      localStorage.setItem("nightVisitor", visitor);
      if (await send("visit", { visitor, shop: V, run: query.get("run") })) {
        checked = true;
        render();
      }
      return;
    }
    case "center":
      zoom = 1;
      pan = { x: 0, y: 0 };
      positionMap();
      return;
    case "plus":
    case "minus":
      zoom = Math.min(
        1.3,
        Math.max(0.85, zoom + (d.do === "plus" ? 0.15 : -0.15)),
      );
      positionMap();
      return;
    case "source":
      return modal(
        "자료 출처",
        `<p>서울 열린데이터광장의 생활인구와 문화행사 자료로 과거 예보를 계산했습니다. 22시와 같은 날 4시의 행정동 내국인 생활인구 차이를 방문 인구로 추정했습니다.</p>
        <p>오늘의 장소별 인구와 전망, 신한카드 결제, 날씨와 행사는 서울시 실시간 도시데이터에서 가져옵니다. 과거 예보와 집계 범위가 다릅니다.</p>
        <p>비용 계산에는 2025년 상권 추정매출과 점포 수를 사용했습니다. 위치는 일반음식점 인허가 기준이며 성수의 네 가게는 등록 좌표가 같습니다. 상호와 메뉴, 영업시간은 예시입니다.</p>
        <p>도로·건물 © OpenStreetMap contributors · ODbL 1.0</p>`,
      );
    case "leave":
      return send(d.do);
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "arrive") {
    arrive = +e.target.value;
    render();
    $("arrive")?.focus();
    return;
  }
  if (["store", "reportStore"].includes(e.target.id)) {
    selected = +e.target.value;
    render();
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const values = Object.fromEntries(
    [...new FormData(e.target)].map(([k, v]) => [k, Number(v)]),
  );
  if (e.target.id === "costForm") {
    editing[selected] = values;
    if (n.scenario === "live")
      try {
        localStorage.setItem(costKey(), JSON.stringify(values));
      } catch {}
    $("sheet").close();
    render();
  }
  if (e.target.id === "reportForm") {
    if (Boolean(values.sales) !== Boolean(values.count))
      return say("결제 건수와 금액을 함께 입력하세요.");
    if (await send("report", { ...values, run: e.target.dataset.run })) {
      if ($("reportForm")) $("reportForm").dataset.dirty = "false";
      say("매출 기록을 저장했어요.");
    }
  }
});

watchRecord(() => {
  if (state && route === "district") render();
});
if (route === "map" && !visit) {
  const phones = new BroadcastChannel("night.qr");
  phones.onmessage = () => {
    if ($("sheet").open && $("phoneBox")) phoneBox(+$("phoneBox").dataset.id);
  };
}
// Only embedded showcase frames accept presentation instructions.
if (parent !== window && query.get("embed") === "1") {
  window.addEventListener("message", ({ origin, source, data }) => {
    if (origin !== location.origin || source !== parent || !n) return;
    if (data === "detail" && page === "map" && n.confirmed)
      detail(n.joined.includes(0) ? 0 : n.joined[0]);
    if (
      data === "sample" &&
      page === "report" &&
      $("reportForm") &&
      !Object.keys(n.reports).length
    ) {
      $("reportForm").elements.count.value = 2;
      $("reportForm").elements.sales.value = 100000;
      receipt();
    }
  });
}
function positionMap() {
  const canvas = document.querySelector(".canvas");
  if (!canvas || !canvas.offsetWidth) return;
  const stage = canvas.parentElement;
  const map = stage.closest(".map");
  const wide = matchMedia("(min-width: 800px)").matches;
  const w = stage.clientWidth,
    h = stage.clientHeight;
  // Visible map window: below the title bar and above the sheet on phones.
  const top = wide ? 0 : map.querySelector(".maptitle").getBoundingClientRect().bottom - stage.getBoundingClientRect().top;
  const bottom = wide ? h : map.querySelector(".tray").getBoundingClientRect().top - stage.getBoundingClientRect().top;
  const view = Math.max(160, bottom - top);
  const size = Math.max(640, Math.min(1500, Math.max(w * 1.25, view * 2.4)));
  if (!wide) {
    map.querySelector(".zooms").style.top = top + view / 2 + "px";
    map.querySelector(".north").style.top = Math.max(top + 12, top + view / 2 - 92) + "px";
  }
  canvas.style.setProperty("--limit", size + "px");
  canvas.style.setProperty("--zoom", zoom);
  canvas.style.top = top + view / 2 + "px";
  map.classList.toggle("dense", view < 320);
  const clamp = (v, max) => Math.max(-max, Math.min(max, v));
  const limitX = Math.max(60, canvas.offsetWidth * 0.42 - w / 2);
  const limitY = Math.max(60, canvas.offsetHeight * 0.42 - view / 2);
  pan.x = clamp(pan.x, limitX);
  pan.y = clamp(pan.y, limitY);
  canvas.style.setProperty("--x", pan.x + "px");
  canvas.style.setProperty("--y", pan.y + "px");
  map.querySelector("[data-do=plus]").disabled = zoom >= 1.3;
  map.querySelector("[data-do=minus]").disabled = zoom <= 0.85;
}
let drag = null;
document.addEventListener("pointerdown", (event) => {
  const canvas = event.target.closest(".canvas");
  if (
    !canvas ||
    event.target.closest("button") ||
    event.button !== 0 ||
    !event.isPrimary
  )
    return;
  drag = {
    id: event.pointerId,
    canvas,
    x: event.clientX - pan.x,
    y: event.clientY - pan.y,
  };
  canvas.setPointerCapture(event.pointerId);
  canvas.classList.add("dragging");
});
document.addEventListener("pointermove", (event) => {
  if (!drag || drag.id !== event.pointerId) return;
  pan = { x: event.clientX - drag.x, y: event.clientY - drag.y };
  positionMap();
});
document.addEventListener("lostpointercapture", (event) => {
  if (drag?.id === event.pointerId) {
    drag.canvas.classList.remove("dragging");
    drag = null;
  }
});
window.addEventListener("resize", positionMap);
document.fonts.ready.then(positionMap);
