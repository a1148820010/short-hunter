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
