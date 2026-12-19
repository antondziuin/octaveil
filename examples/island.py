"""Pinewater, an original CC0 diorama. Run with Blender 5.1 in background mode."""
import bpy
from mathutils import Vector as V
from math import sin, cos, pi, exp, hypot, sqrt, atan2
from random import Random
from pathlib import Path
from array import array

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(18941)
rand, pick = rng.uniform, rng.choice
tau = 2*pi
X, Y, Z = V((1,0,0)), V((0,1,0)), V((0,0,1))
vertices, faces = [], []
colors = array('f')
rough = bpy.data.materials.new("Pinewater | pigments")
rough.use_nodes = True
rough.use_backface_culling = False
nodes = rough.node_tree.nodes
shader = nodes.get("Principled BSDF")
shader.inputs["Roughness"].default_value = 0.83
col = nodes.new("ShaderNodeVertexColor")
col.layer_name = 'Pigment'
col.location = (-430,350)
rough.node_tree.links.new(col.outputs[0],shader.inputs["Base Color"])

def tint(c, k):
    if isinstance(c,int):
        c = ((c>>16)/255, ((c>>8)&255)/255, (c&255)/255)
    return tuple(min(1, x*k) for x in c)

def mix(a,b,k):
    k = min(1,max(0,k))
    return tuple(x*(1-k)+y*k for x,y in zip(tint(a,1),tint(b,1)))

def vertex(p, c):
    vertices.append(tuple(p))
    colors.extend((*tint(c,1), 1))
    return len(vertices)-1

def band(a,b):
    for i in range(len(a)):
        j = (i+1)%len(a)
        faces.append((a[i],a[j],b[j],b[i]))

def finish(name,smooth=False):
    geo = bpy.data.meshes.new(name)
    geo.from_pydata(vertices,[],faces)
    geo.update()
    if smooth: geo.polygons.foreach_set("use_smooth",[True]*len(faces))
    attr = geo.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='POINT')
    attr.data.foreach_set("color_srgb",colors)
    geo.materials.append(rough)
    obj = bpy.data.objects.new(name,geo)
    bpy.context.collection.objects.link(obj)
    vertices.clear()
    faces.clear()
    del colors[:]
    print(name,len(geo.vertices),len(geo.polygons),flush=True)
    return obj

def box(p,d,c,axes=(X,Y,Z)):
    x,y,z = [a*(n*.5) for a,n in zip(axes,d)]
    a,b = [[vertex(V(p)+x*i+y*j+z*k, tint(c,.82 if k<0 else 1))
            for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]] for k in [-1,1]]
    band(a,b)
    faces.extend([a[::-1],b])

def rod(p,q,r,c,top=None,n=7):
    p,q = V(p),V(q)
    axis = (q-p).normalized()
    x = axis.cross(Z if abs(axis.z)<.9 else Y).normalized()
    y = axis.cross(x)
    offsets = [x*cos(tau*i/n)+y*sin(tau*i/n) for i in range(n)]
    a = [vertex(p+v*r,tint(c,.73)) for v in offsets]
    b = [vertex(q+v*(r if top is None else top),c) for v in offsets]
    band(a,b)
    faces.extend([a[::-1],b])

def stone(p,d,c,n=7):
    x,y,z=p
    rx,ry,rz=d
    phase=rand(0,tau)
    last=None
    for h,r in [(-.81,.68),(-.09,1),(.64,.72),(.92,.39)]:
        ring=[]
        for i in range(n):
            a = phase+i*tau/n+rand(-.15,.15)
            k = r*rand(.81,1.12)
            ring.append(vertex((x+rx*k*cos(a),y+ry*k*sin(a),z+rz*(h+rand(-.12,.12))),
                               tint(c,(.86+.2*h)*rand(.89,1.08))))
        if last: band(last,ring)
        else: faces.append(ring[::-1])
        last=ring
    faces.append(last)

def boundary(a):
    return 1+.043*sin(3*a+.7)+.036*cos(5*a)+.035*sin(8*a)+.011*sin(19*a)

def lake(x,y):
    a=atan2((y+1.35)/2.62,(x-1.77)/3.27)
    return hypot((x-1.77)/3.27,(y+1.35)/2.62)+.07*sin(a*3)+.031*sin(7*a)+.024*sin(10*a)

