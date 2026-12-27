import eco,eco_b,statistics as st
for n,k in(("farm70",dict(farm=.7)),("farm45",dict(farm=.45)),("tax45",dict(farm=.7,tax=.45)),("fert.8",dict(farm=.7,fert=.8))):
  for m in(eco,eco_b):
    r=[m.run(i,**k) for i in range(3000)];print(n,m.__name__,round(st.mean(x["alive"] for x in r),3),round(st.median(x["P"] for x in r)),round(st.median(x["ag"] for x in r)),round(st.median(x["sup"] for x in r)))
