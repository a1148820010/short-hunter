const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('app/src/main/assets/index.html', 'utf8');

function load() {
  const context = vm.createContext({window: {addEventListener() {}}, localStorage: {getItem() {return null;}}});
  for (const script of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) {
    if (script[1] === 'wave.js') break;
    vm.runInContext(script[1] ? fs.readFileSync('app/src/main/assets/' + script[1], 'utf8') : script[2], context);
  }
  return context;
}

test('normalized Eastmoney price and timestamp survive zero f124', async () => {
  const context = load();
  vm.runInContext(`
    nativeGet = async url => {
      if (url.includes('qt.gtimg.cn')) throw Error('offline');
      if (url.includes('fflow')) return '{"data":null}';
      if (url.includes('/stock/get')) return JSON.stringify({data:{
        f43:12.19,f57:'000001',f58:'平安银行',f86:Math.floor(Date.now()/1000),
        f124:0,f168:0.79,f170:0.74,f62:3,f164:5.44
      }});
      return JSON.stringify({data:{code:'000001',klines:Array.from({length:12},(_,i)=>
        '2026-11-'+String(i+1).padStart(2,'0')+',12,12.1,12.2,11.9,100,120000,0,0.74,0.09,0.79')}});
    };
  `, context);
  const result = await vm.runInContext("analyze('000001')", context);
  assert.equal(result.price, 12.19);
  assert.equal(result.turn, 0.79);
  assert.equal(result.valuation.peTTM, 5.44);
  assert.equal(result.main, null);
  assert.equal(result.quality.valid, true);
});

test('K-line parser rejects missing OHLC and sorts unique dates', () => {
  const context = load();
  const dates = vm.runInContext(`parseEastmoneyLines({data:{code:'000001',klines:[
    '2026-12-03,12,12.1,12.2,11.9,100,120000',
    '2026-12-01,,12.1,12.2,11.9,100,120000',
    '2026-12-02,12,12.1,12.2,11.9,100,120000',
    '2026-12-02,12,12.1,12.2,11.9,100,120000'
  ]}},'000001').map(x=>x.date).join(',')`, context);
  assert.equal(dates, '2026-12-02,2026-12-03');
});

test('holding refresh succeeds when both historical endpoints are unavailable', async () => {
  const context=load();
  vm.runInContext(`
    nativeGet=async url=>{
      if(url.includes('qt.gtimg.cn')) throw Error('Tencent quote offline');
      if(!url.includes('/stock/get')) throw Error('Unexpected K-line request');
      return JSON.stringify({data:{f43:12.19,f57:'000001',f86:Math.floor(Date.now()/1000)}});
    };
  `,context);
  const result=await vm.runInContext("analyze('000001',{quoteOnly:true})",context);
  assert.equal(result.price,12.19);
  assert.equal(result.quality.valid,true);
});

test('stale secondary quotes neither flag divergence nor claim dual-source validation', () => {
  const context=load();
  const q=vm.runInContext(`quoteQuality(10,{price:14,time:new Date('2026-12-03T09:30:00+08:00')},
    new Date('2026-12-04T10:00:00+08:00'),new Date('2026-12-04T10:00:30+08:00'),true)`,context);
  assert.equal(q.valid,true);
  assert.equal(q.dual,false);
  assert.equal(q.diff,null);
});

test('Tencent daily bars are used when Eastmoney K-line connection fails', async () => {
  const context=load();
  vm.runInContext(`
    nativeGet=async url=>{
      if(url.includes('push2his')) throw Error('Connection closed');
      return '{"data":{"sh600519":{"qfqday":[["2026-12-03","1477.02","1485","1485","1466","29834"],["2026-12-04","1489.88","1513","1518.51","1472.8","57515"]]}}}';
    };
  `,context);
  const result=await vm.runInContext("loadHistory({code:'600519',secid:'1.600519'},120)",context);
  assert.equal(result.source,'腾讯');
  assert.equal(result.lines[1].close,1513);
  assert.equal(result.lines[1].vol,57515);
});

