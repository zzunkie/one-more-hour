// 체험 무대: 사장님 앱과 손님 지도를 나란히 띄우고, 연등회 밤의 시각을 넘기며 한 바퀴 돌아본다.
import { wordmark, icon } from "./brand.js?v=a1";

const css = document.createElement("link");
css.rel = "stylesheet";
css.href = "/static/try-stage.css?v=a1";
document.head.append(css);

const T = globalThis.HOUR_TRY;
T.stage = true;
const at = (iso) => Date.parse(iso);
const NIGHT = at(T.DAY + "T22:25:00+09:00"),
  MORNING = at("2026-05-17T09:30:00+09:00");
const GUEST = "/map?area=" + T.AREA + "&lang=ko";
const $ = (id) => document.getElementById(id);
const clock = (m) => [Math.floor(m / 60), m % 60].map((v) => String(v).padStart(2, "0")).join(":");

const steps = [
  { id: "decide", time: "19:30", title: "사장님이 오늘 마감을 정해요", hint: "마감 시각을 골라 연장해 보세요." },
  { id: "arrive", time: "22:25", title: "행사를 마친 손님이 도착해요", act: "22:25로 넘기기" },
  { id: "visit", time: "22:30", title: "가게에서 방문을 인증해요", act: "손님 휴대폰으로 인증" },
  { id: "settle", time: "다음 날", title: "어젯밤 매출을 기록해요", act: "다음 날 아침으로" },
  { id: "report", time: "자치구", title: "구청이 골목별 결과를 봐요", act: "리포트 열기" },
];

document.body.className = "try-stage";
document.getElementById("root").innerHTML = `<main class="ts">
  <header class="ts-top">${wordmark("/try")}<span class="ts-tag">체험판</span><span class="sp"></span>
    <a class="ts-link" href="/?try=0" target="_blank" rel="noopener">실제 서비스 열기${icon("next", 14)}</a></header>
  <section class="ts-side">
    <p class="ts-kicker">5월 16일 토요일 · 연등회</p>
    <h1>연등행렬이 끝나는 밤 10시,<br><em>익선동 골목</em>은 몇 시까지 열까요?</h1>
        <ol class="ts-steps">${steps
      .map(
        (s) => `<li data-step="${s.id}"><span class="ts-time">${s.time}</span><div><b>${s.title}</b>${
          s.act ? `<button type="button" class="ts-act" data-act="${s.id}">${s.act}${icon("next", 14)}</button>` : `<small>${s.hint}</small>`
        }</div></li>`,
      )
      .join("")}<li class="ts-narrow"><button type="button" class="ts-act" data-act="undo">${icon("back", 14)}이전 단계로</button><button type="button" class="ts-act" data-act="reset">${icon("redo", 14)}처음부터</button></li></ol>
    <div class="ts-foot"><div class="ts-again"><button type="button" class="ts-reset" data-act="undo">${icon("back", 15)}이전 단계로</button><button type="button" class="ts-reset" data-act="reset">${icon("redo", 15)}처음부터</button></div>
    <small>가게, 시간대별 인구, 방문·매출 기록은 예시이고 행사·상권·영업시간 자료는 실제예요.</small></div>
  </section>
  <section class="ts-guide" id="ts-guide" aria-live="polite"></section>
  <div class="ts-bar"><nav class="ts-switch" aria-label="화면 고르기"><button type="button" data-view="owner" aria-pressed="true">사장님</button><button type="button" data-view="guest" aria-pressed="false">손님</button></nav>
    <label class="ts-mini"><select id="pick-select" aria-label="예시 가게">${T.SHOPS.map((s) => `<option value="${s.id}">${s.label} 예시</option>`).join("")}</select></label>
    <a class="ts-link ts-real" href="/?try=0" target="_blank" rel="noopener">실제 서비스${icon("next", 13)}</a></div>
  <section class="ts-phones">
    <figure class="ts-phone" data-view="owner"><div class="ts-tools">
      <div class="ts-pick"><span id="pick-label">예시 가게</span><div class="ts-seg" role="group" aria-labelledby="pick-label">${T.SHOPS.map(
        (s) => `<button type="button" data-pick="${s.id}" aria-pressed="false">${s.label}</button>`,
      ).join("")}</div></div>
      <div class="ts-pick ts-theme"><span id="theme-label">화면 테마</span><div class="ts-seg" role="group" aria-labelledby="theme-label"><button type="button" data-theme="dark" aria-pressed="false">다크</button><button type="button" data-theme="light" aria-pressed="false">라이트</button></div></div>
    </div><figcaption id="owner-cap">사장님 앱</figcaption><div class="ts-screen"><iframe id="owner" title="사장님 앱" src="/merchant"></iframe><div class="ts-cover" aria-hidden="true"><img src="/static/art/mark-288.webp" alt="" width="72" height="72"><b></b><small></small><i class="ts-bar"></i></div></div></figure>
    <figure class="ts-phone" data-view="guest"><div class="ts-tools" aria-hidden="true"></div><figcaption id="guest-cap">손님 지도</figcaption><div class="ts-screen"><iframe id="guest" title="손님 화면" src="${GUEST}"></iframe><div class="ts-cover" aria-hidden="true"><img src="/static/art/mark-288.webp" alt="" width="72" height="72"><b></b><small></small><i class="ts-bar"></i></div></div></figure>
    <figure class="ts-desk" id="ts-desk"><figcaption><span>자치구 상권 보고서 · 구청 담당자 PC 화면</span><button type="button" class="ts-link" data-act="phones">${icon("back", 14)}앱 화면으로 돌아가기</button></figcaption><div class="ts-desk-screen"><iframe id="desk" title="자치구 리포트"></iframe></div></figure>
  </section>
  <p class="ts-toast" id="ts-toast" role="status"></p>
</main>`;

