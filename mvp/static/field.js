// Local presenter controls. All dates and population values come from the server.
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function json(url, body) {
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!res.ok) throw new Error("Unavailable");
  return res.json();
}

let pushStatus = "",
  handle = "",
  pending = false;
export async function push(L, off = false) {
  if (pending) return;
  pending = true;
  const show = (msg) => {
    pushStatus = msg;
    if ($("pushStatus")) $("pushStatus").textContent = msg;
  };
  try {
    if (off) {
      if (handle) await json("/api/push/disable", { id: handle });
      handle = "";
      const registration = await navigator.serviceWorker.getRegistration();
      const sub = await registration?.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
      return show(
        L(
          "웹 푸시를 껐어요. 화면 알림은 유지됩니다.",
          "Push disabled. In-app alerts stay on.",
        ),
      );
    }
    if (
      !window.isSecureContext ||
      !("Notification" in window) ||
      !navigator.serviceWorker ||
      !window.PushManager
    )
      throw new Error();
    if ((await Notification.requestPermission()) !== "granted")
      return show(
        L(
          "알림 권한이 없어 화면에서만 예보를 알려요.",
          "Permission denied. In-app alerts only.",
        ),
      );
    show(L("브라우저 수신을 확인하고 있어요.", "Checking browser delivery…"));
    await navigator.serviceWorker.register("/sw.js");
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      wait(6000).then(() => null),
    ]);
    const key = (await json("/api/push/key")).key;
    const sub = await Promise.race([
      reg.pushManager.subscribe({
        applicationServerKey: key,
        userVisibleOnly: true,
      }),
      wait(15000).then(() => null),
    ]);
    if (!sub) throw new Error();
    const result = await json("/api/push/enable", sub.toJSON());
    handle = result.handle;
    for (let i = 0; i < 24; i++) {
      const { status } = await json("/api/push/status/" + result.receipt);
      if (status === "received")
        return show(
          L(
            "시험 알림 수신 확인 · 재생 중 16:30과 19:30에 예보를 보내요.",
            "Test received. Replay alerts at 16:30 and 19:30.",
          ),
        );
      if (status === "failed") break;
      await wait(500);
    }
    throw new Error();
  } catch {
    show(
      L(
        "푸시 수신을 확인하지 못했어요. 화면에서 예보를 확인하세요.",
        "Push unconfirmed. See the forecast on screen.",
      ),
    );
  } finally {
    pending = false;
  }
}

export const safe = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const translated = (v, L) =>
  safe(
    L(
      { 한산한: "한산", 바쁜: "활발", 분주한: "분주" }[v] || v,
      {
        여유: "Quiet",
        보통: "Normal",
        "약간 붐빔": "Busy",
        붐빔: "Crowded",
        한산한: "Quiet",
        바쁜: "Busy",
        분주한: "Very busy",
        좋음: "Good",
        나쁨: "Poor",
        "매우 나쁨": "Very poor",
        익선동: "Ikseon-dong",
        성수카페거리: "Seongsu Cafe Street",
        "광화문·덕수궁": "Gwanghwamun & Deoksugung",
        "종로·청계 관광특구": "Jongno & Cheonggye",
        한식: "Korean",
        "제과/커피/패스트푸드": "Bakeries & cafés",
        "일식/중식/양식": "International",
        기타요식: "Other dining",
        카페: "Cafés",
      }[v] || v,
    ),
  );
const range = (r, L) =>
  r.low.toLocaleString("en-US") +
  "~" +
  r.high.toLocaleString("en-US") +
  L("명", " people");
