"""비트코인 2배 하루 단타 · 일주일 페이퍼 트레이딩 (실제 돈 없음)
매일 09:00(KST) 일봉 마감 뒤 실행: 바이낸스 공개 시세를 받아, 2026-12-14 일봉부터의 가상 매매를
처음부터 다시 계산해 log.md를 새로 씁니다(저장해 둔 상태가 없어 언제 돌려도 같은 결과).
규칙은 2026-12-13에 백테스트로 정하고 고정했어요. 이후 바꾸지 않아요."""
import json, math, urllib.request, datetime as dt, os, sys
import numpy as np, pandas as pd
START=pd.Timestamp('2026-12-14'); END=pd.Timestamp('2026-12-20')   # 거래하는 일봉(UTC 날짜, KST 09:00~다음날 09:00)
STAKE=1_000_000; LEV=2; FEE=0.0006; FUND=0.0001                     # 매일 100만원, 2배, 테이커 0.05%+슬리피지 0.01%, 펀딩 8시간 0.01%
HERE=os.path.dirname(os.path.abspath(__file__))
def load():
    rows=[]; start=1502928000000
    while True:
        u=f"https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000&startTime={start}"
        d=json.load(urllib.request.urlopen(u,timeout=30))
        if not d: break
        rows+=d; start=d[-1][0]+86400000
        if len(d)<1000: break
    df=pd.DataFrame(rows,columns='t o h l c v ct qv n tb tq x'.split()).astype({'o':float,'h':float,'l':float,'c':float,'v':float,'tb':float,'ct':'int64'})
    df['date']=pd.to_datetime(df.t,unit='ms'); df=df.set_index('date')
    now=dt.datetime.now(dt.timezone.utc).timestamp()*1000
    return df[df.ct<now]                                              # 마감된 일봉만
def features(df):
    c=df.c; r=c.pct_change(); F=pd.DataFrame(index=df.index)
    F['r1']=r; F['r3']=c.pct_change(3); F['r7']=c.pct_change(7); F['r20']=c.pct_change(20)
    for n in (20,50,200): F[f'ma{n}']=c/c.rolling(n).mean()-1
    d=c.diff(); up=d.clip(lower=0).rolling(14).mean(); dn=(-d.clip(upper=0)).rolling(14).mean(); F['rsi']=100-100/(1+up/dn)
    F['vr']=df.v/df.v.rolling(20).mean()-1; F['tbr']=df.tb/df.v-.5; F['rv']=r.rolling(20).std(); F['rng']=(df.h-df.l)/c
    return F,r
COLS=['r1','r3','r7','r20','ma20','ma50','ma200','rsi','vr','tbr','rv','rng']
def logit_fit(A,b,l2=50,it=300):
    w=np.zeros(A.shape[1])
    for _ in range(it):
        p=1/(1+np.exp(-(A@w))); g=A.T@(p-b)/len(b)+l2*w/len(b); H=(A.T*(p*(1-p)))@A/len(b)+np.eye(len(w))*l2/len(b); w-=np.linalg.solve(H,g)
    return w
def ai_prob(F,r,day):
    """day 일봉에 대한 상승 확률: 그 달 1일 이전 데이터로만 학습 (백테스트와 같은 방식)"""
    y=r.shift(-1); X=F[COLS]; cut=pd.Timestamp(day.year,day.month,1)
    tr=X.notna().all(axis=1)&y.notna()&(X.index<cut)
    A=X[tr]; mu,sd=A.mean(),A.std(); A=np.c_[np.ones(tr.sum()),((A-mu)/sd).clip(-5,5).values]
    w=logit_fit(A,(y[tr]>0).astype(float).values)
    prev=day-pd.Timedelta(days=1); b=np.r_[1,((X.loc[prev]-mu)/sd).clip(-5,5).values]
    return float(1/(1+np.exp(-b@w)))
def signals(F,r,day):
    prev=day-pd.Timedelta(days=1); p=ai_prob(F,r,day)
    return {'50일선 추세':int(np.sign(F.ma50[prev])),
            'AI 확신할 때만':1 if p>.55 else -1 if p<.45 else 0,
            '역추세(개발 구간 승률 55%)':int(-np.sign(F.r1[prev])),
            '항상 롱(비교용)':1},p
def pnl(pos,ret):
    if pos==0: return 0.0
    cost=2*FEE*LEV+(FUND*3*LEV if pos>0 else -FUND*3*LEV)
    return STAKE*(LEV*pos*ret-cost)
def won(x): return f"{x:+,.0f}원"
def arrow(p): return {1:'🟢 롱',-1:'🔴 숏',0:'⚪ 쉼'}[p]
def main():
    df=load(); F,r=features(df); last=df.index[-1]
    rows=[]; tot={}
    days=pd.date_range(START,min(END,last))
    for d in days:
        sig,p=signals(F,r,d); ret=df.c[d]/df.c[d-pd.Timedelta(days=1)]-1
        res={k:pnl(v,ret) for k,v in sig.items()}
        for k,v in res.items(): tot[k]=tot.get(k,0)+v
        rows.append((d,ret,sig,res,p))
    nxt=last+pd.Timedelta(days=1)
    L=['# 비트코인 2배 하루 단타 · 일주일 페이퍼 트레이딩','',
       f'- 기간: 2026-12-14 ~ 2026-12-20 일봉 (매일 09:00 KST 시가에 진입, 다음 날 09:00 종가에 청산 가정)',
       f'- 매일 전략마다 100만원, 2배 레버리지, 비용: 수수료+슬리피지 0.06%/회, 펀딩 0.01%/8시간 (실제 돈 없음)',
       f'- 마지막 업데이트: {dt.datetime.now(dt.timezone(dt.timedelta(hours=9))):%Y-%m-%d %H:%M} KST · 마감된 마지막 일봉 {last.date()} (종가 ${df.c[last]:,.0f})','']
    if rows:
        L+=['## 날짜별 결과','','| 일봉(UTC) | 비트코인 | '+' | '.join(rows[0][2].keys())+' |','|---|---|'+'---|'*len(rows[0][2])]
        for d,ret,sig,res,p in rows:
            L.append(f'| {d.date()} | {ret:+.2%} | '+' | '.join(f'{arrow(sig[k])} {won(res[k])}' for k in sig)+' |')
        L+=['','## 누적','','| 전략 | 누적 손익 | 맞힌 날 |','|---|---|---|']
        for k in rows[0][2]:
            t=[x for x in rows if x[2][k]!=0]; hit=sum(1 for x in t if np.sign(x[2][k])==np.sign(x[1]))
            L.append(f'| {k} | {won(tot[k])} | {hit}/{len(t)} |')
    if START<=nxt<=END:
        sig,p=signals(F,r,nxt)
        L+=['',f'## 다음 일봉 {nxt.date()} 포지션 (AI 상승 확률 {p:.0%})','']+[f'- {k}: {arrow(v)}' for k,v in sig.items()]
    open(os.path.join(HERE,'log.md'),'w').write('\n'.join(L)+'\n'); print('\n'.join(L))
if __name__=='__main__': main()
