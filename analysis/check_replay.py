"""예선 저장값의 일관성과 두 시각 예보 차이를 확인한다. 원본 다운로드나 재학습은 하지 않는다."""
import csv
import json
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent


def load(name):
    with (HERE / name).open(encoding="utf-8-sig", newline="") as file:
        yield from csv.DictReader(file)


def indexed(name):
    result = {}
    for row in load(name):
        key = row["dong"], row["date"]
        if key in result:
            raise ValueError(f"{name} 중복 {key}")
        result[key] = row
    return result


def main():
    full = indexed("forecast_test_now.csv")
    pilots = indexed("two_stage_pilots.csv")
    print(f"검증 {len(full):,}건, 시범지 {len(pilots):,}건")
    for label, col in [("4주 평균", "lag4"), ("19:30", "pred")]:
        errors = [abs(float(r[col]) - float(r["y"])) / max(abs(float(r["y"])), 500)
                  for r in full.values()]
        print(f"{label} 오차 중앙값 {median(errors):.1%}")

    data = json.loads((HERE.parent / "prototype/data.json").read_text(encoding="utf-8"))
    dongs = {a["dong"] for a in data["areas"]}
    if pilots.keys() != {k for k in full if k[0] in dongs}:
        raise ValueError("시범지 검증 날짜 불일치")
    for key, row in pilots.items():
        for src, dest in [("p1930", "pred"), ("lag4", "lag4"), ("y", "y")]:
            if float(row[src]) != float(full[key][dest]):
                raise ValueError(f"전체 검증표와 불일치 {key} {src}")

    districts = {r["TRDAR_CD"]: r for r in load("trdar_area.csv")}
    for area in data["areas"]:
        dong = area["dong"]
        nights = [r for (d, _), r in pilots.items() if d == dong]
        added = [r for r in nights if float(r["p1630"]) < 1.15 * float(r["lag4"]) <= float(r["p1930"])]
        reached = sum(float(r["y"]) >= 1.15 * float(r["lag4"]) for r in added)
        busy = sum(float(r["y"]) >= 1.2 * float(r["lag4"]) for r in added)
        print(f"{area['dongName']} {len(nights)}일 중 저녁에 새로 알림 {len(added)}일, 실제 +15% 이상 {reached}일, +20% 이상 {busy}일")
        for code in area["trdar"]:
            district = districts[code]
            if district["ADSTRD_CD"] != dong:
                print(f"  예보 동과 상권 동이 다름: {district['TRDAR_CD_N']} ({district['ADSTRD_CD_']})")
        for night in area["nights"]:
            row = pilots[dong, night["date"]]
            for field, col in [("base", "lag4"), ("pre1630", "p1630"), ("pred", "p1930"), ("actual", "y")]:
                if night[field] != round(float(row[col])):
                    raise ValueError(f"시제품과 불일치 {dong} {night['date']} {field}")
        print(f"  시제품 {len(area['nights'])}일의 기준·오후·저녁·결과 일치")


if __name__ == "__main__":
    main()
