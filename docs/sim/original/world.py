import random,statistics as st,sys,collections
# id:(name,region,pop k,wall lvl,terrain,adj)
C={1:("ไคเฟิง","A",450,3,"P",[2,3,6,8,33,4]),2:("ลั่วหยาง","A",300,3,"H",[1,18,32,33,34]),3:("กุยเต๋อ","A",150,2,"P",[1,4,5,8]),
4:("อิ่งโจว","A",250,2,"P",[1,3,5,18,17]),5:("หาวโจว","A",200,2,"P",[3,4,8,9,10,17]),6:("จี่หนาน","A",350,3,"P",[1,7,8,29,33]),7:("อี้ตู","A",300,2,"P",[6,8]),8:("สวีโจว","A",250,2,"P",[1,3,5,6,7,11]),
9:("จี๋ชิ่ง (นานกิง)","B",450,3,"R",[5,10,12,14,19,42]),10:("หยางโจว","B",350,2,"R",[5,9,11,12]),11:("เกาโหยว","B",200,3,"R",[8,10,12]),12:("ผิงเจียง (ซูโจว)","B",600,3,"R",[9,10,11,13,14,43]),13:("หังโจว","B",600,3,"R",[12,14,22,20,42,43]),14:("หูโจว","B",180,2,"R",[9,12,13,42,43]),
15:("อู่ชาง","C",400,3,"R",[16,17,19,21]),16:("เหมี่ยนหยาง","C",250,2,"R",[15,18,21,38]),17:("ฉีโจว","C",200,2,"R",[4,5,15,19]),18:("เซียงหยาง","C",250,4,"H",[2,4,16,40]),19:("เจียงโจว (จิ่วเจียง)","C",250,2,"R",[9,15,17,20]),20:("หลงซิง (หนานชาง)","C",400,3,"R",[13,19,21,27,42]),21:("ถานโจว (ฉางซา)","C",180,2,"R",[15,16,20,26]),
22:("ชิ่งหยวน (หนิงโป)","D",300,2,"S",[13,23]),23:("ไถโจว","D",200,2,"S",[22,24]),24:("ฝูโจว","D",300,3,"S",[23,25,27]),25:("เฉวียนโจว","D",200,2,"S",[24,26,27]),26:("กว่างโจว","D",350,3,"S",[21,25,27]),27:("ถิงโจว","D",150,2,"H",[20,24,25,26]),
28:("ต้าตู (ปักกิ่ง)","E",700,4,"P",[29,30,31]),29:("เจินติ้ง","E",300,2,"P",[6,28,32,33]),30:("ต้าถง","E",200,3,"H",[28,32,37]),31:("หย่งผิง (ด่านตะวันออก)","E",150,3,"H",[28]),32:("จี้หนิง (ไท่หยวน)","E",350,3,"H",[2,29,30,34]),33:("ต้าหมิง","E",180,2,"P",[1,2,6,29]),
34:("เฟิ่งหยวน (ซีอาน)","F",400,3,"H",[2,32,35,40,37]),35:("เฟิ่งเสียง","F",150,2,"H",[34,36,40]),36:("ก่งชาง","F",150,2,"H",[35,37,39]),37:("หนิงเซี่ย","F",150,3,"P",[30,34,36]),
38:("ฉงชิ่ง","G",250,3,"M",[16,39,40]),39:("เฉิงตู","G",450,3,"M",[36,38,40,41]),40:("ฮั่นจง","G",150,3,"M",[18,34,35,38,39]),41:("จงชิ่ง (คุนหมิง)","G",200,2,"M",[39]),42:("หนิงกั๋ว","B",150,2,"H",[9,13,14,20]),43:("เจียซิง","B",200,2,"R",[12,13,14])}
if __name__=="__main__" or 1:
    for a in C:
        for b in C[a][5]:
            assert a in C[b][5],(a,b)
    seen={1};q=[1]
    while q:
        x=q.pop()
        for y in C[x][5]:
            if y not in seen: seen.add(y);q.append(y)
    assert len(seen)==len(C)
