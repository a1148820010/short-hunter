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
