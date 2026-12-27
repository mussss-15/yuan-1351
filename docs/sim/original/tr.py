import world,collections
for sd in range(3):
    h,pl,dead=world.run(sd,(22,14),pq=1.2)
    print(sd,[ (y,s,c.get("P",0),f.get("P")) for y,s,c,f in h if y>=1356][::5],pl,dead)
