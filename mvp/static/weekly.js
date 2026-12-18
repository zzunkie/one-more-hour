// The observation is independent of the server's simulated nights.
const KEY = "night.seongsu.observation.v1";
const format = (value) => value.toLocaleString("ko-KR");
const escape = (text) => {
  const el = document.createElement("span");
  el.textContent = text;
  return el.innerHTML;
};
function valid(o) {
  return (
    o &&
    /^\d{4}-\d{2}-\d{2}$/.test(o.date) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(o.time) &&
    [o.total, o.closed].every(
      (i) => Number.isInteger(i) && i >= 0 && i <= 9999,
    ) &&
    o.total > 0 &&
    o.closed <= o.total &&
    (o.answers === null ||
      (Number.isInteger(o.answers) && o.answers >= 0 && o.answers <= 9999)) &&
    typeof o.note === "string" &&
    o.note.length <= 60
  );
}
function read() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY));
    if (valid(data)) return data;
  } catch {}
  return null;
}
export function fieldRecord() {
  const o = read();
  if (!o || !o.visible) return "";
  return `<aside class="observation"><b>성수역 골목 실측 · ${o.date.replaceAll("-", ".")} ${o.time}</b>
 <div>${format(o.total)}곳 중 ${format(o.closed)}곳 닫힘${o.answers === null ? "" : " · 상인 " + format(o.answers) + "명 응답"}</div>
 ${o.note ? "<span>" + escape(o.note) + "</span>" : ""}</aside>`;
}
export function editRecord(modal, render) {
  const o = read();
  modal(
    "성수역 골목 실측",
    `<form id="observed">
 <p>성수역 골목형상점가에서 확인한 음식점과 주점 수를 입력하세요. 이 브라우저에만 저장됩니다.</p>
 <label>확인 날짜<input name="day" type="date" required value="${o?.date ?? "2026-12-18"}"></label>
 <label>시각 (한국 시간)<input name="when" type="time" required value="${o?.time ?? ""}"></label>
 <label>확인한 가게 수<input name="total" type="number" min="1" max="9999" required value="${o?.total ?? ""}"></label>
 <label>문 닫은 가게 수<input name="closed" type="number" min="0" max="9999" required value="${o?.closed ?? ""}"></label>
 <label>응답한 상인 수 (선택)<input name="answers" type="number" min="0" max="9999" value="${o?.answers ?? ""}"></label>
 <label class="reaction">상인 반응 (선택, 60자)<textarea name="note" maxlength="60" rows="2" placeholder="영업 연장에 대한 반응을 익명으로 적어 주세요.">${escape(o?.note ?? "")}</textarea></label>
 <label class="show-record"><input name="visible" type="checkbox" ${o?.visible === false ? "" : "checked"}>상권 현황에 표시</label>
 <div role="alert"></div><button class="cta">실측 기록 저장</button></form>`,
  );
  const form = document.getElementById("observed");
  form.onsubmit = (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const record = {
      date: fields.get("day"),
      time: fields.get("when"),
      total: Number(fields.get("total")),
      closed: Number(fields.get("closed")),
      answers:
        fields.get("answers") === "" ? null : Number(fields.get("answers")),
      note: fields.get("note").trim(),
      visible: fields.has("visible"),
    };
    const error = form.querySelector("[role=alert]");
    if (!valid(record)) {
      error.textContent = "문 닫은 가게 수는 확인한 가게 수를 넘을 수 없어요.";
      return;
    }
    if (record.note && record.answers === 0) {
      error.textContent = "상인 반응을 입력했다면 응답한 인원도 확인해 주세요.";
      return;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(record));
    } catch {
      error.textContent =
        "이 브라우저에서 저장할 수 없습니다. 저장 공간을 확인하세요.";
      return;
    }
    form.closest("dialog").close();
    render();
  };
}
export function watchRecord(render) {
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) render();
  });
}

