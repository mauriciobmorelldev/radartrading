const fs=require('fs'),path=require('path'),z=require('zlib'),assert=require('assert/strict');
const {fillEntry}=require('./btc-retest-backtest.cjs'),{group}=require('./btc-cinco.cjs');
const {macdLine,ema,macdHistogram}=require('./btc-futures-signals.cjs');
const {A,C,F,capital,leverage,maxMargin,maxWeekly}=require('./btc-acf-v1.json');
const {maker,taker,slip}=A,minute=60000,day=1440*minute,dir=path.join(__dirname,'resultados-retest-btc-1m');
const {replay,monday}=require('./btc-a-mejoras.cjs');
function detect(b,first,diag){
 const base=b[0][0],last=b.length,rows=[];
 assert(base%day===0&&first%15===0);
 const {earlier,ordersFor}=require('./btc-estrategia-a.cjs'),{radar}=require('./radar-mercado.cjs');
 const five=group(b,5),contexts=new Map(),v=[];
 let atr=0,sum=0;
 const rel=[];
 group(b,15).forEach((x,i,q)=>{
  const prev=q[i-1]?.[4]??x[1];
  atr+=(Math.max(prev,x[2])-Math.min(prev,x[3])-atr)/14;
  rel[i]=atr/x[4];v[i]=rel[i]*2880/sum;sum+=rel[i]-(rel[i-2880]||0);
 });
 for(let j=first;j<last;j+=5){
  const r=radar(five.slice(j/5-450,j/5),'BTCUSDT');
  contexts.set(j,{side:r.direction,flat:r.regime==='Lateral',mid:r.mid});
 }
 for(const tf of [3]){
  for(const sig of ordersFor(earlier(b.concat([[base+last*minute]],Array(74)),first,contexts,tf,12),'mitad',1,3)){
   const {index,level:L,side:s,time:t}=sig;
   const vol=v[Math.floor(index/15)-1],R=Math.round(Math.round((L-sig.stop)*s*10)*A.factor)/10;
   if(vol<.7||vol>1.5||R<=0||R/L>=.035||maker*L+(taker+slip)*(L-s*R)>.5*R)continue;
   const x={id:'A',pattern:sig.pattern,tf,L,s,R,t,target:L+s*3*R,until:t+15*minute};
   rows.push(x);
  }
 }
 const tf=5;
  const f=group(b,tf),line=macdLine(f);
 function trend(n){
  const c=group(b,n).map(x=>x[4]),a=ema(c,20),v=ema(c,50);
  return i=>{const j=Math.floor(i/n)-1;return Math.sign(a[j]-v[j])};
 }
 const H=trend(60),F=trend(240);
 const frames=[15,60].map(n=>({n,bars:group(b,n)}));
 function liquidity(index,s,a,price){
  const {n,bars}=a,k=Math.floor(index/n);
  let extreme=s*price,nearest=Infinity;
  for(let j=k*n;j<index;j++)extreme=Math.max(extreme,s*b[j][s>0?2:3]);
  const p=j=>s*bars[j][s>0?2:3];
  for(let j=k-1;j>=k-1440/n;j--){
   if(j+1<k&&p(j)>extreme&&p(j)>p(j-1)&&p(j)>p(j+1))nearest=Math.min(nearest,p(j));
   extreme=Math.max(extreme,p(j));
  }
  return s*nearest;
 }
 const current=f.length-1,at=base+f.length*5*minute;
 function stage(i,s,n,reason){
  if(!diag||i<current-12||n<(diag.C?.stage||0))return;
  const labels=['Tendencias de 1 h y 4 h alineadas','Precio en mitad favorable del rango','Barrida y recuperación de 12 velas','Divergencia del MACD','Quiebre con cuerpo suficiente','Tendencia confirmada al cierre','FVG vigente','Entrada, stop y costos válidos','Liquidez con retorno neto ≥ 1,5R'];
  diag.C={t:at,s,stage:n,origin:f[i][0],checks:labels.map((l,j)=>[j===n&&reason?reason:l,j<n?true:j===n?false:null])};
 }
 for(let i=first/tf;i<f.length;i++){
  const s=H(i*tf);
  if(i===current)stage(i,s,0);
  if(!s||F(i*tf)!==s)continue;
  const lo=j=>s*f[j][s>0?3:2],hi=j=>s*f[j][s>0?2:3],cl=j=>s*f[j][4],op=j=>s*f[j][1];
  let low=Infinity,high=-Infinity,body=0;
  for(let j=i-24;j<i;j++){low=Math.min(low,lo(j));high=Math.max(high,hi(j));body+=Math.abs(cl(j)-op(j))}
  if(i===current)stage(i,s,1);
  if(lo(i)>(low+high)/2)continue;
  if(i===current)stage(i,s,2);
  for(const look of [12]){
   let ref=i-1;
   for(let j=i-2;j>=i-look;j--)if(lo(j)<lo(ref))ref=j;
   if(lo(i)>=lo(ref)||cl(i)<=lo(ref))continue;
   const div=s*(line[i]-line[ref])>0;
   if(i===current)stage(i,s,3);
   if(!div)continue;
   for(const structure of [1]){
    let trigger=hi(i);
    for(let j=i-1;j>i-structure;j--)trigger=Math.max(trigger,hi(j));
    let k=i+1;
    while(k<f.length&&k<=i+12&&lo(k)>=lo(i)&&cl(k)<=trigger)k++;
    if(k>=f.length&&current-i<12)stage(i,s,4,'Falta quiebre en las próximas '+(12-current+i)+' velas como máximo');
    if(k===current&&lo(k)>=lo(i))stage(i,s,4);
    if(k>=f.length||k>i+12||lo(k)<lo(i)||cl(k)-op(k)<body/24)continue;
    const index=(k+1)*tf;
    if(k===current)stage(i,s,5);
    if(H(index)!==s||F(index)!==s)continue;
    if(k===current)stage(i,s,6);
    const zones=[];
    for(let j=k-1;j>=i-3;j--)if(cl(j)<op(j)){
     if(cl(k)>hi(j))zones.push(['OB',(hi(j)+lo(j))/2]);
     break;
    }
    for(let j=k;j>=i+1;j--)if(lo(j)>hi(j-2)){
     const mid=(lo(j)+hi(j-2))/2;
     let fresh=true;
     for(let l=j+1;l<=k;l++)if(lo(l)<=mid)fresh=false;
     if(fresh)zones.push(['FVG',mid]);
     break;
    }
    const targets=frames.map(a=>liquidity(index,s,a,f[k][4]));
    for(const [zone,mid] of zones){if(zone!=='FVG')continue;
     if(k===current)stage(i,s,7);
     const L=s*Math.floor(mid*10+1e-6)/10,R=Math.round((s*L-lo(i)+.1)*10)/10;
     if(s*L>=cl(k)||R<=0||R/L>=.035||(maker*L+(taker+slip)*(L-s*R))>.5*R)continue;
     for(let u=0;u<1;u++){
      const target=targets[u];
      if(k===current)stage(i,s,8);
     if(!Number.isFinite(target))continue;
      const ratio=(s*(target-L)-maker*(L+target))/(R+maker*L+(taker+slip)*(L-s*R));
      if(ratio<1.5)continue;
      if(k===current)stage(i,s,9);
      const x={id:'C',tf,t:base+index*minute,s,L,R,div,look,structure,zone,frame:frames[u].n,target,ratio,sweep:f[i][0],ref:f[ref][0],until:base+index*minute+30*minute};
      const gap=f.slice(i+1,k+1).map((_,l)=>i+l+1).reverse().find(j=>lo(j)>hi(j-2));
      x.zoneLow=Math.min(s*lo(gap),s*hi(gap-2));x.zoneHigh=Math.max(s*lo(gap),s*hi(gap-2));
      rows.push(x);
     }
    }
   }
  }
 }

 function offer(index,s,quote,stop,dist,info){
  const L=s*Math.floor(s*quote*10+1e-6)/10,R=Math.round(s*(L-stop)*10)/10;
  if(R<=0||R/L>=.035||maker*L+(taker+slip)*(L-s*R)>.5*R||s*(b[index-1][4]-L)<=0)return;
  const target=L+s*(info.id==='F'?dist*R:Math.round(dist*10)/10);
  if(s*(target-b[index-1][4])<=0||s*(target-L)<R-.01)return;
  const t=base+index*minute,x={...info,t,s,L,R,target,until:t+60*minute};
  rows.push(x);
 }
 for(const tf of [5]){
  const f=group(b,tf),hist=macdHistogram(f),vol=f.map((_,i)=>b.slice(i*tf,(i+1)*tf).reduce((v,x)=>v+x[5],0));
  const used=new Set();
  for(let i=first/tf;i<f.length;i++){
   const index=(i+1)*tf,[t,o,h,l,c]=f[i],s=Math.sign(c-o);
   if(!s)continue;
   const v=vol[i]*20/vol.slice(i-20,i).reduce((a,b)=>a+b,0);
   if(v<1.2)continue;
   const hi=j=>s*f[j][s>0?2:3],lo=j=>s*f[j][s>0?3:2];
   let top=-Infinity,bottom=Infinity,old=0,recent=0;
   for(let j=i-36;j<i;j++){
    if(j>=i-12){top=Math.max(top,hi(j));bottom=Math.min(bottom,lo(j));recent+=hi(j)-lo(j)}
    else old+=hi(j)-lo(j);
   }
   if(s*c<=top)continue;
   const trend=H(index)===s&&F(index)===s;
   if(trend&&s*hist[i]>0&&s*(c-o)>=recent/12){
    for(let j=i-1;j>=i-6;j--){
     if(s*(f[j][4]-f[j][1])>=0)continue;
     if(used.has(j))break;
     used.add(j);
     // Only the first impulse out of the opposing candle; no intervening return.
     if(s*c<=hi(j)||f.slice(j+2,i+1).some(x=>s*x[s>0?3:2]<=hi(j)))break;
     for(const entry of ['mid'])for(const rr of [5])
      offer(index,s,s*(entry==='mid'?(hi(j)+lo(j))/2:hi(j)),s*(lo(j)-.1),rr,{id:'F',tf,v,entry,rr,zoneLow:f[j][3],zoneHigh:f[j][2]});
     break;
    }
   }

  }
 }
 const rowsSorted=rows.sort((a,b)=>a.t-b.t||a.id.localeCompare(b.id)||(b.sweep||0)-(a.sweep||0));
 const close=f.length-1;
 return {rows:rowsSorted,market:{h1:H(last),h4:F(last),relative:v.at(-1),macd:line.at(-1),signal:ema(line,9).at(-1),hist:macdHistogram(f).slice(-100),time:base+last*minute,price:b.at(-1)[4]}};
}

function bars(year){return JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,'acf-bars-'+year+'.gz'))))}
module.exports={detect,bars,dir};
if(require.main===module){
 for(const year of process.argv.slice(2).map(Number)){
  const b=bars(year),first=(Date.UTC(year,0,year===2026?10:1)-b[0][0])/minute;
  const r=detect(b,first);
  fs.writeFileSync(path.join(dir,'acf-signals-'+year+'.json'),JSON.stringify(r.rows));
  console.log(year,r.rows.length);
 }
}
