const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(initial = {}) {
  const storage = new Map(Object.entries(initial)), elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {value:'', textContent:'', innerHTML:''});
    return elements.get(id);
  };
  const window = {};
  const context = vm.createContext({
    window, document:{getElementById:element}, confirm:()=>true,
    navigator:{clipboard:{writeText:async()=>{throw Error('denied');}}},
    localStorage:{
      getItem:key=>storage.get(key) ?? null,
      setItem:(key,value)=>storage.set(key,value)
    },
    shDate:()=> '2026-12-06',
    supportedStock:code=>/^(00|30|60|68)\d{4}$/.test(code)
  });
  vm.runInContext(fs.readFileSync('app/src/main/assets/wave.js','utf8'),context);
  return {window, element, context, storage};
}
const ledgerKey = 'shortHunterLedgerV2';
const seed = JSON.stringify({version:2,holdings:[{code:'000001',qty:100,cost:10}],journal:[]});

test('a same-day purchase records the fill and updates weighted cost together', () => {
  const {window,element,storage} = setup({[ledgerKey]:seed});
  for (const [id,value] of Object.entries({tradeCode:'000001',tradeSide:'buy',tradeQty:'100',tradePrice:'12',tradeFee:'5',tradeDate:'2026-12-06'})) element(id).value=value;
  window.waveRecordTrade();
  const ledger=JSON.parse(storage.get(ledgerKey));
  assert.deepEqual(ledger.holdings,[{code:'000001',qty:200,cost:11.025}]);
  assert.equal(ledger.journal.length,1);
});

test('restore rejects impossible dates before changing persisted state', () => {
  const {window,element,storage} = setup({[ledgerKey]:seed});
  element('ledgerRestore').value=JSON.stringify({version:1,holdings:[],journal:[
    {code:'000001',qty:100,price:10,side:'buy',fee:0,date:'2026-02-30',note:''}
  ]});
  window.waveRestoreLedger();
  assert.equal(storage.get(ledgerKey),seed);
  assert.match(element('journalStatus').textContent,/恢复失败/);
});

test('damaged holdings are detected and input failures are reported without throwing', () => {
  const corrupt=JSON.stringify({version:2,holdings:[{code:'000001',qty:-1,cost:10}],journal:[]});
  const {window,storage,element} = setup({[ledgerKey]:corrupt});
  element('holdCode').value='600519';
  element('holdQty').value='100';
  element('holdCost').value='10';
  assert.match(element('holdStatus').textContent,/账本读取失败/);
  assert.doesNotThrow(()=>window.waveAddHolding());
  assert.equal(storage.get(ledgerKey),corrupt);
});

test('risk cooldown follows stock code across a display name change', async () => {
  const {context,window,storage}=setup();
  vm.runInContext(`
    const watch=['000001'];
    let name='旧简称';
    async function analyze(){return {name, quality:{valid:true}, price:8, pct:-6, ma10:9, lines:[]};}
  `,context);
  await window.waveRiskScan();
  vm.runInContext("name='新简称'",context);
  await window.waveRiskScan();
  const history=JSON.parse(storage.get('shortHunterRiskHistoryV1'));
  assert.equal(history.length,1);
  assert.equal(history[0].key,'000001|风险：当日跌幅达到5%');
});

test('risk scans release their lock after detecting a corrupt ledger', async () => {
  const {context,window,storage,element}=setup({[ledgerKey]:'{"version":2}'});
  vm.runInContext('let watch=[]',context);
  await window.waveRiskScan();
  assert.match(element('riskStatus').textContent,/扫描失败/);
  storage.set(ledgerKey,JSON.stringify({version:2,holdings:[],journal:[]}));
  await window.waveRiskScan();
  assert.match(element('riskStatus').textContent,/请先录入/);
});

test('foreground stock losses are sent once to the Android notification bridge', async () => {
  const {context,window,storage}=setup({[ledgerKey]:seed});
  const posted=[];
  window.NativeMarket={notifyRisk:(...args)=>posted.push(args)};
  vm.runInContext(`
    const watch=['000001'];
    async function analyze(){return {name:'平安银行',quality:{valid:true},price:8,pct:-1,ma10:9,lines:[]};}
  `,context);
  await window.waveRiskScan();
  await window.waveRiskScan();
  assert.equal(posted.length,1);
  assert.deepEqual(posted[0],['000001','holding-loss','持仓风险：较录入成本下跌至少8%']);
  assert.match(storage.get('shortHunterRiskHistoryV1'),/000001/);
});

test('an oversell cannot append a ledger journal entry', () => {
  const {window,element,storage}=setup({[ledgerKey]:seed});
  for (const [id,value] of Object.entries({tradeCode:'000001',tradeSide:'sell',tradeQty:'101',tradePrice:'12',tradeFee:'5',tradeDate:'2026-12-06'})) element(id).value=value;
  window.waveRecordTrade();
  assert.equal(storage.get(ledgerKey),seed);
  assert.match(element('journalStatus').textContent,/卖出数量超过/);
});

test('legacy backup restores both arrays to the canonical ledger', () => {
  const {window,element,storage}=setup({[ledgerKey]:'{"version":2}'});
  element('ledgerRestore').value=JSON.stringify({version:1,holdings:[{code:'000001',qty:100,cost:10}],journal:[]});
  window.waveRestoreLedger();
  assert.equal(storage.get(ledgerKey),seed);
});

test('market list failure continues with the priced report pool and fills the candidate box', async () => {
  const {window,element,context}=setup();
  element('marketCapMax').value='200';
  element('marketAmountMin').value='1';
  context.n=value=>value==null||value===''?null:Number(value);
  context.getJson=async()=>{throw Error('connection closed');};
  context.reportPoolQuotes=async()=>({rows:[
    {f12:'000001',f14:'样本',f2:10,f3:1,f6:2e8,f8:3,f20:1e10}
  ],reportDate:'2026-09-30',poolSize:2,checked:2,failedBatches:0,reportError:null});
  await window.waveMarketScan();
  assert.equal(element('waveStocks').value,'000001');
  assert.match(element('marketScanStatus').textContent,/腾讯有效报价 1 只/);
  assert.equal(element('marketScanBtn').disabled,false);
});

test('stopping market scan keeps retrieved candidates and releases the scan lock', async () => {
  const {window,element,context}=setup();
  element('marketCapMax').value='200';
  element('marketAmountMin').value='1';
  context.n=value=>value==null||value===''?null:Number(value);
  let reply;
  context.getJson=()=>new Promise(resolve=>{reply=resolve;});
  const scan=window.waveMarketScan();
  window.waveStopMarketScan();
  reply({data:{total:2,diff:[{f12:'000001',f14:'样本',f2:10,f3:1,f6:2e8,f8:3,f20:1e10}]}});
  await scan;
  assert.equal(element('waveStocks').value,'000001');
  assert.match(element('marketScanStatus').textContent,/已停止/);
  assert.equal(element('marketScanBtn').disabled,false);
});
