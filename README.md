# 한 시간 더

2026 서울 야간경제 해커톤 본선 출품작입니다(팀 zzunkie). 사장님은 동네 밤 인구 예보와 연장 비용을 보고 오늘 마감 시각을 정하고, 연장한 가게는 손님 지도에 바로 올라갑니다.

## 시연 주소

- 체험판: https://one-more-hour.zzunkie-dev.workers.dev/try
  5월 연등회 밤 익선동의 예시 가게로 연장 결정, 손님 도착, 방문 인증, 다음 날 매출 기록, 구청 보고서까지 차례로 볼 수 있습니다. 가게, 시간대별 인구, 방문·매출 기록은 예시이고 행사·상권·영업시간 자료는 실제입니다.
- 실제 서비스: https://one-more-hour.zzunkie-dev.workers.dev
  서울시 실시간 도시데이터로 동작합니다. 로그인 없이 가게를 등록할 수 있습니다.

## 폴더

- `mvp/`: 서비스 코드
  - `static/`: 사장님 앱, 손님 지도, 체험판, 구청 보고서 화면과 동네별 가공 자료
  - `worker/`: 공개 주소에서 동작하는 Cloudflare Workers 서버
  - `app.py`: 같은 기능을 로컬에서 띄우는 FastAPI 서버
  - `build_*.py`, `collect_*.py`: 공공데이터와 영업시간 자료를 동네별 파일로 가공하는 스크립트
  - `DATA.md`: 파일별 출처, 수집 기간, 가공 방법
- `analysis/`: 인구 예측과 결제 추정의 검증 스크립트와 결과표
- `prototype/`: 예선 때 만든 재생 화면의 입력 자료

## 로컬 실행

```sh
cd mvp
uv venv && uv pip install -r requirements.txt
.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8765
```

서울시 실시간 자료를 받으려면 서울 열린데이터광장 인증키를 `mvp/.private/seoul_key`에 한 줄로 저장합니다. 그 밖의 설정과 시험 방법은 `mvp/README.md`에 있습니다.

Workers 서버는 `mvp/build_worker_bundle.py`로 화면과 자료를 묶은 뒤 `mvp/worker`에서 `npx wrangler dev`로 띄웁니다.
