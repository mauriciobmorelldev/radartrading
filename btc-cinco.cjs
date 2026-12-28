const cfg=require('./btc-a-volatilidad-v1.json');
const {radar,contracts,rules}=require('./radar-mercado.cjs');
const {earlier,ordersFor}=require('./btc-estrategia-a.cjs');
const {macdLine}=require('./btc-futures-signals.cjs');
const assert=require('assert/strict');
const minute=60000;
assert.equal(contracts.BTCUSDT.maker,cfg.maker);
assert.equal(contracts.BTCUSDT.taker,cfg.taker);
assert.equal(rules.slip,cfg.slip);
function group(b,n){
 const out=[];
 for(let i=0;i+n<=b.length;i+=n){
  let h=0,l=Infinity;
  for(let j=i;j<i+n;j++){h=Math.max(h,b[j][2]);l=Math.min(l,b[j][3]);}
  out.push([b[i][0],b[i][1],h,l,b[i+n-1][4]]);
 }
 return out;
}
function generate(b,first,frames=group(b,15),live=false){
 const start=b[0][0],ctx=new Map(),vol=new Map(),N=cfg.volLookback;
 assert.equal(start%(15*minute),0);
 let atr=0,sum=0;
 const rel=[];
 frames.forEach(([t,o,h,l,c],i)=>{
  const last=frames[i-1]?.[4]??o;
  atr+=(Math.max(last,h)-Math.min(last,l)-atr)/14;
  rel.push(atr/c);
  if(i>=N)vol.set(t+15*minute,atr/c*N/sum);
  if(i>=N)sum-=rel[i-N];
  sum+=atr/c;
 });
 // Match the radar's 450 closed 5m candles, including partial 15m intervals.
 const five=group(b,5);
 for(let i=first;i<=b.length;i+=5){
  const d=radar(five.slice(i/5-450,i/5),'BTCUSDT');
  ctx.set(i,{flat:d.regime==='Lateral',side:d.direction,mid:d.mid});
 }
 const raw=earlier(live?b.concat([[start+b.length*minute]],Array(74)):b,first,ctx,3,12);
 raw.forEach(s=>s.pattern=s.pattern.startsWith('Barrida')?'A1':'A2');
 const bars=group(b,3),line=macdLine(bars);
 const blocks={},used=new Set();
 for(let i=first/3;i<bars.length-(live?0:25);i++){
  const index=(i+1)*3,time=start+index*minute;
  const [t,o,h,l,c]=bars[i],prior=bars.slice(i-12,i),side=ctx.get(i*3-i*3%5)?.side;
  function add(pattern,s,level,wick){
   if(s*(c-level)<=0||s*(level-wick)<0)return;
   raw.push({index,time,side:s,level,close:c,stop:wick-s*.1,tick:.1,pattern});
  }
  for(const s of [1,-1]){
   const a=s>0?2:3,z=5-a,wick=bars[i][z];
   const edge=arr=>s*Math.max(...arr.map(x=>s*x[a]));
   const block=blocks[s];
   if(block&&(i-block.i>24||s*(c-block.stop)<0))delete blocks[s];
   if(blocks[s]&&s*(wick-block.edge)<=0){
    if(side===s&&s*(c-block.edge)>0&&s*(c-bars[i-1][a])>0)
     add('A3',s,block.edge,s*Math.min(s*wick,s*block.stop));
    delete blocks[s];
   }
   const last=bars[i-1];
   if(s*(c-o)>1.5*prior.reduce((n,x)=>n+Math.abs(x[4]-x[1]),0)/12&&
       s*(last[4]-last[1])<0&&s*(c-edge(prior))>0)
    blocks[s]={i,edge:last[a],stop:last[z]};
   if(s===-side)continue;
   // A4: sweep of a previously confirmed pivot and MACD divergence at the close.
   for(let j=i-3;j>=i-36;j--){
    const p=bars[j][z];
    if(![-2,-1,1,2].every(k=>s*(bars[j+k][z]-p)>0))continue;
    if(!used.has(j+':'+s)&&s*(wick-p)<0&&s*(c-p)>0&&s*(line[i]-line[j])>0&&
      bars.slice(j+1,i).every(x=>s*(x[z]-p)>=0)){
     add('A4',s,p,wick);used.add(j+':'+s);
    }
    break;
   }
   if(side!==s)continue;
   const box=prior.slice(-4),width=arr=>Math.max(...arr.map(x=>x[2]))-Math.min(...arr.map(x=>x[3]));
   if(width(box)<=.45*width(prior)&&s*(c-edge(box))>0&&h-l>=width(box)*.6)
    add('A5',s,edge(box),s*Math.min(...box.map(x=>s*x[z])));
  }
 }
 return ordersFor(raw,cfg.entry,1,3).map(s=>{
  const distance=Math.round(s.side*(s.level-s.stop)*10);
  const relative=vol.get(Math.floor(s.time/900000)*900000);
  assert(Number.isFinite(relative));
  return {...s,distance,relative};
 }).filter(s=>s.relative>=cfg.volMin&&s.relative<=cfg.volMax)
 .sort((a,b)=>a.time-b.time||a.pattern.localeCompare(b.pattern));
}
module.exports={generate,cfg,group};
