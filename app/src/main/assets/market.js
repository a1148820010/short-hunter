const eastHistoryUrl = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?';
const shDate = date => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(date);

function cleanBars(bars) {
  const valid = bars.filter(b => /^\d{4}-\d{2}-\d{2}$/.test(b.date)
    && [b.open, b.close, b.high, b.low].every(v => v > 0)
    && b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close)
    && b.vol !== null && b.vol >= 0);
  return [...new Map(valid.map(b => [b.date, b])).values()].sort((a, b) => a.date.localeCompare(b.date));
}

function parseEastmoneyLines(response, code) {
  if (response?.data?.code !== code || !Array.isArray(response.data.klines)) return [];
  return cleanBars(response.data.klines.filter(row => typeof row === 'string').map(row => {
    const [date, open, close, high, low, vol, amount, , pct, change, turn] = row.split(',');
    return {date, open:n(open), close:n(close), high:n(high), low:n(low), vol:n(vol), amount:n(amount), pct:n(pct), turn:n(turn), previousClose:n(change)===null?null:n(close)-n(change)};
  }));
}

async function loadHistory({code, secid}, count, adjusted = true) {
  try {
    const response = await getJson(eastHistoryUrl + 'secid=' + secid + '&klt=101&fqt=' + (adjusted ? 1 : 0)
      + '&lmt=' + count + '&end=20500101&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61');
    const lines = parseEastmoneyLines(response, code);
    if (lines.length) return {lines, source:'东方财富'};
  } catch (e) { /* Try Tencent history when Eastmoney is unavailable. */ }
  const symbol = txCode(code);
  const response = await getJson('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param='
    + symbol + ',day,,,' + Math.min(count, 640) + ',' + (adjusted ? 'qfq' : ''));
  const series = response?.data?.[symbol];
  const raw = adjusted ? (series?.qfqday ?? series?.day) : series?.day;
  if (!Array.isArray(raw)) throw Error('东方财富和腾讯日K均未返回有效数据');
  const lines = cleanBars(raw.filter(Array.isArray).map(([date, open, close, high, low, vol]) =>
    ({date, open:n(open), close:n(close), high:n(high), low:n(low), vol:n(vol), amount:null, pct:null, turn:null})));
  for (let i=1; i<lines.length; i++) lines[i].pct = (lines[i].close / lines[i-1].close - 1) * 100;
  return {lines, source:'腾讯'};
}

function parseTencentQuote(text, code) {
  const parts = text.split('~');
  const stamp = parts[30]?.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!stamp || parts[2] !== code || !(n(parts[3]) > 0)) return null;
  const [, y, m, d, h, min, seconds] = stamp;
  const time = new Date(y+'-'+m+'-'+d+'T'+h+':'+min+':'+seconds+'+08:00');
  if (!Number.isFinite(time.getTime())) return null;
  const packed = parts[35]?.split('/');
  const capInHundredMillions = n(parts[45]);
  return {price:n(parts[3]), time, name:parts[1]?.trim(), volume:n(parts[6]),
    pct:n(parts[32]), turn:n(parts[38]), amount:packed?.length===3 ? n(packed[2]) : null,
    cap:capInHundredMillions===null ? null : Math.round(capInHundredMillions*1e8)};
}

async function tencentQuote(code) {
  try {
    return parseTencentQuote(await nativeGet('https://qt.gtimg.cn/q=' + txCode(code)),code);
  } catch (e) { return null; }
}

function reportPoolPeriod(now = new Date()) {
  const date=shDate(now), y=Number(date.slice(0,4)), md=date.slice(5);
  if (md>='10-31') return y+'-09-30';
  if (md>='08-31') return y+'-06-30';
  if (md>='04-30') return y+'-03-31';
  return (y-1)+'-09-30';
}