/* ---------- 휴대폰 크기 맞추기 ---------- */
function fit() {
  const wide = innerWidth >= 1080,
    root = document.documentElement.style;
  document.body.classList.toggle("ts-wide", wide);
  if (!wide) {
    // 휴대폰에서는 테두리 없이 남은 높이를 앱 화면으로 채운다.
    const top = document.querySelector(".ts-phone.on .ts-screen")?.getBoundingClientRect().top ?? 190;
    root.setProperty("--w", innerWidth - 24 + "px");
    root.setProperty("--h", Math.max(440, innerHeight - top - 12) + "px");
    root.setProperty("--ts-scale", "1");
    return;
  }
  root.setProperty("--w", "390px");
  root.setProperty("--h", "844px");
  const tools = document.querySelector(".ts-tools")?.offsetHeight ?? 0;
  const scale = Math.max(0.5, Math.min(1, (innerHeight - 146 - tools) / 844, ((innerWidth - 420) / 2 - 40) / 390));
  root.setProperty("--ts-scale", scale.toFixed(3));
}
// 자치구 리포트는 구청 담당자가 PC로 보는 화면이라, 넓은 무대에서는 휴대폰 두 대 자리에 PC 폭(1280px)으로 줄여 보인다.
const DESK_W = 1280;
function fitDesk() {
  const box = document.querySelector(".ts-phones"),
    desk = $("ts-desk");
  if (!box || !desk) return;
  const r = box.getBoundingClientRect(),
    s = Math.min(1, r.width / DESK_W),
    h = Math.max(320, innerHeight - r.top - 64);
  desk.style.setProperty("--ds", s.toFixed(3));
  desk.style.setProperty("--dh", Math.round(h / s) + "px");
}
function report(on) {
  document.body.classList.toggle("ts-report", on);
  if (on) {
    $("desk").src = "/district";
    requestAnimationFrame(fitDesk);
  }
}
addEventListener("resize", () => {
  if (innerWidth < 1080 && document.body.classList.contains("ts-report")) report(false);
  fitDesk();
});
addEventListener("resize", fit);
fit();
// 이 화면의 스타일 파일은 위에서 늦게 붙이므로, 스타일과 글꼴이 적용된 뒤 휴대폰 틀 높이를 다시 잰다.
css.addEventListener("load", () => requestAnimationFrame(fit));
document.fonts?.ready.then(() => requestAnimationFrame(fit));
requestAnimationFrame(fit);

