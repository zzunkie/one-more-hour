// 손님 방문 인증: 가게 QR을 찍으면 열리는 한 장짜리 화면
import { wordmark, icon, haptic, foodPhoto } from "./brand.js?v=a1";

const params = new URL(location.href).searchParams;
const token = params.get("checkin");
const el = document.getElementById("root");
const isEn = params.get("en") === "1" || !navigator.language.startsWith("ko");
const t = (ko, en) => (isEn ? en : ko);
const url = "/api/visit-code/" + token;
document.documentElement.lang = isEn ? "en" : "ko";
document.title = t("방문 인증 · 한 시간 더", "Check in · One More Hour");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// 시각은 밤 날짜 기준 분이다. 자정을 넘긴 분(1470)은 00:30으로 접어 쓰고, 자정 정각 마감(1440)은 지도처럼 24:00으로 쓴다.
const stamp = (v) => {
  if (v === 1440) return "24:00";
  const m = ((v % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
};
const mapLink = `<a class="link" href="/map${isEn ? "?en=1" : ""}">${t("근처에 늦게까지 여는 가게 보기", "See places open late nearby")}</a>`;

function screen(body) {
  el.innerHTML = `<main class="check-gate"><div class="gate-wm">${wordmark()}</div>${body}${mapLink}</main>`;
}
function shopCard(s) {
  return `<div class="check-shop"><img src="${foodPhoto(s.menu)}" alt="" decoding="async">
    <div><b>${esc(s.name)}</b><small>${esc(s.menu)}</small></div></div>`;
}
function error(title = t("인증할 수 없는 QR이에요", "This QR can't be used"), sub = t("가게에 있는 오늘 날짜 QR을 다시 찍어 주세요.", "Scan today's QR at the shop again.")) {
  screen(`<h1>${esc(title)}</h1><p>${esc(sub)}</p>`);
}
// 오늘 밤 혜택: 할인율과 사장님이 적은 문구를 한 줄로 잇는다(연장 가게만 서버가 보낸다)
const offerParts = (s) => [s.discount > 0 ? t(`${s.discount}% 할인`, `${s.discount}% off`) : "", s.perk || ""].filter(Boolean);
const offer = (s) => offerParts(s).join(" · ");
// 인증 전에는 한 줄로, 인증한 뒤에는 직원에게 보여 줄 수 있게 노란 칸에 크게 쓴다(할인과 문구는 줄을 나눈다)
const offerLine = (s) =>
  offer(s)
    ? `<p style="color:var(--yellow)"><span style="display:block;font-size:13px;font-weight:700">${t("오늘 밤 혜택", "Tonight's offer")}</span><b style="font-size:17px;word-break:keep-all">${esc(offer(s))}</b></p>`
    : "";
const offerBox = (s) =>
  offer(s)
    ? `<div style="width:min(320px,82vw);margin-top:6px;padding:16px 18px;border-radius:16px;background:var(--yellow);color:var(--day-ink)">
        <span style="display:block;font-size:13px;font-weight:700">${t("오늘 밤 혜택", "Tonight's offer")}</span>
        <strong style="display:block;margin:4px 0 6px;font-family:var(--brand);font-weight:900;font-size:24px;line-height:1.25;word-break:keep-all;overflow-wrap:anywhere;text-wrap:balance">${offerParts(s).map(esc).join("<br>")}</strong>
        <small style="display:block;font-size:13px;font-weight:600">${t("이 화면을 직원에게 보여 주세요", "Show this screen to staff")}</small>
      </div>`
    : "";
// 인증 시간: 연장 시작 30분 전부터 연장이 끝나고 30분 뒤까지(서버 규칙과 같다)
const windowLine = (s) => `<p>${t("인증 시간", "Check-in")} <span class="time">${stamp(s.from)} – ${stamp(s.until)}</span></p>`;

// 서버가 인증을 받지 않는 이유(state, reason)마다 손님이 이해할 수 있는 화면을 띄운다.
// 사장님은 QR을 인증 시간 전에 미리 띄워 둘 수 있어서, 일찍 찍은 손님에게는 혜택과 다시 찍을 시각을 알려 준다.
function refused(s, why) {
  const say = {
    early: [
      t(`방문 인증은 ${stamp(s.from)}부터 할 수 있어요`, `Check-in opens at ${stamp(s.from)}`),
      `<p>${t(`${stamp(s.from)} 이후에 이 QR을 다시 찍어 주세요.`, "Scan this QR again once it opens.")}</p>${offerLine(s)}${windowLine(s)}`,
    ],
    // 세 곳이 모여야 여는 연장이 아직 확정되지 않았다(조회 전용 상태, 인증 요청은 서버가 closed로 거절한다)
    waiting: [
      t("오늘 밤 연장 영업이 아직 확정되지 않았어요", "Tonight's late hours aren't confirmed yet"),
      `<p>${t(`확정되면 ${stamp(s.from)}부터 방문 인증을 할 수 있어요.`, `Once confirmed, check-in opens at ${stamp(s.from)}.`)}</p>`,
    ],
    late: [t("오늘 방문 인증 시간이 끝났어요", "Check-in has closed for tonight"), windowLine(s)],
    closed: [
      t("이 가게는 오늘 연장 영업을 하지 않아요", "This place isn't open late tonight"),
      `<p>${t("방문 인증은 연장 영업 중인 가게에서만 할 수 있어요.", "Check-in works only at places open late tonight.")}</p>`,
    ],
    full: [t("오늘 방문 인증이 마감됐어요", "Check-in is full for tonight"), `<p>${t("이 가게는 오늘 인증 인원이 다 찼어요.", "This place has reached tonight's check-in limit.")}</p>`],
  }[why];
  if (!say) return false;
  screen(`${shopCard(s)}<h1>${say[0]}</h1>${say[1]}`);
  return true;
}

function done(s, again) {
  const last = s.category === "culture" ? t("입장 마감", "Last entry") : s.category === "shop" || s.category === "other" ? t("마감", "Closes") : t("마지막 주문", "Last order");
  screen(`<div class="done-mark">${icon("check", 44, 3)}</div>
    <h1>${again ? t("오늘 이미 인증했어요", "You're already checked in") : t("방문 인증을 완료했어요", "You're checked in")}</h1>
    <p>${esc(s.name)} · ${last} <span class="time">${stamp(s.last)}</span></p>${offerBox(s)}`);
}

async function begin() {
  screen(`<p>${t("가게 정보를 불러오고 있어요", "Loading")}</p>`);
  if (!/^[a-f0-9]{32}$/.test(token || "")) return error();
  let s;
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return error();
    s = await res.json();
  } catch {
    return error(t("인터넷 연결이 끊겼어요", "You're offline"), t("인터넷이 연결되면 QR을 다시 찍어 주세요.", "Reconnect and scan the QR again."));
  }
  if (refused(s, s.state)) return;
  screen(`<div class="kicker">${t("방문 인증", "Check in")}</div>${shopCard(s)}
    <h1>${t("오늘 밤 이 가게에<br>오셨나요?", "Are you at<br>this place tonight?")}</h1>
    ${offerLine(s)}${windowLine(s)}
    <button id="done" class="btn btn-primary" type="button">${icon("check", 20, 2.4)}${t("방문 인증하기", "Check in")}</button>`);
  document.getElementById("done").onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const key = "hour.checkin";
      let visitor = localStorage.getItem(key);
      if (!/^[0-9a-f]{32}$/.test(visitor || "")) {
        visitor = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");
        localStorage.setItem(key, visitor);
      }
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visitor }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409 && refused(s, out.reason)) return;
        if (res.status === 404) return error();
        return error(t("지금은 인증할 수 없어요", "Can't check in right now"), t("잠시 뒤 QR을 다시 찍어 주세요.", "Scan the QR again in a moment."));
      }
      haptic(30);
      done(s, out.again);
    } catch {
      btn.disabled = false;
      error(t("인터넷 연결이 끊겼어요", "You're offline"), t("인터넷이 연결되면 다시 눌러 주세요.", "Reconnect and try again."));
    }
  };
}
begin();
