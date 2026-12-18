"""상권 유동인구의 성별·연령 구성이 업종 고객층과 맞을수록 밤(21~24시) 결제가 더 많은지 (2025년 1~4분기, 상권분석서비스).

맞춤도(fit) = Σ_g (상권 t의 유동인구 중 집단 g 비중) × p_ug,  p_ug = 서울 전체 업종 u 결제 중 g 비중 ÷ 서울 전체 유동인구 중 g 비중.
연령(10·20·30·40·50·60+)과 성별은 따로 계산하고, 둘을 곱한 값(독립 가정)도 본다. 서울 평균 구성이면 1.
'맞는 유동인구' = 밤 유동인구 × 맞춤도.

검사 1: 상권·분기 고정효과 패널에서 log(밤 결제) ~ log(밤 유동인구) [+ log(맞춤도)], 상권 군집 표준오차.
검사 2: 2025년 평균 단면에서 log(점포당 밤 결제) ~ log(밤 유동인구) + log(점포 수) + 상권 구분 [+ log(맞춤도)], HC1 표준오차.
         업종과 상관없는 '전 업종 맞춤도'를 함께 넣어, 업종 고유 맞춤도가 '젊은 상권은 밤 결제가 많다' 이상을 설명하는지 본다.
검사 3: 상권의 실제 업종 고객층(결제 비중)이 그 상권 유동인구 구성을 따라가는지 (단면, 20대·여성 비중).

실행: cd analysis && .venv/bin/python fit_check.py
"""
import numpy as np, pandas as pd

TRADES = {
    "한식음식점": "한식", "중식음식점": "중식", "일식음식점": "일식", "양식음식점": "양식",
    "분식전문점": "분식", "치킨전문점": "치킨", "패스트푸드점": "패스트푸드",
    "호프-간이주점": "호프·주점", "커피-음료": "커피·음료", "제과점": "빵·디저트",
    "일반의류": "옷가게", "화장품": "화장품", "신발": "신발", "가방": "가방", "문구": "문구·소품", "서적": "책방",
    "노래방": "노래방", "PC방": "PC방", "당구장": "당구장", "골프연습장": "골프연습장",
}  # baseline_by_trade.py의 TRADES와 같은 목록
FOCUS = ["한식음식점", "호프-간이주점", "커피-음료", "일반의류", "화장품", "노래방"]
AGES = ["10", "20", "30", "40", "50", "60_이상"]
SEXES = ["남성", "여성"]
NIGHT = "시간대_건수~24_매출_건수"
FN = "시간대_21_24_유동인구_수"

s = pd.read_csv("../data/raw/sales_trdar_2025.csv", encoding="cp949", dtype={"상권_코드": str, "기준_년분기_코드": str})
s = s[s["기준_년분기_코드"].str.startswith("2025") & s["서비스_업종_코드_명"].isin(TRADES)]
st = pd.read_csv("../data/raw/store_trdar_2025.csv", encoding="cp949", dtype={"trdar_cd": str, "stdr_yyqu_cd": str})
st = st.rename(columns={"stdr_yyqu_cd": "기준_년분기_코드", "trdar_cd": "상권_코드", "svc_induty_cd_nm": "서비스_업종_코드_명", "similr_induty_stor_co": "stores"})
st = st[st["기준_년분기_코드"].str.startswith("2025")][["기준_년분기_코드", "상권_코드", "서비스_업종_코드_명", "stores"]]
f = pd.read_csv("../data/raw/foot_trdar.csv", encoding="cp949", dtype={"상권_코드": str, "기준_년분기_코드": str})
f = f[f["기준_년분기_코드"].str.startswith("2025")].copy()

age_f = [f"연령대_{a}_유동인구_수" for a in AGES]
sex_f = [f"{x}_유동인구_수" for x in SEXES]
age_s = [f"연령대_{a}_매출_건수" for a in AGES]
sex_s = [f"{x}_매출_건수" for x in SEXES]

# 상권의 유동인구 구성 비중 (하루 전체 기준, 시간대와 교차되지 않음)
for cols in (age_f, sex_f):
    f[[c + "_r" for c in cols]] = f[cols].div(f[cols].sum(axis=1), axis=0)
seoul_age = f[age_f].sum() / f[age_f].sum().sum()
seoul_sex = f[sex_f].sum() / f[sex_f].sum().sum()

# 업종 고객층: 서울 전체 2025년 결제 건수 중 집단 비중 (하루 전체)
tot = s.groupby("서비스_업종_코드_명")[age_s + sex_s].sum()
cust_age = tot[age_s].div(tot[age_s].sum(axis=1), axis=0)
cust_sex = tot[sex_s].div(tot[sex_s].sum(axis=1), axis=0)
all_age = tot[age_s].sum() / tot[age_s].sum().sum()
all_sex = tot[sex_s].sum() / tot[sex_s].sum().sum()