/* ---------- 내 가게 상태 ---------- */
async function own() {
  try {
    const code = JSON.parse(localStorage.getItem("seoul.try.club") || "null"),
      key = JSON.parse(localStorage.getItem("seoul.try.owner") || "null");
    const r = await fetch("/api/clubs/" + code, { headers: { "X-Store-Key": key }, cache: "no-store" });
    return r.ok ? r.json() : null;
  } catch {
    return null;
  }
}
const done = (id, yes) => document.querySelector(`[data-step=${id}]`)?.classList.toggle("done", !!yes);
let state = null,
  // 연장이 끝나면 사장님 화면 목록에서 가게가 빠지지만 인증은 30분 더 받으므로, 마지막으로 본 인증 정보를 둔다
  seen = null;
async function visits() {
  try {
    const r = await fetch("/api/club-stats", { cache: "no-store" });
    const s = r.ok ? await r.json() : null;
    // 지난 예시 기록이 아니라 체험 당일의 방문 인증만 본다
    return s?.days?.some((d) => d.day === T.DAY && d.visits > 0) ? 1 : 0;
  } catch {
    return 0;
  }
}
async function refresh() {
  state = await own();
  const ours = state?.shops?.find((x) => x.mine && x.checkin);
  if (ours) seen = { ...ours, code: state.code };
  const mine = state?.mine;
  const extended = mine === "confirmed" || mine === "waiting";
  const t = T.now();
  done("decide", extended || state?.previous?.eligible);
  done("arrive", t >= NIGHT);
  done("visit", await visits());
  done("settle", !!state?.previous?.report);
  for (const s of document.querySelectorAll("[data-step]")) s.classList.remove("now");
  const next = steps.find((s) => !document.querySelector(`[data-step=${s.id}]`).classList.contains("done"));
  if (next) document.querySelector(`[data-step=${next.id}]`).classList.add("now");
  for (const b of document.querySelectorAll("[data-act=undo]")) b.disabled = !T.canUndo();
  guide(next);
}
/* ---------- 휴대폰 안내: 지금 할 일 한 줄과 누를 버튼 하나 ---------- */
let reportSeen = false,
  // 손님 인증 화면을 연 뒤에는 버튼 대신 그 화면에서 누를 곳을 알린다
  visitOpen = false,
  guideKey = "";
function guide(next) {
  const narrow = !document.body.classList.contains("ts-wide"),
    morning = T.now() >= MORNING,
    finished = !next || reportSeen;
  pulse(narrow && next?.id === "decide");
  const key = [next?.id, finished, morning, visitOpen, T.canUndo()].join("|");
  if (key === guideKey) return;
  guideKey = key;
  const back = `<button type="button" class="ts-g-back" data-act="undo"${T.canUndo() ? "" : " disabled"}>${icon("back", 14)}이전</button>`;
  let head, body;
  if (finished) {
    head = `<b>체험을 마쳤어요</b>${back}`;
    body = `<div class="ts-g-row"><a class="ts-act ts-go ts-g-btn" href="/?try=0" target="_blank" rel="noopener">실제 서비스 열기${icon("next", 14)}</a><button type="button" class="ts-act ts-g-btn" data-act="reset">${icon("redo", 14)}처음부터</button></div>`;
  } else {
    head = `<span class="ts-g-n">${steps.indexOf(next) + 1}/${steps.length}</span><b>${next.title}</b>${back}`;
    body =
      next.id === "decide"
        ? `<p class="ts-g-hint">사장님 앱에서 마감 시각을 고르고 '연장하기'를 눌러 보세요.</p>`
        : next.id === "visit" && visitOpen
          ? `<p class="ts-g-hint">손님 화면에서 '방문 인증하기'를 눌러 보세요.</p>`
          : next.id === "settle" && morning
          ? `<div class="ts-g-row"><p class="ts-g-hint">사장님 앱에서 '어젯밤 매출 기록하기'를 눌러 보세요.</p><button type="button" class="ts-g-skip" data-act="report">건너뛰기${icon("next", 13)}</button></div>`
          : `<button type="button" class="ts-act ts-go ts-g-btn" data-act="${next.id}">${next.act}${icon("next", 14)}</button>`;
  }
  $("ts-guide").innerHTML = `<div class="ts-g-head">${head}</div>${body}`;
  // 안내 높이가 바뀌면 그만큼 앱 화면 높이를 다시 맞춘다
  if (narrow) requestAnimationFrame(fit);
}
// 마감 정하기 단계에서는 사장님 앱 안의 연장 버튼을 깜빡여 어디를 누를지 보인다(같은 출처 iframe)
function pulse(on) {
  try {
    const d = $("owner").contentDocument;
    if (!d?.head) return;
    if (on && !d.getElementById("ts-pulse"))
      d.head.insertAdjacentHTML(
        "beforeend",
        `<style id="ts-pulse">@keyframes ts-pulse{0%{box-shadow:0 0 0 0 rgba(254,156,0,.6)}70%{box-shadow:0 0 0 12px rgba(254,156,0,0)}100%{box-shadow:0 0 0 0 rgba(254,156,0,0)}}html.ts-pulse [data-tap=solo]:not(:disabled){animation:ts-pulse 1.6s ease-out infinite}@media (prefers-reduced-motion:reduce){html.ts-pulse [data-tap=solo]{animation:none}}</style>`,
      );
    d.documentElement.classList.toggle("ts-pulse", on);
  } catch {}
}
addEventListener("hour:refresh", refresh);
setInterval(refresh, 3000);
refresh();

