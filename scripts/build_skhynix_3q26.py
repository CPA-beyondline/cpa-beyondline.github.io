"""Build data/skhynix-3q26.json from OpenDART downloads (consolidated, KRW trillion).

Usage: python3 scripts/build_skhynix_3q26.py <dir with fs_*.json>
The fs_*.json files are fnlttSinglAcntAll.json responses (fs_div=CFS) saved as
fs_<year>_<reprt_code>.json. Note-level figures (product revenue, finance P&L,
expenses by nature, shareholders) were read from the 3Q26 quarterly report
(rcept_no 20261116001715) and are entered below with their note numbers.
"""
import json, sys, os

src = sys.argv[1]
T = 1e12

def rows(name):
    return json.load(open(os.path.join(src, name)))["list"]

def get(name, acct, sj=None, col="thstrm_amount"):
    for r in rows(name):
        if r["account_nm"] == acct and (sj is None or r["sj_div"] == sj):
            v = (r.get(col) or "").replace(",", "")
            if v not in ("", "-"):
                return int(v) / T
    return None

Q3, H1, Q1, Q3_25, FY25 = "fs_2026_11014.json", "fs_2026_11012.json", "fs_2026_11013.json", "fs_2025_11014.json", "fs_2025_11011.json"
r = lambda x: round(x, 2)

# Quarterly P&L (3-month figures)
rev = {"3Q25": get(Q3_25, "매출액"), "1Q26": get(Q1, "매출액"), "2Q26": get(H1, "매출액"), "3Q26": get(Q3, "매출액")}
op = {"3Q25": get(Q3_25, "영업이익"), "1Q26": get(Q1, "영업이익"), "2Q26": get(H1, "영업이익"), "3Q26": get(Q3, "영업이익")}
rev["4Q25"] = get(FY25, "매출액") - get(Q3_25, "매출액", col="thstrm_add_amount")
op["4Q25"] = get(FY25, "영업이익(손실)") - get(Q3_25, "영업이익", col="thstrm_add_amount")
order = ["3Q25", "4Q25", "1Q26", "2Q26", "3Q26"]
quarters = [{"q": q, "rev": r(rev[q]), "op": r(op[q]), "opm": r(op[q] / rev[q] * 100)} for q in order]

ni_fy25 = get(FY25, "당기순이익(손실)")
ni_9m25 = get(Q3_25, "분기순이익", col="thstrm_add_amount")
ni_9m26 = get(Q3, "분기순이익", col="thstrm_add_amount")
ttm = {
    "rev": r(get(FY25, "매출액") - get(Q3_25, "매출액", col="thstrm_add_amount") + get(Q3, "매출액", col="thstrm_add_amount")),
    "op": r(op["4Q25"] + get(Q3, "영업이익", col="thstrm_add_amount")),
    "ni": r(ni_fy25 - ni_9m25 + ni_9m26),
}

is3q = {k: r(get(Q3, k)) for k in ["매출액", "매출원가", "매출총이익", "판매비와관리비", "영업이익", "금융수익", "금융비용",
                                    "지분법투자 관련 손익", "기타영업외수익", "기타영업외비용", "법인세비용차감전순이익", "법인세비용", "분기순이익"]}

# Balance sheet 2026-09-30 vs 2025-12-31
def bs(acct, col="thstrm_amount"):
    return get(Q3, acct, "BS", col)
cash_like = ["현금및현금성자산", "단기금융상품", "단기투자자산"]
bsd = {}
for col, key in [("thstrm_amount", "now"), ("frmtrm_amount", "prev")]:
    cash = sum(bs(a, col) for a in cash_like)
    assets = bs("자산총계", col)
    items = {"현금성 자산": cash, "매출채권": bs("매출채권", col), "재고자산": bs("재고자산", col),
             "유형자산": bs("유형자산", col), "장기투자자산": bs("장기투자자산", col)}
    items["기타 자산"] = assets - sum(items.values())
    debt = bs("차입금", col) + get(Q3, "차입금", "BS", col) if False else None
    liab = bs("부채총계", col)
    borrow = 0
    for rr in rows(Q3):
        if rr["sj_div"] == "BS" and rr["account_nm"] == "차입금":
            borrow += int(rr[col].replace(",", "")) / T
    tax = bs("당기 법인세부채", col)
    pay = sum(bs(a, col) for a in ["기타지급채무", "미지급금", "매입채무"])
    li = {"차입금": borrow, "법인세 부채": tax, "매입·미지급 채무": pay}
    li["기타 부채"] = liab - sum(li.values())
    li["자본"] = bs("자본총계", col)
    bsd[key] = {"assets": {k: r(v) for k, v in items.items()}, "le": {k: r(v) for k, v in li.items()},
                "total": r(assets), "cash": r(cash), "borrow": r(borrow), "equity": r(bs("자본총계", col)),
                "liab": r(liab), "equity_parent": r(bs("지배기업의 소유지분", col))}