def fit_index(prop_age, prop_sex):
    """상권·분기별 연령 맞춤도, 성별 맞춤도, 곱"""
    fa = sum(f[age_f[i] + "_r"] * prop_age[i] for i in range(len(AGES)))
    fs = sum(f[sex_f[i] + "_r"] * prop_sex[i] for i in range(len(SEXES)))
    return fa, fs, fa * fs


g_all = fit_index(all_age.values / seoul_age.values, all_sex.values / seoul_sex.values)


def within(df, cols, unit="상권_코드", time="기준_년분기_코드", iters=50):
    """상권·분기 양방향 고정효과를 번갈아 빼서 제거 (불균형 패널용)"""
    x = df[cols].astype(float).copy()
    for _ in range(iters):
        x = x - x.groupby(df[unit]).transform("mean")
        x = x - x.groupby(df[time]).transform("mean")
    return x


def ols(y, X, cluster=None):
    X = np.column_stack(X) if isinstance(X, list) else X
    XtX_inv = np.linalg.pinv(X.T @ X)
    b = XtX_inv @ X.T @ y
    e = y - X @ b
    n, k = X.shape
    if cluster is None:  # HC1
        meat = (X * e[:, None] ** 2).T @ X
        V = XtX_inv @ meat @ XtX_inv * n / (n - k)
    else:
        codes, idx = np.unique(cluster, return_inverse=True)
        G = len(codes)
        sc = np.zeros((G, k))
        np.add.at(sc, idx, X * e[:, None])
        V = XtX_inv @ (sc.T @ sc) @ XtX_inv * G / (G - 1) * (n - 1) / (n - k)
    r2 = 1 - (e ** 2).sum() / ((y - y.mean()) ** 2).sum()
    return b, np.sqrt(np.diag(V)), r2


panel_rows, cross_rows, follow_rows = [], [], []
for u, name in TRADES.items():
    pa = cust_age.loc[u].values / seoul_age.values
    ps = cust_sex.loc[u].values / seoul_sex.values
    fa, fs, fb = fit_index(pa, ps)
    d = f[["기준_년분기_코드", "상권_코드", "상권_구분_코드_명", FN] + [c + "_r" for c in age_f + sex_f]].copy()
    d["fit_age"], d["fit_sex"], d["fit"] = fa.values, fs.values, fb.values
    d["fit_all"] = g_all[2].values
    x = s[s["서비스_업종_코드_명"] == u][["기준_년분기_코드", "상권_코드", NIGHT, "여성_매출_건수", "남성_매출_건수"] + age_s]
    x = x.merge(d, on=["기준_년분기_코드", "상권_코드"]).merge(
        st[st["서비스_업종_코드_명"] == u][["기준_년분기_코드", "상권_코드", "stores"]], on=["기준_년분기_코드", "상권_코드"], how="left")
    x = x[(x[NIGHT] > 0) & (x[FN] > 0)].copy()
    x["lp"], x["lf"] = np.log(x[NIGHT]), np.log(x[FN])
    for c in ["fit", "fit_age", "fit_sex", "fit_all"]:
        x["l" + c] = np.log(x[c])

    # 검사 1: 상권·분기 고정효과 (4분기 모두 있는 상권만이 아니라 2분기 이상 있는 상권)
    p = x[x.groupby("상권_코드")["상권_코드"].transform("size") >= 2].copy()
    w = within(p, ["lp", "lf", "lfit", "lfit_age", "lfit_sex"])
    cl = p["상권_코드"].values
    b0, se0, r0 = ols(w.lp.values, [w.lf.values], cl)
    bm, sem, rm = ols(w.lp.values, [(w.lf + w.lfit).values], cl)  # 맞는 유동인구 하나로
    b2, se2, r2 = ols(w.lp.values, [w.lf.values, w.lfit.values], cl)
    sd_fit_within = w.lfit.std()
    sd_fit_between = p.groupby("상권_코드")["lfit"].mean().std()
    panel_rows.append(dict(업종=name, N상권=p["상권_코드"].nunique(), 관측=len(p),
                           탄력성_유동=b0[0], se_유동=se0[0], R2_유동=r0,
                           탄력성_맞는유동=bm[0], se_맞는유동=sem[0], R2_맞는유동=rm,
                           함께_유동=b2[0], 함께_맞춤도=b2[1], se_맞춤도=se2[1], R2_함께=r2,
                           맞춤도_분기변동sd=sd_fit_within, 맞춤도_상권간sd=sd_fit_between))

    # 검사 2: 2025년 평균 단면, 점포 5곳 이상
    c = x.groupby("상권_코드").agg(pay=(NIGHT, "mean"), foot=(FN, "mean"), stores=("stores", "mean"),
                                  fit=("fit", "mean"), fit_age=("fit_age", "mean"), fit_sex=("fit_sex", "mean"),
                                  fit_all=("fit_all", "mean"), kind=("상권_구분_코드_명", "first"),
                                  pay20=("연령대_20_매출_건수", "sum"), payf=("여성_매출_건수", "sum"), paym=("남성_매출_건수", "sum"),
                                  payage=(age_s[0], "sum"), **{f"pa{i}": (age_s[i], "sum") for i in range(1, 6)},
                                  f20=("연령대_20_유동인구_수_r", "mean"), ff=("여성_유동인구_수_r", "mean"))
    c = c[c.stores >= 5].copy()
    y = np.log(c.pay / c.stores).values
    kinds = pd.get_dummies(c.kind, drop_first=True).astype(float).values
    base = [np.ones(len(c)), np.log(c.foot).values, np.log(c.stores).values] + list(kinds.T)
    _, _, rb = ols(y, base)
    bf, sef, rf = ols(y, base + [np.log(c.fit).values])
    ba, sea, ra = ols(y, base + [np.log(c.fit_age).values, np.log(c.fit_sex).values])
    bg, seg, rg = ols(y, base + [np.log(c.fit).values, np.log(c.fit_all).values])
    # 견고성: 20대 유동인구 비중을 통제, 골목상권만
    _, _, rb2 = ols(y, base + [c.f20.values])
    bq, seq, rq = ols(y, base + [c.f20.values, np.log(c.fit).values])
    g = (c.kind == "골목상권").values
    bk, sek, _ = ols(y[g], [np.ones(g.sum()), np.log(c.foot).values[g], np.log(c.stores).values[g], np.log(c.fit).values[g]])
    cross_rows.append(dict(통제20대_맞춤도=bq[-1], se_통제20대=seq[-1], R2증가_통제20대=rq - rb2, 골목_N=int(g.sum()), 골목_맞춤도=bk[-1], se_골목=sek[-1],
                           업종=name, N상권=len(c), R2_기본=rb, 유동계수=bf[1], 맞춤도계수=bf[-1], se=sef[-1], R2_맞춤도=rf,
                           연령계수=ba[-2], se_연령=sea[-2], 성별계수=ba[-1], se_성별=sea[-1], R2_연령성별=ra,
                           고유맞춤도=bg[-2], se_고유=seg[-2], 전업종맞춤도=bg[-1], se_전업종=seg[-1], R2_둘다=rg,
                           맞춤도_p10=np.percentile(c.fit, 10), 맞춤도_p90=np.percentile(c.fit, 90)))

    # 검사 3: 상권 업종 고객층이 유동인구 구성을 따라가는가 (결제 건수 100건 이상 상권)
    allage = c[["payage"] + [f"pa{i}" for i in range(1, 6)]].sum(axis=1)
    k = c[allage >= 100]
    b20, se20, _ = ols((k.pay20 / allage[k.index]).values, [np.ones(len(k)), k.f20.values])
    kk = c[(c.payf + c.paym) >= 100]
    bfm, sefm, _ = ols((kk.payf / (kk.payf + kk.paym)).values, [np.ones(len(kk)), kk.ff.values])
    follow_rows.append(dict(업종=name, N=len(k), 기울기_20대=b20[1], se_20대=se20[1], 기울기_여성=bfm[1], se_여성=sefm[1]))

