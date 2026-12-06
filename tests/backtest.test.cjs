const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const engine = vm.createContext({});
if (fs.existsSync('app/src/main/assets/backtest.js'))
  vm.runInContext(fs.readFileSync('app/src/main/assets/backtest.js','utf8'), engine);
const run = source => vm.runInContext(source, engine);

test('main board ST limit switches on the effective date and follows cent rounding', () => {
  assert.equal(run("limitPrice(10.05,'000001','2026-07-03',true,1)"),10.55);
  assert.equal(run("limitPrice(10.05,'000001','2026-07-06',true,1)"),11.06);
  assert.equal(run("limitPrice(10.05,'300750','2026-07-06',false,-1)"),8.04);
});

test('fee includes commission floor, transfer fee and historical sell stamp tax', () => {
  assert.equal(run("executionFee(10000,'2023-08-25',true,0.0003,5)"),15.1);
  assert.equal(run("executionFee(10000,'2023-08-28',true,0.0003,5)"),10.1);
  assert.equal(run("executionFee(10000,'2023-08-28',false,0.0003,5)"),5.1);
});

test('T+1 and opening limit defer an exit to the next available session', () => {
  run(`
    const bars=Array.from({length:64},(_,i)=>{
      const d=new Date(Date.UTC(2026,8,i+1)).toISOString().slice(0,10);
      const c=10+i/10;
      return {date:d,open:c,close:c,high:c+.1,low:c-.1,vol:100};
    });
    Object.assign(bars[60],{open:16,close:16,high:16.2,low:14});
    Object.assign(bars[61],{open:14.4,close:14.4,high:14.4,low:14.4});
    Object.assign(bars[62],{open:14.5,close:14.6,high:14.9,low:14.4});
    const result=runBacktest(bars,bars,{code:'000001',capital:10000,commission:.0003,minCommission:5,slip:0,stop:.08,maxHold:60});
  `);
  assert.equal(run('result.trades.length'),1);
  assert.equal(run('result.trades[0].days'),3);
  assert.equal(run('result.trades[0].sell'),14.5);
  assert.equal(run('result.blocked'),1);
});
