const {minimum}=require('./radar-calidad.cjs')
const m=60000
function portfolioRisk(x,{balance,peak,opening,unit}){
 if(x.source==='Manual + K'||x.source==='K 4.5R')return minimum.risk(x,1-balance/peak,{balance,unit})
 const d=1-balance/peak,art=new Date(x.t-180*m)
 let r=Math.min(Math.max(.005,.01/x.relative)*.7,.006)*(x.sweep?1.3:1)
 if(art.getUTCDay()===6||art.getUTCHours()===5)r=Math.min(r,Math.ceil(50/(.001*x.L))*.001*unit/balance+1e-10)
 else r*= (x.quality?1.3:1)*(d>=.1?.6:d>=.05?.85:1)*(x.age<=240?1.25:1)*(x.relative>1.3?.8:x.relative<.8?1.1:1)
 const hot=x.hot?1.25:.85,profit=balance>opening?1.3:1
 const high=x.flags.trend&&x.flags.volume&&x.flags.sweep&&x.edge>0?1.5:1
 const reinvest=balance>250&&d<.04?1+Math.min(.25,(balance-250)/balance):1
 r=Math.min(r,.0056)*(x.session?1.5:1)*hot*profit*high*reinvest
 return x.parent?Math.min(.002,r):x.source==='CF'?r*.7:r
}
module.exports={portfolioRisk}