export function settlement(night) {
  const rows = Object.values(night.reports);
  return {
    reported: rows.length,
    total: night.confirmed ? night.joined.length : 0,
    count: rows.reduce((sum, x) => sum + x.count, 0),
    sales: rows.reduce((sum, x) => sum + x.sales, 0),
    covered: rows.filter((x) => x.margin >= 0).length,
  };
}
function rate(a, b) {
  return (
    ((a / b) * 100).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "%"
  );
}
function summary(nights) {
  const all = Object.values(nights);
  const live = nights.jongno.scenario === "live";
  const settled = all.map(settlement);
  const sum = (key) => settled.reduce((s, v) => s + v[key], 0);
  const notified = all.filter(
    (n) => n.forecast.p1930 >= n.forecast.lag4 * 1.15,
  );
  const decided = notified.filter((n) => n.minute >= 1260);
  const confirmed = decided.filter((n) => n.confirmed).length;
  const errors = all
    .filter((n) => n.forecast.y > 0 && n.forecast.p1930)
    .map(({ forecast: f }) => Math.abs(f.p1930 - f.y) / f.y)
    .sort((a, b) => a - b);
  const middle = Math.floor(errors.length / 2);
  const median = errors.length
    ? (errors[middle] + errors[errors.length - 1 - middle]) / 2
    : null;
  const qr = all.reduce((sum, n) => sum + n.via_qr, 0);
  const local = all.reduce((sum, n) => sum + n.via_laptop, 0);
  return [
    [
      "공동 연장 확정률",
      "60% 이상",
      live
        ? "행정동 예보 재생 시 집계"
        : decided.length
          ? `${rate(confirmed, decided.length)} · ${decided.length}회 중 ${confirmed}회 확정`
          : "21시 마감 후 집계",
      "붐빔 예보가 나온 골목별 영업일 기준",
    ],
    [
      "손익분기 달성률",
      "70% 이상",
      sum("reported")
        ? `${rate(sum("covered"), sum("reported"))} · 정산 ${sum("reported")}곳 중 ${sum("covered")}곳 도달`
        : "정산 후 집계",
      `인건비와 재료비 차감 후 0원 이상${sum("total") > sum("reported") ? " · 미정산 " + (sum("total") - sum("reported")) + "곳 제외" : ""}`,
    ],
    [
      "방문 인구 예보 오차",
      "중앙값 8% 이내",
      live
        ? "행정동 예보 재생 시 집계"
        : errors.length
          ? `${(median * 100).toFixed(2)}% · 사후 집계 ${errors.length}건`
          : "사후 집계 대기",
      "22시 인구의 19시 30분 예보와 사후 추정치 비교",
    ],
    [
      "열린 골목 지도 이용",
      "8주간 3,000명",
      `QR ${format(qr)}건 · 웹 인증 ${format(local)}건`,
      "지도 이용자 수는 시범에서 별도로 집계",
    ],
    [
      "일 매출 증가율 차이",
      "비참여 대비 +5%p",
      "시범에서 측정",
      "전년 동기 대비 참여·비참여 점포의 증가율 비교",
    ],
    [
      "상인 재참여 의향",
      "70% 이상",
      "시범에서 측정",
      "8주 종료 후 참여 상인 설문",
    ],
  ];
}
function nightRow(name, n) {
  const r = settlement(n);
  const state = n.confirmed
    ? `${r.total}곳 확정`
    : n.expired
      ? n.at_deadline != null
        ? `미달 취소<small>${n.at_deadline}곳 신청</small>`
        : n.closed.length
          ? "휴점으로 중단"
          : "미달 취소"
      : `${n.joined.length}곳 신청 중`;
  return `<tr><th scope="row">${name}<small>${n.date.replaceAll("-", ".")}</small></th><td>${state}</td><td>${format(n.via_qr)}건</td><td>${r.total ? r.reported + " / " + r.total + "곳" : "해당 없음"}</td><td>${r.reported ? format(r.count) + "건 · " + format(r.sales) + "원" : r.total ? "정산 전" : "해당 없음"}</td></tr>`;
}
function sheet(nights) {
  return `<section class="paper">
 <div class="folio"><b>한 시간 더</b><span>자치구 상권 담당자용</span></div>
 <h1>골목 공동 연장 주간 보고서</h1>
 <p class="lead">종로구 · 성동구　 |　 영업 연장 22~23시　 |　 골목별 최소 3곳</p>

 <h2>골목별 영업 기록</h2>
 <table class="records"><thead><tr><th>골목 · 기준일</th><th>공동 연장</th><th>QR 인증</th><th>정산 / 확정</th><th>연장 시간 결제</th></tr></thead>
 <tbody>${nightRow("종로3가", nights.jongno)}${nightRow("성수역", nights.seongsu)}</tbody></table>
 <p class="footnote">21시까지 세 곳 미만이면 신청이 취소됩니다. QR 인증은 같은 브라우저에서 한 번만 세고 웹 인증은 제외합니다.</p>
 <h2>시범 운영 지표</h2>
 <table class="metrics"><thead><tr><th>지표</th><th>시범 목표</th><th>집계 결과와 측정 기준</th></tr></thead><tbody>
 ${summary(nights)
   .map(
     ([title, target, value, note]) =>
       `<tr><th scope="row">${title}</th><td>${target}</td><td><b>${value}</b><small>${note}</small></td></tr>`,
   )
   .join("")}
 </tbody></table>
 <p class="footnote">예보가 지난 4주 같은 요일 평균보다 15% 이상 높으면 알림 대상입니다. 예보 오차는 사후 집계가 나온 밤만 포함합니다.</p>
 ${Object.entries(nights)
   .filter(([, n]) => n.forecast.y)
   .map(
     ([key, n]) =>
       `<p class="footnote">${key === "jongno" ? "종로3가" : "성수역"}　19시 30분 예보 ${format(n.forecast.p1930)}명　/　사후 추정 ${format(n.forecast.y)}명</p>`,
   )
   .join("")}
 <div class="pilot"><h2>시범 운영 제안</h2><p>2027년 4~5월 8주간 두 골목에서 점포 15곳씩 모집하는 안입니다. 시범 사업비는 골목당 1,500만 원, 총 3,000만 원을 제안합니다.</p></div>
 <p class="origin">${nights.jongno.scenario === "live" ? "표에 적힌 날짜의 신청, 방문 인증, 결제 입력을 집계했습니다. 상호와 영업시간은 예시입니다." : "선택한 두 날짜의 예보를 재생했습니다. 신청, 방문 인증, 결제는 모의 기록입니다."}<br>자료　서울 열린데이터광장 · 서울 생활인구, 문화행사, 상권 추정매출·점포, 일반음식점 인허가<br>방문 인구는 같은 행정동의 22시와 당일 4시 생활인구 차이로 추정했습니다.　　한 시간 더　 1 / 1</p>
 </section>`;
}
export function weekly(nights) {
  const view = document.createElement("div");
  const originalTitle = document.title;
  const originalScroll = window.scrollY;
  const root = document.getElementById("root");
  view.id = "weekly";
  view.innerHTML = `<div class="paper-tools"><button type="button" id="backBoard">← 상권 현황</button><span>A4 한 장 · 열어 본 시점 기준</span><button type="button" id="printSheet">인쇄 / PDF 저장</button></div>${sheet(nights)}`;
  document.body.append(view);
  root.hidden = true;
  document.title = "한 시간 더 · 골목 공동 연장 주간 보고서";
  window.scrollTo(0, 0);
  const close = () => {
    document.removeEventListener("keydown", escapeView);
    view.remove();
    root.hidden = false;
    document.title = originalTitle;
    window.scrollTo(0, originalScroll);
    document.querySelector("[data-do=weekly]")?.focus({ preventScroll: true });
  };
  const escapeView = (e) => {
    if (e.key === "Escape") close();
  };
  document.addEventListener("keydown", escapeView);
  document.getElementById("backBoard").onclick = close;
  document.getElementById("printSheet").onclick = () => window.print();
  document.getElementById("printSheet").focus({ preventScroll: true });
}
