const {engine,base}=require('./engine.cjs'),assert=require('node:assert/strict');
(async()=>{
const run=engine(null,async()=>[[base,100,101,99,100,1]]);
const a=await run(base);assert.equal(a.accounts.length,34);assert.equal(a.accounts[22].name,"BG + BI");assert.equal(a.end,base);
assert.equal((await run(base+60000)).end,base+60000);
assert.equal(require('./api/radar.js') instanceof Function,true);
const {minimum}=require('./radar-calidad.cjs');
const x={t:Date.UTC(2026,11,26,14),relative:1,L:80000,flags:{}};
const size=()=>Math.floor(minimum.risk(x,0,{balance:250,unit:300})*250000/300);
assert.equal(size(),1);
x.t=Date.UTC(2026,11,27,8,59);assert.equal(size(),1);
x.t+=60000;assert(size()>1);
const bars=JSON.parse(require('zlib').gunzipSync(require('fs').readFileSync('inicio.gz'))).bars;
const partial=bars.slice(0,Math.floor(bars.length/60)*60-1);
const n=partial.length;
assert(Array.isArray(require('./preview.cjs').preview(partial)));
assert.equal(partial.length,n);
const {early,verify,seventh:t}=require('./delay.cjs'),{build}=require('./radar-calidad.cjs');
const signal={t,s:1,L:80000,R:400,id:'Impulso',relative:1,flags:{}};
const trade=ms=>async()=>[{a:1,p:79999,T:t+ms}];
assert.equal(await early(signal,trade(29999)),true);
assert.equal(await early(signal,trade(30000)),false);
assert.equal(await early({...signal,s:-1},async()=>[{a:2,p:80001,T:t+1}]),true);
const b=[[t-60000,80100,80200,80100,80100,1],[t,80100,80200,79999,80000,1]],cache=(_,ttl,f)=>f();
for(const ms of [15000,45000,null]){
 const latency=await verify(b,[signal],cache,ms?trade(ms):async()=>{throw Error()});
 const a=build(b,new Map(),[signal],t,t,t,t,t,latency).accounts;
 assert.equal(a[5].active.status,'Abierta');
 if(ms===15000)assert.equal(a[6].events.at(-1).type,'Cruce antes de 30 s');
 else if(ms)assert.equal(a[6].active.status,'Abierta');
 else assert.equal(a[6].blocked,t);
}
const {eighth}=require('./radar-calidad.cjs');
const k={...signal,t:eighth,id:'K',until:eighth+3600000,target:81200};
const sample=b.map(([at,...v])=>[at-t+eighth,...v]);
const check=(rows,other=[k],missed=new Set())=>build(sample,new Map(),rows,t,t,t,t,t,{missed},other).accounts;
assert.deepEqual(Object.keys(a.diag).sort(),['C','F3.2','Impulso','K']);
assert(!check([])[6].active);
assert.equal(check([])[7].active.id,'K');
const shared=check([{...signal,t:eighth}])[7];
assert.equal(shared.active.id,'Impulso');
assert.equal(shared.rejected[0].reason,'Otra orden o posición activa');
assert.match(check([], [k],new Set([require('./delay.cjs').key(k)]))[7].rejected[0].reason,/30 s/);
assert.match(check([],[{...k,R:4000}])[7].rejected[0].reason,/50 USDT/);
const {flexibleStart}=require('./radar-calidad.cjs');
const f={...signal,t:flexibleStart};
const fb=b.map(([at,...v])=>[at-t+flexibleStart,...v]);
const flex=build(fb,new Map(),[],t,t,t,t,t,undefined,[],undefined,[{rows:[f]},{rows:[]}]).accounts;
assert.equal(flex[8].active.status,'Abierta');
assert(!flex[7].active&&!flex[9].active);
assert.equal(flex[9].start,flexibleStart);
const {extendedStart,k45}=require('./radar-calidad.cjs');
const kb={...k,t:extendedStart,until:extendedStart+3600000};
const lab=build(b.map(([at,...v])=>[at-t+extendedStart,...v]),new Map(),[],t,t,t,t,t,undefined,[],undefined,Array.from({length:4},()=>({rows:[kb]}))).accounts;
assert.equal(lab[8].active.target,81200);
assert.equal(lab[9].active.target,81200);
for(const j of [10,11]){
 assert.equal(lab[j].active.target,81800);
 assert.equal(lab[j].start,extendedStart);
}
assert.equal(k45({...kb,s:-1}).target,78200);
assert.deepEqual(k45(signal),signal);
assert(!lab[7].active);
const {dynamicStart:dt}=require('./radar-calidad.cjs');
const ek={...kb,t:dt,until:dt+3600000};
const ext=build([[dt,80100,80200,79999,80000,1],[dt+60000,80000,80500,80000,80450,1]],new Map(),[],t,t,t,t,t,undefined,[],undefined,Array.from({length:6},()=>({rows:[ek]}))).accounts;
for(const [i,target] of [[12,81800],[13,82800]]){
 assert.equal(ext[i].events[0].target,target);
 assert.equal(ext[i].events.at(-1).type,'TP ampliado');
 assert.equal(ext[i].active.target,target+400);
}
assert.equal(ext[10].active.target,81800);
const ft=require('./radar-calidad.cjs').freeStart;
const demo=build([[ft,80100,80200,79999,80000,1]],new Map(),[],t,t,t,t,t,undefined,[],undefined,Array.from({length:8},(_,i)=>({rows:i===7?[{...ek,t:ft,until:ft+3600000}]:[]}))).accounts;
assert.equal(demo[14].start,ft);
assert.equal(demo[14].events.length,0);
assert.equal(demo[15].active.target,82800);
assert(!demo[7].active);
const {u20,uStart}=require('./radar-calidad.cjs');
const c={balance:250,unit:300},q={...signal,t:uStart,quality:true};
assert.equal(u20.risk(q,0,c),1.2*minimum.risk(q,0,c));
assert.equal(a.accounts[16].start,uStart);
assert.equal(u20.risk({...q,quality:false},0,c),minimum.risk(q,0,c));
const {yzStart,protection}=require('./radar-calidad.cjs');
assert.equal(a.accounts[18].start,yzStart);
assert(protection(2).risk(q,.07,c)<protection(1).risk(q,.07,c));
const yzSignal={...ek,t:yzStart,until:yzStart+3600000,secondExtension:()=>true};
const candles=[[yzStart,80100,80200,79999,80000,1],[yzStart+60000,80000,80500,80000,80450,1],[yzStart+120000,80450,80900,80400,80850,1]];
const demoY=build(candles,new Map(),[],t,t,t,t,t,undefined,[],undefined,Array.from({length:11},(_,i)=>({rows:i>=9?[yzSignal]:[]}))).accounts;
for(const i of [17,18]){
 assert.equal(demoY[i].active.target,83600);
 assert.equal(demoY[i].events[0].target,82800);
 assert.equal(demoY[i].events.at(-2).target,83200);
 assert.equal(demoY[i].events.at(-1).type,'Segundo TP ampliado');
}
const {aaStart,aa,confluence}=require('./radar-calidad.cjs');
assert.equal(a.accounts[21].start,aaStart);
const prior={...signal,t:aaStart-60000};
const later={...signal,id:'C',t:aaStart};
assert.equal(confluence([prior,later],new Set())[1].age,1);
assert.equal(confluence([prior,later],new Set([require('./delay.cjs').key(prior)]))[1].age,Infinity);
assert.equal(confluence([later,prior].reverse().map(x=>({...x,t:aaStart})),new Set())[1].age,Infinity);
assert.equal(aa(2).risk(later,0,c),aa(0).risk(later,0,c)*1.25);
assert.equal(aa(2).risk(later,.12,c),aa(0).risk(later,.12,c));
const html=require('fs').readFileSync('panel.html','utf8'),vm=require('vm');
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const alerts=vm.runInNewContext(script.slice(script.indexOf('const sent='),script.indexOf('async function update'))+';alerts',{fmt:String,side:()=> 'LONG'});
const event={at:base,t:base-60000,id:'C',s:1,type:'Entrada',L:100,stop:99,target:105};
const fixture={valid:true,end:base,servedAt:base+1000,accounts:a.accounts.map((v,i)=>({name:v.name,start:base,blocked:i===7,events:[event]}))};
const first=alerts(fixture);
assert.equal(first.length,1);
assert(first[0].includes('U20')&&!first[0].includes(', Manual + K,'));
assert(first[0].includes('S8 dinámica 25x'))
assert(first[0].includes('Calidad 25x')&&first[0].includes('Conservadora 25x'))
assert.equal(alerts(fixture).length,0);
fixture.accounts[7].blocked=false;
assert(alerts(fixture)[0].includes('Manual + K'));
fixture.valid=false;
fixture.accounts[16].events=[{...event,type:'Cierre',pnl:1}];
assert.equal(alerts(fixture).length,0);
fixture.valid=true;
assert(alerts(fixture)[0].includes('Cierre'));
assert(first[0].includes('BG + BI + BQ + BU')&&first[0].includes('BG + BI + BQ + BR + BS + BU'))
assert(first[0].includes('24 + CG')&&first[0].includes('24 + CC + CF + CI')&&first[0].includes('CG + CJ + CK + CL + CM + CO'))
assert.equal((html.match(/id="account">([\s\S]*?)<\/select>/)[1].match(/<option[^>]*>/g)||[]).length,35)
assert(first[0].includes('Cartera BTC · Ganadora + Manual + K + BG'))
assert(first[0].includes('Cartera BTC · BG + TP Mecha M5'))
const bg=require('./bg-bi.cjs')
const ts=Date.UTC(2026,11,30,14)
const barsBG=Array.from({length:30},(_,i)=>[ts+(i-20)*60000,80200,80250,80100,80200,1])
const row={...signal,R:260,relative:2,quality:false,t:ts,until:ts+600000,target:82000,flags:{trend:true,volume:true}}
const replay=n=>bg.account(barsBG.slice(0,n),new Map(),[row],ts)
assert.equal(replay(20).active.status,'Pendiente')
barsBG[21]=[ts+60000,80200,80300,79999,80100,1]
assert.equal(replay(22).active.status,'Abierta')
barsBG[22]=[ts+120000,80100,80400,79990,80300,1]
barsBG[23][3]=80180;assert.equal(replay(23).positions.length,2)
barsBG[24]=[ts+240000,80200,80250,79999,80200,1]
assert.equal(replay(25).events.filter(x=>x.type==='Entrada').length,2)
barsBG[25]=[ts+300000,80200,80250,79500,79600,1]
assert.equal(replay(26).n,2)
barsBG[20][3]=79999
assert.equal(replay(26).n,0)
const historyBQ=Array.from({length:30},()=>({slot:1,regime:'trend',r:.4}))
assert.equal(bg.weight(historyBQ,1,'range',false),1.5)
assert.equal(bg.weight(historyBQ,1,'range',true),1)
assert.equal(bg.weight(historyBQ,1,'trend',true),1.75)
assert.equal(bg.weight(historyBQ,0,'trend',true),1)
barsBG[20][3]=80100
for(const profile of [1,2,3,4,5]){
 const account=bg.account(barsBG.slice(0,26),new Map(),[row],ts,profile)
 assert(account.events.some(e=>e.type==='Entrada'))
 assert(account.events.some(e=>e.type==='Cierre'))
}

const winBars=barsBG.slice(0,22)
winBars.push([ts+120000,80100,82100,80020,82040,1])
for(let i=3;i<=10;i++)winBars.push([ts+i*60000,82000,82060,81990,82020,1])
const laterRow={...row,t:ts+3*60000}
const paused=bg.account(winBars,new Map(),[row,laterRow],ts,4)
assert(paused.balance>252.5)
assert(paused.rejected.some(e=>e.reason==='Pausa diaria ART'))
const small={...row,target:80500,flags:{...row.flags,sweep:true}}
const pull=winBars.map(a=>a.slice())
for(let i=23;i<pull.length;i++)pull[i]=[pull[i][0],80510,80540,80505,80515,1]
pull[27]=[pull[27][0],80510,80550,80490,80540,1]
pull[28]=[pull[28][0],80540,80550,80530,80535,1]
pull[29][3]=80500
const cf=bg.account(pull,new Map(),[small],ts,4)
assert(cf.events.some(e=>e.id.startsWith('CF-')&&e.type==='Entrada'),JSON.stringify(cf.events))

const {demoAccounts}=require('./cartera-demo.cjs')
const sharedDemo=demoAccounts(barsBG.slice(0,26),new Map(),[row],[row],{missed:new Set()},ts)
assert.equal(sharedDemo.length,6)
assert(sharedDemo[0].events.some(e=>e.type==='Entrada'))
assert(sharedDemo[0].skips>0)
assert.equal(sharedDemo[0].balance,250+sharedDemo[0].log.reduce((total,x)=>total+x.pnl,0))

const wickBars=Array.from({length:300},(_,i)=>[ts+(i-290)*60000,79800,79880,79760,79830,1])
wickBars[281]=[ts-9*60000,79800,79810,79300,79700,1]
wickBars[284][4]=79700
wickBars[291]=[ts+60000,79900,80030,79870,79900,1]
wickBars[292]=[ts+120000,79870,79900,79280,79380,1]
const wickRow={...row,t:ts,s:-1,L:80000,R:260,quality:true,target:78000}
const wickDemo=demoAccounts(wickBars,new Map(),[wickRow],[],{missed:new Set()},ts,ts)
assert.equal(wickDemo[2].events.find(e=>e.type==='Entrada').target,79300.1)
assert.equal(wickDemo[2].n,1)
assert(wickDemo[2].balance>250)
assert.equal(wickDemo[1].n,0)

for(const v of wickDemo.slice(3)){
 assert.equal(v.events.find(e=>e.type==='Entrada').target,79300.1)
 assert.equal(v.n,1)
}
const {grade,factor}=require('./cartera-demo.cjs')
assert.deepEqual([0,1,2,3].map(k=>factor(k,false)),[.95,.95,1,1.2])
assert.deepEqual([0,1,2,3].map(k=>factor(k,true)),[.8,.8,1,1.1])
assert.equal(grade(wickBars,wickRow),grade(wickBars.slice(0,290),wickRow))
const estimate=vm.runInNewContext(script.slice(script.indexOf('function estimate'),script.indexOf('try{const saved'))+';estimate')
const short={L:48595.8,s:-1,stop:49147.6,target:45285,qty:.002,loss:1.18202035476,budget:.00472808151904,exitSlip:.0001}
const example=estimate(short,250,48212.6)
assert.equal(example.qty,.002)
assert(Math.abs(example.margin-3.887664)<1e-7)
assert(Math.abs(example.sl+short.loss)<1e-7)
assert.equal(estimate(short,500,48212.6).qty,.004)
assert.equal(estimate(short,50,48212.6),null)
assert.equal(estimate(short,250,48212.6,0,2.5,true),null)
assert(Math.abs(estimate({...short,carryUnit:-2},250,48212.6).now-example.now-.004)<1e-8)

{
 const elems={capital:{value:'250',validity:{valid:true}},followBalance:{checked:true},account:{selectedIndex:0},activePlans:{replaceChildren(){},add(){}},numbers:{},balanceInfo:{}}
 const saved=new Map()
 const data={valid:true,accounts:[{name:'A',balance:250.955,active:short},{name:'B',balance:220,active:short}],charts:{1:[[0,0,0,0,48500]]}}
 const calculate=vm.runInNewContext(script.slice(script.indexOf('function estimate'),script.indexOf('function render()'))+';calculate',{data,quote:()=>48500,liveBar:()=>null,$:id=>elems[id],Option:function(){},fmt:String,time:String,side:String,localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)}})
 calculate()
 assert.equal(elems.capital.value,'250.96')
 elems.account.selectedIndex=1
 calculate()
 assert.equal(elems.capital.value,'220.00')
 assert(elems.numbers.innerHTML.includes('0.002 BTC'))
 elems.followBalance.checked=false;elems.followBalance.onchange()
 elems.capital.value='500';elems.capital.oninput()
 assert(elems.numbers.innerHTML.includes('0.004 BTC'))
 data.accounts[1].balance=215
 elems.followBalance.checked=true;elems.followBalance.onchange()
 assert.equal(elems.capital.value,'215.00')
 assert.equal(saved.get('radar.capital'),'500')
}