function installQuotes(context, east, tencent) {
  context.eastFixture=east;
  context.tencentFixture=tencent;
  vm.runInContext(`
    const fixtureNow = new Date('2026-12-04T10:00:30+08:00');
    const OriginalDate = Date;
    globalThis.Date = class extends OriginalDate {
      constructor(...args){super(...(args.length ? args : [fixtureNow.getTime()]));}
      static now(){return fixtureNow.getTime();}
    };
    nativeGet=async url=>{
      if(url.includes('qt.gtimg.cn')){
        const cells=Array(84).fill('');
        for(const [index,value] of Object.entries(tencentFixture))cells[index]=value;
        return 'v_sz000001="'+cells.join('~')+'";';
      }
      if(url.includes('/stock/get')){
        if(eastFixture===null)throw Error('HTTP 503');
        return JSON.stringify({data:{f57:'000001',...eastFixture}});
      }
      if(url.includes('fflow')) return '{"data":{"code":"000001","klines":["2026-12-04,1000000,0,0,0,0,5"]}}';
      return JSON.stringify({data:{code:'000001',klines:Array.from({length:12},(_,i)=>
        '2026-11-'+String(i+1).padStart(2,'0')+',12,12.1,12.2,11.9,100,120000,0,0.74,0.09,0.79')}});
    };
  `,context);
}
const tencent={1:'平安银行',2:'000001',3:'12.90',6:'30',30:'20261204100000',32:'0.74',35:'12.90/30/38700',37:'99',38:'4.1'};

test('Tencent fallback keeps holdings and research available without claiming Eastmoney coverage', async () => {
  const context=load();
  installQuotes(context,null,tencent);
  const quote=await vm.runInContext("analyze('000001',{quoteOnly:true})",context);
  assert.equal(quote.price,12.9);
  assert.equal(quote.source,'腾讯');
  assert.equal(quote.quality.valid,true);
  assert.equal(quote.quality.dual,false);
  const research=await vm.runInContext("analyze('000001')",context);
  assert.equal(research.turn,4.1);
  assert.equal(research.amount,38700);
  assert.equal(research.valuation.peTTM,null);
  assert.equal(research.closeOK,false);
});

test('fresh Tencent replaces an old Eastmoney timestamp without creating a false divergence', async () => {
  const context=load();
  installQuotes(context,{f43:13.6,f86:Date.parse('2026-12-04T09:50:00+08:00')/1000},tencent);
  const quote=await vm.runInContext("getStockQuote({code:'000001',secid:'0.000001'})",context);
  assert.equal(quote.source,'腾讯');
  assert.equal(quote.quality.valid,true);
  assert.equal(quote.quality.dual,false);
});

test('a disagreement between fresh quotes blocks signals even when a fallback exists', async () => {
  const context=load();
  installQuotes(context,{f43:13.6,f86:Date.parse('2026-12-04T10:00:03+08:00')/1000},tencent);
  const quote=await vm.runInContext("getStockQuote({code:'000001',secid:'0.000001'})",context);
  assert.equal(quote.source,'东方财富');
  assert.equal(quote.quality.divergent,true);
  assert.equal(quote.quality.valid,false);
});

test('a stale Tencent fallback is never treated as a current holding price', async () => {
  const context=load();
  installQuotes(context,null,{...tencent,30:'20261204093000'});
  await assert.rejects(vm.runInContext("analyze('000001',{quoteOnly:true})",context),/报价/);
});

test('live Tencent wire ordering distinguishes turnover from amount in ten-thousand yuan', async () => {
  const context=load();
  installQuotes(context,null,{...tencent,37:'184995',38:'0.79',45:'2365.58'});
  const quote=await vm.runInContext("tencentQuote('000001')",context);
  assert.equal(quote.turn,0.79);
  assert.equal(quote.cap,236558000000);
});

test('market fallback batches report codes and keeps other batches after one quote request fails', async () => {
  const context=load();
  vm.runInContext(`
    let requested=[];
    const values=Array.from({length:161},(_,i)=>String(i+1).padStart(6,'0'));
    getJson=async url=>{
      if(!url.includes('RPT_LICO_FN_CPD'))throw Error('Unexpected endpoint');
      return {result:{pages:1,data:values.map(SECURITY_CODE=>({SECURITY_CODE}))}};
    };
    nativeGet=async url=>{
      const symbols=url.split('q=')[1].split(',');
      requested.push(symbols.length);
      if(symbols.includes('sz000081'))throw Error('Simulated second batch failure');
      return symbols.map(symbol=>{
        const a=Array(51).fill('');
        a[1]=symbol;a[2]=symbol.slice(2);a[3]='12.19';a[6]='1533255';
        a[30]=shDate(new Date()).replace(/-/g,'')+new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Shanghai',hourCycle:'h23'}).replace(/:/g,'');
        a[32]='0.74';a[35]='12.19/1533255/1849946977';a[37]='184995';a[38]='3.5';a[45]='180';
        return 'v_'+symbol+'="'+a.join('~')+'";';
      }).join('\\n');
    };
  `,context);
  const result=await vm.runInContext('reportPoolQuotes(true,()=>{},()=>false)',context);
  assert.equal(result.poolSize,161);
  assert.equal(result.rows.length,81);
  assert.equal(result.failedBatches,1);
  assert.equal(result.rows[0].f8,3.5);
  assert.equal(result.rows.at(-1).f12,'000161');
  assert.deepEqual(Array.from(vm.runInContext('requested',context)),[80,80,1]);
});
