import { lan, loadCity, push, cityRow } from "./field.js?layout=roles-2";

const $ = (id) => document.getElementById(id);
const views = {
  dual: "실시간 연동",
  merchant: "사장님 앱",
  map: "손님 지도",
  district: "자치구 대시보드",
};
const steps = [990, 1170, 1260, 1320, 1350, 1380, 1980];
const cues = [
  ["오후 예보에서 22시 예상 인파를 확인하세요.", "19:30 예보"],
  ["세 번째 가게로 연장 신청을 눌러 보세요.", "연장 신청"],
  ["세 가게가 문을 열었어요. 마지막 주문 시간을 확인하세요.", "영문 지도"],
  ["연등행렬이 끝나고 들를 가게를 골라 보세요.", "성수역 비교"],
  ["성수역은 두 가게만 신청했어요.", "21시 마감"],
  ["성수역은 신청이 3곳 미만이라 자동 취소됐어요.", "22시 방문"],
  ["가게 상세에서 방문 인증을 열어 주세요.", "인증 화면"],
  ["결제 2건, 10만 원을 확인하고 정산을 저장하세요.", "상권 현황"],
  ["주간 보고서에서 방문과 손익을 확인하세요.", "마치기"],
];

export function presenter({
  route,
  icon,
  logo,
  send,
  modal,
  say,
  clock,
  district,
  confirmAction,
  editRecord,
  L,
}) {
  const show = route === "show";
  const wide = matchMedia("(min-width:680px)");
  const channel = new BroadcastChannel("night.guide");
  const phones = new BroadcastChannel("night.qr");
  const link = (url, label) =>
    `<a href="${url}" target="_blank" rel="noopener">${label}${icon("open")}</a>`;
  const tools = `<div class="console">
 <div class="line"><h2>발표자 리모컨</h2><span id="sync">연결 중</span>${show ? link("/control", "새 창으로 열기") : ""}</div>
 <nav>${[
   ["/merchant", "사장님"],
   ["/map", "손님 지도"],
   ["/map?en=1", "EN"],
   ["/district", "자치구"],
   ["/", "실시간 연동"],
 ]
   .map((x) => link(...x))
   .join("")}</nav>
 <section id="replay"></section>
 <section><h3>리허설</h3>
 <div class="actions"><button data-do="quick">30초 체험</button><button data-do="tour">3분 발표</button></div>
 <label class="rotation"><input type="checkbox" id="rotation">체험 후 30초 동안 조작이 없으면 자동 복귀</label>
 <p>종로는 연등회 당일, 성수는 근로자의 날 전날부터 다시 시작합니다. 실시간 기록은 유지됩니다.</p></section>
 <section><h3>현장 도구</h3><button data-do="observe">성수역 현장 기록 입력·수정 ${icon("right")}</button>
 <div class="line"><button data-do="lanStart" id="lanToggle">휴대폰 QR 켜기</button><small id="lanStatus"></small></div>
 <div class="actions"><button data-do="push">웹 푸시 수신 시험</button><button data-do="pushOff">끄기</button></div>
 <p id="pushStatus" role="status"></p>
 <button data-do="city">서울시 도시데이터 관측값 갱신 ${icon("reset")}</button>
 <details id="observations"><summary>관측 기록</summary><div id="cityData"></div></details></section>
 <section><h3>자료와 계산 기준</h3>
 <p>가게 이름과 메뉴, 영업시간은 예시입니다. 행사 재생 중에는 신청과 방문, 결제를 연습할 수 있습니다. 오늘 실시간에서는 직접 입력한 기록을 날짜별로 저장합니다.</p>
 <div class="actions"><button data-do="validation">예보 검증 보기</button><button data-do="source">자료 출처</button></div></section></div>`;
  document.title = show ? "한 시간 더" : "발표자 리모컨 · 한 시간 더";
  $("root").innerHTML = show
    ? `<main id="studio"><aside class="outside">
      <div class="studio-brand">${logo()}<button data-do="drawer" aria-label="리모컨" aria-expanded="false" aria-controls="drawer">${icon('tune')}</button></div>
      <div id="scenes"></div>
      <div class="studio-links"><a href="/merchant?seoul=1" target="_blank" rel="noopener">오늘 서울 ${icon('open')}</a><a href="/district" target="_blank" rel="noopener">상권 보고서 ${icon('open')}</a></div>
    </aside><div id="stage"></div></main><aside id="drawer" hidden>${tools}</aside><div id="cue"></div>`
    : tools + '<div id="cue"></div>';
  let state,
    night,
    view,
    guide,
    busy = false,
    instruction;
  function drawer(open) {
    if (!show) return;
    $("drawer").hidden = !open;
    document.body.classList.toggle("drawer-open", open);
    document
      .querySelector("[data-do=drawer]")
      .setAttribute("aria-expanded", String(open));
    if (open) lan(L);
  }
  function switchView(id) {
    if (!show) return;
    if (id === "dual" && !wide.matches)
      id = guide?.step === 2 ? "map" : "merchant";
    if (view === id) return;
    view = id;
    scenes();
    const role = id === "english" ? "map" : id === "report" ? "merchant" : id;
    const frame = (key, params = "") =>
      `<iframe title="${views[key]}" src="/${key}${params}"></iframe>`;
    const dual = id === "dual";
    $("stage").className = dual ? "dual" : "focus";
    $("stage").innerHTML = dual
      ? ["merchant", "map"]
          .map(
            (key) =>
              `<figure class="device device-${key}"><figcaption>${link("/" + key, views[key])}</figcaption><div class="phone">${frame(key, "?embed=1")}</div></figure>`,
          )
          .join("")
      : frame(
          role,
          id === "english"
            ? "?embed=1&en=1"
            : id === "report"
              ? "?embed=1&page=report"
              : "?embed=1",
        );
    document
      .querySelectorAll("[data-view]")
      .forEach((btn) =>
        btn.setAttribute("aria-pressed", String(btn.dataset.view === role)),
      );
    instruction =
      id === "report"
        ? "sample"
        : guide?.step === 6 && role === "map"
          ? "detail"
          : null;
  }
  window.addEventListener("message", (e) => {
    if (
      !show ||
      e.origin !== location.origin ||
      e.data !== "ready" ||
      !Array.from(document.querySelectorAll("iframe")).some(
        (f) => f.contentWindow === e.source,
      )
    )
      return;
    if (instruction) {
      e.source.postMessage(instruction, location.origin);
      instruction = null;
    }
    const doc = e.source.document;
    if (!doc.body.dataset.listening) {
      doc.body.dataset.listening = "true";
      doc.addEventListener("pointerdown", () => {
        drawer(false);
        note();
      });
      for (const type of ["keydown", "wheel"])
        doc.addEventListener(type, note, { passive: true });
    }
  });
  wide.onchange = () => {
    if (view === "dual" || view === "merchant") switchView("dual");
  };
  switchView("dual");
  if (!show) lan(L);
  phones.onmessage = () => lan(L);
  $("observations").ontoggle = () => {
    if ($("observations").open && !$("cityData").textContent) loadCity(L);
  };
  function scenes() {
    if(!show||!night)return;
    const replay=night.scenario!=="live";
    const t=night.minute;
    const name=night.scenarios.find(s=>s.id===night.scenario)?.name||"오늘 서울";
    const moments=[[990,"오후 예보"],[1170,"저녁 예보"],[1260,"신청 마감"],[1320,"연장 영업"],[1980,"다음 날 정산"]];
    const selected=moments.filter(([m])=>t>=m).at(-1)?.[0];
    const options=[["jongno","종로3가"],["seongsu","성수역"]].map(([k,v])=>`<option value="${k}" ${k===state.area?'selected':''}>${v}</option>`).join("");
    $("scenes").innerHTML=`
      <div class="scene-meta">${replay?"기록 재생":"서울시 관측"} · ${night.date.replaceAll("-",".")}</div>
      <h1>${name}</h1>
      <div class="scene-place"><select id="studioArea" aria-label="골목 선택">${options}</select>${icon('down')}</div>
      <div class="scene-timeline">${moments.map(([m,title])=>`<button data-stamp="${m}" aria-current="${selected===m}"><i></i><time>${clock(m)}</time><span>${title}</span></button>`).join("")}</div>
      ${replay?`<button class="studio-reset" data-do="new">${icon('reset')} 처음부터</button>`:""}
      <button class="studio-mobile" data-do="mobile" aria-label="장면 선택">${clock(t)} ${icon("down")}</button>
      <button class="studio-return" data-do="return" ${view!=='map'?'hidden':''}>${icon('reset')} 돌아가기</button>
      <p class="studio-caption">${replay?"서울 생활인구 기반 예보":"실시간 관측"}<br>가게·신청·매출은 시연용</p>`;
  }
  function renderClock() {
    scenes();
    const label = (m) => (m === 1980 ? "다음 날" : clock(m));
    const live = night.scenario === "live";
    const source = state.city;
    const sample = source?.places.find((r) => r.place === source.sample);
    $("replay").innerHTML =
      `<div class="line"><h3>모드 전환</h3><b>${district(state.area)} · ${label(night.minute)}</b></div>
   <div class="areas">${["jongno", "seongsu"].map((a) => `<button data-area="${a}" aria-pressed="${state.area === a}">${district(a)}</button>`).join("")}</div>
   <div class="actions"><button data-mode="live" aria-pressed="${live}">오늘 실시간</button><button data-mode="history" aria-pressed="${!live}">예전 행사 시뮬레이션</button></div>
   ${
     live
       ? `<p>${night.date} · ${night.override != null ? "지정 시각" : "한국 표준시"} · ${source.configured ? "서울시 장소별 관측" : "광화문·덕수궁 공개 샘플"} </p>
   ${source.configured ? "" : sample?.observed ? cityRow(sample, L, true) : `<p>${sample ? "샘플을 불러오지 못했습니다." : "샘플을 조회하고 있습니다."}</p>`}
   <p>지정한 시각에 입력한 신청과 정산도 오늘 기록에 저장됩니다.</p>`
       : `<select id="scenario" aria-label="행사와 날짜 선택">${night.scenarios.map((s) => `<option value="${s.id}" ${night.scenario === s.id ? "selected" : ""}>${s.date} · ${s.name}</option>`).join("")}</select>
   <p>${night.event} · 날짜를 바꾸면 이 골목은 19:30에 두 곳이 신청한 상태로 돌아갑니다.</p>`
   }
   <div class="steps">${steps.map((m) => `<button data-time="${m}" ${night.minute === m ? "disabled" : ""}>${label(m)}</button>`).join("")}</div>
   ${
     live
       ? `<button data-do="clock" ${night.override == null ? "disabled" : ""}>${icon("clock")}현재 시각으로 돌아가기</button>`
       : `<div class="actions"><button data-do="${night.play ? "pause" : "play"}" ${night.minute >= 1260 ? "disabled" : ""}>${icon(night.play ? "pause" : "play")}${night.play ? "일시 정지" : "자동 재생"}</button><button data-do="new">${icon("reset")}다시 시작</button></div>
   <p>자동 재생은 1초에 5분씩 21시까지 진행됩니다.</p>`
   }`;
  }
  function drawCue() {
    if (!guide) {
      $("cue").replaceChildren();
      return;
    }
    const { step, quick } = guide;
    const [text, button] =
      step === 2 && quick
        ? ["손님 지도에서 열린 가게를 확인하세요.", "다시 체험"]
        : step === 6 && night?.visits
          ? ["방문 인증이 들어왔어요.", "다음 날 정산"]
          : cues[step];
    $("cue").innerHTML =
      `<div class="coach"><b id="timer"></b><span>${text}</span><button data-do="forward" ${step === 7 && !Object.keys(night?.reports || {}).length ? "disabled" : ""}>${button}${icon("arrow")}</button><button data-do="exitGuide" aria-label="리허설 끝내기">${icon("close")}</button></div>`;
    timer();
  }
  function apply(next) {
    guide = next;
    if (next) {
      drawer(false);
      switchView(
        [
          "dual",
          "dual",
          "dual",
          "english",
          "dual",
          "dual",
          "map",
          "report",
          "district",
        ][next.step],
      );
    }
    drawCue();
  }
  function setGuide(next) {
    apply(next);
    channel.postMessage({ guide });
  }
  channel.onmessage = ({ data }) => {
    if (data.request && guide) channel.postMessage({ guide });
    if ("guide" in data) apply(data.guide);
    if (data.activity && guide) guide.idle = data.activity;
  };
  channel.postMessage({ request: true });
  function note() {
    if (guide?.rotate && guide.step === 2) {
      guide.idle = Date.now();
      channel.postMessage({ activity: guide.idle });
    }
  }
  for (const type of ["pointerdown", "keydown", "wheel"])
    document.addEventListener(type, note, { passive: true });
  function timer() {
    if (!guide) return;
    const sec = Math.floor((Date.now() - guide.start) / 1000);
    $("timer").textContent =
      Math.floor(sec / 60) +
      ":" +
      String(sec % 60).padStart(2, "0") +
      (guide.quick ? " / 0:30" : " / 3:00");
  }
  setInterval(() => {
    timer();
    if (
      !guide?.rotate ||
      guide.step !== 2 ||
      busy ||
      document.hidden ||
      !night?.confirmed
    )
      return;
    if (
      show &&
      [...document.querySelectorAll("iframe")].some((f) =>
        f.contentDocument?.querySelector("dialog[open]"),
      )
    )
      return note();
    if (Date.now() - guide.idle >= 30000)
      navigator.locks.request(
        "night.repeat",
        { ifAvailable: true },
        (lock) => lock && start("repeat"),
      );
  }, 500);
  async function start(mode) {
    const repeat = mode === "repeat",
      quick = mode !== "tour";
    if (
      busy ||
      !night ||
      (repeat && ((!guide?.rotate && !guide?.quick) || !night.confirmed))
    )
      return;
    const rotate = repeat ? guide.rotate : quick && $("rotation").checked;
    busy = true;
    try {
      if (
        await send(repeat ? "repeat" : "rehearse", {
          minute: quick ? 1170 : 990,
        })
      )
        setGuide({
          quick,
          rotate,
          step: quick ? 1 : 0,
          start: Date.now(),
          rev: state.rev,
          run: night.run,
        });
    } finally {
      busy = false;
    }
  }
  async function forward() {
    if (!guide || busy || !night) return;
    const { step, quick } = guide;
    if (quick && step === 2) return start("repeat");
    if (step === 1) return send("join", { shop: 0 });
    if (step === 6 && !night.visits) {
      if (show)
        document
          .querySelector("iframe")
          .contentWindow.postMessage("detail", location.origin);
      else say("손님 지도에서 방문 인증을 완료해 주세요.");
      return;
    }
    if (step === 7 && !Object.keys(night.reports).length)
      return say("사장님 앱에서 정산을 저장해 주세요.");
    if (step === 8) return setGuide(null);
    const next = step + 1;
    busy = true;
    try {
      if (next === 1 && !(await send("advance", { minute: 1170 }))) return;
      if (next === 4 && !(await send("area", { area: "seongsu" }))) return;
      if (next === 5 && !(await send("advance", { minute: 1260 }))) return;
      if (
        next === 6 &&
        (!(await send("area", { area: "jongno" })) ||
          !(await send("advance", { minute: 1320 })))
      )
        return;
      if (next === 7 && !(await send("advance", { minute: 1980 }))) return;
      setGuide({ ...guide, step: next, rev: state.rev, run: night.run });
    } finally {
      busy = false;
    }
  }
  function manual(kind, params) {
    if (guide) setGuide(null);
    return send(kind, params);
  }
  document.addEventListener("change", (event) => {
    if (event.target.id === "studioArea") return manual("area",{area:event.target.value});
    if (event.target.id === "scenario")
      manual("scenario", { scenario: event.target.value });
  });
  function reset(minute) {
    const initial =
      minute === 990
        ? "신청이 없는 상태"
        : minute === 1170
          ? "두 가게가 신청한 상태"
          : "신청이 마감돼 공동 연장이 취소된 상태";
    confirmAction(
      "이 시각부터 다시 시작할까요?",
      "이 골목의 기록을 지우고 " + initial + "로 돌아갑니다.",
      "다시 시작",
      async () => {
        if (
          (await manual("new", { minute: Math.min(minute, 1170) })) &&
          minute > 1170
        )
          await send("advance", { minute });
      },
    );
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("sheet").open) drawer(false);
  });
  document.addEventListener("click", async (event) => {
    const d = event.target.closest("button")?.dataset;
    if (!d) return;
    if (show && d.do !== "drawer" && d.do !== "mobile" && !$("drawer").contains(event.target)) drawer(false);
    if (d.view) {
      drawer(false);
      return switchView(d.view);
    }
    if (d.do==="mobile") return drawer(true);
    if (d.do==="return") {switchView("merchant"); scenes();return}
    if (d.stamp) {
      const m=Number(d.stamp);
      if (night.minute===m)return;
      if(night.scenario==="live"||m>night.minute) {
        if (await manual("advance",{minute:m})) switchView(m===1980?'report':m===1320?'map':'dual');
      } else reset(m);
      return;
    }
    if (d.area) return manual("area", { area: d.area });
    if (d.mode) {
      if (
        event.target.closest("button").getAttribute("aria-pressed") === "true"
      )
        return;
      return manual("scenario", {
        scenario: d.mode === "live" ? "live" : night.scenarios[0].id,
      });
    }
    if (d.do === "clock") return manual("clock");
    if (d.time && night.scenario === "live")
      return manual("advance", { minute: +d.time });
    if (d.time)
      return +d.time < night.minute
        ? reset(+d.time)
        : manual("advance", { minute: +d.time });
    switch (d.do) {
      case "drawer":
        return drawer($("drawer").hidden);
      case "new":
        switchView("dual");return reset(1170);
      case "play":
      case "pause":
        return manual(d.do);
      case "observe":
        return editRecord(modal, () => say("현장 기록을 저장했어요."));
      case "push":
      case "pushOff":
        return push(L, d.do === "pushOff");
      case "lanStart":
      case "lanStop":
        await lan(L, d.do === "lanStart" ? "start" : "stop");
        return phones.postMessage("refresh");
      case "city":
        $("observations").open = true;
        return loadCity(L, true);
      case "quick":
      case "tour":
        return start(d.do);
      case "forward":
        return forward();
      case "exitGuide":
        return setGuide(null);
    }
  });
  return {
    update(next) {
      const before = night;
      state = next;
      night = state.nights[state.area];
      if (
        show &&
        !wide.matches &&
        view === "merchant" &&
        before &&
        before.run === night.run &&
        night.joined.length > before.joined.length
      )
        setTimeout(() => {if(night.confirmed){switchView("map");scenes();}}, 620);
      renderClock();
      if (!guide || busy || state.rev < guide.rev) return;
      if (night.scenario === "live") return setGuide(null);
      if (guide.step === 1 && night.confirmed && night.run === guide.run)
        return setGuide({
          ...guide,
          step: 2,
          idle: Date.now(),
          rev: state.rev,
        });
      if (guide.step === 6 || guide.step === 7) drawCue();
    },
  };
}
