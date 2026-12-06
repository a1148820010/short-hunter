function limitPrice(previousClose, code, date, riskWarning, direction) {
  const growth = /^68/.test(code) || (/^30/.test(code) && date >= '2020-08-24');
  const percent = growth ? 20 : riskWarning && date < '2026-07-06' ? 5 : 10;
  const cents = Math.round(previousClose * 100);
  const limit = Math.floor((cents * (100 + direction * percent) + 50) / 100);
  return Math.max(1, direction > 0 ? Math.max(cents + 1, limit) : Math.min(cents - 1, limit)) / 100;
}

function executionFee(amount, date, sell, commission, minimum) {
  const cents = value => Math.round(value * 100 + 1e-8) / 100;
  const transfer = date >= '2022-04-29' ? .00001 : .00002;
  const stamp = date >= '2023-08-28' ? .0005 : .001;
  return cents(cents(Math.max(minimum, amount * commission)) + cents(amount * transfer)
    + (sell ? cents(amount * stamp) : 0));
}

function runBacktest(adjusted, raw, options) {
  const {code,capital,commission,minCommission,slip,stop,maxHold}=options;
  const signals=new Map(adjusted.map(bar=>[bar.date,bar]));
  const k=raw.filter(bar=>signals.has(bar.date)).map(bar=>({...bar,signal:signals.get(bar.date)}));
  const trades=[];
  let cash=capital, position=null, peak=capital, maxDD=0, mark=capital, blocked=0;
  let pendingBuy=false, pendingSell='';
  const fee=(amount,date,sell)=>executionFee(amount,date,sell,commission,minCommission);
  const avg=(i,period)=>k.slice(i-period+1,i+1).reduce((sum,b)=>sum+b.signal.close,0)/period;
  const minShares=code.startsWith('68') ? 200 : 100;
  const lot=code.startsWith('68') ? 1 : 100;
  const execution=(bar,price,sell)=>{
    const slipped=Math.round(price*(1+(sell?-slip:slip))*100)/100;
    return Math.min(bar.high,Math.max(bar.low,slipped));
  };
  for(let i=59;i<k.length;i++){
    const bar=k[i], previous=k[i-1];
    const previousClose=bar.previousClose>0 ? bar.previousClose : previous.close;
    const up=limitPrice(previousClose,code,bar.date,false,1);
    const down=limitPrice(previousClose,code,bar.date,false,-1);
    const possibleStUp=limitPrice(previousClose,code,bar.date,true,1);
    const possibleStDown=limitPrice(previousClose,code,bar.date,true,-1);
    const tick=v=>Math.round(v*100);
    const uncertainOnePrice=bar.high===bar.low;
    if(pendingBuy&&!position){
      if(bar.vol<=0 || tick(bar.open)>=tick(up) || (uncertainOnePrice && tick(bar.open)===tick(possibleStUp))){
        blocked++;
      }else{
        const price=execution(bar,bar.open,false);
        const affordable=Math.min((cash-minCommission)/(price*1.00003),cash/(price*(1+commission+.00003)));
        const qty=Math.floor(affordable/lot)*lot;
        if(qty>=minShares){
          const amount=price*qty, fees=fee(amount,bar.date,false), cost=amount+fees;
          cash-=cost;
          position={price,qty,fees,cost,i,date:bar.date,stop:price*(bar.signal.open/bar.open)*(1-stop)};
        }else blocked++;
      }
      pendingBuy=false;
    }
    if(position && i>position.i){
      const rawStop=position.stop*bar.open/bar.signal.open;
      if(!pendingSell && bar.low<=rawStop)pendingSell='止损（含跳空）';
      if(pendingSell){
        const price=pendingSell==='止损（含跳空）' ? Math.min(bar.open,rawStop) : bar.open;
        if(bar.vol<=0 || tick(price)<=tick(down) || (uncertainOnePrice && tick(bar.open)===tick(possibleStDown))){
          blocked++;
          pendingSell='受限后延迟退出';
        }else{
          const sell=execution(bar,price,true), amount=sell*position.qty, fees=fee(amount,bar.date,true);
          cash+=amount-fees;
          trades.push({buyDate:position.date,sellDate:bar.date,buy:position.price,sell,qty:position.qty,
            days:i-position.i+1,fees:position.fees+fees,net:(amount-fees-position.cost)/position.cost*100,reason:pendingSell});
          position=null;
          pendingSell='';
        }
      }
    }
    const close=bar.signal.close;
    if(position && !pendingSell && (close<avg(i,20) || avg(i,5)<avg(i,10) || i-position.i+1>=maxHold))
      pendingSell=i-position.i+1>=maxHold?'达到最长持仓':'趋势转弱';
    if(!position && bar.vol>0 && close>avg(i,20) && avg(i,20)>avg(i,60) && avg(i,5)>avg(i,10)) pendingBuy=true;
    mark=cash+(position ? bar.close*position.qty-fee(bar.close*position.qty,bar.date,true) : 0);
    peak=Math.max(peak,mark);
    maxDD=Math.max(maxDD,(peak-mark)/peak);
  }
  const wins=trades.filter(t=>t.net>0), losses=trades.filter(t=>t.net<=0);
  const sumWin=wins.reduce((sum,t)=>sum+t.net,0),sumLoss=losses.reduce((sum,t)=>sum+t.net,0);
  return {count:trades.length,total:(mark/capital-1)*100,blocked,
    openReturn:position?(mark-cash-position.cost)/position.cost*100:null,
    period:k[0]?.date+' 至 '+k.at(-1)?.date, winRate:trades.length?wins.length/trades.length*100:0,
    profitFactor:sumLoss<0 ? -sumWin/sumLoss : null,
    avgWin:wins.length?sumWin/wins.length:0,avgLoss:losses.length?sumLoss/losses.length:0,maxDD:maxDD*100,trades};
}
