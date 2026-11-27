# Génère src/sim/maps.js : 4 niveaux du campus EPSI Nantes d'après les plans d'évacuation.
# Légende : # mur  g vitre  . sol  d porte  L porte d'entrée  T table/canapé  W casier (cachette)  p poteau
#   U/D volée d'escalier qui monte/descend (cage ouest)   A/B idem (cage est)
#   k clé possible  P départ joueur  G départ ennemie  X sortie
import json, math
CS=2
class G:
    def __init__(s,W,H):
        s.W,s.H=W,H; s.g=[['#']*W for _ in range(H)]; s.labels=[]; s.patrol=[]; s.murals=[]; s.signs=[]; s.spots=[]
    def carve(s,c0,r0,c1,r1,ch='.'):
        for r in range(r0,r1+1):
            for c in range(c0,c1+1): s.g[r][c]=ch
    def put(s,c,r,ch):
        if s.g[r][c]=='.': s.g[r][c]=ch
    def spot(s,c,r,room):
        if s.g[r][c]=='.': s.g[r][c]='k'; s.spots.append(dict(c=c,r=r,room=room))
    def label(s,c,r,text,face):
        if face=='S': s.labels.append(dict(text=text,x=(c+1.5)*CS,z=(r+1)*CS+0.03,rot=0))
        elif face=='N': s.labels.append(dict(text=text,x=(c+1.5)*CS,z=r*CS-0.03,rot=math.pi))
        elif face=='E': s.labels.append(dict(text=text,x=(c+1)*CS+0.03,z=(r+1.5)*CS,rot=math.pi/2))
        elif face=='W': s.labels.append(dict(text=text,x=c*CS-0.03,z=(r+1.5)*CS,rot=-math.pi/2))
    def finish(s):
        H,W=s.H,s.W
        for r in range(H):
            for c in range(W):
                if s.g[r][c]!='#': continue
                if not (r in (0,H-1) or c in (0,W-1)): continue
                for dc,dr in ((1,0),(-1,0),(0,1),(0,-1)):
                    cc,rr=c+dc,r+dr
                    if 0<=cc<W and 0<=rr<H and s.g[rr][cc] not in '#g': s.g[r][c]='g'; break
        return [''.join(r) for r in s.g]

def room(g,band,c0,c1,name,kind='class'):
    rows=(1,2,3) if band=='A' else (8,9,10)
    drow=4 if band=='A' else 7
    far=rows[0] if band=='A' else rows[2]; rm=rows[1]
    g.carve(c0,rows[0],c1,rows[2]); mid=(c0+c1)//2
    g.g[drow][mid]='d'; g.label(mid,drow,name,'S' if band=='A' else 'N')
    w=c1-c0+1
    if kind=='class':
        if w>=4: g.put(c0+1,rm,'T')
        if w>=5: g.put(c1-1,rm,'T')
        g.put(c0,far,'W')
        if w>=3: g.spot(c1,rm,name)
    elif kind=='office':
        if w>=4: g.put(c0+1,rm,'T')
        g.put(c1,far,'W'); g.spot(c0,rm,name)
    elif kind=='wc': g.put(c0,far,'W'); g.put(c1,far,'W')
    elif kind=='tv': g.put(c0+1,rm,'T'); g.put(c1,far,'W')
    g.patrol.append([mid,rm])

def stair_room(g,c0,r0,up,down,keyU,keyD,flip=False):
    """Cage d'escalier 5x3 : deux volées de 3 cases (une qui monte, une qui descend) séparées par un noyau plein."""
    g.carve(c0,r0,c0+4,r0+2)
    fl=range(c0+2,c0+5) if flip else range(c0,c0+3)
    for c in fl:
        g.g[r0+1][c]='#'
        g.g[r0][c]=keyU if up else '#'
        g.g[r0+2][c]=keyD if down else '#'
    if flip:
        g.g[r0+1][c0-1]='d'; g.patrol.append([c0,r0+1])
        wx=None
    else:
        g.g[r0+3][c0+4]='d'; g.patrol.append([c0+3,r0+1])
        wx=(c0+5)*CS-0.03; rot=-math.pi/2
    if wx is None:  # cage retournée : fresque sur le mur nord du palier
        g.murals.append(dict(x=(c0+1)*CS,z=r0*CS+0.03,rot=0,w=3.6,h=2.0,y=1.45))
        g.signs.append(dict(x=(c0+1)*CS,z=r0*CS+0.03,rot=0,y=2.75))
    else:
        g.murals.append(dict(x=wx,z=(r0+1.5)*CS,rot=rot,w=5.2,h=2.2,y=1.45))
        g.signs.append(dict(x=wx,z=(r0+1.5)*CS,rot=rot,y=2.75))
    if not flip: g.label(c0+4,r0+3,'Escalier','S' if r0<5 else 'N')
    else: g.label(c0-1,r0+1,'Escalier','W')

