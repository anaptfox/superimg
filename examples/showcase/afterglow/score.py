import numpy as np,wave
from scipy.signal import butter,sosfilt
R=48000
a=np.zeros((42*R,2));rand=np.random.default_rng(72)
def add(s,y,p=0):
 if s>=23:s+=8
 k=round(R*s);n=min(len(a)-k,len(y));a[k:k+n]+=y[:n,None]*np.sqrt([1-p,1+p])
def note(s,key,g=.17,p=0,mode='chime'):
 t=np.arange(6*R)/R
 x=2*np.pi*440*2**((key-69)/12)*t
 if mode=='chime':
  y=(np.sin(x+1.4*np.sin(2.002*x)*np.exp(-7*t))+.23*np.sin(4.015*x)*np.exp(-3*t)+.32*np.sin(x*1.002))*(1-np.exp(-170*t))*np.exp(-1.55*t)
 elif mode=='glass':
  y=(np.sin(x)+.62*np.sin(x*.997)+.21*np.sin(x*2.001))*np.minimum(t*1.8,1)*np.exp(-t*.78)
 else:
  y=(np.sin(x)+.25*np.sin(x*2)+.12*np.sin(x*3))*(1-np.exp(-28*t))*np.exp(-t*1.04)
 add(s,g*y,p)
def spray(s,l,g,lo,hi,p,peak=.18):
 t=np.arange(round(l*R))/R
 y=sosfilt(butter(3,[lo,hi],fs=R,btype='bandpass',output='sos'),rand.normal(size=len(t)))
 add(s,g*y/y.std()*np.interp(t/l,[0,peak,1],[0,1,0])**1.8,p)
for p in [-.76,.76]:
 for s in [2,5,7.8,18.5,22.5,25]:
  spray(s,5,.014,130,1550,p,.49)
 spray(7.3,4.2,.034,300,5500,p,.37)
 spray(21.25,5.8,.081,110,3500,p,.19)
 spray(21.39,2.5,.098,30,160,p,.21)
 spray(22.1,4.5,.025,1800,7500,p,.24)
for s,c in [(1.7,[38,57,64,66]),(4.4,[35,54,61,62]),(7,[31,54,59,62]),(9,[33,52,59,61]),(11,[38,57,64,66]),(12.5,[35,54,61,62]),(15,[31,54,59,62]),(17.5,[28,52,59,66]),(20,[33,52,57,62]),(21.6,[26,50,57,61]),(24,[31,54,59,62]),(26,[33,55,59,64]),(28,[35,54,61,62]),(30.5,[38,57,64,66])]:
 note(s,c[0],.23,0,'bass')
 for i,n in enumerate(c[1:]):
  note(s+i*.11,n,.096,(i-1)*.45,'glass')
  if 6<s<21 or s>=24:note(s+i*.245,n+12,.066,(i-1)*.5)
for s,k in [(.23,86),(2.05,81),(3.6,78),(5.28,74),(6.72,76),(7.55,78),(8.05,81),(8.55,86),(10.05,85),(11,81),(13.8,78),(16.3,83),(18.8,88),(20,86),(20.5,81),(21,76),(23.9,74),(24.9,78),(26,81),(27.56,85),(29,81),(30.65,86)]:
 note(s,k,.155)
for i in range(28):
 s=19.83+i*.07
 note(s,[86,81,78,76,74,69,66][i%7]-12*(i//7),.047,np.sin(i*.5)*.7)
# Low glissando with a delayed answer
for s in (5.5,23.25):
 t=np.arange(3*R)/R
 x=np.cumsum(2*np.pi/R*(108+45*np.sin(t*1.32-.73)+2*np.sin(t*13)))
 add(s,(np.sin(x)+.25*np.sin(2*x))*np.sin(t*np.pi/3)**2*.115,-.24)
# A descending ostinato under the surface. A higher voice answers the first.
for i,key in enumerate([38,45,50,52,54,57,61,64,35,42,47,50,54,59,61,62,31,38,43,47,50,54,57,59,33,40,45,49,52,55,59,61]):
 t=np.arange(2*R)/R
 s=int((22.48+i/4)*R)
 x=2*np.pi*440*2**((key-69)/12)*t
 env=np.exp(-t*2.15)*(1-np.exp(-35*t))
 y=env*(np.sin(x)+.22*np.sin(2.003*x)+.14*np.sin(3*x))
 a[s:s+len(t)]+=y[:,None]*np.array([.16,.10] if i%2 else [.10,.16])
for s,key in [(22.55,38),(24.55,35),(26.55,31),(28.55,33)]:
 t=np.arange(3*R)/R
 x=2*np.pi*440*2**((key-69)/12)*t
 y=np.sin(t*np.pi/3)**2*(np.sin(x)*.21+np.sin(3*x)*.07)
 k=round(s*R);a[k:k+len(t)]+=y[:,None]
for j in range(2):
 t=np.arange(4*R)/R
 x=np.cumsum(2*np.pi/R*(150+110*j+60*np.sin(t*1.36)+2*np.sin(t*13)))
 k=round((23.2+2.4*j)*R)
 a[k:k+len(t)]+=(np.sin(x)*np.sin(t*np.pi/4)**3)[:,None]*np.array([.085,.045] if not j else [.035,.077])
a*=np.interp(np.arange(len(a))/R,[0,.12,39.7,41.83],[0,1,1,0])[:,None]
a=np.tanh(1.55*a);a*=.89/np.abs(a).max()
a=sosfilt(butter(6,10000,fs=R,output='sos'),a,axis=0)
with wave.open('assets/score.wav','wb') as w:
 w.setparams((2,2,R//2,0,'NONE',''));w.writeframes((a[::2]*32767).astype('<i2').tobytes())