/* ---------- 동작 ---------- */
let toastTimer = 0;
function toast(text) {
  const el = $("ts-toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}
function show(view) {
  for (const b of document.querySelectorAll("[data-view]")) {
    if (b.tagName === "BUTTON") b.setAttribute("aria-pressed", String(b.dataset.view === view));
    else b.classList.toggle("on", b.dataset.view === view);
  }
  // 좁은 화면은 사장님 쪽에만 예시 가게 줄이 있어, 화면을 바꿀 때 앱 높이를 다시 잰다
  if (!document.body.classList.contains("ts-wide")) fit();
}
function guest(src, caption) {
  $("guest-cap").textContent = caption;
  $("guest").src = src;
  show("guest");
}
const owner = () => ($("owner").src = "/merchant");
// 고른 예시 가게를 버튼과 휴대폰 위 이름에 보인다
function picked() {
  const id = T.pick();
  for (const b of document.querySelectorAll("[data-pick]")) b.setAttribute("aria-pressed", String(b.dataset.pick === id));
  $("pick-select").value = id;
  $("owner-cap").textContent = "사장님 앱 · " + T.shop().store.name;
}
picked();
show("owner");
// 사장님 앱 화면 테마(앱 안 내 가게 > 화면 테마와 같은 값). 바꾸면 앱이 storage 이벤트로 바로 따라간다.
const THEME = "seoul.v1.theme";
function themed() {
  let t = "dark";
  try {
    t = JSON.parse(localStorage.getItem(THEME)) === "light" ? "light" : "dark";
  } catch {}
  for (const b of document.querySelectorAll("[data-theme]")) b.setAttribute("aria-pressed", String(b.dataset.theme === t));
}
themed();
addEventListener("storage", (e) => e.key === THEME && themed());
// 예시 가게를 바꾸거나 되돌리는 동안 두 휴대폰 화면을 로딩 화면으로 덮는다.
// 기록을 다시 채우는 사이 앱이 중간 상태로 바뀌고 다시 열리는 모습을 보이지 않으려는 것이다.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function cover(title, note) {
  for (const el of document.querySelectorAll(".ts-cover")) {
    el.querySelector("b").textContent = title;
    el.querySelector("small").textContent = note;
  }
  document.body.classList.add("ts-busy");
  return wait(220);
}
// iframe을 다시 열고, 새 문서가 화면을 그릴 때까지 기다린다(최대 5초).
function reopen(frame, src) {
  return new Promise((done) => {
    const until = performance.now() + 5000;
    const drawn = () => {
      let root = null;
      try {
        root = frame.contentDocument?.getElementById("root");
      } catch {}
      if (root?.childElementCount || performance.now() > until) return setTimeout(done, 280);
      setTimeout(drawn, 80);
    };
    frame.addEventListener("load", drawn, { once: true });
    frame.src = src;
  });
}
async function reload(caption = "손님 지도") {
  $("guest-cap").textContent = caption;
  show("owner");
  await Promise.all([reopen($("owner"), "/merchant"), reopen($("guest"), GUEST)]);
}
const uncover = () => document.body.classList.remove("ts-busy");
// 처음부터 다시 시작한다. kind를 주면 그 업종의 예시 가게로 바꾼다.
let restarting = false;
async function restart(kind) {
  if (restarting) return;
  report(false);
  restarting = true;
  const buttons = [...document.querySelectorAll("[data-pick], [data-act=reset], [data-act=undo], #pick-select")];
  for (const b of buttons) b.disabled = true;
  const next = T.SHOPS.find((s) => s.id === kind) || T.shop();
  // Date는 try.js가 체험 시계로 바꿔 둬서 reset 때 되감긴다. 대기 시간은 실제 경과 시간으로 잰다.
  const shown = performance.now();
  await cover(next.store.name, kind ? "예시 가게를 바꾸고 있어요" : "처음부터 다시 준비하고 있어요");
  try {
    await T.reset(kind);
    seen = null;
    reportSeen = visitOpen = false;
    picked();
    await reload();
    await wait(Math.max(0, 900 - (performance.now() - shown)));
  } finally {
    uncover();
    for (const b of buttons) b.disabled = false;
    restarting = false;
  }
  return refresh();
}
$("pick-select").addEventListener("change", (e) => (e.target.value === T.pick() ? undefined : restart(e.target.value)));
document.addEventListener("click", async (e) => {
  const v = e.target.closest("button[data-view]");
  if (v) return show(v.dataset.view);
  const m = e.target.closest("button[data-theme]");
  if (m) {
    try {
      localStorage.setItem(THEME, JSON.stringify(m.dataset.theme));
    } catch {}
    return themed();
  }
  const k = e.target.closest("button[data-pick]");
  if (k) return k.getAttribute("aria-pressed") === "true" ? undefined : restart(k.dataset.pick);
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act !== "report") report(false);
  if (act === "phones") return;
  if (act === "undo") {
    if (!T.canUndo()) return toast("되돌릴 단계가 없어요.");
    await cover(T.shop().store.name, "이전 단계로 돌아가고 있어요");
    T.undo();
    seen = null;
    reportSeen = visitOpen = false;
    try {
      await reload();
    } finally {
      uncover();
    }
    return refresh();
  }
  if (act === "reset") return restart();
  if (act === "arrive") {
    if (T.now() < NIGHT) T.jump(NIGHT), owner();
    guest(GUEST, "손님 지도 · 22:25 도착");
    return setTimeout(refresh, 400);
  }
  if (act === "visit") {
    await refresh();
    const s = state?.shops?.find((x) => x.mine) || (seen?.code === state?.code ? seen : null);
    if (!s?.checkin) return toast(state?.mine === "confirmed" || state?.previous ? "인증 시간이 끝났어요. 처음부터 다시 체험해 보세요." : "먼저 사장님 화면에서 연장을 신청해 주세요.");
    // 방문 인증은 연장 시작 30분 전부터 연장 마감 30분 뒤까지 받는다(worker/src/clubs.js GRACE).
    // 23시부터 연장하는 술집·노래방은 22:30에 인증한다. 자정을 넘는 시각은 분을 그대로 더해 다음 날로 넘긴다.
    const midnight = at(T.DAY + "T00:00:00+09:00"),
      from = Math.max(NIGHT, midnight + (s.start - 30) * 60e3),
      until = s.end + 30;
    if (T.now() < from) T.jump(from), owner();
    if (T.now() >= midnight + until * 60e3) return toast(`${clock(until % 1440)}이 지나 인증 시간이 끝났어요. 처음부터 다시 체험해 보세요.`);
    guest("/map?checkin=" + s.checkin, "손님 휴대폰 · 방문 인증");
    visitOpen = true;
    return refresh();
  }
  if (act === "settle") {
    if (T.now() < MORNING) T.jump(MORNING);
    owner();
    guest(GUEST, "손님 지도");
    show("owner");
    return setTimeout(refresh, 400);
  }
  if (act === "report") {
    reportSeen = true;
    setTimeout(refresh, 400);
    return document.body.classList.contains("ts-wide") ? report(true) : guest("/district", "자치구 리포트");
  }
});
