import { definePixels } from "@foxworth/superimg/pixel";

// Prepared geometry is shared across frames. Each sample overwrites the entire index plane.
export const width = 320, height = 180, length = width * height, frames = 240;
const { sin, cos, floor, abs, sqrt, exp, PI } = Math;
const turn = 2 * PI;
function random(seed) {
  return () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
}
function ramp(colors) {
  const stops = colors.split(" ").map(hex => hex.match(/../g).map(x => parseInt(x, 16)));
  return Uint8Array.from({ length: 1024 }, (_, i) => {
    if (i % 4 === 3) return 255;
    const k = (i >> 2) / 255 * (stops.length - 1), j = Math.min(stops.length - 2, floor(k));
    return Math.round(stops[j][i % 4] * (1 - k + j) + stops[j + 1][i % 4] * (k - j));
  });
}
function dot(a, x, y, c) {
  x = Math.round(x); y = Math.round(y);
  if (x >= 0 && y >= 0 && x < width && y < height) a[y * width + x] = c;
}
function coast() {
  const rand = random(23), sky = new Uint8Array(length);
  const noise = Float32Array.from(sky, () => rand() - .5);
  const horizon = 106;
  for (let x = 0; x < width; x++) {
    let ridge = 0;
    for (let y = 0; y < horizon; y++) {
      const i = y * width + x;
      const r = Math.hypot(x - 201, y - 78);
      let c = 58 + y * 1.38 + 34 * exp(-r / 50);
      if (r < 34 && !(y > 79 && y % 5 === 0)) c = 255 - Math.max(0, y - 60) * .63;
      if (rand() < .004 && y < 46) c += 75;
      sky[i] = Math.min(255, c + noise[i] * 6);
    }
    for (let j = 0; j < 3; j++) {
      ridge = floor(89 + j * 6 + 9 * sin(x * .03 + j) + 4 * sin(x * .077 + 2*j) + 2 * sin(x * .23) + rand()*2 + 18*exp(-((x-202)**2)/2600));
      for (let y = ridge; y < horizon; y++) sky[y * width + x] = 97 - j * 23 + floor((y-ridge)*.75);
    }
  }
  // Rock shelf, pine silhouettes and lantern tower.
  const land = new Uint8Array(length);
  for (let x = 0; x < 133; x++) {
    const top = floor(81 + x*.24 + 6*sin(x*.08) + 3*sin(x*.21) + rand()*3 + Math.max(0,x-100)*.65);
    const bottom = 154 - x*.19 + 2*sin(x*.33) + rand()*3;
    for (let y = top; y < bottom; y++) land[y*width+x] = 5 + floor(rand()*8 + 8*sin(x*.3+y*.1)**4);
    if (x < 51 && rand() < .39) {
      const h = floor(12+rand()*36);
      for(let y=0;y<h;y++) for(let dx=-floor(y*.14);dx<=y*.14;dx++)
        if (!dx || rand()>.23) dot(land,x+dx,top-h+y,4);
    }
  }
  for(let y=51;y<109;y++) for(let x=-11;x<=11;x++){
    const w = y<57 ? y-50 : y<64 ? 5 : y<67 ? 8 : 4+(y-67)*.086;
    if(abs(x)<=w) dot(land,77+x,y,y>=57&&y<64&&x%4 ? 255 : y>66&&x>1 ? (y>76&&y<84?117:185) : 16);
  }
  return (t, a) => {
    a.set(sky);
    for(let y=horizon;y<height;y++) {
      const d=y-horizon, phase=t*3+y*2.4;
      for(let x=0;x<width;x++) {
        const i=y*width+x;
        const wave=sin(x*.123+phase+sin(y*4+t*2))+.55*sin(x*.37-y*1.3+t*5)+noise[i]*.5;
        const light=exp(-((x-201+wave*11)**2)/(400+d*16));
        a[i]=Math.min(255, 84-d*.74+wave*14+light*(wave>.24?172:66)+(wave>1.33?38:0));
      }
    }
    for(let i=0;i<length;i++) if(land[i]) a[i]=land[i];
    for(let x=83;x<185;x++) {
      const r=x-83, f= .5+.5*cos(t);
      for(let y=0;y<78;y++) if(abs(y-60-r*(.2*sin(t)-.09)) < 1+r*.095)
        a[y*width+x]=Math.min(255,a[y*width+x]+(1-r/102)*f*87);
    }
    for(let j=0;j<7;j++) {
      const x=(t/turn*360+j*11)%360-20, y=35+7*sin(t+j*.6)+j*1.8;
      for(let dx=-3;dx<=3;dx++) dot(a,x+dx,y-abs(dx)*(.3+.5*cos(t*10+j)),14);
    }
  };
}