def near_house(x,y):
    return max(abs(x+2.15)-1.68,abs(y-.72)-1.57)

def height(x,y):
    l=lake(x,y)
    hill=.99+1.28*exp(-((x-1)**2/17+(y-3.78)**2/2.9))+.62*exp(-((x+4.7)**2/2+y*y/10))
    hill+=.114*sin(1.6*x+.3*y)*cos(1.7*y)+.048*sin(5*x+3*y)+.028*cos(9*y-2*x)
    ground=min(hill,.49+2.32*(l-1)) if l<1.28 else hill
    ground=max(.06,ground)
    t=min(1,max(0,(.77-near_house(x,y))/.86))
    return ground*(1-t)+t*1.22

def inside(x,y):
    a=atan2(y/5.44,x/6.6)
    return hypot(x/6.6,y/5.44)<boundary(a)-.04

trees=[(-4.62,.74,3.93),(-5,1.61,3.06),(-4.66,2.46,4.43),(-3.37,3.22,4.79),
       (-2.01,3.51,3.62),(-1.08,3.72,4.15),(.03,3.1,3.23),(1.14,3.71,4.52),
       (2.06,2.76,3.12),(3,2.33,3.72),(4.19,2.23,4.59),(5.18,1.28,3.02),
       (5.56,.27,2.4),(-5.3,-.66,2.39),(-4.7,-1.95,2.51),(-4.02,-2.4,1.66),
       (-2.9,-3.57,2.1),(-2.21,-4.12,1.29),(-1.85,-3.31,1.66),(4.96,-2.33,1.9),
       (4.7,-2.97,1.28),(5.66,-.95,1.68),(.03,1.78,2.31)]
def shade(x,y):
    k=min(1,.68+near_house(x-.4,y-.18)*.59)
    for a,b,h in trees:
        q=(x-a-.28*h)**2+(y-b-.18*h)**2
        if q<h*h*.25:k=min(k,.63+q*1.48/(h*h))
    return max(.49,k)

# Irregular radial mesh, with granite strata on the exposed sides.
N=176
last=None
for j in range(77):
    ring=[]
    for i in range(N):
        a=i*tau/N
        r=boundary(a)*(.001 if not j else j/76)
        x,y=6.6*r*cos(a),5.44*r*sin(a)
        z=height(x,y)
        c=mix(0x587327,0xb0b942,.47+.19*sin(x*3+y)+.29*cos(y*2-.6*x)+rand(-.2,.2))
        c=mix(0xd8b473,c,(lake(x,y)-1.073)*12)
        if near_house(x,y)<.38:c=mix(0xa47946,c,(near_house(x,y)+.08)*2)
        ring.append(vertex((x,y,z),tint(c,shade(x,y)*rand(.92,1.04))))
    if last:band(ring,last)
    else:faces.append(ring)
    last=ring
finish("Moss, meadow and sand",True)
last=None
for depth,scale,color in [(-1.46,.77,0x4d3b39),(-1.07,.91,0x756155),(-.56,.96,0x766557),
                           (-.16,1,0x9b8770),(.11,1.004,0x63513a),(.21,1.002,0x777e27)]:
    ring=[]
    for i in range(N):
        a=i*tau/N
        r=boundary(a)
        x,y=6.6*r*cos(a),5.44*r*sin(a)
        k=scale+rand(-.025,.025) if depth<0 else scale
        z=depth+rand(-.13,.13) if depth<0 else height(x,y)+depth-.21
        ring.append(vertex((x*k,y*k,z),tint(color,rand(.83,1.13))))
    if last:band(last,ring)
    else:faces.append(ring[::-1])
    last=ring
rock=[0x939497,0xa29a86,0x80796d,0xb2afa1,0x686875,0x817f78]
for i in range(122):
    a=i*tau/122
    r=boundary(a)*rand(.938,.98)
    x,y=6.6*r*cos(a),5.44*r*sin(a)
    h=height(x,y)
    k=rand(.34,.91)
    stone((x,y,rand(-.63,-.1)),(k,k*.8,rand(.54,1.33)),pick(rock))
    if i%3!=0:stone((x*.97,y*.97,h-.09),(k*.77,k*.65,k*rand(.27,.79)),pick(rock))
