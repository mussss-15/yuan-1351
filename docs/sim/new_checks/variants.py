# เขียนใหม่สำหรับตรวจสอบ ไม่ใช่โค้ดเดิม: แก้ world.py ทีละจุดให้ตรงตัวหนังสือ BP หมวด 15 แล้ววัดซ้ำ 120 seed
import statistics as st, sys
from multiprocessing import Pool
src=open("world.py").read().split('if __name__=="__main__":\n    from')[0]
def sub(s,a,b):
    assert s.count(a)==1,a; return s.replace(a,b)
V={"original":src}
# 1) ขนาดทัพส่ง 80/40/25% ตามจำนวนเมือง (หมวด 15.5 ข้อ 2)
V["send_by_cities"]=sub(src,"size=F[f]*(.8/n if n<3 else .75/n)*1.0","size=F[f]*(.8 if len(cs)<5 else .4 if len(cs)<16 else .25)")
# 2) หยวนโดนเกณฑ์ +0.12 ต่อเมืองเกิน 10 ด้วย (ข้อ 6 ไม่ได้ยกเว้น)
V["yuan_thr_012"]=sub(src,"(1.5 if y<1355 else 2.0)","((1.5 if y<1355 else 2.0)+max(0,len(cs)-10)*.12)")
# 3) จูบุกได้ก่อน 1355 (ข้อยกเว้นนี้ไม่มีใน BP)
V["zhu_attacks_early"]=sub(src,'if f=="U" and y<1355:n=0','pass')
YRS=(1358,1364,1370)
def one(a):
    name,sd=a; ns={"__name__":"w"}; exec(V[name],ns)
    h=ns["run"](sd)[0]
    return [h[(y-1351)*4+3][2] for y in YRS], max(max([v for k,v in x[2].items() if k not in("Y","I")]) for x in h), max(x[2].get("Y",0) for x in h)
if __name__=="__main__":
    print("BP table (Y T U Z S): 1358 13 8 5 5 6 | 1364 6 8 6 5 4 | 1370 4 7 8 4 3")
    with Pool() as p:
        for name in V:
            R=p.map(one,[(name,i) for i in range(120)],4)
            line=" | ".join(f"{y} "+" ".join(f"{st.mean(r[0][j].get(f,0) for r in R):.1f}" for f in "YTUZS") for j,y in enumerate(YRS))
            print(f"{name:18} {line} | max non-Yuan AI {max(r[1] for r in R)} | runs non-Yuan>32: {sum(r[1]>32 for r in R)} | max Yuan {max(r[2] for r in R)}")