function galaxy() {
  const rand=random(99);
  const stars=Array.from({length:1000},()=>[floor(rand()*length),rand()*turn,rand()**5]);
  const dust=Array.from({length:48000},(_,i)=>{
    const r=rand()**1.45*155, b=(i%3)*turn/3+4.6*Math.log(1+r/24)+(rand()+rand()-1)*.83;
    return [r*cos(b),r*sin(b), (rand()+rand()-1)*(4+15*exp(-r/38)),rand()**4];
  });
  const density = new Float32Array(length);
  return (t,a) => {
    density.fill(0);
    const tilt=.48+.19*sin(t), c=cos(t), s=sin(t);
    for(const [u,v,z,l] of dust) {
      const x=u*c-v*s, y=(u*s+v*c)*tilt+z;
      const px=Math.round(160+x*.966+y*.259), py=Math.round(90+y*.966-x*.259);
      if(px<1||px>=319||py<1||py>=179) continue;
      const i=py*width+px;
      density[i]+=12+65*l;
      density[i-1]+=7; density[i+1]+=7; density[i-width]+=7; density[i+width]+=7;
    }
    for(let i=0;i<length;i++) {
      const x=i%width-160, y=floor(i/width)-90;
      a[i]=Math.min(255, 4+45*exp(-x*x/14000-y*y/4000)+220*(1-exp(-density[i]/125)));
    }
    for(const [i,b,l] of stars) {
      const v=l*(145+58*cos(t*2+b));
      a[i]=Math.min(255,a[i]+v+14);
      if(v>177) for(const d of [-1,1,-width,width]) if(i+d>=0&&i+d<length) a[i+d]=Math.max(91,a[i+d]);
    }
  };
}

function braid() {
  const rand=random(62);
  // Stable grain identities on a trefoil tube with a helical inlay.
  const grains=Array.from({length:46000},()=>{
    const u=rand()*turn, v=rand()*turn;
    const x=sin(u)+2*sin(2*u), y=cos(u)-2*cos(2*u), z=-sin(3*u);
    const dx=cos(u)+4*cos(2*u), dy=-sin(u)+4*sin(2*u), dz=-3*cos(3*u);
    const h=sqrt(dx*dx+dy*dy), m=sqrt(h*h+dz*dz);
    const nx=-dy/h*cos(v)-dx*dz/(h*m)*sin(v), ny=dx/h*cos(v)-dy*dz/(h*m)*sin(v), nz=h/m*sin(v);
    const r=10+rand()*1.8;
    return [x*20+nx*r,y*20+ny*r,z*20+nz*r,nx,ny,nz,cos(12*u+3*v)>.73,rand(),rand()*turn];
  });
  const depth=new Float32Array(length);
  return (t,a)=>{
    a.fill(3); depth.fill(-Infinity);
    const c=cos(t),s=sin(t), tilt=.44*sin(t*2), q=cos(tilt),p=sin(tilt);
    for(const [x,y,z,nx,ny,nz,inlay,l,b] of grains) {
      const drift=l**16*(1-cos(t))*18;
      const X=x*c+z*s,Y=y*q-(z*c-x*s)*p,Z=y*p+(z*c-x*s)*q;
      const px=Math.round(160+X+drift*sin(b+t)),py=Math.round(98+Y+drift*cos(b+t));
      if(px<0||px>=width||py<0||py>=height) continue;
      const i=py*width+px;
      if(Z<depth[i]) continue;
      depth[i]=Z;
      const light=-(nx*c+nz*s)*.45-ny*.55+(nz*c-nx*s)*.65;
      a[i]=Math.min(255,(inlay?105:37)+Math.max(0,light)*129+32*l+Z*.37);
    }
  };
}

export const studies=[
  ["Headland",coast,"080f24 222145 51366c ae5575 f37c62 ffb56b fff3b2","021824 103755 235877 388797 6cc3bb ade3cf fbf2c5"],
  ["Spiral arms",galaxy,"040718 101841 433c92 8462c5 e683b9 ffb990 fff6d4","020f17 06273c 075269 12868b 68ccb7 d5f0cc fffff5"],
  ["Trefoil",braid,"09091a 47203c 9c3c3e e26a37 ffab54 ffdca0 fffff1","030920 10335b 155fa4 238cc9 5dccf2 acefed ffffff"],
].map(([name, prepare, warm, cool]) => {
  const program = definePixels({
    width, height, palette: ramp(warm), prepare,
    sampleInto({ frame, data }, render) {
      render((frame % frames) / frames * turn, data);
    },
  });
  return { name, program, palettes: [program.palette, ramp(cool)] };
});
