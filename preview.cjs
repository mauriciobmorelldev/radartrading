const {detect,minute:m,day}=require('./acf-simulador.cjs');
const {combined}=require('./impulso-riesgo.cjs');
function preview(b){
 const end=b.at(-1)[0]+m, price=b.at(-1)[4];
 const due=new Map();
 for(const [id,n,window] of [['C',5,2],['F3.2',15,5],['K',15,5],['Impulso',60,10]]){
  const left=n-end/m%n;
  if(left<=window)due.set(id,end+left*m);
 }
 if(!due.size)return [];
 // Proyección aislada. Conserva OHLC y volumen ya observados en la vela parcial.
 const from=Math.max(b[0][0],Math.floor(end/day)*day-32*day);
 const p=b.slice((from-b[0][0])/m),first=Math.floor(p.length/15)*15-90;
 for(let t=end;t<Math.max(...due.values());t+=m)p.push([t,price,price,price,price,0]);
 const cs=due.has('C')?detect(p,first).rows:[];
 const groups=new Map(),today=Math.floor(end/day)*day;
 function add(rows,indices){
  for(const {id,t,s} of rows){
   if(t!==due.get(id))continue;
   const key=id+'/'+s;
   if(!groups.has(key))groups.set(key,{id,t,s,indices:[]});
   groups.get(key).indices.push(...indices);
  }
 }
 add(combined(p,end+1,cs),[0,1,2,3,4,5,6,7]);
 if(due.has('K'))add(require('./k.cjs').generate(p,today),[7]);
 const {flexibleRows,freeRows}=require('./radar-calidad.cjs');
 const [flex,strict]=flexibleRows(p,today,cs);
 add(flex,[8,10,12,13]);
 add(strict,[9,11]);
 add(freeRows(p,today,flex,.2),[14,16,17,18,19,20,21]);
 add(freeRows(p,today,flex,.25),[15]);
 return [...groups.values()];
}
module.exports={preview};
