const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const fs = require('node:fs');
const vm = require('node:vm');
const curl = promisify(execFile);
const requests = new Map();
const evidence = [];
const assetDir = 'app/src/main/assets/';
const html = fs.readFileSync(assetDir+'index.html','utf8');

async function request(url) {
  const started=new Date().toISOString();
  const host=new URL(url).hostname;
  const client=process.platform==='win32'?'curl.exe':'curl';
  const args=['-sS','--compressed','--max-time','14','-A','Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36',
    '-e',host.endsWith('.gtimg.cn')?'https://gu.qq.com/':'https://quote.eastmoney.com/','-w','\nSHORT_HUNTER_HTTP:%{http_code}',url];
  const entry={url,started};
  try {
    const {stdout}=await curl(client,args,{encoding:'buffer',maxBuffer:4*1024*1024});
    const text=new TextDecoder(host==='qt.gtimg.cn'?'gb18030':'utf-8').decode(stdout);
    const marker='\nSHORT_HUNTER_HTTP:';
    const split=text.lastIndexOf(marker);
    entry.http=split<0?0:Number(text.slice(split+marker.length));
    if(entry.http!==200)throw Error('HTTP '+entry.http);
    const body=text.slice(0,split);
    entry.bytes=Buffer.byteLength(body);
    return body;
  }catch(e){
    entry.error=e.stderr?.toString().trim()||e.message;
    if(!entry.http)entry.http=0;
    throw Error(entry.error);
  }finally{
    entry.finished=new Date().toISOString();
    evidence.push(entry);
  }
}

function cached(url) {
  if(!requests.has(url)) requests.set(url,request(url));
  return requests.get(url);
}

const ctx=vm.createContext({window:{addEventListener(){}},localStorage:{getItem(){return null;}},liveRequest:cached});
for (const script of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) {
  if (script[1]==='wave.js') break;
  vm.runInContext(script[1] ? fs.readFileSync(assetDir+script[1],'utf8') : script[2], ctx);
}
const run = source => vm.runInContext(source,ctx);
run('nativeGet = liveRequest');

async function result(promise) {
  try { return await promise; }
  catch(e) { return {error:e.message}; }
}

async function checkStock(code) {
  const q=JSON.stringify(code);
  const quote=await result(run(`getStockQuote({code:${q},secid:sid(${q})})`));
  const secondary=await result(run(`tencentQuote(${q})`));
  const analysis=await result(run(`analyze(${q})`));
  const adjusted=await result(run(`loadHistory({code:${q},secid:sid(${q})},1250)`));
  const raw=await result(run(`loadHistory({code:${q},secid:sid(${q})},1250,false)`));
  const summarize = history => history.error ? history : {
    source:history.source, count:history.lines.length, first:history.lines[0]?.date, last:history.lines.at(-1)
  };
  let backtest;
  if(raw.lines?.length>=75 && adjusted.lines?.length>=75) {
    ctx.example={raw:raw.lines,adjusted:adjusted.lines,code};
    backtest=run(`runBacktest(example.adjusted,example.raw,{code:example.code,capital:100000,
      commission:.0006,minCommission:5,slip:.0005,stop:.08,maxHold:60})`);
    backtest={count:backtest.count,blocked:backtest.blocked,total:backtest.total,period:backtest.period};
  }
  return {code,quote,secondary,analysis:analysis.error?analysis:{
    name:analysis.name,historySource:analysis.historySource,bars:analysis.lines.length,
    main:analysis.main,mainRatio:analysis.mainRatio,turn:analysis.turn,pct:analysis.pct,valuation:analysis.valuation,
    quality:analysis.quality
  },adjusted:summarize(adjusted),raw:summarize(raw),backtest};
}

(async()=>{
  const stocks=await Promise.all((process.argv.slice(2).length?process.argv.slice(2):['600519','000001','300750','688981']).map(checkStock));
  const listing=await result(run(`getJson('https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=100&po=1&np=1&fltt=2&fid=f6&fs=m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23&fields=f2,f3,f6,f8,f12,f14,f20')`));
  const list=listing?.data?.diff;
  const marketList=listing.error?listing:{total:listing?.data?.total,rows:list?Object.keys(list).length:0};
  process.stdout.write(JSON.stringify({ended:new Date().toISOString(),stocks,marketList,requests:evidence},null,2)+'\n');
})().catch(error=>{process.stderr.write(error.stack+'\n');process.exitCode=1;});