finish("Faceted island cliffs")
last=None
for j in range(54):
    ring=[]
    for i in range(118):
        a=i*tau/118
        r=(j+.02)/53*1.13*(1-.07*sin(a*3)-.031*sin(7*a)-.024*sin(10*a))
        x,y=1.77+3.27*r*cos(a),-1.35+2.62*r*sin(a)
        l=lake(x,y)
        z=.502+.009*sin(14*x+28*y)+.006*cos(7*x-18*y)
        c=mix(0x05627e,0x00acb2,(l-.14)*1.25+.08*cos(x*4))
        c=mix(c,0x93e3bf,(l-.79)*4.2)
        if abs(x+.08)<.53 and y>-2.56:c=tint(c,.62)
        ring.append(vertex((x,y,z),tint(c,rand(.959,1.04))))
    if last:band(ring,last)
    else:faces.append(ring)
    last=ring
water=finish("Alpine tarn",True)
liquid=rough.copy()
liquid.name="Turquoise shallows"
liquid.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value=.32
water.data.materials[0]=liquid
for _ in range(136):
    x,y=rand(-1.6,5),rand(-4,1.3)
    if lake(x,y)<.952:box((x,y,.518),(rand(.04,.29),rand(.005,.023),.004),pick([0x92e7e7,0x51bfc5,0x65d7cb]))
for i in range(178):
    a=i*tau/178
    r=rand(.963,1.115)*(1-.07*sin(3*a)-.031*sin(7*a)-.024*sin(10*a))
    x,y=1.77+3.27*r*cos(a),-1.35+2.62*r*sin(a)
    k=rand(.054,.33)
    stone((x,y,max(.434,height(x,y))),(k,k*.86,k*.78),pick(rock),5)
finish("Ripples and glacial boulders")


# The boathouse faces the lake. Every board is geometry, including the end grain.
dark=0x45211a
cedar=0x9f4824
beam=0x633124
pine=0xd49755
ivory=0xf8d995
cx,cy=-2.15,.72
def house(x,y,z):
    return V((cx+x,cy+y,1.28+z))
def board(x,y,z,w,d,h,c,axes=(X,Y,Z)):
    box(house(x,y,z),(w,d,h),c,axes)
board(0,0,0,3.54,3.09,.39,0x504338)
for k in range(2):
    for i in range(12):
        board((i-5.5)*.295,-1.55,k*.18-.095,.275,.15,.163,pick(rock))
board(0,0,1.31,3.23,2.82,2.27,beam)
for i in range(15):
    z=.23+i*.15
    for s in [-1,1]:
        board(s*1.636,0,z,.085,2.908,.141,tint(cedar,rand(.84,1.23)))
        board(0,s*1.443,z,3.265,.071,.143,tint(cedar,rand(.81,1.29)))
for i in range(14):
    z=2.46+i*.128
    for s in [-1,1]:
        board(0,s*1.426,z,max(.083,(4.21-z)*1.8),.092,.14,tint(cedar,rand(.7,1.16)))
for s in [-1,1]:
    for t in [-1,1]:
        board(1.59*s,1.45*t,1.35,.185,.18,2.49,beam)
    board(0,1.49*s,2.4,3.62,.145,.145,ivory)
    board(0,1.485*s,3.22,.13,.158,1.72,beam)
# Recessed amber light behind dark window frames.
def window(x,y,z,w,h,side=False):
    def frame(a,b,v,d,f,g,c):
        if side:board(x-b,y+a,z+v,f,d,g,c)
        else:board(x+a,y+b,z+v,d,f,g,c)
    frame(0,0,0,w+.17,.09,h+.17,dark)
    for i in [-1,1]:
        for j in [-1,1]:
            frame(i*w*.25,-.057,j*h*.25,w*.48,.06,h*.48,pick([0xff9b22,0xffca52,0xffd781,0xfba23c]))
        frame(i*w*.5,-.112,0,.062,.08,h+.085,ivory)
        frame(0,-.111,i*h*.5,w+.125,.092,.075,ivory)
    frame(0,-.118,0,.036,.069,h,beam)
    frame(0,-.114,0,w,.061,.047,beam)
    frame(0,-.145,-h*.5-.061,w+.26,.19,.075,pine)

for s in [-1,1]:
    window(1.015*s,-1.499,1.451,.742,1.05)
    window(1.67,.68*s,1.403,.745,.938,True)
    window(.37*s,-1.489,2.938,.446,.622)
