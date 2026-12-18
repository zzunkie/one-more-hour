const fmt = (n) => n.toLocaleString("ko-KR");
const score = (name, s) =>
  `<tr><th scope="row">${name}</th><td>${s.hits} / ${s.busy}</td><td>${s.hits} / ${s.alerts}</td><td>${s.alerts - s.hits}</td></tr>`;

export async function showValidation(modal) {
  const result = await fetch("/api/validation")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (!result)
    return modal(
      "예보 검증",
      "<p>검증 자료를 열 수 없습니다. 연결 상태를 확인해 주세요.</p>",
    );
  const { all, jongno, seongsu } = result;
  modal(
    "과거 자료로 계산한 저녁 예보 오차",
    `<div class="accuracy">
  <p>2025년 11월~2026년 10월 생활인구 자료에 같은 예보 방식을 적용해, ${result.districts}개 행정동의 예보 ${fmt(result.test_rows)}건을 사후 추정치와 비교했습니다.</p>
  <h3>밤 10시 방문 인구 예측 오차 중앙값</h3>
  ${[
    ["4주 같은 요일 평균의 오차", all.lag4],
    ["16:30 예보", all.p1630],
    ["19:30 예보", all.p1930],
  ]
    .map(
      ([label, v]) =>
        `<div class="metric"><div class="line"><span>${label}</span><b>${v.median_pct.toFixed(2)}%</b></div><i style="width:${(100 * v.median_pct) / all.lag4.median_pct}%"></i></div>`,
    )
    .join("")}
  <h3>2025년 11월~2026년 10월 자료 · 19시 30분 알림 기준</h3>
  <table><thead><tr><th>지역</th><th>붐빈 밤 중<br>포착</th><th>알림 대상 중<br>붐빈 밤</th><th>오경보</th></tr></thead><tbody>${score("종로", jongno.p1930)}${score("성수", seongsu.p1930)}</tbody></table>
  <p>지난 4주 같은 요일 평균보다 예보가 15% 이상 높았던 날을 알림 대상으로, 사후 추정치가 20% 이상 높았던 날을 붐빈 밤으로 셌습니다.</p>
  <p>종로1·2·3·4가동과 성수2가3동의 22시 내국인 생활인구에서 같은 날 새벽 4시 인구를 뺀 값을 동네 붐빔 지표로 썼습니다.</p>
  <details><summary>자료 출처와 검증 방법</summary>
  <p>2024년 11월~2025년 10월 생활인구 자료로 대상 동과 새벽 인구 기준을 정하고 모형을 학습했습니다. 2025년 11월~2026년 10월 자료로 예보 오차를 계산했습니다. 오차율은 예측과 사후 추정의 차이를 절댓값으로 계산하고, 분모는 최소 500명으로 잡았습니다.</p>
  <p>과거 예보는 서울 열린데이터광장 자료로 계산했습니다. 12월 16일에 다시 학습한 모형으로 과거 자료의 예보 오차를 계산했습니다. 서울시의 실시간 장소별 전망은 이 검증에 포함되지 않습니다.</p></details></div>`,
  );
}
