// 가게 카운터에 띄워 두는 방문 인증 QR 화면(/map?board=토큰).
// 가게 키 없이 링크만으로 열려 태블릿이나 다른 휴대폰에 띄울 수 있다. 링크에 든 값은 손님이 QR로 찍는 값과 같아서,
// 링크를 보내도 사장님 앱의 다른 권한은 생기지 않는다.
import { wordmark } from "./brand.js?v=a1";

const token = new URL(location.href).searchParams.get("board");
const el = document.getElementById("root");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// 시각은 밤 날짜 기준 분이다. 자정을 넘긴 분(1470)은 00:30으로 접어 쓰고, 자정 정각(1440)은 24:00으로 쓴다(gate.js와 같다).
const stamp = (v) => {
  if (v === 1440) return "24:00";
  const m = ((v % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
};
document.title = "방문 인증 QR · 한 시간 더";

function frame(body) {
  el.innerHTML = `<main class="qr-board"><div class="qb-top">${wordmark()}<span>방문 인증</span></div>${body}</main>`;
}
// 인증이 끝났거나 받지 않는 상태는 QR 대신 이유를 크게 보인다.
// 인증 시간 전(early)과 같이 열기 확정 전(waiting)에는 미리 띄워 둘 수 있게 QR과 인증 시간을 그대로 보인다.
const NOTE = {
  late: () => ["오늘 인증 시간이 끝났어요", "QR 링크는 연장할 때마다 새로 만들어져요. 다음 연장 때 사장님 앱에서 새 링크를 받아 열어 주세요."],
  closed: () => ["오늘 연장 영업을 하지 않아요", ""],
  full: () => ["오늘 인증 인원이 다 찼어요", ""],
};
// 사장님이 연장할 때 적은 오늘 밤 혜택(할인율, 혜택 문구). 인증하는 이유가 되도록 QR 위에 크게 보인다.
const offerOf = (s) => [s.discount ? `${s.discount}% 할인` : "", s.perk || ""].filter(Boolean).map(esc).join(" · ");
let shown = "";
function render(s) {
  const offer = offerOf(s),
    note = NOTE[s.state]?.(s);
  // 인증 시간이 되어도 QR 화면은 그대로라 다시 그리지 않는다
  const key = `${note ? s.state : "qr"}|${s.from}|${s.until}|${offer}`;
  if (key === shown) return;
  shown = key;
  const offerBox = `<p class="qb-offer"><small>오늘 밤 혜택</small><b>${offer}</b></p>`;
  frame(
    note
      ? `<h1>${esc(s.name)}</h1><div class="qb-note"><b>${note[0]}</b>${note[1] ? `<p>${note[1]}</p>` : ""}</div>`
      : `<h1>${esc(s.name)}</h1>
    ${offer ? offerBox : ""}
    <figure class="qb-code"><img id="qb-img" alt="방문 인증 QR"></figure>
    <p class="qb-say">휴대폰 카메라로 찍어 방문을 인증해 주세요<small>Scan with your phone camera to check in</small></p>
    <p class="qb-time">인증 시간 <b>${stamp(s.from)} – ${stamp(s.until)}</b></p>`,
  );
  // 이미지도 fetch로 받는다(체험판은 이 브라우저 안의 예시 서버가 fetch만 받는다)
  if (!note)
    fetch("/api/visit-qr/" + token, { cache: "no-store" })
      .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
      .then((b) => document.getElementById("qb-img") && (document.getElementById("qb-img").src = URL.createObjectURL(b)))
      .catch(() => broken("QR을 불러오지 못했어요", "인터넷 연결을 확인해 주세요. 1분 뒤 다시 불러와요."));
}
function broken(title, sub) {
  shown = "";
  frame(`<div class="qb-note"><b>${title}</b><p>${sub}</p></div>`);
}
async function check() {
  try {
    const res = await fetch("/api/visit-code/" + token, { cache: "no-store" });
    if (!res.ok) return broken("QR을 열 수 없어요", "사장님 앱의 '방문 인증 QR'에서 링크를 다시 받아 열어 주세요.");
    render(await res.json());
  } catch {
    broken("인터넷 연결이 끊겼어요", "연결되면 QR이 다시 나타나요.");
  }
}
// 카운터에 띄워 두는 화면이라 꺼지지 않게 하고(지원 브라우저만), 인증 시간이 바뀌거나 끝나면 1분 안에 따라간다.
async function awake() {
  try {
    if (document.visibilityState === "visible") await navigator.wakeLock?.request("screen");
  } catch {}
}
if (/^[a-f0-9]{32}$/.test(token || "")) {
  check();
  awake();
  setInterval(check, 60e3);
  document.addEventListener("visibilitychange", () => {
    awake();
    if (document.visibilityState === "visible") check();
  });
} else broken("QR을 열 수 없어요", "사장님 앱의 '방문 인증 QR'에서 링크를 다시 받아 열어 주세요.");
