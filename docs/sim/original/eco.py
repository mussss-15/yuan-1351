import random,statistics as st
# village/fort economy, 1 grain = 1 person-season
PR=[1.2,1.35,.8,1.0]
def run(seed,tax=.2,farm=.65,relief=True,fert=1.0,quota=.2,expand=True,crop="rice",sold=20,verbose=0,seasons=12,P=400,flex=True):
    R=random.Random(seed);gp=780.;gs=150.;ag=120.;mat=80.;sup=55.;log=[];cap=600;irr=0;gran=0;S=sold;dead=0;care=1;A=0
    land=260;queue=[]
    for t in range(seasons):
        s=t%4;W=.55*(P+S)-S
        f=farm if s in(0,2) else (farm*.5 if s==1 else 0)
        for q in queue[:]:
            q[1]-=1
            if q[1]==0:
                if q[0]=="gran":gran+=1;cap+=900
                if q[0]=="irr":irr+=1
                queue.remove(q)
        if s==0:A=min(W*f,land)
        if s==1:care=min(1,W*f/(.5*A)) 
        rest=1-f
        log_=rest*.35*W;trade=rest*.35*W;build=rest*.15*W;craft=rest*.15*W
        mat+=log_*.8
        ag+=trade*4*.10+craft*.5
        H=0
        if s==2:
            w=R.choices([1.15,1.0,.8,.55],[.2,.5,.2,.1])[0]
            if crop=="hardy":w=1-(1-w)*.5
            if w<1:w=1-(1-w)*(1-.3*irr)
            y=16 if crop=="rice" else 14
            H=A*y*fert*(1+.1*irr)*care*w*min(1,W*f/A)
            tx=H*tax;gp+=H-tx;qg=tx*quota;gs+=tx-qg
        need=P*(1.1 if s==3 else 1)
        eat=min(gp,need);gp-=eat;short=need-eat
        gs-=S*1.5
        if short>0 and relief and gs>0:
            r=min(gs,short);gs-=r;short-=r
        # buy grain
        if short>0 and ag>0:
            b=min(short,ag/(.5*PR[s]));ag-=b*.5*PR[s];short-=b
        ag-=S*.3
        if gs<0:
            S=int(S*.7);sup-=2;gs=0
        if gs>cap: gs-= (gs-cap)*.5
        gs*=.97
        fr=short/need
        d={0:4,.1:2,.2:0,.3:-3,.45:-8}[tax]
        sup+=d*.5+(2 if fr==0 else -25*fr)-(.05*(sup-50))
        sup=max(0,min(100,sup))
        die=P*fr*.35;flee=P*fr*.3+ (P*.04 if sup<25 else 0)
        P-=die+flee;dead+=die
        if fr==0:P+=P*.005+P*.10*max(0,(sup-40)/60)*1.0
        # raid autumn/winter/spring
        if R.random()<[.25,.2,.45,.3][s] and t>0:
            foe=R.randint(20,45)*(1+t*.06);us=(S+.10*P*.5)*1.3
            if us*R.uniform(.8,1.2)<foe: gs*=.75;ag*=.8;sup-=4;P-=5
            else: sup+=1;S=max(8,S-1)
        if s==0 and expand:
            pass
        if expand:
            if not any(q[0]=="gran" for q in queue) and gran<2 and ag>60 and mat>70: ag-=50;mat-=60;queue.append(["gran",2])
            elif not any(q[0]=="irr" for q in queue) and irr<2 and ag>70 and mat>80: ag-=60;mat-=70;queue.append(["irr",2])
            elif ag>60 and mat>50 and land<P*.5: ag-=30;mat-=40;land+=80
        if verbose:print(t,round(P),"gp",round(gp),"gs",round(gs),"ag",round(ag),"mat",round(mat),"sup",round(sup),"short%",round(fr*100),"H",round(H),"land",land)
        if P<100 or sup<=0:return dict(P=P,alive=0,dead=dead,ag=ag,sup=sup,t=t,gs=gs)
    return dict(P=P,alive=1,dead=dead,ag=ag,sup=sup,t=t,gs=gs)
if __name__=="__main__":
    run(1,verbose=1)
    def rep(n,**k):
        r=[run(i,**k) for i in range(500)]
        print(n,"alive",st.mean(x["alive"] for x in r),"P",round(st.median(x["P"] for x in r)),"dead",round(st.mean(x["dead"] for x in r)),"ag",round(st.median(x["ag"] for x in r)),"sup",round(st.median(x["sup"] for x in r)))
    for t in(0,.1,.2,.3,.45):rep(f"tax{t}",tax=t)
    for f in(.3,.45,.55,.65,.75,.85):rep(f"farm{f}",farm=f)
    for f in(.8,1.0,1.2):rep(f"fert{f}",fert=f);
    rep("hardy",crop="hardy");rep("fert.8 hardy .75",crop="hardy",fert=.8,farm=.75);rep("fert.8 .75",fert=.8,farm=.75)
    for s in(0,20,40,80):rep(f"sold{s}",sold=s)
    print("FINAL preset .70")
    for t in(0,.1,.2,.3,.45):rep(f"tax{t}",tax=t,farm=.70)
    for f in(.8,.9,1.0,1.1,1.25):rep(f"fert{f}",fert=f,farm=.70)
    rep("fert.8 hardy .8",crop="hardy",fert=.8,farm=.8)
    run(3,verbose=1,farm=.7)
