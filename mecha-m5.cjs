const m=60000

// The newest eligible bearish candle must have a lower wick that all
// subsequent fully closed M5 candles have left untouched.
function bearishWick(index, entry, risk, lookback, minR, read){
 const last=Math.floor(index/5)*5
 let subsequentLow=Infinity
 for(let j=last-5;j>=Math.max(0,last-5*lookback);j-=5){
  let low=Infinity
  for(let k=j;k<j+5;k++)low=Math.min(low,read(k,2))
  const open=read(j,0),close=read(j+4,3)
  const target=Math.ceil((low+.1)*10)/10
  const reward=entry-target
  if(close<open&&close-low>=.15*(open-close)&&low<subsequentLow&&reward>=risk*minR&&reward<=risk*5)return target
  subsequentLow=Math.min(subsequentLow,low)
 }
}

function wickTarget(b,x){
 if(x.s!==-1)return
 const index=(x.t-b[0][0])/m
 return bearishWick(index,x.L,x.R,48,2,(row,col)=>b[row][col+1])
}

const wickHold=id=>id==='C'?240:id==='F3.2'?720:960
module.exports={bearishWick,wickTarget,wickHold}