board(0,-1.525,1.178,.831,.14,1.94,dark)
for i in range(6):
    board((i-2.5)*.116,-1.61,1.146,.108,.05,1.76,tint(0x247376,rand(.88,1.18)))
window(0,-1.652,1.541,.446,.48)
stone(house(.203,-1.697,1.006),(.063,.086,.063),0xffd05f)
# Vermilion standing seam roof with weathered shingle faces.
for s in [-1,1]:
    down=V((s,0,-1.117)).normalized()
    normal=V((s*1.117,0,1)).normalized()
    axes=(down,Y*s,normal)
    ridge=house(0,0,4.28)
    box(ridge+down*1.504,(3.01,3.724,.159),dark,axes)
    for i in range(15):
        for j in range(15):
            p=ridge+down*(.101+.199*i)+Y*((j-7)*.247)+normal*.092
            box(p,(.204,.246,.058),tint(0xab3018,rand(.86,1.21)),axes)
    for i in range(9):
        box(ridge+down*1.51+Y*((i-4)*.461)+normal*.144,(3.006,.031,.064),0x751b13,axes)
    for sign in [-1,1]:
        box(ridge+down*1.506+Y*1.89*sign,(3.078,.103,.175),ivory,axes)
    board(1.99*s,0,2.054,.135,3.874,.142,dark)
    for j in range(7):
        board(1.813*s,(j-3)*.56,2.019,.32,.083,.116,beam)
board(0,0,4.389,.215,3.88,.168,0x932418)
for i in range(10):
    board(.926,.722,3.39+i*.116,.442,.529,.106,tint(0x8c5d49,rand(.8,1.32)))
board(.926,.722,4.574,.57,.642,.133,dark)
board(.926,.722,4.649,.304,.397,.045,0x241a18)
# Porch, steps and railings.
for i in range(26):
    board((i-12.5)*.145,-1.977,.177,.139,1.024,.103,tint(pine,rand(.79,1.08)))
for s in [-1,1]:
    for a in [.62,1.762]:
        board(a*s,-2.438,.184,.116,.111,1.69,beam)
    for a in range(7):board(s*(.65+a*.18),-2.43,.568,.055,.062,.633,beam)
    board(s*1.184,-2.436,.913,1.381,.13,.098,ivory)
    board(s*1.763,-1.99,.906,.128,1.018,.095,ivory)
    board(s*1.76,-1.87,.11,.109,.144,1.4,beam)
for i in range(4):
    board(0,-2.58-.201*i,.094-i*.115,1.115,.219,.133,tint(pine,1-.04*i))
for i in range(5):
    x=-2.14+.4*i
    y=-2.56-.11*sin(i)
    stone((x,y,height(x,y)),(.247,.212,.08),0xb6a594)
# Jetty and a moored canoe.
for i in range(18):
    box((-.041,-.17-.158*i,.825),(.85,.153,.084),tint(0xc6854a,rand(.74,1.19)))
for s in [-1,1]:
    box((s*.318,-1.503,.746),(.069,2.981,.1),beam)
    for j in range(4):
        x,y=-.04+s*.422,-.33-j*.807
        rod((x,y,.19),(x,y,1.083),.069,beam)
        rod((x,y,.939),(x,y,1.015),.078,ivory)
        if j:
            for t in range(5):
                point=lambda u:(x,y+u*.807,.981-.111*sin(u*pi))
                rod(point(t/5),point((t+1)/5),.013,0xd5b273,n=4)
origin=V((1.445,-2.423,.527))
ax=V((.664,-.748,0))
ay=V((.748,.664,0))
def canoe(t,s):
    w=.297*(1-t*t)+.012
    return origin+ax*(t*1.012)+ay*(s*w)+Z*(.022+.157*t**4)
for i in range(18):
    a,b=i/9-1,(i+1)/9-1
    faces.append([vertex(canoe(t,s),0x692519) for t,s in [(a,-1),(b,-1),(b,1),(a,1)]])
    for s in [-1,1]:
        A,B=canoe(a,s),canoe(b,s)
        faces.append([vertex(v,c) for v,c in [(A,0xb71910),(B,0xad1710),(B+Z*.184,0xff3b0c),(A+Z*.184,0xf13a14)]])
        rod(A+Z*.193,B+Z*.193,.024,0xff9755,n=5)