const {defensive}=require('./cartera-demo.cjs')
wickBars[229][4]=79900;assert.equal(defensive(wickBars,wickRow),false)
assert.equal(defensive(wickBars,{...wickRow,s:1}),true)
const burst=wickBars.map((v,i)=>i>=285&&i<290?[...v.slice(0,5),10]:v)
assert(defensive(burst,wickRow))
const freeDemo=demoAccounts(wickBars,new Map(),[],[],{missed:new Set()},ts,ts,ts,{rows:[wickRow]})
assert(freeDemo[5].events.some(e=>e.type==='Entrada'&&e.source==='Pendiente libre 20%'))
assert(freeDemo.slice(0,5).every(a=>!a.events.length))
const dup=demoAccounts(wickBars,new Map(),[wickRow],[],{missed:new Set()},ts,ts,ts,{rows:[wickRow]})
assert.equal(dup[5].events.filter(x=>x.type==='Entrada').length,1)
assert.equal(dup[5].events.find(x=>x.type==='Entrada').source,'Ganadora')
console.log('OK');
})();

{
 const {wallet}=require('./cuenta-unica.cjs')
 const t=Date.UTC(2026,11,29,12),m=60000
 const profile=i=>({name:'p'+i,events:[],log:[],positions:[],start:t})
 const a=Array.from({length:34},(_,i)=>profile(i))
 function add(i,start,s,L,net){
  const row={t:start,id:'I'+i,s,L,stop:L-s*100,target:L+s*300,qty:.01,risk:.006,until:start+5*m}
  const emit=(type,at)=>a[i].events.push({...row,type,at})
  emit('Señal',start);emit('Entrada',start+m)
  if(net==null)a[i].positions.push({...row,status:'Abierta'})
  else{
   emit('Cierre',start+2*m)
   a[i].log.push({...row,closed:start+m,pnl:net,fees:.1})
  }
 }
 add(0,t,1,50000,8)
 add(28,t,1,50000,2)
 add(1,t+m,-1,50500,3)
 add(2,t+2*m,-1,49500,-1)
 add(3,t+1445*m,1,50000)
 add(4,t+1446*m,1,49900)
 add(5,t+1447*m,1,49800)
 const w=wallet(a,t+1450*m)
 assert.deepEqual(w.log.map(x=>x.owner),[28,2])
 assert.equal(w.balance,250+w.log[0].pnl+w.log[1].pnl)
 assert.equal(w.log[0].fees,.1*w.log[0].qty/.01)
 assert.equal(w.positions.length,2)
 assert.equal(w.risk.cap,w.balance*.01)
 assert.equal(w.risk.used,w.positions.reduce((n,p)=>n+p.loss,0))
 assert(Math.abs(w.risk.free+w.risk.used-w.risk.cap)<1e-8)
 assert.equal(w.returns[0].net,0)
 assert.equal(w.returns[1].net,w.log[0].pnl+w.log[1].pnl)
 assert.equal(w.returns[2].net,w.returns[1].net)
 assert(w.positions.every(x=>x.s===1))
 assert(w.positions.reduce((v,p)=>v+p.loss,0)<=w.balance*.01)
 assert(w.rejected.some(x=>x.reason==='Dirección opuesta'))
}