WALL={1:1.3,2:1.5,3:1.9,4:2.4};TER={"P":1.0,"R":1.15,"S":1.1,"H":1.25,"M":1.5}
CAP={"I":0,"Y":.42,"S":1.15,"T":1.1,"Z":1.0,"F":.9,"U":1.05,"X":.9,"L":.9,"D":.8,"P":1.0}
Q={"I":1.0,"Y":1.1,"S":.85,"T":1.0,"Z":1.05,"F":1.0,"U":1.25,"X":1.0,"L":1.1,"D":1.0,"P":1.2}
THR={"I":0,"Y":1.3,"S":1.1,"T":1.15,"Z":1.5,"F":1.4,"U":1.3,"X":1.8,"L":1.5,"D":1.9,"P":1.25}
FLOOR={"I":0,"Y":60,"S":45,"T":45,"Z":45,"F":14,"U":12,"X":36,"L":18,"D":18,"P":12}
DS={"Y":.07}
JN=1.4;HOME=.7;COAL=1.4
IND0,IND1=.05,.12
def run(seed,player=None,verbose=0,pq=1.2):
    R=random.Random(seed);own={c:"Y" for c in C};own[23]="F";un={c:0 for c in C}
    rest={};hit=-9;F={"Y":210.,"F":12.};truce={};hist=[];pl={};dead={};busy=0;lord=None;resv={};idle=0
    def cities(f): return [c for c in C if own[c]==f]
    def cap(f,y):
        cs=cities(f);t=sum(C[c][2]*(.3 if un[c]>0 else 1) for c in cs)
        m=CAP[f]
        if f=="Y" and y>=1355:m=.36
        if f=="Y" and y>=1364:m=.32
        eff=max(.5,1-(.035 if f!='P' else .025)*max(0,len(cs)-8)) if f!='Y' else 1
        if f=='U' and y>=1358: m=1.4
        fl=FLOOR[f]*(3.6 if f=='U' and y>=1355 else 1)*(.5 if f=='S' and y>=1359 else 1)
        return max(fl,t*.05*m*eff)
    def spawn(f,c,a,force=False):
        if own[c]!='P': own[c]=f;un[c]=1;F[f]=F.get(f,0)+a;return True
        return False
    for t in range(80):
        y=1351+t//4;s=t%4
        if t==1: spawn("S",4,35)
        if t==2: spawn("T",17,30);spawn("S",8,10)
        if t==4: spawn("U",5,6)
        if t==9: spawn("Z",11,20)
        if t==8:
            for c in(34,35):
                if own[c]=="Y":own[c]="L"
            F["L"]=15
        if t==26 and "T" in F: spawn("X",38,25) 
        if t==36 : 
            for c in (24,27):
                if own[c]=="Y":own[c]="D"
            F["D"]=15
        if player and t==player[0]:
            nb=[x for x in C[player[1]][5]];nb.sort(key=lambda x:(C[x][2]*WALL[C[x][3]]))
            for x in nb[:2]: own[x]='I';resv[x]=t+8
            lc=collections.Counter(own[x] for x in C[player[1]][5] if own[x]!='I').most_common(1);lord=lc[0][0] if lc else 'Y'
            own[player[1]]="P";un[player[1]]=2;F["P"]=5.
        if s==0 and t>0:
            for c in C:
                if own[c]=='Y' and C[c][1] not in 'EF' and R.random()<(IND0 if y<1355 else IND1): own[c]='I'
        F['I']=0.
        if s==0 and 1359<=y<=1363:
            for c in C:
                if own[c]=='S' and R.random()<.22: own[c]='I'
        order=[f for f in F if cities(f)];R.shuffle(order)
        for f in list(F):
            if f=='I': continue
            if not cities(f):
                if f=="U" and y<1356: # protected
                    c=R.choice([5,9,3]);own[c]="U";un[c]=2;F[f]=max(F[f],8)
                else: F.pop(f);dead[f]=y
        tot=len(cities('P')) if player else 0
        cc=collections.Counter(v for v in own.values() if v not in 'YI').most_common(1)
        big=cc[0][0] if cc[0][1]>=13 else None
        busy=max(0,busy-1)
        for f in order:
            if f not in F or f=='I': continue
            k=cap(f,y)*(JN if f=='P' and player and C[player[1]][1]=='B' else 1);a=F[f]
            F[f]=a+min(k-a,k*(.25 if f=='P' else .12)) if a<k else a-(a-k)*.15
            cs=cities(f)
            if not cs: continue
            n=1+len(cs)//5;n=min(n,2 if len(cs)<16 else 3)
            if f=="P": n=1 if len(cs)<1 else 2 if len(cs)<8 else 3 if len(cs)<15 else 4
            if f=="Z":n=min(n,2)
            if f=="Y":n=2 if y<1355 else 1
            if s==3: n=0
            if f!='P': n=min(n,1) if rest.get(f,-9)<=t else 0
            if f=="U" and y<1355:n=0
            for _ in range(n):
                size=F[f]*(.8/n if n<3 else .75/n)*1.0
                if f=='Y': size=min(size,42 if y<1355 else 28)
                best=None
                for c in set(x for o in cities(f) for x in C[o][5]):
                    e=own[c]
                    if e==f or truce.get(frozenset((f,e)),-1)>=t: continue
                    if "Y" not in(f,e):
                        if {f,e} in({"L","D"},) : continue
                        if y<1356 and "P" not in(f,e): continue
                    if {f,e}<= {'Y','L','D'} or ({f,e}<={'Y','F'} and y<1358) or ({f,e}<={'S','U'} and y<1363) or (e=='Z' and y<1356) or (e=='U' and y<1357) : continue
                    if e=='P' and (tot<4 and (r_:=1) and t-hit<6): continue
                    if e=='P' and tot<8 and R.random()<.7: continue
                    if e=='I' and f!='P' and resv.get(c,-1)>t: continue
                    if e!='P' and big and f!=big and e!=big and big!='P': pen=-4
                    else: pen=0
                    if 'P' in (f,e) and lord in (f,e) and tot<8: continue
                    bord=[x for x in cities(e) if any(own[z]!=e for z in C[x][5])]
                    dshare=F[e]*(min(.35,1.2/max(1,len(bord))) if e!='Y' else (.07 if y<1355 else .06)*(.5 if C[c][2]<=200 else 1))
                    if rest.get(e,-9)>t: dshare*=HOME
                    d=(C[c][2]*(.01 if e!='I' else .02)+dshare)*Q[e]*(1.4 if len(cities(e))<=2 and e not in 'YI' else 1)*WALL[C[c][3]]*TER[C[c][4]]
                    if e=='Y' and C[c][1] in 'EF' : d*=1.7 if y<1364 else 1.25
                    if e=='X' and C[c][1]=='G': d*=1.3
                    q_=pq if f=="P" else Q[f]
                    if e=="P": d*=pq/Q["P"]
                    if tot>=20 and f=='P': d*=COAL
                    r=size*q_*(1.35 if f!="D" else 1.1)/d   # siege engines & generals
                    sc=C[c][2]/100+3*min(r,3)+pen+(4 if e==big else 0)
                    if f=="U" and c==9 and y>=1355: sc+=30;r*=1.6
                    if f=="U" and e=="T" and y>=1360: sc+=3
                    if f=="U" and e=="Z" and y>=1363: sc+=3
                    if f=="Z" and c in(12,10) and y>=1355: sc+=10;r*=1.4
                    if f=="T" and C[c][1]=="C": sc+=3
                    if f=="U" and y>=1367 and e=="Y": sc+=5
                    if tot>=20 and e=="P": sc+=6
                    if tot>=20 and f!="P" and e!="P" and e in F: continue
                    sg=0
                    if f=='P' and r<THR['P'] and r*1.5>=THR['P'] and busy<n: r*=1.5;sg=1
                    if y>=1367 and f==('U' if 'U' in F else big): r*=1.15
                    if r>=(THR[f]+(max(0,len(cs)-10)*.12 if f!='P' else 0)+(.4 if e=='P' and tot<4 else 0) if f!='Y' else (1.5 if y<1355 else 2.0)) and(best is None or sc>best[0]): best=(sc,c,r,e,sg)
                if not best:
                    if f=='P' and s!=3:
                        idle+=1
                        if idle>=5 and tot>=2: lord=None
                    break
                if f=='P': idle=0
                _,c,r,e,sg=best
                if sg: busy=min(n,busy+1)
                p=r*r/(1+r*r)
                if e=='P': hit=t
                if f!='P': rest[f]=t+2
                if R.random()<p:
                    own[c]=f;un[c]=4 if f!='P' else 3;F[f]-=size*.12;F[e]=max(1,F[e]*.93)
                else: F[f]-=size*.30;F[e]*=.97;truce[frozenset((f,e))]=t+1
        for c in un: un[c]=max(0,un[c]-1)
        cnt=collections.Counter(own.values());hist.append((y,s,dict(cnt),{k:round(v) for k,v in F.items()}))
        if player and "P" in F:
            for m in(4,8,20,32):
                if cnt["P"]>=m and m not in pl: pl[m]=round((t)/4+1,1)
    return hist,pl,dead

