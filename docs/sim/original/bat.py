import random
# tactics: W wall, C charge, V volley ; beats
B={"W":"C","C":"V","V":"W"}
def fight(R0,skill,rng,push="adv",m0=60,m1=60,aiw=(.5,.25,.25)):
    ai=rng.choices("CWV",aiw)[0]
    me={"best":"W","rand":rng.choice("CWV"),"oracle":{v:k for k,v in B.items()}[ai]}[skill]
    r=R0;tm=1.
    if B[me]==ai:tm=1.35
    elif B[ai]==me:tm=.75
    r1=r*tm
    lu=min(.25,.07*r1**-.9);le=min(.25,.07*r1**.9)
    m0-=lu*100+(8 if tm<1 else 0);m1-=le*100+(8 if tm>1 else 0)
    r2=r*((1-lu)/(1-le))
    V=r2**.85*(max(5,m0)/max(5,m1))**.5*rng.uniform(.75,1.25)
    win=V>=1
    return win,lu,le
rng=random.Random(1)
for r in(.4,.5,.6,.7,.8,.9,1,1.1,1.25,1.5,2):
    o=[]
    for sk in("rand","best","oracle"):
        n=20000;o.append(round(sum(fight(r,sk,rng)[0] for _ in range(n))/n,2))
    print(r,o,[round(x,2) for x in fight(r,"best",rng)[1:]])