# Cash flow: 3Q standalone = 9M - 6M (missing 6M item = 0)
def cf3(acct):
    a = get(Q3, acct, "CF") or 0
    b = get(H1, acct, "CF") or 0
    return a - b
ocf = cf3("영업활동 현금흐름"); icf = cf3("투자활동 현금흐름"); fcf_fin = cf3("재무활동 현금흐름")
capex = cf3("유형자산의 취득") + cf3("무형자산의 취득")
lti = cf3("장기투자자산의 취득") - cf3("장기투자자산의 처분")
adr = cf3("유상증자"); buyback = cf3("자기주식의 취득"); div = cf3("배당금의 지급")
end = get(Q3, "분기말 현금및현금성자산", "CF")
fx = cf3("현금및현금성자산의 환율변동효과")
begin = end - ocf - icf - fcf_fin - fx
cf = {"begin": r(begin), "ocf": r(ocf), "capex": r(-capex), "lti": r(-lti), "other_inv": r(icf + capex + lti),
      "adr": r(adr), "buyback": r(-buyback), "div": r(-div), "other_fin": r(fcf_fin - adr + buyback + div),
      "fx": r(fx), "end": r(end), "fcf": r(ocf - capex)}
cf9m = {"ocf": r(get(Q3, "영업활동 현금흐름", "CF")),
        "capex": r(get(Q3, "유형자산의 취득", "CF") + get(Q3, "무형자산의 취득", "CF"))}
cf9m["fcf"] = r(cf9m["ocf"] - cf9m["capex"])

# Notes (3Q26 quarterly report, consolidated notes; KRW trillion)
notes = {
    "product_3q": {"DRAM": 78.23, "NAND": 26.00, "기타": 0.39},        # note 21
    "product_3q25": {"DRAM": 19.08, "NAND": 4.99},                     # note 21, prior-year quarter
    "customers_9m": {"A": 14.79, "B": 10.08},                          # note 4, % of 9M revenue
    "fin_3q": {"금융상품평가손익": -22.92, "외환차이(순)": -11.63, "파생상품(순)": 1.22, "이자(순)": 0.43, "기타": 0.29},  # note 24
    "da_3q": 4.33, "employee_3q": 10.56, "employee_3q25": 2.96,       # note 23
}
opi = is3q["영업이익"]; pbt = is3q["법인세비용차감전순이익"]
nonop = r(pbt - opi)

# Market data (Hankyung Markets close 2026-12-04) and shares after the 2026-11-05 cancellation
price = 1253000
shares = 730492365 - 23693272   # issued shares after cancelling 23,693,272 treasury shares (note 32)
mcap = price * shares / T
net_cash = bsd["now"]["cash"] - bsd["now"]["borrow"]
ev = mcap - net_cash + (bs("자본총계") - bs("지배기업의 소유지분"))
eq_avg = (get(Q3_25, "자본총계", "BS") + bsd["now"]["equity"]) / 2
val = {"price": price, "shares": shares, "mcap": r(mcap), "net_cash": r(net_cash), "ev": r(ev),
       "per_ttm": r(mcap / ttm["ni"]), "pbr": r(mcap / bsd["now"]["equity_parent"]),
       "roe_ttm": r(ttm["ni"] / eq_avg * 100),
       "ebitda_3q_ann": r((opi + notes["da_3q"]) * 4), "ev_ebitda": r(ev / ((opi + notes["da_3q"]) * 4)),
       "ev_op_ttm": r(ev / ttm["op"]),
       "debt_ratio": r(bsd["now"]["liab"] / bsd["now"]["equity"] * 100),
       "gpm": r(is3q["매출총이익"] / is3q["매출액"] * 100), "opm": r(opi / is3q["매출액"] * 100)}

out = {"quarters": quarters, "ttm": ttm, "is3q": is3q, "nonop": nonop, "bs": bsd, "cf3q": cf, "cf9m": cf9m,
       "notes": notes, "valuation": val}
json.dump(out, open(os.path.join(os.path.dirname(__file__), "..", "data", "skhynix-3q26.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False, indent=1))