def ai(sd): return run(sd)[0]
def pw(a): return run(a[0],a[1],pq=a[2])[1:]
if __name__=="__main__":
    from multiprocessing import Pool
    N=int(sys.argv[1]) if len(sys.argv)>1 else 120
    with Pool() as P:
        H=P.map(ai,range(N),4)
        for yr in(1353,1355,1358,1361,1364,1367,1370):
            o={}
            for f in CAP:
                if f=="P":continue
                v=[h[(yr-1351)*4+3] for h in H]
                n=[x[2].get(f,0) for x in v];o[f]=(round(st.mean(n),1),st.median(n),max(n),round(st.mean(x[3].get(f,0) if x[2].get(f,0) else 0 for x in v)))
            print(yr,o,"top>=32:",sum(max(x[2].values())>=32 and max(x[2],key=x[2].get)!="Y" for x in v)/N)
        for pq in(1.0,1.2,1.4):
          for start in((22,3),(22,14),(22,21),(22,25),(22,33),(22,35),(22,40)):
            res=P.map(pw,[(sd,start,pq) for sd in range(N)],4);o=[]
            for m in(4,8,20,32):
                v=[r[0][m] for r in res if m in r[0]];o.append((m,round(len(v)/N,2),st.median(v) if v else None))
            print(pq,start,o,"elim",round(sum("P" in r[1] for r in res)/N,2))
