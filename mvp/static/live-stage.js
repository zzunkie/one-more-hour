// 넓은 화면에서 실서비스를 열면: 휴대폰 크기로 만든 사장님 앱과 손님 지도를 휴대폰 두 대로 나란히 띄운다.
// 휴대폰으로 열면 이 화면을 거치지 않고 앱이 바로 열린다(boot.js).
import { wordmark, icon } from "./brand.js?v=a1";

const css = document.createElement("link");
css.rel = "stylesheet";
css.href = "/static/try-stage.css?v=a1";
document.head.append(css);

const url = new URL(location.href);
const onMap = url.pathname === "/map";
let area = url.searchParams.get("area") || "";
if (!onMap || !area) {
  try {
    area = JSON.parse(localStorage.getItem("seoul.v1.area") || "null") || "POI068";
  } catch {
    area = "POI068";
  }
}
// 사장님 앱은 들어온 주소(초대 링크 포함)를 그대로, 손님 지도는 같은 동네로 연다
const owner = onMap ? "/merchant" : url.pathname + url.search + url.hash;
const guest = onMap ? url.pathname + url.search + url.hash : `/map?area=${encodeURIComponent(area)}`;
const d = new Date(Date.now() + 32400000);
const today = `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${"일월화수목금토"[d.getUTCDay()]}요일`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

document.body.className = "try-stage";
document.getElementById("root").innerHTML = `<main class="ts">
  <header class="ts-top">${wordmark("/")}<span class="sp"></span>
    <a class="ts-link" href="/try">예시 가게로 체험하기${icon("next", 14)}</a></header>
  <section class="ts-side">
    <p class="ts-kicker">${today} · 실시간 자료</p>
    <h1>오늘 밤 우리 가게,<br><em>몇 시까지</em> 열까요?</h1>
    <ol class="ts-steps">
      <li><span class="ts-time">사장님</span><div><b>가게를 등록하고 오늘 마감을 정해요</b></div></li>
      <li><span class="ts-time">손님</span><div><b>늦게까지 여는 가게를 찾아요</b></div></li>
      <li><span class="ts-time">체험판</span><div><b>예시 가게로 먼저 해 봐요</b><small>5월 연등회 밤, 익선동</small><a class="ts-act ts-go" href="/try">예시 가게로 체험하기${icon("next", 14)}</a></div></li>
    </ol>
    <div class="ts-foot"><small>휴대폰으로 열면 앱 화면이 바로 나와요.</small></div>
  </section>
  <section class="ts-phones">
    <figure class="ts-phone on"><figcaption>사장님 앱</figcaption><div class="ts-screen"><iframe id="owner" title="사장님 앱" src="${esc(owner)}"></iframe></div></figure>
    <figure class="ts-phone on"><figcaption>손님 지도</figcaption><div class="ts-screen"><iframe id="guest" title="손님 지도" src="${esc(guest)}"></iframe></div></figure>
  </section>
</main>`;

function fit() {
  const root = document.documentElement.style;
  document.body.classList.add("ts-wide");
  root.setProperty("--w", "390px");
  root.setProperty("--h", "844px");
  const scale = Math.max(0.5, Math.min(1, (innerHeight - 136) / 844, ((innerWidth - 420) / 2 - 40) / 390));
  root.setProperty("--ts-scale", scale.toFixed(3));
}
addEventListener("resize", fit);
fit();

// 사장님 앱에서 동네를 고르거나 가게를 등록해 동네가 바뀌면, 옆 손님 지도도 같은 동네로 다시 연다.
addEventListener("storage", (e) => {
  if (e.key !== "seoul.v1.area" || onMap) return;
  let next = "";
  try {
    next = JSON.parse(e.newValue || "null") || "";
  } catch {}
  if (!next || next === area) return;
  area = next;
  const frame = document.getElementById("guest");
  if (frame) frame.src = `/map?area=${encodeURIComponent(area)}`;
});