pd.set_option("display.width", 250, "display.max_columns", 40, "display.float_format", "{:.3f}".format)
P, C, F = pd.DataFrame(panel_rows), pd.DataFrame(cross_rows), pd.DataFrame(follow_rows)

print("\n== 업종 고객층 (서울 전체 2025년 결제 건수 비중, %) ==")
tab = pd.concat([cust_sex[["여성_매출_건수"]].rename(columns={"여성_매출_건수": "여성"}) * 100,
                 cust_age.rename(columns=dict(zip(age_s, ["10대", "20대", "30대", "40대", "50대", "60대+"]))) * 100], axis=1)
tab.index = [TRADES[i] for i in tab.index]
tab = tab.loc[[TRADES[u] for u in TRADES]]
tab.loc["(서울 상권 유동인구)"] = [seoul_sex.iloc[1] * 100] + list(seoul_age.values * 100)
print(tab.round(1).to_string())
print("\n== 성향 p_ug (결제 비중 ÷ 유동인구 비중) ==")
pr = pd.concat([cust_sex.div(seoul_sex.values, axis=1).rename(columns=dict(zip(sex_s, SEXES))),
                cust_age.div(seoul_age.values, axis=1).rename(columns=dict(zip(age_s, ["10대", "20대", "30대", "40대", "50대", "60대+"])))], axis=1)
pr.index = [TRADES[i] for i in pr.index]
print(pr.loc[[TRADES[u] for u in TRADES]].round(2).to_string())
print("\n== 검사 1: 상권·분기 고정효과 (상권 군집 표준오차) ==")
print(P.to_string(index=False))
print("\n== 검사 2: 2025년 평균 단면, log(점포당 밤 결제) ==")
print(C.drop(columns=[k for k in C.columns if "통제20대" in k or "골목" in k]).to_string(index=False))
print("\n== 검사 2 견고성: 20대 유동인구 비중 통제 / 골목상권만 ==")
print(C[["업종"] + [k for k in C.columns if "통제20대" in k or "골목" in k]].to_string(index=False))
print("\n== 검사 3: 상권 업종 결제 비중 ~ 상권 유동인구 비중 (기울기 1이면 그대로 따라감) ==")
print(F.to_string(index=False))