async function reportPoolQuotes(mainOnly, progress, stopped) {
  const reportDate=reportPoolPeriod(), pool=new Set();
  let pages=1, reportError=null, failedBatches=0, checked=0, quoted=0;
  for (let page=1;page<=pages&&!stopped();page++) {
    progress('东方财富财报股票池 · 第 '+page+' 页');
    try {
      const url='https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_LICO_FN_CPD'
        +'&columns=SECURITY_CODE&sortColumns=SECURITY_CODE&sortTypes=1&pageSize=500&pageNumber='+page
        +'&filter='+encodeURIComponent("(REPORTDATE='"+reportDate+"')");
      const result=(await getJson(url))?.result;
      const pageCount=n(result?.pages);
      if(!Array.isArray(result?.data)||!result.data.length||!Number.isInteger(pageCount)||pageCount<1||pageCount>30)
        throw Error('未取得有效财报股票池');
      pages=pageCount;
      for(const row of result.data){
        const code=row?.SECURITY_CODE;
        if(typeof code==='string'&&supportedStock(code)&&(!mainOnly||/^(00|60)/.test(code)))pool.add(code);
      }
    }catch(e){reportError='第 '+page+' 页：'+e.message;break;}
  }
  const codes=[...pool], batches=[];
  for(let i=0;i<codes.length;i+=80)batches.push(codes.slice(i,i+80));
  const results=[];
  let next=0, consecutiveFailures=0;
  async function scanBatch(){
    while(next<batches.length&&!stopped()&&consecutiveFailures<4){
      const index=next++,batch=batches[index];
      try {
        const text=await nativeGet('https://qt.gtimg.cn/q='+batch.map(txCode).join(','));
        const replies=new Map();
        for(const line of text.split(/[;\r\n]+/)){
          const match=line.trim().match(/^v_((?:sh|sz)\d{6})="([^"]*)"/);
          if(match)replies.set(match[1],match[2]);
        }
        if(!replies.size)throw Error('腾讯批量报价无有效格式');
        const now=new Date(),open=marketInfo(now).open;
        results[index]=batch.flatMap(code=>{
          const payload=replies.get(txCode(code));
          const q=payload&&parseTencentQuote(payload,code);
          if(!q||!quoteQuality(q.price,null,q.time,now,open).valid||!q.name||
              [q.pct,q.amount,q.turn,q.cap].some(v=>v===null))return [];
          return [{f12:code,f14:q.name,f2:q.price,f3:q.pct,f6:q.amount,f8:q.turn,f20:q.cap}];
        });
        quoted+=results[index].length;
        consecutiveFailures=0;
      }catch(e){failedBatches++;consecutiveFailures++;}
      checked+=batch.length;
      progress('腾讯批量报价 · 已检查 '+checked+'/'+codes.length+' 只 · 有效 '+quoted+' 只');
    }
  }
  await Promise.all([scanBatch(),scanBatch()]);
  return {rows:results.flat(),poolSize:codes.length,checked,failedBatches,reportDate,reportError};
}

function quoteQuality(primary, secondary, quoteTime, now = new Date(), open = marketInfo(now).open) {
  const age = quoteTime && Number.isFinite(quoteTime.getTime()) ? (now - quoteTime)/1000 : null;
  const otherAge = secondary ? (now - secondary.time)/1000 : null;
  const stale = age === null || age < -60 || age > 7*86400 || (open && age > 120);
  const dual = Boolean(primary > 0 && !stale && secondary && otherAge >= -60
    && shDate(quoteTime) === shDate(secondary.time) && (!open || otherAge <= 120));
  const diff = dual ? Math.abs(primary-secondary.price)/primary*100 : null;
  const divergent = diff !== null && diff > 0.8;
  return {age, diff, stale, divergent, valid:primary > 0 && !stale && !divergent, dual};
}

async function eastMoneyFlow(r) {
  try {
    const response = await getJson('https://push2his.eastmoney.com/api/qt/stock/fflow/daykline/get?secid='
      + r.secid + '&lmt=3&fields1=f1,f2,f3,f7&fields2=f51,f52,f53,f54,f55,f56,f57');
    if (response?.data?.code !== r.code) return [];
    return (response.data.klines || []).filter(row => typeof row === 'string').map(row => row.split(','));
  } catch (e) { return []; }
}

