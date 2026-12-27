# เขียนใหม่ (ไม่ใช่โค้ดเดิม): เอา eco.py มาแก้ 2 จุดให้ตรงกติกาหมวด 9 แล้ววัดข้อสอบ 4 ซ้ำ
# 1) ขั้นหมู่บ้าน อาคารสูงสุดระดับ 1   2) ค่าเก็บรักษา: เน่าเสีย 3% - 0.5% ต่อระดับยุ้ง
import statistics as st
src=open("eco.py").read().split('if __name__')[0]
a=src.replace("gran<2","gran<1").replace("irr<2","irr<1");assert a.count("gran<1")==1 and a.count("irr<1")==1
b=a.replace("gs*=.97","gs*=1-(.03-.005*gran)");assert b!=a
for name,code in(("original",src),("cap1",a),("cap1+rot",b)):
    ns={};exec(code,ns)
    for lab,k in(("farm70 tax20",dict(farm=.7)),("farm45",dict(farm=.45)),("farm30",dict(farm=.3)),("tax45",dict(farm=.7,tax=.45))):
        r=[ns["run"](i,**k) for i in range(500)]
        print(f"{name:9} {lab:13} alive={st.mean(x['alive'] for x in r):.3f} P={st.median(x['P'] for x in r):.0f} sup={st.median(x['sup'] for x in r):.0f}")
