"""동네 x 세부 업종: 토요일 21~24시, 평소 문을 연 가게 1곳의 시간당 결제(앱 guestRate와 같은 식).
값 = 그 요일 21~24시 결제 / (점포 수 x 21·22·23시 문 연 비율 합). 상점·문화·여가는 세부 업종 영업시간이 있을 때만."""
import json
import sys
from pathlib import Path

AREA = Path(sys.argv[1])
WD = 5
COLS = [("food", "한식음식점", "한식"), ("bar", "호프-간이주점", "호프·주점"), ("cafe", "커피-음료", "커피·음료"),
        ("shop", "일반의류", "옷가게"), ("shop", "화장품", "화장품"), ("shop", "서적", "책방"),
        ("culture", "노래방", "노래방"), ("culture", "PC방", "PC방"), ("culture", "당구장", "당구장")]
STRICT = {"shop", "culture"}
ORDER = ["POI116", "POI078", "POI006", "POI066", "POI067", "POI068", "POI073", "POI007", "POI003", "POI004", "POI014"]


def cell(d, kind, sub):
    k = d["kinds"].get(kind)
    if not k:
        return "자료 없음", None
    s = k["sub"].get(sub)
    if not s:
        return "점포 적음", None
    if kind in STRICT and "open" not in s:
        return "영업시간 적음", None
    op = (s.get("open") or k["open"])[WD]
    share = sum(op.get(str(h)) or 0 for h in (21, 22, 23))
    if share == 0:
        return "문 연 곳 없음", None
    if s["night"][WD] == 0:
        return "결제 없음", None
    v = s["night"][WD] / (s["stores"] * share)
    src = "합침" if "areas" in s.get("kakao", {}) else ""
    return f"{v:.1f}" + (f"({src})" if src else ""), v


print("| 동네 | " + " | ".join(c[2] for c in COLS) + " |")
print("|---|" + "---|" * len(COLS))
for code in ORDER:
    f = AREA / f"{code}.json"
    if not f.exists():
        continue
    d = json.loads(f.read_text())
    print(f"| {d['place']} | " + " | ".join(cell(d, k, s)[0] for k, s, _ in COLS) + " |")