async function getStockQuote(r) {
  const [response, tx] = await Promise.all([
    getJson('https://push2.eastmoney.com/api/qt/stock/get?secid=' + r.secid
      + '&fltt=2&fields=f43,f47,f48,f57,f58,f86,f116,f162,f164,f167,f168,f170').catch(()=>null),
    tencentQuote(r.code)
  ]);
  const d = response?.data?.f57 === r.code ? response.data : null;
  const now = new Date(), candidate = new Date((n(d?.f86) ?? 0)*1000);
  const quoteTime = n(d?.f86)>0 && Number.isFinite(candidate.getTime()) ? candidate : null;
  const price=n(d?.f43);
  const quality=quoteQuality(price,tx,quoteTime,now);
  if (tx && (!(price>0) || quality.stale)) {
    const fallbackQuality=quoteQuality(tx.price,null,tx.time,now);
    if(fallbackQuality.valid) {
      return {d:null, price:tx.price, quoteTime:tx.time, quality:fallbackQuality, txPrice:null,
        source:'腾讯', name:tx.name||r.code, pct:tx.pct, turn:tx.turn, amount:tx.amount, volume:tx.volume};
    }
  }
  if (!(price>0)) throw Error('东方财富及腾讯均未提供有效报价');
  return {d, price, quoteTime, quality, txPrice:quality.dual ? tx.price : null, source:'东方财富',
    name:typeof d.f58==='string' ? d.f58 : r.code,
    pct:n(d.f170), turn:n(d.f168), amount:n(d.f48), volume:n(d.f47)};
}

async function analyze(q, {quoteOnly = false} = {}) {
  const r = await resolveStock(q);
  const quotePromise = getStockQuote(r);
  if (quoteOnly) {
    const {price, quality, name, source, quoteTime} = await quotePromise;
    return {price, quality, name, source, quoteTime, code:r.code};
  }
  const [{d, price, quoteTime, quality, txPrice, source, name, pct, turn, amount, volume:curVol}, history, flow] = await Promise.all([
    quotePromise, loadHistory(r, 120), eastMoneyFlow(r)
  ]);
  const lines = quoteTime ? history.lines.filter(bar => bar.date <= shDate(quoteTime)) : history.lines;
  if (lines.length < 10) throw Error('有效历史K线不足10根');
  const totalCap=n(d?.f116);
  const funds=quoteTime ? flow.find(row => row[0] === shDate(quoteTime)) : null;
  const main=n(funds?.[1]), mainRatio=n(funds?.[6]);
  const avg = count => lines.slice(-count).reduce((sum, bar) => sum+bar.close, 0)/count;
  const ma10=avg(10), ma5=avg(5), mi=marketInfo();
  const prev = quoteTime ? lines.filter(bar => bar.date < shDate(quoteTime)).at(-1) : null;
  const progress = quoteTime && shDate(quoteTime) === shDate(new Date()) ? mi.progress : 1;
  const vr = prev?.vol>0 && curVol!==null && progress>0 ? curVol/(prev.vol*Math.max(.12,progress)) : null;
  const shrink=vr===null ? null : vr<.92;
  const above=price>=ma10, rST=/ST|退/i.test(name), rCap=totalCap>2e11, rA=riskA(lines,price,ma10);
  let score=(above?25:0)+(shrink?20:0)+(turn>=3&&turn<=12?15:0)+(main>0?20:0)
    +(pct!=null&&pct>=-2&&pct<=6?10:0)+(price>=ma5?5:0)+(mainRatio>3?5:0)-(rST?40:0)-(rCap?10:0)-(rA?30:0);
  score=quality.valid ? Math.max(0,Math.min(100,score)) : 0;
  const closeOK=source==='东方财富'&&quality.valid&&above&&shrink===true&&turn>=3&&turn<=12&&main>0&&!rST&&!rA;
  return {name, code:r.code, source, price, txPrice, pct, turn, main, mainRatio, totalCap,
    valuation:{peDynamic:n(d?.f162),pb:n(d?.f167),peTTM:n(d?.f164),source:d?'东方财富行情接口':null},
    amount,ma5,ma10,vr,shrink,above,rST,rCap,rA,score,closeOK,lines,historySource:history.source,quoteTime,quality};
}
