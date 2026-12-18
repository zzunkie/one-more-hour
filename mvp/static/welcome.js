import { wordmark, icon } from "./brand.js?v=a1";
// 처음 연 사장님에게 보여 주는 첫 화면
export function welcome(host, onclick) {
  host.innerHTML = `<main class="arrival">
  <div class="pic"><img src="/static/art/afterhours.webp" alt="" fetchpriority="high"></div>
  <div class="bar">${wordmark()}<a class="link" href="/map">손님이신가요?${icon("next", 16)}</a></div>
  <div class="body anim">
    <h1>오늘 밤,<br><em>한 시간 더</em> 열까요?</h1>
    <p class="lede">업종별 예상 손님과 본전을 보고 오늘 마감 시각을 정해요.</p>
    <div class="cta">
      <button class="btn btn-primary btn-block" id="enter-store">내 가게 등록하기${icon("next", 18)}</button>
      <a class="btn btn-secondary btn-block" href="/try" target="_top">예시 가게로 체험하기</a>
      <button type="button" class="link try-link" id="enter-city">동네 먼저 둘러보기${icon("next", 16)}</button>
    </div>
  </div>
 </main>`;
  for (const id of ["store", "city"]) document.getElementById("enter-" + id).onclick = () => onclick(id);
}
