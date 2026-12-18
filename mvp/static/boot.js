const url = new URL(location.href);
const params = url.searchParams;
const path = url.pathname;
// 시연·리허설 화면은 실사용 앱과 분리된 별도 주소에서만 연다.
const rehearsal =
  params.get("replay") === "1" ||
  params.has("embed") ||
  params.has("visit") ||
  path === "/control" ||
  params.has("page") ||
  (params.has("seoul") && params.get("seoul") === "0");
const $ = (id) => document.getElementById(id);

if (rehearsal) {
  $("app-css")?.remove();
  for (const href of ["style.css?layout=roles-2", "weekly.css?layout=roles-2", "shop.css", "visitor.css", "district.css", "studio.css", "rehearsal-a.css?v=a1"]) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/static/" + href;
    document.head.append(css);
  }
  await import("./main.js?layout=night-4");
} else {
  // 체험 모드는 이 탭의 체험 무대(/try)와 그 안의 화면에서만 켜진다. 맨 위 창에서는 /try나 ?try=1로 연 화면만 체험판이고,
  // 같은 탭에서 다른 주소(/, /merchant, /map)를 열면 실제 서비스로 돌아온다. 무대 안 화면(iframe)은 무대가 켠 값을 따른다.
  let trying = false;
  try {
    const want = path === "/try" || params.get("try") === "1";
    if (params.get("try") === "0" || (window === top && !want)) sessionStorage.removeItem("hour.try");
    else if (want) sessionStorage.setItem("hour.try", "1");
    trying = sessionStorage.getItem("hour.try") === "1";
  } catch {}
  // 무대(체험판, 넓은 화면의 실서비스) 안에 띄운 화면은 실제 휴대폰처럼 스크롤바를 그리지 않는다
  if (parent !== window) document.documentElement.classList.add("in-stage");
  // 앱은 휴대폰 크기로 만든 화면이다. 넓은 화면에서 실서비스를 열면 휴대폰 두 대로 띄운다(?desk=1이면 넓은 배치 그대로).
  const stage = !trying && window === top && innerWidth >= 1080 && ["/", "/merchant", "/map"].includes(path) && !params.has("checkin") && !params.has("board") && params.get("desk") !== "1";
  const route = stage
    ? "live-stage"
    : path === "/try"
      ? "try-stage"
      : path === "/district"
        ? "local-report"
        : path === "/map"
          ? (params.has("checkin") ? "gate" : params.has("board") ? "board" : "nearby")
          : "seoul";
  // 사장님 앱만 화면 테마(내 가게 > 화면 테마, light.css)를 따른다. 첫 화면을 그리기 전에 붙여 깜빡임을 막는다.
  try {
    if (route === "seoul" && JSON.parse(localStorage.getItem("seoul.v1.theme")) === "light") {
      document.documentElement.dataset.theme = "light";
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#FFFFFF");
    }
  } catch {}
  if (trying) await import("./try.js?v=a1");
  await import("./brand.js?v=a1");
  document.body.className = route;
  document.title = "한 시간 더";
  let first = true;
  try {
    first = !sessionStorage.getItem("hour.open");
    sessionStorage.setItem("hour.open", "1");
  } catch {}
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let splash = null;
  if (first && route !== "gate" && route !== "board" && window === top) {
    splash = document.createElement("div");
    splash.className = "opening";
    splash.setAttribute("aria-hidden", "true");
    splash.innerHTML = `<div class="stack"><img class="mk" src="/static/art/mark-288.webp" alt="" width="96" height="96"><div class="wm"><span>한 시간 <em>더</em></span></div></div>`;
    document.body.append(splash);
  }
  const hold = new Promise((r) => setTimeout(r, splash && !reduced ? 1100 : 0));
  const guard = setTimeout(() => splash?.classList.add("done"), 2600);
  try {
    await Promise.all([import("/static/" + route + ".js?v=a1"), hold]);
  } catch (e) {
    console.error(e);
    $("root").innerHTML = '<div class="boot-error"><b>화면을 열지 못했어요</b><p>잠시 뒤 다시 시도해 주세요.</p><a class="btn btn-secondary" href="">다시 시도</a></div>';
  } finally {
    clearTimeout(guard);
    if (splash) {
      splash.classList.add("done");
      setTimeout(() => splash.remove(), 420);
    }
  }
}