for t in [-.45,0,.45]:
    box(canoe(t,0)+Z*.116,(.118,.543*(1-t*t),.044),pine,(ax,ay,Z))
rod((.28,-2.744,.91),canoe(-1,0)+Z*.18,.012,ivory,n=4)
finish("Pinewater lodge, boardwalk and canoe")


# Branch fans give each spruce its own silhouette from above and below.
for x,y,h in trees:
    origin=V((x,y,height(x,y)-.19))
    rod(origin,origin+h*Z,h*.042,0x70503a,.022)
    tone=pick([0x215e42,0x276650,0x347548,0x226450,0x326844])
    for tier in range(11):
        t=tier/11
        z=h*(.186+.754*t)
        radius=h*.235*(1-t)**.74*rand(.85,1.087)
        phase=rand(0,1)
        for j in range(10):
            a=j*tau/10+phase
            outward=V((cos(a),sin(a),0))
            tangent=V((-sin(a),cos(a),0))
            p=origin+Z*(z+rand(-.02,.02)*h)
            length=radius*rand(.76,1.13)
            mid=p+outward*length*.55
            end=p+outward*length-Z*.042*h
            c=tint(tone,rand(.74,1.22)*(.84+t*.48))
            top=vertex(p+Z*h*.166,tint(c,1.34))
            base=vertex(p-Z*h*.057,tint(c,.42))
            edge=[]
            for k in range(7):
                f=(k-3)/3
                v=mid+tangent*f*length*.438+outward*length*(.458-.334*abs(f)+rand(-.17,.124))-Z*h*rand(.019,.069)
                edge.append(vertex(v,tint(c,rand(.81,1.2))))
            for k in range(6):
                faces.append((top,edge[k],edge[k+1]))
                faces.append((base,edge[k+1],edge[k]))
    rod(origin+Z*h*.876,origin+Z*h*1.071,.064*h,tint(tone,1.14),.002)
finish("Silver firs")
for x,y,h in [(-5.41,.41,2.81),(-3.36,2.18,3.81),(-.04,2.539,3.47),(3.33,2.01,2.46),
              (4.929,-.752,2.053),(-3.77,-2.972,2.04),(-1.48,-3.9,1.344),(2.71,3.28,2.06)]:
    p=V((x,y,height(x,y)))
    rod(p-Z*.16,p+Z*h*.86,.041*h,0x583724,.034)
    for j in range(12):
        a=j*2.4
        dst=p+Z*(h*(.51+.033*j))+V((cos(a),sin(a),0))*h*rand(.111,.203)
        rod(p+Z*h*(.245+.036*j),dst,.019*h,0x6c4734,.019,n=5)
        tone=pick([0xef6915,0xffb413,0xe88b0d,0xeaa52d,0xc64612])
        for k in range(4):
            s=h*rand(.072,.147)
            stone(dst+V((rand(-s,s),rand(-s,s),rand(-s,s))),(s,s,s*1.12),tone,5)
finish("Autumn birches")
for i in range(635):
    x,y=rand(-6.59,6.59),rand(-5.41,5.41)
    if not inside(x,y) or lake(x,y)<1.051 or near_house(x,y)<.281:continue
    z=height(x,y)
    if i%4==0:
        k=rand(.09,.311)
        stone((x,y,z),(k,k*.92,k*.79),pick([0x759323,0x699734,0x365629,0x455e26]),5)
    for j in range(7):
        p=V((x+rand(-.104,.104),y+rand(-.083,.083),z-.06))
        a=rand(0,tau)
        normal=V((cos(a),sin(a),0))
        v=V((-sin(a),cos(a),0))*.026
        tip=p+normal*rand(.06,.146)+Z*rand(.117,.333)
        faces.append((vertex(p-v,0x375820),vertex(p+v,0x456a23),vertex(tip,pick([0x8ea926,0xbdcd48,0xddbe53]))))
        if j==1 and i%3==0:stone(tip,(.043,.043,.044),pick([0xffc025,0xff5121,0xfffae3]),4)
finish("Heather and sedges")
root=Path(__file__).resolve().parents[1]
out=root/'site/public/models/island.glb'
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_animations=False,
                          export_yup=True,export_materials='EXPORT',export_vertex_color='ACTIVE')
print(str(out),out.stat().st_size)