def oval():
    g=G(46,12)
    g.carve(4,1,4,10); g.carve(4,5,36,6)
    return g
def west_offices(g,names):
    for (r0,r1),n in zip([(1,2),(4,5),(7,8),(10,10)],names):
        g.carve(1,r0,2,r1); g.g[r0][3]='d'; g.label(3,r0,n,'E')
        if r1>r0: g.put(1,r0,'W')
        g.patrol.append([2,r0])
def lounge(g,c0,c1):
    g.carve(c0,1,c1,10); g.carve(c0-2,5,c0-1,6)
    for (c,r) in [(c0+1,2),(c0+2,2),(c0+4,3),(c1-1,8),(c1-3,9),(c0+1,9)]: g.put(c,r,'T')
    for (c,r) in [(c0+2,5),(c0+5,6),(c1-1,5)]: g.put(c,r,'p')
    g.put(c1,1,'W'); g.put(c0,10,'W'); g.spot(c0+3,7,'Salon'); g.spot(c1-1,5,'Salon')
    g.patrol += [[(c0+c1)//2,5],[c0+2,8]]
def floor_n(n,spec):
    g=oval(); west_offices(g,spec['west'])
    up=n<3; down=n>0
    stair_room(g,6,1,up,down,'U','D'); stair_room(g,31,1,up,down,'A','B')
    for (band,c0,c1,name,kind) in spec['rooms']: room(g,band,c0,c1,name,kind)
    lounge(g,38,44)
    for (c0,c1,r0,r1,name) in spec.get('boxes',[]):
        g.carve(c0,r0,c1,r1); mid=(c0+c1)//2; g.g[r1+1][mid]='d'; g.label(mid,r1+1,name,'S'); g.patrol.append([mid,r0])
    for (c,r) in [(13,5),(24,6),(30,5),(19,6),(8,5)]:
        if r==5 and g.g[4][c]=='d': c+=1
        if r==6 and g.g[7][c]=='d': c+=1
        if g.g[4][c]!='d' and g.g[7][c]!='d': g.put(c,r,'p')
    g.signs += [dict(x=2.03,z=11,rot=math.pi/2,y=2.5),dict(x=36*CS-0.03,z=13,rot=-math.pi/2,y=2.5)]
    return g

N1=dict(west=['Bur.']*4, rooms=[
 ('A',12,16,'Salle de cours','class'),('A',18,20,'BDE','office'),('A',22,24,'San.','wc'),('A',26,29,'Mydil','class'),
 ('D',6,9,'Bur.','office'),('D',11,13,'Bur.','office'),('D',15,17,'Salle de cours','class'),('D',19,21,'Salle de cours','class'),
 ('D',23,29,'Salle de cours','class'),('D',31,34,'Bur.','office'),('D',36,37,'Bur.','office')])
N2=dict(west=['Salle de cours','Salle de cours','Bur.','Salle de cours'], rooms=[
 ('A',12,15,'Studio TV','tv'),('A',17,19,'San.','wc'),('A',21,25,'Salle de cours','class'),('A',27,29,'Salle info.','class'),
 ('D',6,9,'Bur.','office'),('D',11,14,'Bur.','office'),('D',16,18,'Salle de cours','class'),('D',20,22,'Salle de cours','class'),
 ('D',24,26,'Salle de cours','class'),('D',28,30,'Salle de cours','class'),('D',32,35,'Bur.','office')],
 boxes=[(40,41,1,2,'Coworking'),(43,44,1,2,'Box')])
N3=dict(west=['Bur.']*4, rooms=[
 ('A',12,14,'Bur.','office'),('A',16,18,'Bur.','office'),('A',20,21,'Mén.','wc'),('A',23,26,'Salle de cours','class'),('A',28,29,'Salle info.','class'),
 ('D',6,8,'Bur.','office'),('D',10,11,'Bur.','office'),('D',13,14,'Bur.','office'),('D',16,19,'Bur.','office'),
 ('D',21,22,'Réunion','tv'),('D',24,25,'Réunion','tv'),('D',27,30,'Salle de cours','class'),('D',32,35,'Salle de cours','class')],
 boxes=[(40,41,1,2,'Box'),(43,44,1,2,'Box')])
f1=floor_n(1,N1); f2=floor_n(2,N2); f3=floor_n(3,N3)
f1.g[5][20]='G'

# ---------------- Niveau 0 : plan portrait (Commerce à l'ouest, couloir à l'est, cafétéria au sud)
f0=G(22,36)
f0.carve(1,2,10,19)
for (c,r) in [(3,5),(3,9),(6,5),(6,9),(8,13),(4,14),(8,16)]: f0.put(c,r,'T')
for (c,r) in [(5,3),(9,18),(1,12)]: f0.put(c,r,'p')
f0.put(10,2,'W'); f0.put(1,19,'W')
f0.carve(12,2,13,28)
f0.g[10][11]='d'; f0.g[16][11]='d'; f0.label(11,10,'Commerce','E')
for (r0,r1,n,k) in [(6,7,'Bur.','office'),(9,10,'Bur.','office'),(12,13,'Bur.','office'),(15,19,'Salle de cours','class'),(21,25,'Salle de cours','class'),(27,28,'Poub.','wc')]:
    f0.carve(15,r0,20,r1); mid=(r0+r1)//2; f0.g[mid][14]='d'; f0.label(14,mid,n,'W')
    wr=r1 if r1!=mid else r0
    if k=='class': f0.put(16,mid,'T'); f0.put(19,mid,'T'); f0.put(20,r0,'W'); f0.spot(20,mid,n)
    elif k=='office': f0.put(20,wr,'W')
    else: f0.put(20,wr,'W')
    f0.patrol.append([17,mid])
stair_room(f0,15,2,True,False,'A','B',flip=True)     # cage nord-est
f0.carve(1,26,11,28)                                  # hall
stair_room(f0,6,22,True,False,'U','D')                # cage centrale (bas)
f0.carve(1,30,10,34)                                  # cafétéria
f0.g[29][5]='d'; f0.label(5,29,'Cafétéria','N')
for (c,r) in [(3,31),(6,31),(3,33),(6,33),(9,32)]: f0.put(c,r,'T')
f0.put(10,34,'W'); f0.put(1,30,'W')
f0.g[29][12]='L'; f0.g[29][13]='L'; f0.g[30][12]='X'; f0.g[30][13]='X'
f0.g[27][12]='P'
f0.g[27][1]='Z'; f0.labels.append(dict(text='Baie de brassage',x=2.78,z=27*CS+CS/2,rot=math.pi/2))
f0.spot(5,27,'Hall'); f0.spot(9,32,'Cafétéria'); f0.spot(2,31,'Cafétéria'); f0.spot(8,3,'Commerce'); f0.spot(3,16,'Commerce')
f0.signs.append(dict(x=13*CS,z=29*CS-0.03,rot=math.pi,y=2.7))
f0.patrol += [[5,32],[6,27],[12,6],[12,18],[12,25],[4,10],[8,17]]

def pat(g,rows):
    out=[]
    for c,r in g.patrol:
        if rows[r][c] in '.kPG' and [c,r] not in out: out.append([c,r])
    return out
names=['Niveau 0 — Rez-de-chaussée','Niveau 1','Niveau 2','Niveau 3']
fl=[]
for i,g in enumerate([f0,f1,f2,f3]):
    rows=g.finish()
    fl.append(dict(name=names[i],spots=g.spots,map=rows,patrol=pat(g,rows),murals=[dict(m,seed=i*3+j+1) for j,m in enumerate(g.murals)],signs=g.signs,labels=g.labels))
out="// GÉNÉRÉ par tools/gen_maps.py — plan simplifié du campus EPSI Nantes (4 niveaux), d'après les plans d'évacuation.\n"
out+="export const FLOORS = "+json.dumps(fl,ensure_ascii=False,indent=1)+";\nexport const LINKS = [];\n"
open('/home/claude/horror-game/src/sim/maps.js','w').write(out)
for i,f in enumerate(fl):
    print(f['name']); print('\n'.join(f['map']))
