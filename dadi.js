// Dadi 3D del Tavolo: poliedri veri disegnati con WebGL, senza librerie esterne.
//  - la forma: facce, spigoli smussati e numeri incisi (la rugosità dell'incisione viene da un atlante disegnato qui)
//  - il materiale: resina, gemma (la luce attraversa davvero il dado), metallo, osso, legno, marmo, fiamma, nebulosa…
//  - il lancio: una piccola simulazione con gravità, rimbalzi, attrito e urti fra dadi. Il risultato lo decide il server:
//    la simulazione gira prima, si guarda su quale faccia si ferma e il dado parte ruotato in modo che lì ci sia il numero giusto.
// Uso (tavolo.js): __dadi.lancia(box, dadi, opzioni) → false se il WebGL non c'è; __dadi.ritratto(f, v, stile, px) → immagine.
(() => {
  'use strict';
  const PI = Math.PI, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), liscio = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

  /* ---------- vettori, matrici 3×3 (per colonne) e quaternioni [x, y, z, w] ---------- */
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], per = (a, k) => [a[0] * k, a[1] * k, a[2] * k], lung = a => Math.hypot(a[0], a[1], a[2]);
  const nor = a => { const l = lung(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, lungo = (a, n) => nor(add(a, n, -dot(a, n)));
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qnor = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map(x => x / l); }, qasse = (n, a) => { const s = Math.sin(a / 2); return [n[0] * s, n[1] * s, n[2] * s, Math.cos(a / 2)]; };
  const qrot = (q, v) => { const t = per(cross(q, v), 2), c = cross(q, t); return [v[0] + q[3] * t[0] + c[0], v[1] + q[3] * t[1] + c[1], v[2] + q[3] * t[2] + c[2]]; };
  const qmescola = (a, b, k) => { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1; return qnor(a.map((x, i) => x * (1 - k) + b[i] * s * k)); };
  // la rotazione più corta che porta il versore a su b
  const qfra = (a, b) => { const d = dot(a, b); if (d < -0.9999) return qasse(nor(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), PI); const c = cross(a, b); return qnor([c[0], c[1], c[2], 1 + d]); };
  const qmat = q => { const a = qrot(q, [1, 0, 0]), b = qrot(q, [0, 1, 0]), c = qrot(q, [0, 0, 1]); return [...a, ...b, ...c]; };
  const mmul = (A, B) => { const r = []; for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) r.push(A[i] * B[c * 3] + A[3 + i] * B[c * 3 + 1] + A[6 + i] * B[c * 3 + 2]); return r; };
  const mvec = (A, v) => [A[0] * v[0] + A[3] * v[1] + A[6] * v[2], A[1] * v[0] + A[4] * v[1] + A[7] * v[2], A[2] * v[0] + A[5] * v[1] + A[8] * v[2]];
  // porta la terna (n, su) sulla terna (n2, su2)
  const terna = (n, su, n2, su2) => { const a = [n, su, cross(n, su)], b = [n2, su2, cross(n2, su2)], r = []; for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) r.push(b[0][i] * a[0][c] + b[1][i] * a[1][c] + b[2][i] * a[2][c]); return r; };

  /* ---------- le forme ---------- */
  const F = (1 + Math.sqrt(5)) / 2;
  const cicli = L => L.flatMap(([a, b, c]) => [[a, b, c], [b, c, a], [c, a, b]]), segni = (a, b) => [[a, b], [a, -b], [-a, b], [-a, -b]];
  // misura: quanto è grande rispetto al d20; et: mezzo lato del riquadro col numero; giù: di quanto il numero scende verso la punta
  const VERTICI = {
    4: { v: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], misura: 1.18, et: 0.33 },
    6: { v: [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x, y, z]))), misura: 1.12, et: 0.6 },
    8: { v: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], misura: 1.04, et: 0.47 },
    10: { v: [[0, 0, 0.9945], [0, 0, -0.9945], ...Array.from({ length: 10 }, (_, i) => [Math.cos(i * PI / 5), Math.sin(i * PI / 5), i % 2 ? -0.105 : 0.105])], misura: 1.03, et: 0.41 },
    12: { v: [...[-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x, y, z]))), ...cicli(segni(1 / F, F).map(([a, b]) => [0, a, b]))], misura: 1.02, et: 0.47 },
    20: { v: cicli(segni(1, F).map(([a, b]) => [0, a, b])), misura: 1.04, et: 0.35 }
  };
  const forme = {};
  function forma(f) {
    if (forme[f]) return forme[f];
    const d = VERTICI[f], R = Math.max(...d.v.map(lung)), V = d.v.map(v => per(v, 1 / R)), facce = [];
    for (let i = 0; i < V.length; i++) for (let j = 0; j < V.length; j++) for (let k = 0; k < V.length; k++) {
      if (i >= j || i >= k || j === k) continue;
      const n = nor(cross(add(V[j], V[i], -1), add(V[k], V[i], -1))), h = dot(n, V[i]);
      if (!(h > 0.05) || V.some(v => dot(v, n) > h + 1e-3) || facce.some(x => dot(x.n, n) > 0.999)) continue;
      const u = lungo(add(V[i], n, -h), n), w = cross(n, u);
      const giro = V.map((v, q) => [v, q]).filter(([v]) => dot(v, n) > h - 1e-3).map(([v, q]) => [Math.atan2(dot(v, w), dot(v, u)), q]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      facce.push({ n, h, giro });
    }
    for (const x of facce) {
      x.c = per(x.n, x.h);
      const P = x.giro.map(i => V[i]);
      if (f === 6) x.su = P.map((p, i) => lungo(add(p, P[(i + 1) % 4]), x.n));
      // nel d10 il numero sta dritto con la punta lunga in basso
      else if (f === 10) { const polo = P.find(p => Math.abs(p[2]) > 0.9), alto = P.find(p => p !== polo && Math.abs(dot(add(p, polo, -1), add(p, polo, -1)) - Math.max(...P.map(q => dot(add(q, polo, -1), add(q, polo, -1))))) < 1e-6); x.su = [nor(add(alto, polo, -1))]; const altri = P.filter(p => p !== polo && p !== alto); x.c = add(per(add(altri[0], altri[1]), 0.5), x.su[0], -0.14); }
      else x.su = P.map(p => lungo(p, x.n));
    }
    // come si appoggia: per tutti conta la faccia in alto, per il d4 la punta
    const cime = f === 4 ? V.map(v => { const n = nor(v); return { n, su: facce.filter(x => dot(x.n, n) > 0).map(x => per(lungo(x.n, n), -1)) }; }) : facce;
    return forme[f] = { f, V, facce, cime, ri: facce[0].h, misura: d.misura, et: d.et };
  }
  // la disposizione dei numeri: facce opposte che sommano sempre uguale e vicini lontani fra loro, come nei dadi veri
  const ordini = {};
  function ordine(f) {
    if (ordini[f]) return ordini[f];
    const { facce } = forma(f), n = facce.length; if (f === 4) return ordini[f] = [0, 1, 2, 3];
    const opp = facce.map(a => facce.findIndex(b => dot(a.n, b.n) < -0.999)), sopra = facce.map((_, i) => i).filter(i => i < opp[i]);
    const vicini = facce.map((a, i) => facce.map((b, j) => j).filter(j => j !== i && a.giro.filter(q => facce[j].giro.includes(q)).length > 1));
    let h = 11, best = null, voto = -1; const r = () => (h = (h * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let t = 0; t < 400; t++) {
      const co = sopra.map((_, i) => i).sort(() => r() - 0.5), o = [];
      sopra.forEach((fa, i) => { const x = r() < 0.5 ? co[i] : n - 1 - co[i]; o[fa] = x; o[opp[fa]] = n - 1 - x; });
      const d = o.map((x, i) => Math.min(...vicini[i].map(j => Math.abs(o[j] - x)))), m = Math.min(...d) * 100 + d.reduce((a, b) => a + b, 0);
      if (m > voto) voto = m, best = o;
    }
    return ordini[f] = best;
  }

  /* ---------- i programmi della scheda grafica ---------- */
  const PROIEZIONE = `uniform vec3 uCam;uniform vec2 uWH;
vec4 proietta(vec3 p){float s=uCam.z/(uCam.z-p.z);vec2 q=uCam.xy+(p.xy-uCam.xy)*s;return vec4(q/uWH*2.-1.,-p.z/3000.,1.);}`;
  const VS = `attribute vec3 aV,aN,aT;attribute vec2 aU;attribute vec2 aC;uniform mat3 uM;uniform vec3 uPos;uniform float uR,uTondo,uRi;
varying vec3 vP,vN,vT;varying vec2 vU,vC;varying float vZ;${PROIEZIONE}
void main(){vec3 p=aV*(1.-uTondo/uRi)+aN*uTondo;vP=p;vN=aN;vT=aT;vU=aU;vC=aC;vec3 w=uPos+uM*p*uR;vZ=w.z/uR;gl_Position=proietta(w);}`;
  const PIANI = `uniform vec3 uN[20];uniform float uRi;uniform mat3 uM;`;
  const FS = fx => `#define FX ${fx}
precision highp float;varying vec3 vP,vN,vT;varying vec2 vU,vC;varying float vZ;${PIANI}
uniform sampler2D uTx;uniform vec3 uVista,uA,uB,uC,uI;uniform float uOro,uOp,uSpento,uFilo,uTempo,uSeme;
const vec3 L=vec3(-.46,.52,.72);
float h31(vec3 p){p=fract(p*vec3(.1031,.1030,.0973)+.11);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
vec3 h33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973)+.17);p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
float rum(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float nuv(vec3 p){return rum(p)*.52+rum(p*2.03+7.)*.27+rum(p*4.1+3.)*.14+rum(p*8.3)*.07;}
float riq(vec3 d,vec3 c,vec3 u,float w,float h,float s){float z=dot(d,c);if(z<=.02)return 0.;vec3 v=cross(c,u);float a=abs(dot(d,u))/z,b=abs(dot(d,v))/z;return (1.-smoothstep(w-s,w+s,a))*(1.-smoothstep(h-s,h+s,b));}
// la stanza che si riflette nel dado: una finestra grande in alto a sinistra, una lama di luce a destra, le candele in basso
vec3 stanza(vec3 d,float r){float s=.05+r*.8,k=1./(1.+r*2.6);
vec3 c=mix(vec3(.075,.06,.055),vec3(.30,.32,.38),smoothstep(-.25,1.,d.z));
float az=atan(d.y,d.x);c+=mix(vec3(.95,.70,.46),vec3(.62,.74,1.),.5+.5*d.x)*exp(-abs(d.z-.05)*2.)*(.34+.24*sin(az*3.+.6)+.13*sin(az*7.+2.));
c+=vec3(1.,.95,.86)*4.6*k*riq(d,normalize(vec3(-.48,.50,.72)),normalize(vec3(.72,.69,0.)),.42,.30,s);
c+=vec3(.72,.84,1.)*2.6*k*riq(d,normalize(vec3(.80,.16,.56)),normalize(vec3(-.2,.98,0.)),.62,.10,s);
c+=vec3(1.,.62,.28)*1.7*k*riq(d,normalize(vec3(.12,-.86,.42)),vec3(1.,0.,0.),.75,.12,s);
c+=vec3(1.,.97,.92)*1.1*k*riq(d,normalize(vec3(.05,.30,.95)),normalize(vec3(1.,.25,0.)),.50,.07,s);
return c;}
float ggx(vec3 N,vec3 V,float r){vec3 H=normalize(normalize(L)+V);float a=r*r,n=max(dot(N,H),0.),d=n*n*(a*a-1.)+1.;return a*a/(3.1416*d*d)*max(dot(N,normalize(L)),0.);}
float esci(vec3 p,vec3 d,out vec3 n,out float sp){float t=9.,t2=9.;n=vec3(0.,0.,1.);for(int i=0;i<20;i++){float k=dot(uN[i],d);if(k>1e-3){float x=(uRi-dot(uN[i],p))/k;if(x<t){t2=t;t=x;n=uN[i];}else if(x<t2&&x>t+1e-4)t2=x;}}sp=1.-smoothstep(.02,.075,t2-t);return max(t,0.);}
#if FX==1
// la luce che entra nella gemma, rimbalza sulle facce interne e perde colore strada facendo
vec3 gemma(vec3 P,vec3 V,vec3 N){vec3 d=refract(-V,N,1./1.62),p=P,T=vec3(1.),c=vec3(0.),n;float sp;vec3 sig=-log(max(uB,vec3(.010)))*.80;
for(int b=0;b<4;b++){float t=esci(p,d,n,sp);p+=d*t;T*=exp(-sig*t);if(b<2)c+=T*sp*uA*.22;vec3 r=refract(d,-n,1.62);
if(dot(r,r)>.001){vec3 w=uM*r;vec3 e=stanza(w,.22)+vec3(.95,.90,.82)*pow(smoothstep(.45,-.95,w.z),1.6);c+=T*e*.9;T*=.22;}
d=reflect(d,n);}
return c+T*stanza(uM*d,.5)+uA*.05;}
#endif
void main(){
vec2 u=clamp(vU,-1.,1.)*.5+.5;float cella=max(floor(vC.x+.5),0.);vec2 q=vec2(mod(cella,8.),floor((cella+.5)/8.));
vec4 t0=texture2D(uTx,(q+vec2(u.x,1.-u.y))/8.);vec2 e=vec2(.012,0.);
float dx=texture2D(uTx,(q+vec2(u.x+e.x,1.-u.y))/8.).a-texture2D(uTx,(q+vec2(u.x-e.x,1.-u.y))/8.).a;
float dy=texture2D(uTx,(q+vec2(u.x,1.-u.y-e.x))/8.).a-texture2D(uTx,(q+vec2(u.x,1.-u.y+e.x))/8.).a;
float su=step(-.5,vC.x)*step(abs(vU.x),.985)*step(abs(vU.y),.985);
float ink=su*smoothstep(.32,.68,t0.r);
vec3 N=normalize(vN),Nf=N;
// distanza dallo spigolo più vicino: filetto inciso, usura e ombra nelle pieghe
float bordo=1.;for(int i=0;i<20;i++){float k=dot(uN[i],Nf);bordo=min(bordo,(uRi-dot(uN[i],vP))/sqrt(max(1.-k*k,1e-4))+step(.995,k)*9.);}bordo*=step(-.5,vC.x);
float filo=0.;if(uFilo>0.&&vC.x>-.5){float a=bordo-uFilo;filo=1.-smoothstep(.010,.020,abs(a));ink=max(ink,filo);}
if(su>.5){vec3 T=normalize(vT),B=cross(N,T);N=normalize(N+(T*dx+B*dy)*1.15);}
vec3 V=normalize(uVista*uM-vP);
vec3 P=vP+uSeme;vec3 alb=uB,emi=vec3(0.);float ru=.16,met=0.,coat=1.,pel=0.;vec3 dentro=vec3(0.);
vec3 di=refract(-V,Nf,1./1.45);

#if FX==0
{float n=nuv(P*1.7+nuv(P*1.3)*2.2);alb=mix(uC,uB,smoothstep(.22,.55,n));alb=mix(alb,uA,smoothstep(.60,.86,n)*.55);pel=.25;}
#elif FX==2
{float n=nuv(P*3.);alb=mix(uB,uA,.35+.3*n);met=1.;ru=.20+.22*nuv(P*6.+4.);N=normalize(N+(vec3(rum(P*5.),rum(P*5.+9.),rum(P*5.+17.))-.5)*.10+(vec3(rum(P*38.),rum(P*38.+9.),rum(P*38.+17.))-.5)*.035);
alb=mix(alb,uC,.55*smoothstep(.50,.72,nuv(P*2.2+5.))*(1.-smoothstep(.02,.16,bordo)*.35));alb=mix(alb,uA*1.08,vC.y*.75);coat=0.;}
#elif FX==3
{float n=nuv(P*vec3(3.,3.,9.));alb=mix(uB*vec3(.80,.74,.62),uB*vec3(1.,.96,.86),smoothstep(.2,.7,n));alb=mix(alb,uC,.75*smoothstep(.48,.78,nuv(P*2.4+3.)));float po=smoothstep(.80,.9,rum(P*24.+nuv(P*7.)*5.));alb*=1.-.26*po;N=normalize(N+(vec3(rum(P*30.),rum(P*30.+5.),rum(P*30.+11.))-.5)*.07);ru=.42;coat=.55;pel=.5;alb=mix(alb,uA,vC.y*.4);}
#elif FX==4
{vec3 w=P*mat3(.94,.20,-.28,-.17,.98,.12,.30,-.07,.95);w.xy+=(vec2(nuv(vec3(w.xy*1.1,w.z*.35)),nuv(vec3(w.xy*1.1+5.,w.z*.35)))-.5)*.55;float r=length(w.xy-vec2(1.5,1.1))*8.5;float a=fract(r),an=smoothstep(0.,.8,a)*(1.-smoothstep(.88,1.,a));float fib=nuv(vec3(w.xy*26.,w.z*1.6)),po=smoothstep(.62,.80,rum(vec3(w.xy*58.,w.z*3.4)));
alb=mix(uA,uB,.35+.45*an);alb=mix(alb,uC,.34*an*an+.24*smoothstep(.4,.75,fib));alb=mix(alb,uC*.7,po*.45);N=normalize(N+vec3(fib-.5+po*.3)*vec3(1.,-1.,.2)*.05);ru=.30;coat=.8;pel=.2;}
#elif FX==5
{vec3 w=P*1.6+vec3(nuv(P*1.9),nuv(P*1.9+5.),nuv(P*1.9+11.))*1.9;float v1=1.-abs(rum(w*1.25)*2.-1.),v2=1.-abs(rum(w*2.9+8.)*2.-1.);alb=mix(uB,uA,nuv(P*2.2));alb=mix(alb,uC*.62,smoothstep(.92,1.,v1)*.75);alb=mix(alb,uC*.8,smoothstep(.95,1.,v2)*.35);alb=mix(alb,vec3(.62,.42,.16),smoothstep(.986,1.,v1)*.6);ru=.10;pel=.45;}
#elif FX==6||FX==8||FX==9
{
 vec3 p=vP;vec3 acc=vec3(0.);float T=1.;
 for(int i=0;i<7;i++){p+=di*.19;if(dot(p,p)>1.1)break;
#if FX==6
  {vec3 w=p*2.3+uSeme;w.z-=uTempo*.55;w+=nuv(w*1.1)*1.5;float f=pow(smoothstep(.36,.78,nuv(w)),1.6);vec3 co=mix(uC,uB,smoothstep(0.,.45,f));co=mix(co,uA*1.4,smoothstep(.45,1.,f));acc+=T*co*(.10+f*1.05)*.52;T*=.86-.25*f;}
#elif FX==8
  {vec3 w=p*1.55+uSeme;w+=nuv(w+uTempo*.03)*1.7;float f=smoothstep(.46,.84,nuv(w)),g=smoothstep(.50,.80,nuv(w*1.3+19.));acc+=T*(uB*f*1.15+uA*g*g*.80+vec3(.10,.55,.85)*f*g*.8+uC*.10)*.42;T*=.90;
   vec3 c=p*(7.+float(i)*1.3)+uSeme,id=floor(c);vec3 h=h33(id+float(i)*17.);float s=length(fract(c)-.2-h*.6);acc+=T*step(.80,h.x)*(.6+.4*sin(uTempo*2.+h.y*40.))*exp(-s*s*150.)*mix(vec3(1.),uA,h.z*.6)*2.6;}
#else
  {vec3 c=p*(8.5+float(i)*1.7)+uSeme,id=floor(c);vec3 h=h33(id+float(i)*13.);vec3 gn=normalize(h33(id+5.)-.5);float s=length(fract(c)-.25-h*.5),k=pow(max(abs(dot(gn,normalize(V+normalize(L)*uM))),0.),22.);vec3 tinta=mix(uA,vec3(1.,.93,.98),h.z);
   acc+=T*step(.42,h.x)*smoothstep(.30,.16,s)*(k*4.2+.10)*tinta;float f=nuv(p*2.+uSeme);acc+=T*mix(uC,uB,f)*.16;T*=.90;}
#endif
 }
 dentro=acc;alb=(FX==9?uB:uC)*.35;ru=.09;}
#elif FX==7
{float f=nuv(P*2.1+nuv(P*1.5-uTempo*.10)*2.);float nv=max(dot(Nf,V),0.);alb=mix(uB,uA,f*.6);emi=mix(uB*.5,uA,smoothstep(.36,.72,f))*(.30+.55*nv)*(.92+.08*sin(uTempo*2.6));ru=.18;pel=.5;}
#endif
// l'incisione: colore dei numeri, dorati se l'inchiostro è oro
float cav=su*t0.a;alb=mix(alb,uI,ink);emi*=1.-ink;emi+=uI*uI*ink*(1.-uOro)*.16;dentro*=1.-ink;
met=mix(met,uOro,ink);ru=mix(ru,mix(.55,.30,uOro),ink);coat*=1.-ink*.9;
vec3 Nw=uM*N,Vw=uM*V,Nfw=uM*Nf;vec3 Rw=reflect(-Vw,Nw);float nv=clamp(dot(Nw,Vw),0.,1.);
float ao=mix(.42,1.,smoothstep(-.1,1.05,vZ))*mix(1.,.80,cav*(1.-ink*.5));
float kd=max(dot(Nw,normalize(L)),0.),av=max((dot(Nw,normalize(L))+.45)/1.45,0.);
vec3 luce=vec3(1.24,1.15,1.02)*mix(kd,av,pel)+mix(vec3(.20,.155,.13),vec3(.42,.45,.53),Nw.z*.5+.5);
vec3 F0=mix(vec3(.045),alb,met);vec3 Fr=F0+(max(vec3(1.-ru),F0)-F0)*pow(1.-nv,5.);
vec3 col;
#if FX==1
{vec3 g=gemma(vP,V,Nf);col=mix(g*1.12,alb*luce*(1.-met)+stanza(Rw,ru)*Fr*2.2*met,ink);float f=.05+.95*pow(1.-max(dot(Nfw,Vw),0.),5.);col+=stanza(reflect(-Vw,normalize(mix(Nw,Nfw,.4))),.03)*f*1.15*(1.-ink)+vec3(1.,.97,.9)*ggx(Nw,Vw,.13)*.05;col+=uA*vC.y*.12;col*=mix(.8,1.,ao);}
#else
{col=alb*(1.-met)*luce*ao;col+=stanza(Rw,ru)*Fr*mix(coat*.72,1.35,met)*mix(.55,1.,ao);col+=vec3(1.,.95,.86)*ggx(Nw,Vw,ru+.06)*Fr*mix(.9,1.2,met);
 if(coat>.4)col+=vec3(1.)*vC.y*.05;col+=(dentro*1.25+emi)*mix(.7,1.,ao);}
#endif
col*=mix(1.,.86,(1.-smoothstep(0.,.045,bordo))*step(-.5,vC.x)*(1.-met));
col=col*(1.+col*.10)/(1.+col*.62);col=pow(max(col,0.),vec3(1./2.2));
float g=dot(col,vec3(.3,.6,.1));col=mix(col,vec3(g)*.72,uSpento);
gl_FragColor=vec4(col*uOp,uOp);}`;
  // l'ombra: per ogni punto della mappa si guarda se la luce passa dal poliedro; più il dado è alto più è sfumata
  const VSO = `attribute vec2 aQ;uniform vec3 uPos;uniform float uR;varying vec2 vQ;${PROIEZIONE}
void main(){float z=uPos.z/uR;vec2 c=vec2(.32,-.36)*z;vQ=c+aQ*(2.5+z*.6);gl_Position=proietta(vec3(uPos.xy+vQ*uR,0.));}`;
  const FSO = `precision highp float;varying vec2 vQ;${PIANI}uniform vec3 uPos,uAlone;uniform float uR,uOp,uCaus;
float taglia(vec3 o,vec3 d){float a=-9.,b=9.;for(int i=0;i<20;i++){float k=dot(uN[i],d),x=uRi-dot(uN[i],o);if(abs(k)<.002)k=.002;x/=k;if(k>0.)b=min(b,x);else a=max(a,x);}return b-a;}
void main(){float z=uPos.z/uR;vec3 o=vec3(vQ,-z)*uM;float s=0.,gr=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5)*6.28;
for(int i=0;i<14;i++){float f=float(i),q=sqrt((f+.5)/14.)*.30,g=f*2.39996+gr;s+=smoothstep(0.,.5,taglia(o,normalize(vec3(-.46+cos(g)*q,.52+sin(g)*q,1.25))*uM));}
s/=14.;float a=s*.62/(1.+max(z-.8,0.)*.42);
// il buio stretto dove il dado tocca la mappa
float p=length(vQ)-1.;for(int i=0;i<20;i++){p=max(p,dot(uN[i],o)-uRi);}float c=.5*exp(-max(p,0.)*6.5)*(1.-smoothstep(.75,1.45,length(vQ)));a=1.-(1.-a)*(1.-c);
float d=length(vQ-vec2(.32,-.36)*z*.9);vec3 al=uAlone*(exp(-d*d*.95)*.9*(1.-uCaus)+uCaus*s*exp(-d*d*2.2)*.75)/(1.+max(z-.8,0.)*.5);
float sf=1.-smoothstep(.80,1.,length(vQ-vec2(.32,-.36)*z)/(2.5+z*.6));a*=sf;gl_FragColor=vec4(al*uOp*sf,a*uOp*(1.-uCaus*.18));}`;

  /* ---------- stato della scheda grafica: si prepara al primo uso ---------- */
  let G = null, spento = false;
  // i programmi si compilano in sottofondo: finché non sono pronti non si chiede niente alla scheda grafica, per non bloccare la pagina
  function compila(gl, vs, fs) {
    const p = gl.createProgram(), sh = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([t, x]) => { const o = gl.createShader(t); gl.shaderSource(o, x); gl.compileShader(o); gl.attachShader(p, o); return o; });
    gl.linkProgram(p); return { p, sh, u: null, a: null };
  }
  function fatto(g, P) {
    if (P.u) return true;
    const gl = g.gl; if (g.par && !gl.getProgramParameter(P.p, g.par.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(P.p, gl.LINK_STATUS)) { if (!gl.isContextLost()) { console.warn('dadi:', P.sh.map(o => gl.getShaderInfoLog(o)).join(' '), gl.getProgramInfoLog(P.p)); spento = true; } return false; }
    P.u = {}; P.a = {};
    for (let i = 0, n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS); i < n; i++) { const x = gl.getActiveUniform(P.p, i).name; P.u[x.replace('[0]', '')] = gl.getUniformLocation(P.p, x); }
    for (let i = 0, n = gl.getProgramParameter(P.p, gl.ACTIVE_ATTRIBUTES); i < n; i++) { const x = gl.getActiveAttrib(P.p, i).name; P.a[x] = gl.getAttribLocation(P.p, x); }
    return true;
  }
  const diFx = (g, fx) => g.dadi[fx] || (g.dadi[fx] = compila(g.gl, VS, FS(fx)));
  const prontoFx = (g, fx) => fatto(g, g.ombra) && fatto(g, diFx(g, fx));
  const CELLA = 256;
  function avvia() {
    if (G && !G.gl.isContextLost()) return G;
    if (spento) return null;
    try {
      const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true'); cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
      const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) { spento = true; return null; }
      const g = { cv, gl, par: gl.getExtension('KHR_parallel_shader_compile'), dadi: [], ombra: compila(gl, VSO, FSO), maglie: new Map(), celle: new Map(), scala: 1, carattere: false };
      g.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, g.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      g.tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, g.tx); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE_ALPHA, CELLA * 8, CELLA * 8, 0, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, new Uint8Array(CELLA * CELLA * 128));
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (G === g) { ferma(); ritratti.clear(); caldo = null; G = null; } });
      return G = g;
    } catch (e) { console.warn(e); spento = true; return null; }
  }
  // un numero nell'atlante: nel primo canale il segno netto, nel secondo lo stesso segno sfumato (la profondità dell'incisione)
  function cella(g, testo) {
    if (g.celle.has(testo)) return g.celle.get(testo);
    const i = g.celle.size < 64 ? g.celle.size : (() => { const [k, n] = [...g.celle].find(([k]) => !/^(\d|1\d|20|[1-9]0|00)\.?$/.test(k)) || [...g.celle][0]; g.celle.delete(k); g.maglie.clear(); return n; })();
    g.celle.set(testo, i);
    const c = document.createElement('canvas'); c.width = c.height = CELLA; const x = c.getContext('2d', { willReadFrequently: true });
    const punto = testo.endsWith('.'), t = punto ? testo.slice(0, -1) : testo, car = p => `700 ${p}px Cinzel, "Palatino Linotype", Georgia, serif`;
    x.font = car(200); let w = x.measureText(t).width; const px = Math.min(200, 200 * 214 / w); x.font = car(px); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    const m = x.measureText(t), su = m.actualBoundingBoxAscent, giu = m.actualBoundingBoxDescent, y = CELLA / 2 + (su - giu) / 2 - (punto ? 10 : 0);
    x.fillText(t, CELLA / 2, y); x.lineWidth = px * 0.018; x.strokeStyle = '#fff'; x.strokeText(t, CELLA / 2, y);
    // 6 e 9 si riconoscono dalla lineetta sotto
    if (punto) x.fillRect(CELLA / 2 - 34, y + giu + 14, 68, 11);
    const d = x.getImageData(0, 0, CELLA, CELLA).data; let a = new Float32Array(CELLA * CELLA), b = new Float32Array(CELLA * CELLA);
    for (let k = 0; k < a.length; k++) a[k] = d[k * 4 + 3];
    const r = 4;
    for (let giro = 0; giro < 2; giro++) for (const [pa, pb] of [[1, CELLA], [CELLA, 1]]) {
      for (let q = 0; q < CELLA; q++) { let s = 0; for (let k = -r; k < CELLA; k++) { s += k + r < CELLA ? a[q * pb + (k + r) * pa] : 0; if (k - r - 1 >= 0) s -= a[q * pb + (k - r - 1) * pa]; if (k >= 0) b[q * pb + k * pa] = s / (2 * r + 1); } }
      [a, b] = [b, a];
    }
    const o = new Uint8Array(CELLA * CELLA * 2); for (let k = 0; k < a.length; k++) { o[k * 2] = d[k * 4 + 3]; o[k * 2 + 1] = a[k]; }
    const gl = g.gl; gl.bindTexture(gl.TEXTURE_2D, g.tx); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, i % 8 * CELLA, (i >> 3) * CELLA, CELLA, CELLA, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, o); g.sporca = true;
    return i;
  }
  // la maglia di un dado con le sue etichette (una per faccia; per il d4 una per punta)
  function maglia(g, f, etichette) {
    const k = f + '|' + etichette.join(','); if (g.maglie.has(k)) return g.maglie.get(k);
    const celle = etichette.map(t => t ? cella(g, t) : -1);
    if (g.maglie.has(k)) return g.maglie.get(k);
    const S = forma(f), { V, facce } = S, out = [];
    const metti = (v, n, t, u, c, e) => out.push(...v, ...n, ...t, ...u, c, e);
    facce.forEach((x, i) => {
      const P = x.giro.map(j => V[j]), punto = (p, o, d, su, c) => { const q = add(p, o, -1); metti(p, x.n, d, [dot(q, d) / S.et, dot(q, su) / S.et], c, 0); };
      if (f === 4) {
        P.forEach((p, j) => { const su = lungo(p, x.n), d = cross(su, x.n), o = add(x.c, su, 0.44), a = per(add(p, P[(j + 1) % 3]), 0.5), b = per(add(p, P[(j + 2) % 3]), 0.5); for (const q of [x.c, b, p, x.c, p, a]) punto(q, o, d, su, celle[x.giro[j]]); });
      } else { const su = x.su[0], d = cross(su, x.n), m = per(x.n, x.h); P.forEach((p, j) => { for (const q of [m, p, P[(j + 1) % P.length]]) punto(q, x.c, d, su, celle[i]); }); }
    });
    // spigoli e punte arrotondati
    const M = 6, arco = (a, b, t) => { const w = Math.acos(clamp(dot(a, b), -1, 1)), s = Math.sin(w) || 1; return add(per(a, Math.sin((1 - t) * w) / s), b, Math.sin(t * w) / s); }, z = [0, 0, 0], z2 = [0, 0];
    facce.forEach((x, i) => x.giro.forEach((p, j) => {
      const q = x.giro[(j + 1) % x.giro.length], y = facce.find((o, h) => h > i && o.giro.includes(p) && o.giro.includes(q)); if (!y) return;
      for (let s = 0; s < M; s++) { const a = arco(x.n, y.n, s / M), b = arco(x.n, y.n, (s + 1) / M), ea = Math.sin(s / M * PI), eb = Math.sin((s + 1) / M * PI); for (const [v, n, e] of [[p, a, ea], [p, b, eb], [q, b, eb], [p, a, ea], [q, b, eb], [q, a, ea]]) metti(V[v], n, z, z2, -1, e); }
    }));
    V.forEach((v, i) => {
      const n = nor(v), u = lungo(Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], n), w = cross(n, u);
      const F2 = facce.filter(x => x.giro.includes(i)).map(x => [Math.atan2(dot(x.n, w), dot(x.n, u)), x.n]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      F2.forEach((a, j) => { const b = F2[(j + 1) % F2.length]; for (let s = 0; s < M; s++) { const p = arco(a, b, s / M), q = arco(a, b, (s + 1) / M), ep = Math.sin(s / M * PI), eq = Math.sin((s + 1) / M * PI);
        for (let h = 0; h < 4; h++) { const pp = [arco(p, n, h / 4), arco(q, n, h / 4), arco(q, n, (h + 1) / 4), arco(p, n, (h + 1) / 4)], ee = [ep, eq, eq, ep].map((e, y) => Math.max(e, (y < 2 ? h : h + 1) / 4)); for (const y of [0, 1, 2, 0, 2, 3]) metti(v, pp[y], z, z2, -1, ee[y]); } } });
    });
    // tutte le facce girate nello stesso verso, così il retro non si disegna
    const N = 13; for (let i = 0; i < out.length; i += N * 3) { const A = out.slice(i, i + 3), B = out.slice(i + N, i + N + 3), C = out.slice(i + N * 2, i + N * 2 + 3), n = out.slice(i + 3, i + 6), pa = add(A, n, 0.05), pb = add(B, out.slice(i + N + 3, i + N + 6), 0.05), pc = add(C, out.slice(i + N * 2 + 3, i + N * 2 + 6), 0.05); if (dot(cross(add(pb, pa, -1), add(pc, pa, -1)), n) < 0) { const t = out.slice(i + N, i + N * 2); for (let k = 0; k < N; k++) { out[i + N + k] = out[i + N * 2 + k]; out[i + N * 2 + k] = t[k]; } } }
    const b = g.gl.createBuffer(); g.gl.bindBuffer(g.gl.ARRAY_BUFFER, b); g.gl.bufferData(g.gl.ARRAY_BUFFER, new Float32Array(out), g.gl.STATIC_DRAW);
    // sempre venti piani: i posti che avanzano ripetono i primi
    const piani = new Float32Array(60); for (let i = 0; i < 20; i++) piani.set(facce[i % facce.length].n, i * 3);
    const m = { b, n: out.length / N, S, piani }; g.maglie.set(k, m); return m;
  }
  const FX = { lucido: 0, gemma: 1, metallo: 2, opaco: 3, legno: 4, marmo: 5, fiamma: 6, luce: 7, stelle: 8, brillantini: 9 };
  const TONDO = { gemma: 0.035, metallo: 0.05, opaco: 0.085, legno: 0.075, marmo: 0.05, lucido: 0.06 };
  const lin = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255].map(x => Math.pow(x / 255, 2.2)); };
  // stile: [luce, colore, ombra, numeri, effetto] come in STILI_DADI, oppure un colore solo (il dado «Automatico»)
  const stili = new Map();
  function materiale(st, chiave = '') {
    const k = chiave + '|' + st; if (stili.has(k)) return stili.get(k);
    if (typeof st === 'string') { const c = lin(st), sm = (x, a, b) => x.map(v => v * a + b); st = null; stili.set(k, { a: sm(c, 1.35, 0.05), b: c, c: sm(c, 0.28, 0), i: [0.95, 0.93, 0.88], oro: 0, fx: 0, tondo: 0.06, filo: 0, alone: [0, 0, 0], caus: 0 }); return stili.get(k); }
    const [a, b, c, i] = st.slice(0, 4).map(lin), fx = st[4], oro = i[0] > 0.6 && i[2] < i[0] * 0.45 ? 1 : 0;
    const m = { a, b, c, i: oro ? [0.98, 0.70, 0.27] : i, oro, fx: FX[fx] ?? 0, tondo: TONDO[fx] || 0.06, filo: ['avalar', 'ossidiana', 'oro'].includes(chiave) ? 0.085 : 0, alone: fx === 'luce' ? per(b, 0.62) : fx === 'fiamma' ? per(b, 0.42) : fx === 'gemma' ? per(b, 0.9) : fx === 'stelle' ? per(b, 0.25) : [0, 0, 0], caus: fx === 'gemma' ? 1 : 0 };
    stili.set(k, m); return m;
  }
  function attributi(gl, P, m) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.b); let o = 0;
    for (const [n, k] of [['aV', 3], ['aN', 3], ['aT', 3], ['aU', 2], ['aC', 2]]) { const a = P.a[n]; if (a >= 0) { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, k, gl.FLOAT, false, 52, o * 4); } o += k; }
  }
  // disegna un elenco di dadi: { m: maglia, st: materiale, pos: [x, y, z] in pixel, R, M: matrice, op, spento, seme }
  function disegna(g, L, W, H, tempo, ombre) {
    const gl = g.gl, cam = [W / 2, H / 2 - 780, 2300];
    if (g.sporca) { gl.bindTexture(gl.TEXTURE_2D, g.tx); gl.generateMipmap(gl.TEXTURE_2D); g.sporca = false; }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
    const comuni = (P, d) => { const u = P.u; gl.uniform3fv(u.uCam, cam); gl.uniform2f(u.uWH, W, H); gl.uniformMatrix3fv(u.uM, false, d.M); gl.uniform3fv(u.uPos, d.pos); gl.uniform1f(u.uR, d.R); gl.uniform1f(u.uRi, d.m.S.ri); gl.uniform3fv(u.uN, d.m.piani); };
    if (ombre) {
      const P = g.ombra; gl.useProgram(P.p); for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.quad); gl.enableVertexAttribArray(P.a.aQ); gl.vertexAttribPointer(P.a.aQ, 2, gl.FLOAT, false, 0, 0);
      for (const d of L) { comuni(P, d); gl.uniform1f(P.u.uOp, d.op); gl.uniform3fv(P.u.uAlone, d.spento ? per(d.st.alone, 1 - d.spento) : d.st.alone); gl.uniform1f(P.u.uCaus, d.st.caus); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    }
    for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.tx);
    for (const d of L) {
      const s = d.st, P = diFx(g, s.fx); if (!prontoFx(g, s.fx)) continue; const u = P.u;
      gl.useProgram(P.p); gl.uniform1i(P.u.uTx, 0); comuni(P, d); attributi(gl, P, d.m);
      // l'occhio per i riflessi sta più vicino del vero, così ogni faccia ha una sfumatura sua
      gl.uniform3f(u.uVista, clamp((W / 2 - d.pos[0]) / d.R * 0.12, -0.9, 0.9), -2.1 + clamp((H / 2 - d.pos[1]) / d.R * 0.12, -0.9, 0.9), 6.4);
      gl.uniform1f(u.uTondo, s.tondo); gl.uniform3fv(u.uA, s.a); gl.uniform3fv(u.uB, s.b); gl.uniform3fv(u.uC, s.c); gl.uniform3fv(u.uI, s.i); gl.uniform1f(u.uOro, s.oro); gl.uniform1f(u.uFilo, s.filo);
      gl.uniform1f(u.uOp, d.op); gl.uniform1f(u.uSpento, d.spento || 0); gl.uniform1f(u.uTempo, tempo % 600); gl.uniform1f(u.uSeme, d.seme || 0);
      gl.drawArrays(gl.TRIANGLES, 0, d.m.n);
    }
  }

  /* ---------- etichette: quale numero sta su ogni faccia ---------- */
  const SOLIDI = [4, 6, 8, 10, 12, 20], scritta = (n, max) => String(n) + ((n === 6 || n === 9) && max > 8 ? '.' : '');
  // da «un dado da f che ha fatto v» ai solidi da lanciare (il d100 sono due d10: decine e unità)
  function solidi(d) {
    const { f, v, via } = d;
    if (f === 100) return [
      { f: 10, et: ordine(10).map(i => i ? i + '0' : '00'), cima: ordine(10).indexOf(Math.floor(v / 10) % 10), via },
      { f: 10, et: ordine(10).map(i => scritta(i, 10)), cima: ordine(10).indexOf(v % 10), via }];
    const s = SOLIDI.find(x => x >= f) || 20, o = ordine(s);
    if (f > 20) { const passo = Math.max(1, Math.floor(f / 5)); let et = o.map(i => String(1 + (i % 5) * passo)); const cima = o.indexOf(19); et[cima] = String(v); return [{ f: s, et, cima, via }]; }
    return [{ f: s, et: o.map(i => scritta(i % f + 1, f)), cima: o.indexOf(v - 1), via }];
  }

  /* ---------- il lancio ---------- */
  const DT = 1 / 240, GRAV = 62;
  // simula tutti i dadi insieme (unità: il raggio del dado) e tiene una posa ogni 1/120 di secondo
  // muri: i bordi da cui i dadi non escono più, una volta entrati
  function simula(dadi, vel, dir, muri) {
    const lato = [-dir[1], dir[0]], n = dadi.length, righe = Math.ceil(Math.sqrt(n));
    const C = dadi.map((d, i) => {
      const S = forma(d.f), k = (i % righe - (righe - 1) / 2) * 2.15, r = Math.floor(i / righe) * 2.15, v = vel * (0.9 + Math.random() * 0.2), sb = (Math.random() - 0.5) * vel * 0.16;
      const giro = nor([lato[0] + (Math.random() - 0.5) * 0.9, lato[1] + (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9]);
      return { S, V: S.V.map(x => per(x, S.misura)), R: S.misura, p: [lato[0] * k - dir[0] * r, lato[1] * k - dir[1] * r, 3.4 + Math.random() * 1.6], v: [dir[0] * v + lato[0] * sb, dir[1] * v + lato[1] * sb, 3 + Math.random() * 5], q: qnor([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]), w: per(giro, vel * 0.55 + 5 + Math.random() * 5), pose: [], calma: 0, fermo: 0 };
    });
    let t = 0, passo = 0;
    for (; t < 4.2 && C.some(c => !c.fermo); t += DT, passo++) {
      for (const c of C) {
        if (passo % 2 === 0) c.pose.push([...c.p, ...c.q]);
        if (c.fermo) continue;
        const I = 0.34 * c.R * c.R; c.v[2] -= GRAV * DT;
        const co = []; let giu = 0;
        for (const x of c.V) { const r = qrot(c.q, x), z = c.p[2] + r[2]; if (z < 0.004) { co.push(r); giu = Math.max(giu, -z); } }
        for (let g = 0; g < 3; g++) for (const r of co) {
          const vc = add(c.v, cross(c.w, r)); if (vc[2] >= 0) continue;
          const rn = [r[1], -r[0], 0], jn = -(1 + (vc[2] < -2.2 ? 0.42 : 0)) * vc[2] / (1 + dot(rn, rn) / I);
          c.v[2] += jn; c.w = add(c.w, rn, jn / I);
          const vt = [vc[0], vc[1], 0], l = lung(vt); if (l < 1e-5) continue;
          const tt = per(vt, -1 / l), rt = cross(r, tt), jt = Math.min(0.34 * jn, l / (1 + dot(rt, rt) / I));
          c.v = add(c.v, tt, jt); c.w = add(c.w, rt, jt / I);
        }
        if (co.length) { c.p[2] += giu * 0.35; const a = Math.exp(-DT * 2.6), l = Math.exp(-DT * 1.1); c.w = per(c.w, a); c.v[0] *= l; c.v[1] *= l; }
      }
      // gli urti fra dadi, come fossero sfere
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = C[i], b = C[j], d = add(b.p, a.p, -1), l = lung(d), m = (a.R + b.R) * 0.97; if (l >= m || l < 1e-4) continue;
        const u = per(d, 1 / l), vr = dot(add(b.v, a.v, -1), u), ap = (m - l) * 0.3;
        const ma = a.fermo ? 0 : 1, mb = b.fermo ? 0 : 1; if (ma + mb === 0) continue;
        a.p = add(a.p, u, -ap * ma / (ma + mb)); b.p = add(b.p, u, ap * mb / (ma + mb)); if (a.p[2] < 0.3) a.p[2] = 0.3; if (b.p[2] < 0.3) b.p[2] = 0.3;
        if (vr < 0) { const k = -(1.45) * vr / (ma + mb); a.v = add(a.v, u, -k * ma); b.v = add(b.v, u, k * mb); }
      }
      for (const c of C) {
        if (c.fermo) continue;
        c.p = add(c.p, c.v, DT);
        if (muri) for (const k of [0, 1]) {
          const [a, b] = muri[k]; if (c.p[k] > a && c.p[k] < b) { c.dentro = (c.dentro || 0) | (1 << k); continue; }
          const u = c.p[k] <= a ? 1 : -1; if (t < 3) c.calma = 0;
          if (c.dentro >> k & 1 && c.v[k] * u < 0) { c.v[k] *= -0.55; c.w[1 - k] *= -0.5; }
          // chi si ferma troppo presto viene spinto dentro
          else if (c.v[k] * u < 5) c.v[k] += u * 40 * DT;
        }
        const a = lung(c.w) * DT; if (a > 1e-7) c.q = qnor(qmul(qasse(per(c.w, DT / a), a), c.q));
        c.calma = lung(c.v) < 0.55 && lung(c.w) < 0.6 && c.p[2] < c.R && c.calma >= 0 ? c.calma + DT : 0;
        if (c.calma > 0.07 || t > 4) c.fermo = t;
      }
    }
    return { C, durata: t };
  }
  // prepara un lancio che parte da fuori schermo e si ferma nella zona libera z = { x0, x1, y0, y1 } (y verso l'alto)
  function prepara(solidi, W, H, R, da, z) {
    const n = solidi.length, bordo = (a, b, m) => b - a > m * 2.6 ? [a + m, b - m] : [a + (b - a) * 0.4, a + (b - a) * 0.6];
    const [x0, x1] = bordo(z.x0, z.x1, R * 1.25), [y0, y1] = bordo(z.y0, z.y1, R * 1.25), meta = [x0 + (x1 - x0) * (0.3 + Math.random() * 0.4), y0 + (y1 - y0) * (0.3 + Math.random() * 0.4)];
    const ang = da + (Math.random() - 0.5) * 0.5;
    let meglio = null, vel = 13, prev = null;
    for (let prova = 0; prova < 9; prova++) {
      const dir = [Math.cos(ang), Math.sin(ang)];
      // quanta strada serve per partire da fuori
      let str = 0; while (str < 60 && (() => { const x = meta[0] - dir[0] * str * R, y = meta[1] - dir[1] * str * R; return x > -2.4 * R && x < W + 2.4 * R && y > -2.4 * R && y < H + 2.4 * R; })()) str += 0.5;
      str += Math.ceil(Math.sqrt(n)) * 0.6;
      // la prima prova misura quanta strada fa il lancio; dalla seconda la partenza è decisa e i bordi trattengono i dadi
      const via = prev && [meta[0] / R - dir[0] * prev, meta[1] / R - dir[1] * prev];
      const s = simula(solidi, vel, dir, via && [[x0 / R - via[0], x1 / R - via[0]], [y0 / R - via[1], y1 / R - via[1]]]), fin = s.C.map(c => c.p), cen = per(fin.reduce((a, p) => add(a, p), [0, 0, 0]), 1 / n), fatta = Math.hypot(cen[0], cen[1]);
      const corta = Math.max(0, str - (prev || fatta)), parte = via ? per([...via, 0], R) : [meta[0] - cen[0] * R, meta[1] - cen[1] * R];
      const pos = fin.map(p => [parte[0] + p[0] * R, parte[1] + p[1] * R]);
      const fuori = pos.reduce((a, [x, y]) => a + Math.max(0, x0 - x, x - x1) + Math.max(0, y0 - y, y - y1), 0) / R;
      let sopra = 0; for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) sopra += Math.max(0, (s.C[i].R + s.C[j].R) * 0.9 - Math.hypot(fin[i][0] - fin[j][0], fin[i][1] - fin[j][1]));
      const storto = s.C.reduce((a, c) => a + (Math.max(...c.S.cime.map(x => qrot(c.q, x.n)[2])) < 0.985 ? 3 : 0), 0);
      const voto = corta * 1.2 + fuori * 2 + sopra * 4 + storto + Math.max(0, s.durata - 2.9) * 4;
      if (!meglio || voto < meglio.voto) meglio = { voto, s, parte };
      if (voto < 0.3) break;
      const k = clamp((str + 0.8) / Math.max(1, fatta), 0.75, 1.5);
      vel = clamp(vel * k, 7, 36); prev = str + 0.4;
    }
    const { s, parte } = meglio;
    // dove si ferma ogni dado: si raddrizza sulla faccia, si sceglie il verso più leggibile e si mette lì il numero uscito
    s.C.forEach((c, i) => {
      const d = solidi[i], cime = c.S.cime, su = cime.reduce((a, x) => qrot(c.q, x.n)[2] > qrot(c.q, a.n)[2] ? x : a), cor = qfra(qrot(c.q, su.n), [0, 0, 1]), qf = qmul(cor, c.q);
      const piega = u => { const w = qrot(qf, u); return Math.atan2(-w[0], w[1]); }, scelto = su.su.reduce((a, u) => Math.abs(piega(u)) < Math.abs(piega(a)) ? u : a);
      c.gira = -piega(scelto) + (Math.random() - 0.5) * 0.36; c.cor = cor; c.sposta = parte;
      c.z = c.S.ri * c.R; c.prima = terna(cime[d.cima].n, cime[d.cima].su[0], su.n, scelto); c.fine = c.fermo || s.durata;
    });
    return s;
  }
  // la posa di un dado al tempo t (secondi dall'inizio)
  function posa(c, t, R) {
    const x = clamp(t * 120, 0, c.pose.length - 1), i = Math.floor(x), k = x - i, a = c.pose[i], b = c.pose[Math.min(i + 1, c.pose.length - 1)];
    const p = [0, 1, 2].map(j => a[j] + (b[j] - a[j]) * k), q = qmescola(a.slice(3), b.slice(3), k), m = liscio((t - c.fine + 0.16) / 0.26);
    const g = c.gira * liscio(t / Math.max(0.4, c.fine * 0.92)), Q = qmul(qasse([0, 0, 1], g), qmul(qmescola([0, 0, 0, 1], c.cor, m), q));
    return { pos: [c.sposta[0] + p[0] * R, c.sposta[1] + p[1] * R, (p[2] + (c.z - p[2]) * m) * R], M: mmul(qmat(Q), c.prima) };
  }

  const lanci = []; let anello = 0, prec = 0, lenti = 0;
  function ferma() { cancelAnimationFrame(anello); anello = 0; prec = 0; lanci.length = 0; G?.cv.remove(); }
  function misura(g, box) {
    const W = box.clientWidth, H = box.clientHeight, k = Math.min(devicePixelRatio || 1, 2, Math.sqrt(5.5e6 / Math.max(1, W * H))) * g.scala, w = Math.round(W * k), h = Math.round(H * k);
    if (g.cv.width !== w || g.cv.height !== h) g.cv.width = w, g.cv.height = h;
    return [W, H];
  }
  const RESTA = 3.2, SVANISCE = 0.5;
  function giro(ora) {
    anello = 0; const g = G; if (!g || !lanci.length) return ferma();
    // se il dispositivo arranca si abbassa la risoluzione; se non basta, dal prossimo tiro tornano i dadi disegnati
    if (prec) { const d = ora - prec; if (d > 55 && d < 1500) { if (++lenti > 5) { lenti = 0; if (g.scala > 0.6) g.scala *= 0.75; else spento = true; } } else if (d < 34) lenti = Math.max(0, lenti - 0.5); }
    prec = ora;
    const box = g.cv.parentNode; if (!box?.isConnected) return ferma();
    const [W, H] = misura(g, box), gl = g.gl, L = [];
    for (let i = lanci.length - 1; i >= 0; i--) {
      const l = lanci[i], t = (ora - l.t0) / 1000, via = t - Math.min(l.fine, l.durata + RESTA);
      if (via > SVANISCE) { lanci.splice(i, 1); continue; }
      l.s.C.forEach((c, j) => { const p = posa(c, Math.max(0, t), l.R), sc = l.solidi[j].via ? liscio((t - l.durata - 0.1) / 0.45) : 0; L.push({ m: l.maglie[j], st: l.st, pos: p.pos, M: p.M, R: l.R * c.R, op: (1 - liscio(via / SVANISCE)) * (1 - sc * 0.4), spento: sc * 0.7, seme: l.seme + j * 1.7 }); });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, g.cv.width, g.cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    disegna(g, L, W, H, ora / 1000, true);
    if (lanci.length) anello = requestAnimationFrame(giro); else ferma();
  }
  // carica il carattere dei numeri prima di inciderli (se non arriva entro poco si usa quello di riserva)
  let car = null;
  const carattere = () => car || (car = Promise.race([document.fonts?.load ? document.fonts.load('700 200px Cinzel', '0123456789').catch(() => { }) : Promise.resolve(), new Promise(r => setTimeout(r, 900))]));

  // riprova ogni pochi millisecondi finché f() è vera, al massimo per ms
  const attendi = (f, ms) => new Promise(ok => { const t0 = Date.now(), p = () => f() ? ok(true) : spento || Date.now() - t0 > ms ? ok(false) : setTimeout(p, 30); p(); });
  // compila in anticipo tutti i materiali, uno alla volta, quando la pagina è tranquilla
  let caldo = null;
  const scalda = () => caldo || (caldo = (async () => { const g = avvia(); if (!g) return false; await carattere(); for (const fx of Object.values(FX)) { await attendi(() => prontoFx(g, fx), 4000); await new Promise(r => setTimeout(r, 10)); } return !spento; })());

  /* opzioni: stile, chiave (dello stile), px (misura), zona (dove possono fermarsi, in pixel del riquadro: { x0, y0, x1, y1 }), autore (chi tira: il suo tiro di prima se ne va),
     da (angolo da cui arriva), riserva (cosa fare se la scheda grafica non ce la fa) */
  function lancia(box, dadi, { stile, chiave, px = 112, autore = '', da = PI * 0.3, zona = null, riserva } = {}) {
    const g = spento ? null : avvia(); if (!g) return false;
    const st = materiale(stile, chiave);
    Promise.all([carattere(), attendi(() => prontoFx(g, st.fx), 2500)]).then(([, ok]) => {
      if (!box.isConnected) return; if (!ok || G !== g) return riserva?.();
      const W = box.clientWidth, H = box.clientHeight; if (W < 80 || H < 80) return;
      const so = dadi.flatMap(solidi).slice(0, 24), n = so.length, tel = Math.min(W, H) < 520 ? 0.76 : 1, z = zona || { x0: 0, y0: 0, x1: W, y1: H }, R = px / 2 * tel * (n > 5 ? Math.max(0.52, Math.sqrt(5 / n)) : 1);
      if (g.cv.parentNode !== box) box.append(g.cv);
      const maglie = so.map(d => maglia(g, d.f, d.et)); so.forEach((d, i) => { maglie[i] = maglia(g, d.f, d.et); });
      const s = prepara(so, W, H, R, da, { x0: z.x0, x1: z.x1, y0: H - z.y1, y1: H - z.y0 }), ora = performance.now();
      for (const l of lanci) if (l.autore === autore) l.fine = Math.min(l.fine, (ora - l.t0) / 1000);
      lanci.push({ s, solidi: so, maglie, R, st, t0: ora, durata: s.durata, fine: 1e9, autore, seme: Math.random() * 9 });
      prec = 0; if (!anello) anello = requestAnimationFrame(giro);
    });
    return true;
  }

  // un dado fermo, come immagine: per scegliere lo stile. Restituisce un indirizzo data: (o '' se il WebGL non c'è)
  const ritratti = new Map(); let pronto = false;
  carattere().then(() => { pronto = true; });
  function ritratto(f, v, stile, chiave, px = 40) {
    const K = Math.round(px * Math.min(2, devicePixelRatio || 1)), k = [f, v, stile, chiave, K, pronto].join('|'); if (ritratti.has(k)) return ritratti.get(k);
    const g = avvia(), st = materiale(stile, chiave); if (!g || !prontoFx(g, st.fx)) return '';
    if (pronto && !g.carattere) { g.carattere = true; if (g.celle.size) { g.celle.clear(); g.maglie.clear(); } }
    const gl = g.gl, A = K * 3, [d] = solidi({ f, v }), m = maglia(g, d.f, d.et), S = m.S, c = S.cime[d.cima];
    const q = qmul(qasse([1, 0, 0], -0.16), qasse([0, 0, 1], 0.14)), M = mmul(qmat(q), terna(c.n, c.su[0], [0, 0, 1], [0, 1, 0]));
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, A, A, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
    const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, A, A); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.viewport(0, 0, A, A); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const R = 47 * Math.min(1, S.misura / 1.04) * (f === 4 ? 1.02 : 1); disegna(g, [{ m, st, pos: [50, f === 4 ? 40 : 50, 0], R, M, op: 1, seme: 2.3 }], 100, 100, 1, false);
    const b = new Uint8Array(A * A * 4); gl.readPixels(0, 0, A, A, gl.RGBA, gl.UNSIGNED_BYTE, b);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb); gl.deleteTexture(tx);
    const o = document.createElement('canvas'); o.width = o.height = K; const x = o.getContext('2d'), im = x.createImageData(K, K);
    for (let y = 0; y < K; y++) for (let z = 0; z < K; z++) { let r = 0, v2 = 0, bl = 0, al = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const p = ((A - 1 - y * 3 - i) * A + z * 3 + j) * 4; r += b[p]; v2 += b[p + 1]; bl += b[p + 2]; al += b[p + 3]; } const p = (y * K + z) * 4, s = al ? 255 / al : 0; im.data[p] = r * s; im.data[p + 1] = v2 * s; im.data[p + 2] = bl * s; im.data[p + 3] = al / 9; }
    x.putImageData(im, 0, 0); const url = o.toDataURL(); ritratti.set(k, url); return url;
  }
  // stato: per la prova di fluidità (scala 1 = qualità piena; spento = si torna ai dadi disegnati)
  window.__dadi = { lancia, ritratto, pronto: scalda, stato: () => ({ scala: G?.scala ?? 1, spento }), _: { forma, ordine, solidi, prepara, posa } };
})();