export function citySummary(r, L, compact = false) {
  if (!r?.observed)
    return L("이 지역의 관측 자료가 없어요.", "Local observations unavailable");
  const when = safe(r.observed.slice(5, 16).replace("T", " "));
  const stamp = (r.status === "current" ? "" : L("저장본 ", "Saved ")) + when;
  const top = r.food?.[0];
  const lines = [
    translated(r.place, L) + " · " + translated(r.level, L) + " · " + stamp,
    range(r, L) +
      (r.forecast_22
        ? L(" · 22시 예상 ", " · 22:00 forecast ") + range(r.forecast_22, L)
        : ""),
    r.commercial_level
      ? L("신한카드 결제 ", "Shinhan ") +
        translated(r.commercial_level, L) +
        (top
          ? " · " +
            translated(top.name, L) +
            " " +
            (top.cnt == null
              ? translated(top.level, L)
              : top.cnt + L("건", " tx"))
          : "")
      : "",
    [
      r.temp != null ? safe(r.temp) + "°C" : "",
      r.events?.length
        ? L(
            "주변 행사 " + r.events.length + "건",
            r.events.length + " local events",
          )
        : "",
    ]
      .filter(Boolean)
      .join(" · "),
  ];
  if (compact) {
    const weather = r.temp != null ? " · " + safe(r.temp) + "°C" : "";
    const forecast = r.forecast_22
      ? "<br>" + L("22시 예상 ", "22:00 forecast ") + range(r.forecast_22, L)
      : "";
    return `<span>${lines[0]}<br>${range(r, L)}${weather}${forecast}</span>`;
  }
  return lines
    .filter(Boolean)
    .map((line) => "<p>" + line + "</p>")
    .join("");
}
export function cityRow(r, L, compact = false) {
  const name = translated(r.place, L);
  if (!r.observed)
    return (
      "<p>" +
      name +
      " · " +
      L("저장된 관측 없음", "No observation saved") +
      "</p>"
    );
  if (compact) return citySummary(r, L, true);
  const extra = [
    r.forecast_23 ? "23:00 " + range(r.forecast_23, L) : "",
    r.non_resident_rate != null
      ? L("비거주자 ", "Non-residents ") + safe(r.non_resident_rate) + "%"
      : "",
    r.payment_cnt != null
      ? L("신한카드 ", "Shinhan ") +
        safe(r.cmrcl_time?.slice(0, 16).replace("T", " ")) +
        " · " +
        r.payment_cnt +
        L("건", " transactions")
      : "",
    ...(r.food || []).map(
      (x) =>
        translated(x.name, L) +
        " · " +
        translated(x.level, L) +
        (x.cnt != null ? " " + x.cnt + L("건", " tx") : ""),
    ),
    L(safe(r.pcp_msg), ""),
    r.pm25_index ? "PM2.5 · " + translated(r.pm25_index, L) : "",
    ...(r.events || []).map(
      (e) =>
        (e.url
          ? `<a target="_blank" rel="noopener noreferrer" href="${safe(e.url)}">${safe(e.name)}</a>`
          : safe(e.name)) +
        "<br>" +
        safe(e.period) +
        " · " +
        safe(e.place),
    ),
  ];
  return (
    '<article class="conditions">' +
    citySummary(r, L) +
    extra
      .filter(Boolean)
      .map((v) => "<p>" + v + "</p>")
      .join("") +
    "</article>"
  );
}
export async function loadCity(L, refresh = false) {
  const slot = $("cityData");
  if (!slot) return;
  if (refresh)
    slot.textContent = L(
      "서울시 자료를 조회하고 있어요.",
      "Checking Seoul Open Data…",
    );
  try {
    const data = await json("/api/city?refresh=" + Number(refresh));
    slot.innerHTML = `<p>${L("서울시 장소별 관측입니다. 관측 후 15분이 지났거나 갱신에 실패하면 저장본으로 표시합니다.", "Place counts are separate from the replay. Observations over 15 minutes old are marked as saved.")}</p>
      ${data.configured ? "" : `<p>${L("광화문·덕수궁은 서울시 공개 샘플입니다. 종로·성수의 관측값과 구분해 보세요.", "The public Gwanghwamun sample is separate from the two pilot areas.")}</p>`}
      ${data.places.map((r) => cityRow(r, L)).join("")}
      ${data.places.some((r) => r.failed || r.status === "unavailable") ? `<p>${L("새 자료를 받지 못했어요. 기록 재생은 계속할 수 있어요.", "Update failed. The replay remains available.")}</p>` : ""}`;
  } catch {
    if (refresh) return loadCity(L, false);
    slot.textContent = L("자료 연결을 확인하세요.", "Data unavailable.");
  }
}
export async function lan(L, action) {
  const target = $("lanStatus");

  try {
    const data = await json(
      "/api/lan" + (action ? "/" + action : ""),
      action ? {} : null,
    );
    if (data.public) {
      if (target)
        target.textContent = L("QR 체크인 사용 가능", "QR check-in ready");
      if ($("lanToggle")) $("lanToggle").remove();
      document.querySelector("[data-do=push]")?.closest(".actions")?.remove();
      if ($("pushStatus"))
        $("pushStatus").textContent = L(
          "화면에서 예보를 알려요.",
          "In-app alerts are on.",
        );
      return data;
    }
    if (target)
      target.textContent = data.enabled
        ? L(
            "휴대폰 QR 켜짐 · " + Math.ceil(data.seconds / 60) + "분 후 종료",
            "Check-in enabled · " + Math.ceil(data.seconds / 60) + " min left",
          )
        : L("웹에서만 인증할 수 있어요.", "Laptop check-in only.");
    if ($("lanToggle")) {
      $("lanToggle").dataset.do = data.enabled ? "lanStop" : "lanStart";
      $("lanToggle").textContent = data.enabled
        ? L("휴대폰 QR 끄기", "Stop")
        : L("휴대폰 QR 켜기", "Enable phone QR");
    }
    return data.enabled && data;
  } catch {
    if (target)
      target.textContent = L(
        "Wi-Fi 연결을 확인하거나 노트북에서 인증하세요.",
        "Check Wi-Fi or use the laptop.",
      );
    return false;
  }
}
