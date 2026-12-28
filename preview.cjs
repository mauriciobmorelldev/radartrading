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
 const seen=new Set(),out=[];
 for(const {id,t,s} of combined(p,end+1,cs).concat(due.has("K")?require("./k.cjs").generate(p,Math.floor(end/day)*day).filter(x=>x.t>end):[])){
  if(t!==due.get(id)||seen.has(id+s))continue;
  seen.add(id+s);out.push({id,t,s});
 }
 return out;
}
module.exports={preview};
