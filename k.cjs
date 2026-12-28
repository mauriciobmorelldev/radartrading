const {group}=require('./btc-cinco.cjs'),{ema,macdLine}=require('./btc-futures-signals.cjs');
const m=60000;
function frame(b,n){
 const a=group(b,n),c=a.map(x=>x[4]),e=ema(c,20),slow=ema(c,50),mac=macdLine(a);
 let atr=0,total=0,volume=0;
 for(let i=0;i<a.length;i++){
  const x=a[i],p=c[i-1]??x[1];atr+=(Math.max(p,x[2])-Math.min(p,x[3])-atr)/14;
  let v=0;for(let j=i*n;j<(i+1)*n;j++)v+=b[j][5];
  Object.assign(x,{e:e[i],slow:slow[i],mac:mac[i],atr,v,rv:v*20/(volume||1),rel:atr/c[i]});
  x.relative=x.rel*2880/total;total+=x.rel-(a[i-2880]?.rel||0);volume+=v-(a[i-20]?.v||0)
 }
 return a
}
const zones=['Europe/London','America/New_York'].map(timeZone=>new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',hourCycle:'h23'}));
function generate(b,start,diag,distance=.4){
 const f=group(b,5),q=frame(b,15),out=[],seen=new Set();
 for(let i=2880;i<q.length;i++){
  const v=q[i],p=q[i-1],[time,o,hi,lo,c]=v,t=time+15*m;
  if(t<start)continue;
  const day=i-i%96,s=Math.sign(c-o),last=f[i*3+2],prev=f[i*3+1];
  const session=zones.findIndex(fmt=>{const hour=Number(fmt.format(time));return hour>=8&&hour<11});
  const id=day+'-'+session+'-'+s,ready=i-day>=24&&i-day<76;
  const edge=ready&&s?s*Math.min(...q.slice(day,day+24).map(x=>s*x[s>0?3:2])):null;
  const low=s>0?lo:hi,L=s*Math.floor(s*edge*10)/10;
  const R=Math.ceil(Math.max(s*(L-(low-s*.15*v.atr)),1.25*v.atr,.0041*L)*10)/10;
  const checks=[
    ['08–11 local · Londres '+zones[0].format(time)+' h / Nueva York '+zones[1].format(time)+' h al abrir la vela',ready&&session>=0],
    ['Primer patrón por lado en la sesión',session<0?null:!seen.has(id)],
    ['Cuerpo superior a 0,25 ATR',s*(c-o)>.25*p.atr],
    ['Barrida del rango asiático 00–06 UTC'+(edge?' · '+edge.toFixed(1):''),edge!=null&&s*(low-edge)<0],
    ['Ambos cierres '+(s<0?'por debajo del máximo':'por encima del mínimo'),edge!=null&&s*(c-edge)>0&&s*(p[4]-edge)>0],
    ['Cierre 5 min '+last[4].toFixed(1)+(s<0?' por debajo de ':' por encima de ')+prev[s>0?2:3].toFixed(1),s*(last[4]-prev[s>0?2:3])>0],
    ['Distancia ≥ 0,4 ATR y stop ≤ 3%',edge!=null&&s*(c-L)>=distance*v.atr&&R/L<=.03&&Number.isFinite(v.relative)]
  ];
  if(diag&&i===q.length-1)diag.K={t,s,checks};
  if(!checks.slice(0,6).every(x=>x[1]))continue;
  seen.add(id);
  if(checks[6][1])out.push({id:'K',t,s,L,R,target:Math.round((L+s*3*R)*10)/10,relative:v.relative,until:t+60*m,holdMinutes:480});
 }
 return out;
}
module.exports={generate};
