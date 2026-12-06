/* Short Hunter AI swing research module v1 */
(function(){
"use strict";
let mode="manual",rows=[],promptText="",reportText="";
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const oldSetView=window.setView;
window.setView=function(v,el){
 $("wavePanel").style.display="none";
 document.querySelectorAll(".wrap > .card").forEach(x=>x.style.display="");
 const footer=document.querySelector(".wrap > .footer");if(footer)footer.style.display="";
 if(oldSetView)oldSetView(v,el);
};
let activeSection="research";
window.waveSection=function(section){
 const panel=$("wavePanel");
 if(!panel.querySelector('[data-section="'+section+'"]'))return;
 activeSection=section;
 panel.querySelectorAll("[data-page]").forEach(card=>card.hidden=card.dataset.page!==section);
 panel.querySelectorAll("[data-section]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.section===section)));
 window.scrollTo(0,0);
};
window.setWaveView=function(el){
 document.querySelectorAll(".tabs .tab").forEach(x=>x.classList.remove("on"));
 el.classList.add("on");
 document.querySelectorAll(".wrap > .card").forEach(x=>x.style.display="none");
 const footer=document.querySelector(".wrap > .footer");if(footer)footer.style.display="none";
 $("wavePanel").style.display="block";window.waveSection(activeSection);renderHistory();
};
window.setWaveMode=function(v){
 mode=v;$("waveManualBtn").className="waveBtn "+(v==="manual"?"active":"secondary");
 $("waveAutoBtn").className="waveBtn "+(v==="api"?"active":"secondary");
 $("waveManualPane").style.display=v==="manual"?"block":"none";
 $("waveApiPane").style.display=v==="api"?"block":"none";
};
window.waveProviderChanged=function(){
 const p=$("waveProvider").value;
 if(p==="openai"){$("waveEndpoint").value="https://api.openai.com/v1/chat/completions";$("waveModel").value="gpt-4.1";}
 if(p==="deepseek"){$("waveEndpoint").value="https://api.deepseek.com/chat/completions";$("waveModel").value="deepseek-chat";}
 if(p==="anthropic"){$("waveEndpoint").value="https://api.anthropic.com/v1/messages";$("waveModel").value="claude-sonnet-4-20250514";}
 if(p==="compatible"){$("waveEndpoint").value="";$("waveModel").value="";}
};
async function fundamentals(code){
 if(!/^\d{6}$/.test(code))return {status:"股票代码无效"};
 const url="https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_LICO_FN_CPD&columns=ALL&pageNumber=1&pageSize=1&sortColumns=REPORTDATE&sortTypes=-1&filter="+encodeURIComponent('(SECURITY_CODE="'+code+'")');
 try{
  const j=await getJson(url),d=j?.result?.data?.[0];
  if(!d||String(d.SECURITY_CODE)!==code||!d.REPORTDATE)throw new Error("无匹配财报");
  return {status:"接口返回，口径待核验",source:"东方财富业绩报表",reportDate:d.REPORTDATE,noticeDate:d.NOTICE_DATE||null,revenue:n(d.TOTAL_OPERATE_INCOME),netProfit:n(d.PARENT_NETPROFIT),roe:n(d.WEIGHTAVG_ROE),revenueYoY:n(d.YSTZ),profitYoY:n(d.SJLTZ),cashFlowPerShare:n(d.MGJYXJJE),industry:d.PUBLISHNAME||null};
 }catch(e){return {status:"财报读取失败",error:String(e.message||e),source:"东方财富业绩报表"};}
}
async function announcements(code){
 if(!/^\d{6}$/.test(code))return {status:"代码无效",items:[]};
 try{
 const j=await getJson("https://np-anotice-stock.eastmoney.com/api/content/ann?sr=-1&page_size=10&page_index=1&ann_type=A&client_source=web&stock_list="+code);
 const list=j?.data?.list;
 if(!Array.isArray(list))throw Error("公告接口格式异常");
 const items=list.filter(x=>Array.isArray(x.codes)&&x.codes.some(c=>String(c.stock_code)===code)).map(x=>({title:String(x.title||""),date:x.notice_date||null,id:x.art_code||null})).filter(x=>x.title);
 return {source:"东方财富公告索引",status:items.length?"标题已读取，正文待核验":"无匹配公告，不代表无风险",items:items.map(x=>({...x,risk:/立案|退市|风险警示|亏损|减持|诉讼|冻结|违约|终止|处罚|问询/.test(x.title)}))};
 }catch(e){return {source:"东方财富公告索引",status:"公告读取失败："+String(e.message||e),items:[]};}
}
let marketBusy=false, marketStopped=false;
window.waveStopMarketScan=function(){
 if(!marketBusy)return;
 marketStopped=true;
 $("marketStopBtn").disabled=true;
 $("marketScanStatus").textContent="正在停止 · 保留已经读取的结果";
};
window.waveMarketScan=async function(){
 if(marketBusy)return;
 const cap=Number($("marketCapMax").value)*1e8, minAmount=Number($("marketAmountMin").value)*1e8;
 const mainOnly=$("marketMainOnly").checked;
 const status=$("marketScanStatus"), btn=$("marketScanBtn"), stop=$("marketStopBtn");
 if(!Number.isFinite(cap)||cap<=0||!Number.isFinite(minAmount)||minAmount<0){
  status.textContent="请填写有效市值上限和成交额下限";return;
 }
 marketBusy=true;
 marketStopped=false;
 btn.disabled=true;
 stop.disabled=false;
 const candidates=new Map();
 let total=null, sourceNote="", marketError=null;
 try {
  try {
   for(let page=1;page<=100&&!marketStopped;page++){
    status.textContent="东方财富市场列表 · 第 "+page+" 页 · 已读取 "+candidates.size+" 只";
    const url="https://push2.eastmoney.com/api/qt/clist/get?pn="+page
     +"&pz=100&po=1&np=1&fltt=2&fid=f6&fs=m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23&fields=f2,f3,f6,f8,f12,f14,f20";
    const data=(await getJson(url))?.data, raw=data?.diff;
    const list=Array.isArray(raw)?raw:raw&&typeof raw==="object"?Object.values(raw):[];
    total=n(data?.total);
    if(!list.length||!(total>0))throw Error("第 "+page+" 页未返回有效列表");
    const before=candidates.size;
    for(const d of list){
     const code=d?.f12;
     if(typeof code==="string"&&/^\d{6}$/.test(code)&&!candidates.has(code))candidates.set(code,d);
    }
    if(candidates.size>=total)break;
    if(candidates.size===before)throw Error("第 "+page+" 页重复");
   }
  }catch(e){marketError=e.message;}
  sourceNote="东方财富列表 "+candidates.size+"/"+(total??"未知")+" 只";
  if(!marketStopped&&(marketError||candidates.size<total)){
   status.textContent="市场列表不可用 · 切换财报股票池与腾讯报价";
   const fallback=await reportPoolQuotes(mainOnly,msg=>{if(!marketStopped)status.textContent=msg;},()=>marketStopped);
   for(const d of fallback.rows)candidates.set(d.f12,d);
   sourceNote+="；备用 "+fallback.reportDate+" 财报池 "+fallback.poolSize+" 只，腾讯有效报价 "+fallback.rows.length
    +" 只（已检查 "+fallback.checked+" 只）";
   if(fallback.reportError)sourceNote+="；财报池读取不完整："+fallback.reportError;
   if(fallback.failedBatches)sourceNote+="；"+fallback.failedBatches+" 批腾讯报价读取失败";
  }
 }catch(e){marketError=e.message;}
 finally{
  marketBusy=false;btn.disabled=false;stop.disabled=true;
 }
 const score=d=>Math.log10(Math.max(1,n(d.f6)))+Math.min(10,n(d.f8))*.1+Math.max(-3,Math.min(7,n(d.f3)))*.15;
 const filtered=[...candidates.values()].filter(d=>{
  const c=d.f12,p=n(d.f2),a=n(d.f6),t=n(d.f8),v=n(d.f20),pct=n(d.f3);
  return supportedStock(c)&&p>0&&a!=null&&a>=minAmount&&v>0&&v<=cap&&t!=null
   &&t>=2&&t<=15&&pct!=null&&pct>=-3&&pct<=7&&!/ST|退/i.test(String(d.f14||""))&&(!mainOnly||/^(00|60)/.test(c));
 }).sort((a,b)=>score(b)-score(a)).slice(0,30);
 if(filtered.length)$("waveStocks").value=filtered.map(d=>d.f12).join("\n");
 const outcome=marketStopped?"已停止 · ":marketError?"已执行备用初筛 · ":"初筛结束 · ";
 status.textContent=outcome+sourceNote+(marketError?"；市场列表异常："+marketError:"")+"。"
  +(filtered.length?"已填入 "+filtered.length+" 只候选，点击下方读取行情。":"当前范围无符合条件的结果，保留原候选输入。");
};
let waveBusy=false;
window.waveScan=async function(){
 if(waveBusy||reportBusy)return;
 waveBusy=true;
 try {
 const list=$("waveStocks").value.split(/[\n,，]/).map(x=>x.trim()).filter(Boolean).slice(0,30);
 if(!list.length){$("waveStatus").textContent="请先输入候选股票";return;}
 const next=[];
 for(const q of list){
  $("waveStatus").textContent="正在读取 "+(next.length+1)+"/"+list.length+" · "+q;
  try{
   const s=await analyze(q),ks=s.lines;
   [s.fundamentals,s.announcements]=await Promise.all([fundamentals(s.code),announcements(s.code)]);
   const ma20=ks.slice(-20).reduce((a,b)=>a+b.close,0)/Math.min(20,ks.length);
   const ma60=ks.slice(-60).reduce((a,b)=>a+b.close,0)/Math.min(60,ks.length);
   const mom20=ks.length>20?(s.price/ks[ks.length-21].close-1)*100:null;
   const mom60=ks.length>60?(s.price/ks[ks.length-61].close-1)*100:null;
   const fresh=Boolean(s.quality&&s.quality.valid&&ks.length>=60);
   const technical=s.quality.valid ? (ks.length>=20&&s.price>=ma20?10:0)+(ks.length>=60&&s.price>=ma60?10:0)+(s.ma5>=s.ma10?5:0)+(mom20!==null&&mom20>0?5:0)+(mom60!==null&&mom60>0?5:0)+(fresh?5:0) : 0;
   const flow=s.quality.valid ? (s.main>0?10:0)+(s.turn>=2&&s.turn<=15?5:0)+(s.amount>=1e8?5:0) : 0;
   next.push(Object.assign({},s,{ma20:ma20,ma60:ma60,mom20:mom20,mom60:mom60,technical:technical,flow:flow,marketScore:technical+flow,complete:fresh}));
  }catch(e){next.push({name:q,error:e.message,marketScore:0,complete:false});}
 }
 rows=next.sort((a,b)=>Number(b.complete)-Number(a.complete)||b.marketScore-a.marketScore);
 $("waveStatus").textContent="完成："+rows.filter(x=>!x.error).length+"/"+list.length+"只。展示行情/技术与资金分（满分60）；本地评分独立于AI综合评分；基本面、行业、估值和催化需补证。";
 $("waveResults").innerHTML=rows.map(s=>{
  if(s.error)return '<div class="waveStock"><b>'+esc(s.name)+'</b><div class="waveHint">数据读取失败：'+esc(s.error)+'</div></div>';
  return '<div class="waveStock"><div class="waveStockTop"><span>'+esc(s.name)+' <small>'+esc(s.code)+'</small></span><span class="waveScore">'+s.marketScore+'/60</span></div>'+
   '<span class="wavePill">现价 '+fmt(s.price)+'</span><span class="wavePill">MA20 '+fmt(s.ma20)+'</span><span class="wavePill">MA60 '+fmt(s.ma60)+'</span>'+
   '<span class="wavePill">20日 '+fmt(s.mom20)+'%</span><span class="wavePill">60日 '+fmt(s.mom60)+'%</span><span class="wavePill">换手 '+fmt(s.turn)+'%</span>'+
   '<span class="wavePill">市值 '+fmt(s.totalCap==null?null:s.totalCap/1e8)+'亿</span><span class="wavePill">动态PE '+fmt(s.valuation?.peDynamic)+'</span><span class="wavePill">PB '+fmt(s.valuation?.pb)+'</span><span class="wavePill">TTM PE '+fmt(s.valuation?.peTTM)+'</span>'+ 
   '<span class="wavePill">报价 '+esc(s.source)+' · 日K '+esc(s.historySource)+'</span><span class="wavePill">'+(s.complete?"报价有效":"报价需核验")+'</span><div class="waveHint">技术结构 '+s.technical+'/40；资金/流动性 '+s.flow+'/20。行业、基本面和估值尚未计分。</div><div class="waveHint">财报：'+esc(s.fundamentals?.status)+' · '+esc(s.fundamentals?.reportDate||'报告期未知')+'；行业 '+esc(s.fundamentals?.industry||'--')+'；营收 '+fmt(s.fundamentals?.revenue==null?null:s.fundamentals.revenue/1e8)+'亿；归母净利润 '+fmt(s.fundamentals?.netProfit==null?null:s.fundamentals.netProfit/1e8)+'亿；ROE '+fmt(s.fundamentals?.roe)+'%；营收同比 '+fmt(s.fundamentals?.revenueYoY)+'%；利润同比 '+fmt(s.fundamentals?.profitYoY)+'%</div><details><summary>近期公告与风险线索</summary><div class="waveHint">'+esc(s.announcements?.status)+'；关键词仅供筛查，不代表利空结论。</div>'+ (s.announcements?.items||[]).map(a=>'<div class="waveHint">'+(a.risk?'⚠ ':'')+esc(a.date||'日期未知')+' '+esc(a.title)+'</div>').join('')+'</details></div>';
 }).join("");
 promptText=buildPrompt();$("waveReport").textContent="行情快照已生成。点击“生成研究报告”进入所选AI模式。";
 }catch(e){$("waveStatus").textContent="扫描失败："+e.message;}finally{waveBusy=false;}
};
function fmt(v){return v==null||!Number.isFinite(Number(v))?"--":Number(v).toFixed(2);}
function buildPrompt(){
 const snap=rows.filter(x=>!x.error).map(s=>({
  name:s.name,code:s.code,quote_time:s.quoteTime?s.quoteTime.toISOString():null,quote_source:s.source,history_source:s.historySource,price:s.price,change_pct:s.pct,turnover_pct:s.turn,
  amount:s.amount,total_market_cap:s.totalCap,valuation:s.valuation||null,fundamentals:s.fundamentals||null,announcements:s.announcements||null,main_net_inflow:s.main,ma5:s.ma5,ma10:s.ma10,ma20:s.ma20,ma60:s.ma60,
  momentum_20d_pct:s.mom20,momentum_60d_pct:s.mom60,technical_score_40:s.technical,flow_liquidity_score_20:s.flow,
  quote_valid:s.complete,quote_age_seconds:s.quality?s.quality.age:null,dual_source_diff_pct:s.quality?s.quality.diff:null
 }));
 return "你是一名审慎、独立的A股波段研究分析师，投资周期1-3个月。请研究候选股，不得编造数据，不得把缺失数据当作零或利好。\\n\\n"+
 "研究要求：核实最新公告和财报日期；分析行业景气、政策催化、产业链；分析营收、利润、ROE、经营现金流、负债及盈利质量；分析估值历史分位及同业比较；分析资金、成交额、换手率和机构持仓并说明数据口径；分析日线/周线趋势、MA20/MA60、量价；主动提出看空论据和逻辑失效条件；给出未来1-3个月情景分析、买入触发条件、分批计划、止损和仓位上限。\\n\\n"+
 "评分权重：行业20、基本面20、资金20、技术20、估值10、催化10。每项都要有证据、来源和日期；缺数据标记待核实，不得强行凑分。区分事实、推断和假设。不要承诺收益。\\n\\n"+
 "当前行情快照（仅作输入，可能延迟，请重新核验）：\\n"+JSON.stringify(snap,null,2)+
 "\\n\\n请输出：总排名、逐股分析、最优先研究标的、风险清单、未来1-3个月观察指标、交易计划和数据缺口。";
}
let reportBusy=false;
window.waveGenerate=async function(){
 if(reportBusy||waveBusy)return;
 if(!rows.length){$("waveReport").textContent="请先读取行情并评分。";return;}
 promptText=buildPrompt();
 if(mode==="manual"){reportText=promptText;$("waveReport").textContent="手动协作提示词已生成。复制后粘贴到ChatGPT、Claude或其他AI即可。\\n\\n"+promptText;saveHistory("手动提示词已生成");return;}
 const provider=$("waveProvider").value,key=$("waveKey").value.trim(),endpoint=$("waveEndpoint").value.trim(),model=$("waveModel").value.trim();
 if(!key||!endpoint||!model){$("waveReport").textContent="请填写API Endpoint、模型名称和API Key。";return;}
 if(!/^https:\/\//i.test(endpoint)){$("waveReport").textContent="出于密钥安全考虑，只允许HTTPS接口。";return;}
 let headers={},body={};
 if(provider==="anthropic"){headers={"x-api-key":key,"anthropic-version":"2023-06-01","content-type":"application/json"};body={model:model,max_tokens:3500,messages:[{role:"user",content:promptText}]};}
 else{headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"};body={model:model,temperature:0.2,max_tokens:3500,messages:[{role:"system",content:"你是谨慎的A股研究分析师。严禁编造来源、实时数据和财务数据。明确区分事实与推断。"}, {role:"user",content:promptText}]};}
 reportBusy=true;
 $("waveReport").textContent="正在调用"+provider+"…";
 try{
  const raw=await nativePost(endpoint,headers,JSON.stringify(body)),data=JSON.parse(raw);
  const answer=provider==="anthropic"?(data.content||[]).map(x=>x.text||"").join("\n"):(data.choices&&data.choices[0]&&data.choices[0].message?data.choices[0].message.content:"");
  if(!answer)throw new Error(data.error&&data.error.message?data.error.message:"服务商没有返回文本，请检查模型名称、额度和API权限。");
  reportText=answer;$("waveReport").textContent=answer;saveHistory("API分析完成："+provider+"/"+model);
 }catch(e){$("waveReport").textContent="API调用失败："+e.message+"\\n\\n你仍可切换到手动协作模式，复制研究提示词。";reportText=promptText;}finally{reportBusy=false;}
};
function nativePost(url,headers,body){
 return new Promise((resolve,reject)=>{
  if(!window.NativeMarket||!NativeMarket.post)return reject(new Error("当前安装包尚不支持API请求，请安装新版APK。"));
  const id="ai"+Date.now()+Math.random().toString(36).slice(2);
  pending[id]={resolve:resolve,reject:reject};NativeMarket.post(id,url,JSON.stringify(headers),body);
  setTimeout(()=>{if(pending[id]){delete pending[id];reject(new Error("AI请求超时"));}},70000);
 });
}
window.waveCopy=function(){
 const t=reportText||promptText||buildPrompt();
 if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(()=>{$("waveStatus").textContent="已复制到剪贴板";}).catch(()=>fallbackCopy(t));}
 else fallbackCopy(t);
};
function fallbackCopy(t){
 const a=document.createElement("textarea");a.value=t;document.body.appendChild(a);a.select();
 try{document.execCommand("copy");$("waveStatus").textContent="已复制到剪贴板";}catch(e){$("waveStatus").textContent="复制失败，请长按文本选择复制";}
 a.remove();
}
function saveHistory(label){
 let h=JSON.parse(localStorage.getItem("waveResearchHistory")||"[]");
 h.unshift({date:new Date().toLocaleString("zh-CN"),label:label,count:rows.filter(x=>!x.error).length});
 localStorage.setItem("waveResearchHistory",JSON.stringify(h.slice(0,20)));renderHistory();
}
function renderHistory(){
 let h=[];try{const saved=JSON.parse(localStorage.getItem("waveResearchHistory")||"[]");if(Array.isArray(saved))h=saved.filter(x=>x && typeof x.label==="string");}catch(e){}
 $("waveHistory").innerHTML=h.length?h.map(x=>"<div class='waveStock'><b>"+esc(x.label)+"</b><div class='waveHint'>"+esc(x.date)+" · "+x.count+"只候选</div></div>").join(""):"暂无记录。";
}
window.waveClear=function(){if(waveBusy||reportBusy)return;rows=[];promptText="";reportText="";$("waveResults").innerHTML='<div class="empty">等待扫描</div>';$("waveReport").textContent="尚未生成报告。";$("waveStatus").textContent="已清空候选结果。";};

let backtestBusy=false;
window.waveBacktest=async function(){
 if(backtestBusy)return;
 backtestBusy=true;
 try {
 const read=id=>Number($(id).value);
 const commission=read('btFee')/100, slip=read('btSlip')/100, stop=read('btStop')/100;
 const maxHold=read('btHold'), capital=read('btCapital'), minCommission=read('btMinimum');
 if(![commission,slip,stop,capital,minCommission].every(Number.isFinite)
  || commission<0 || commission>.01 || slip<0 || slip>.01 || stop<.01 || stop>.3
  || !Number.isInteger(maxHold) || maxHold<5 || maxHold>120 || capital<1000 || capital>1e9 || minCommission<0 || minCommission>100){
  $('btSummary').textContent='请检查本金、费用、滑点、止损和持仓期限。';return;
 }
 const out=[],today=shDate(new Date());
 for(const stock of rows.slice()){
  try {
   if(stock.error || !supportedStock(stock.code))throw Error('候选代码或行情无效');
   $('btSummary').textContent='正在读取 '+stock.name+' 历史日K…';
   const stockRef={code:stock.code,secid:sid(stock.code)};
   const [adjusted,raw]=await Promise.all([loadHistory(stockRef,1250),loadHistory(stockRef,1250,false)]);
   const adjustedBars=adjusted.lines.filter(b=>b.date<today), rawBars=raw.lines.filter(b=>b.date<today);
   const dates=new Set(adjustedBars.map(b=>b.date));
   if(rawBars.filter(b=>dates.has(b.date)).length<75)throw Error('配对后的有效日K不足75根');
   const result=runBacktest(adjustedBars,rawBars,{code:stock.code,capital,commission,minCommission,slip,stop,maxHold});
   out.push({...result,name:stock.name,code:stock.code,sources:adjusted.source+'（前复权） / '+raw.source+'（未复权）'});
  }catch(e){out.push({name:stock.name,error:e.message});}
 }
 const valid=out.filter(x=>!x.error);
 const agg=valid.flatMap(x=>x.trades||[]),wins=agg.filter(t=>t.net>0),loss=agg.filter(t=>t.net<=0);
 $("btSummary").innerHTML=valid.length?'<div class="wavePill">回测股票 '+valid.length+'只</div><div class="wavePill">交易 '+agg.length+'笔</div><div class="wavePill">整体胜率 '+(agg.length?(wins.length/agg.length*100).toFixed(1):"--")+'%</div><div class="wavePill">平均单笔 '+(agg.length?(agg.reduce((a,t)=>a+t.net,0)/agg.length).toFixed(2):"--")+'%</div><div class="waveHint">各股结果按独立资金曲线模拟，不代表组合收益。前复权生成信号、未复权模拟成交。按资金及股数申报规则估算，含佣金下限、过户费、历史印花税及滑点；停牌条不成交，涨跌停使用规则价保守拦截。历史ST、无涨跌幅限制日及公司行动记录不完整；未加回现金分红或调整实际股数。未平仓按末日估值，不计入胜率。</div>':"请先读取行情并评分。";
 $("btResults").innerHTML=out.map(x=>x.error?'<div class="waveStock"><b>'+esc(x.name)+'</b><div class="waveHint">'+esc(x.error)+'</div></div>':'<div class="waveStock"><div class="waveStockTop"><span>'+esc(x.name)+' <small>'+esc(x.code)+'</small></span><b>'+x.total.toFixed(2)+'%</b></div><div class="waveHint">'+esc(x.period)+' · '+esc(x.sources)+'；受限成交 '+x.blocked+' 次；未平仓 '+(x.openReturn==null?'无':fmt(x.openReturn)+'%')+'</div><span class="wavePill">交易 '+x.count+'笔</span><span class="wavePill">胜率 '+x.winRate.toFixed(1)+'%</span><span class="wavePill">盈亏比 '+(x.profitFactor===null?"--":x.profitFactor.toFixed(2))+'</span><span class="wavePill">最大回撤 '+x.maxDD.toFixed(2)+'%</span><span class="wavePill">平均盈利 '+x.avgWin.toFixed(2)+'%</span><span class="wavePill">平均亏损 '+x.avgLoss.toFixed(2)+'%</span><details style="margin-top:8px"><summary>查看交易明细（'+x.count+'笔）</summary>'+x.trades.map(t=>'<div class="waveHint">'+esc(t.buyDate)+' 买入 '+fmt(t.buy)+' → '+esc(t.sellDate)+' 卖出 '+fmt(t.sell)+'；'+t.days+'根K线；'+t.qty+'股；交易费用 '+fmt(t.fees)+'元；净收益 '+t.net.toFixed(2)+'%；'+esc(t.reason)+'</div>').join('')+'</details></div>').join('');
 if(!agg.length)$("btSummary").innerHTML+='<div class="waveHint">当前规则未产生完整交易，不能据此判断策略有效。</div>';
}finally{backtestBusy=false;}
};
window.wavePositionSize=function(){
 const read=id=>Number($(id).value),capital=read("posCapital"),entry=read("posEntry"),stop=read("posStop"),risk=read("posRisk"),cap=read("posCap");
 if(![capital,entry,stop,risk,cap].every(Number.isFinite)||capital<=0||entry<=0||stop<=0||stop>=entry||risk<=0||risk>100||cap<=0||cap>100){$("posResult").textContent="请输入有效资金、买入价、低于买入价的止损价及0–100%的风险/仓位比例。";return;}
 const buyCost=entry*1.0011,exitNet=stop*.9984,loss=buyCost-exitNet;
 const qty=Math.floor(Math.min(capital*risk/100/loss,capital*cap/100/buyCost)/100)*100;
 $("posResult").textContent="计划买入 "+qty+" 股；预计占用 "+fmt(qty*buyCost)+" 元；仓位 "+fmt(qty*buyCost/capital*100)+"%；计划止损损失 "+fmt(qty*loss)+" 元（"+fmt(qty*loss/capital*100)+"%）。实际跳空、跌停及最低佣金可能扩大损失。";
};
const holdingsKey="shortHunterHoldingsV1",journalKey="shortHunterJournalV1",ledgerKey="shortHunterLedgerV2";

const positive = v => Number.isFinite(v) && v>0;
const validQuantity = v => Number.isSafeInteger(v) && v>0;
function validDate(date) {
 if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
 const parsed = new Date(date+"T00:00:00Z");
 return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===date;
}
function validateLedger(d, versions) {
 if (!versions.includes(d?.version) || !Array.isArray(d.holdings) || !Array.isArray(d.journal)
  || d.holdings.length>30 || d.journal.length>2000
  || !d.holdings.every(h=>h && supportedStock(h.code) && validQuantity(h.qty) && positive(h.cost))
  || new Set(d.holdings.map(h=>h.code)).size!==d.holdings.length
  || !d.journal.every(t=>t && supportedStock(t.code) && validQuantity(t.qty) && positive(t.price)
   && Number.isFinite(t.fee) && t.fee>=0 && ["buy","sell"].includes(t.side) && validDate(t.date)
   && typeof t.note==="string" && t.note.length<=300 && (t.linked===undefined || typeof t.linked==="boolean")))
  throw Error("账本格式或字段无效");
 return d;
}
function readLedger(){
 try {
  const raw=localStorage.getItem(ledgerKey);
  if(raw!==null) return validateLedger(JSON.parse(raw),[2]);
  return validateLedger({version:2,holdings:JSON.parse(localStorage.getItem(holdingsKey)||"[]"),
   journal:JSON.parse(localStorage.getItem(journalKey)||"[]")},[2]);
 } catch (e) { throw Error("账本损坏，请恢复有效备份"); }
}
function holdings(){return readLedger().holdings;}
function journal(){return readLedger().journal;}
function saveLedgerPair(h,j){
 const ledger=validateLedger({version:2,holdings:h,journal:j},[2]);
 localStorage.setItem(ledgerKey,JSON.stringify(ledger));
 if(window.NativeMarket?.backgroundEnabled?.())syncBackground(ledger.holdings);
}

function showHoldings(a,quotes={}){
 $("holdList").innerHTML=a.length?a.map((h,i)=>{const q=quotes[h.code],ok=q&&q.quality?.valid,p=ok?q.price:null;return '<div class="waveStock"><b>'+esc(h.code)+'</b> · '+h.qty+'股 · 成本 '+fmt(h.cost)+'<div class="waveHint">'+(ok?esc(q.source)+' '+fmt(p)+'；浮盈亏 '+fmt((p-h.cost)*h.qty)+'元；'+fmt((p/h.cost-1)*100)+'%；'+(q.quality.dual?'腾讯交叉校验':'单源报价'):'未取得有效行情')+'</div><button class="waveBtn secondary" onclick="waveRemoveHolding('+i+')">移除记录</button></div>';}).join(""):"暂无持仓记录";
}
window.waveAddHolding=function(){
 const code=$("holdCode").value.trim(),qty=Number($("holdQty").value),cost=Number($("holdCost").value);
 if(!supportedStock(code)||!validQuantity(qty)||!positive(cost)){$("holdStatus").textContent="请输入沪深股票代码、正整数股数和有效成本。";return;}
 try {
  const {holdings:a,journal:j}=readLedger();
  if(a.some(h=>h.code===code))throw Error("该股票已存在，请先移除旧记录再更新");
  saveLedgerPair([...a,{code,qty,cost}],j);
  showHoldings([...a,{code,qty,cost}]);
  $("holdStatus").textContent="已保存至本机";
 } catch(e){$("holdStatus").textContent="保存失败："+e.message;}
};
window.waveRemoveHolding=function(i){
 try {
  const {holdings:a,journal:j}=readLedger();
  if(!a[i]||!confirm("移除此持仓记录？"))return;
  a.splice(i,1);saveLedgerPair(a,j);showHoldings(a);
 } catch(e){$("holdStatus").textContent="移除失败："+e.message;}
};
let holdingsBusy=false;
window.waveRefreshHoldings=async function(){if(holdingsBusy)return;holdingsBusy=true;try{const a=holdings(),q={};for(const h of a){$("holdStatus").textContent="读取 "+h.code+" 行情…";try{q[h.code]=await analyze(h.code,{quoteOnly:true});}catch(e){q[h.code]=null;}}showHoldings(holdings(),q);$("holdStatus").textContent="刷新完成；无效行情不计算盈亏。";}catch(e){$("holdStatus").textContent="刷新失败："+e.message;}finally{holdingsBusy=false;}};

function showJournal(){const a=journal();$("journalList").innerHTML=a.length?a.slice().reverse().map(t=>'<div class="waveStock"><b>'+esc(t.code)+' '+(t.side==="buy"?"买入":"卖出")+'</b> '+t.qty+'股 × '+fmt(t.price)+'<div class="waveHint">'+esc(t.date)+'；费用 '+fmt(t.fee)+'元；'+esc(t.note)+'</div></div>').join(""):"暂无交易流水";}
function applyTradeToHoldings(a,t){
 const next=a.map(h=>({...h})),i=next.findIndex(h=>h.code===t.code),h=next[i];
 if(t.side==="buy"){
  const qty=(h?.qty||0)+t.qty,cost=((h?h.qty*h.cost:0)+t.qty*t.price+t.fee)/qty;
  if(!Number.isSafeInteger(qty)||!Number.isFinite(cost)||cost<=0)throw Error("持仓计算超出范围");
  if(h)next[i]={...h,qty,cost};else{if(next.length>=30)throw Error("持仓已达30只");next.push({code:t.code,qty,cost});}
 }else{
  if(!h||h.qty<t.qty)throw Error("卖出数量超过当前记录持仓");
  if(h.qty===t.qty)next.splice(i,1);else h.qty-=t.qty;
 }
 return next;
}

window.waveRecordTrade=function(){
 const code=$("tradeCode").value.trim(),side=$("tradeSide").value,qty=Number($("tradeQty").value);
 const price=Number($("tradePrice").value),fee=Number($("tradeFee").value),date=$("tradeDate").value;
 const note=$("tradeNote").value.trim().slice(0,300),today=shDate(new Date());
 if(!supportedStock(code)||!["buy","sell"].includes(side)||!validQuantity(qty)||!positive(price)
  ||!Number.isFinite(fee)||fee<0||!validDate(date)||date>today){
  $("journalStatus").textContent="请填写有效成交参数和当日或历史日期";return;
 }
 try {
  const ledger=readLedger();
  if(ledger.journal.length>=2000)throw Error("流水已达2000条，请先备份");
  const linked=date===today && $("tradeLink").checked!==false;
  const t={code,side,qty,price,fee,date,note,linked};
  const next=linked ? applyTradeToHoldings(ledger.holdings,t) : ledger.holdings;
  saveLedgerPair(next,[...ledger.journal,t]);
  if(linked)showHoldings(next);
  showJournal();waveJournalStats();
  $("journalStatus").textContent=linked?"成交流水及持仓已更新":"已保存流水";
 } catch(e){$("journalStatus").textContent="保存失败："+e.message;}
};
window.waveExportLedger=async function(){
 try {
  const backup=JSON.stringify(readLedger(),null,2);
  $("ledgerBackup").value=backup;
  $("ledgerBackup").hidden=false;
  try {
   await navigator.clipboard.writeText(backup);
   $("journalStatus").textContent="备份已复制，请另存到受保护的位置。";
  } catch(e){
   $("ledgerBackup").select?.();
   $("journalStatus").textContent="备份已生成，请长按文本复制并另存。";
  }
 } catch(e){$("journalStatus").textContent="备份失败："+e.message;}
};
window.waveJournalStats=function(){
 const positions=new Map();let realized=0,wins=0,closed=0,unmatched=0;
 for(const t of journal().slice().sort((a,b)=>a.date.localeCompare(b.date))){
 let p=positions.get(t.code)||{qty:0,cost:0};
 if(t.side==="buy"){p.cost+=t.qty*t.price+t.fee;p.qty+=t.qty;}
 else if(t.qty<=p.qty){const allocated=p.cost*t.qty/p.qty,profit=t.qty*t.price-t.fee-allocated;realized+=profit;closed++;if(profit>0)wins++;p.cost-=allocated;p.qty-=t.qty;if(p.qty===0)p.cost=0;}
 else{unmatched++;continue;}
 positions.set(t.code,p);
 }
 $("journalStats").textContent="已实现盈亏 "+fmt(realized)+"元；匹配卖出 "+closed+"笔；胜率 "+(closed?fmt(wins/closed*100)+"%":"--")+"；未匹配卖出 "+unmatched+"笔（排除统计）。按移动加权成本计算，仅统计完整录入流水，不等同账户收益。";
};
window.waveRestoreLedger=function(){
 try{
 const d=validateLedger(JSON.parse($("ledgerRestore").value),[1,2]);
 if(!confirm("恢复将覆盖当前持仓和流水，建议先复制备份。继续？"))return;
 saveLedgerPair(d.holdings,d.journal);
 showHoldings(holdings());showJournal();waveJournalStats();$("journalStatus").textContent="恢复完成";
 }catch(e){$("journalStatus").textContent="恢复失败："+e.message;}
};
const riskHistoryKey="shortHunterRiskHistoryV1";
function riskHistory(){try{const a=JSON.parse(localStorage.getItem(riskHistoryKey)||"[]");return Array.isArray(a)?a:[];}catch(e){return [];}}
function recordRiskEvents(out,now=Date.now()){
 const old=riskHistory().filter(e=>e && typeof e.key==="string" && Number.isFinite(e.time)),fresh=[];
 for(const x of out){
 if(!x.source||!supportedStock(x.code))continue;
 for(const tag of x.tags){
 if(!/^(风险|持仓风险|短线观察|波段观察)：/.test(tag))continue;
 const key=x.code+"|"+tag;
 const legacyKey=x.name+"|"+tag;
 if([...fresh,...old].some(e=>(e.key===key||e.key===legacyKey)&&now>=e.time&&now-e.time<1800000))continue;
 fresh.push({key,code:x.code,name:x.name,tag,time:now});
 }
 }
 const all=[...fresh,...old].slice(0,200);
 localStorage.setItem(riskHistoryKey,JSON.stringify(all));
 return {fresh,all};
}
function showRiskHistory(a){$("riskHistory").innerHTML=a.length?a.map(e=>'<div class="waveHint">'+esc(new Date(e.time).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"}))+' · '+esc(e.name)+' · '+esc(e.tag)+'</div>').join(""):"暂无预警历史";}
let alertBusy=false;
window.waveRiskScan=async function(){
 if(alertBusy)return;alertBusy=true;
 try{
 const codes=[...new Set([...holdings().map(h=>h.code),...watch,...rows.map(r=>r.code)].filter(c=>/^(00|30|60|68)\d{4}$/.test(c)))].slice(0,30),out=[];
 for(const c of codes){
 $("riskStatus").textContent="读取 "+c+" 东方财富/腾讯行情…";
 try{
 const q=await analyze(c),tags=[];
 if(!q.quality?.valid){out.push({name:c,tags:["数据异常，禁止生成交易信号"]});continue;}
 const k=q.lines||[],avg=p=>k.length>=p?k.slice(-p).reduce((a,b)=>a+b.close,0)/p:null,m20=avg(20),m60=avg(60);
 if(q.closeOK)tags.push("短线观察：缩量、站上MA10、资金净流入及换手条件满足");
 if(m20!==null&&m60!==null&&q.price>m20&&m20>m60)tags.push("波段观察：价格 > MA20 > MA60");
 if(q.price<q.ma10&&q.vr!=null&&q.vr>1.3)tags.push("风险：放量跌破MA10");
 if(m20!==null&&q.price<m20)tags.push("风险：价格低于MA20");
 if(q.pct!=null&&q.pct<=-5)tags.push("风险：当日跌幅达到5%");
 if(q.rST||q.rA)tags.push("风险：ST或急跌结构");
 const threshold=riskThreshold();const h=holdings().find(h=>h.code===c);if(h&&q.price<=h.cost*(1-threshold/100))tags.push("持仓风险：较录入成本下跌至少"+threshold+"%");
 out.push({code:c,name:q.name+" "+c,tags:tags.length?tags:["暂无规则触发"],source:q.quality.dual?"双源校验":(q.source||"东方财富")+"单源"});
 }catch(e){out.push({name:c,tags:["行情读取失败："+e.message]});}
 }
 $("riskList").innerHTML=out.map(x=>'<div class="waveStock"><b>'+esc(x.name)+'</b><div class="waveHint">'+esc(x.source||"无有效报价")+'</div>'+x.tags.map(t=>'<div class="waveHint">'+esc(t)+'</div>').join("")+'</div>').join("");
 try{const events=recordRiskEvents(out);showRiskHistory(events.all);for(const event of events.fresh)notifyRiskEvent(event);$("riskNew").textContent="本次新增 "+events.fresh.length+" 条信号；相同信号30分钟内不重复记录。";}catch(e){$("riskNew").textContent="预警历史保存失败";}
 $("riskStatus").textContent=codes.length?"扫描完成 "+codes.length+"只；规则信号非涨跌预测。":"请先录入持仓、自选或研究候选";
 }catch(e){$("riskStatus").textContent="扫描失败："+e.message;}finally{alertBusy=false;}
};
const riskRules=new Map([
 ["风险：放量跌破MA10","volume-ma10"],
 ["风险：价格低于MA20","below-ma20"],
 ["风险：当日跌幅达到5%","daily-drop"],
 ["风险：ST或急跌结构","structural-risk"]
]);
function notifyRiskEvent(event){
 const rule=event.tag.startsWith("持仓风险：")?"holding-loss":riskRules.get(event.tag);
 if(rule)window.NativeMarket?.notifyRisk(event.code,rule,event.tag);
}
function riskThreshold(){return Math.max(1,Math.min(30,Number($("riskStopPct").value)||8));}
function syncBackground(positions){
 try{
  const snapshot=(positions??holdings()).map(({code,cost})=>({code,cost}));
  return Boolean(window.NativeMarket?.syncRiskHoldings(JSON.stringify(snapshot),riskThreshold()));
 }catch(e){return false;}
}
window.waveNativeStatus=function(){
 const bridge=window.NativeMarket;
 if(!bridge?.backgroundEnabled||!$("backgroundRiskBtn"))return;
 const enabled=bridge.backgroundEnabled(), allowed=bridge.notificationsAllowed();
 $("backgroundRiskBtn").textContent=enabled?"停止后台检查":"开启后台持仓检查";
 $("nativeRiskStatus").textContent=(allowed?"系统提醒已授权":"系统提醒未授权")+" · "+(enabled?"后台持仓检查已排程":"后台检查未开启");
};
window.waveToggleBackgroundRisk=function(){
 const bridge=window.NativeMarket;
 if(!bridge)return;
 const wasEnabled=bridge.backgroundEnabled();
 if(!wasEnabled&&!syncBackground()){
  $("nativeRiskStatus").textContent="持仓同步失败，请检查账本后重试";return;
 }
 const enabled=bridge.setBackgroundEnabled(!wasEnabled);
 window.waveNativeStatus();
 if(!wasEnabled&&!enabled)$("nativeRiskStatus").textContent="Android 排程失败，请稍后重试";
 else if(enabled&&!bridge.notificationsAllowed())bridge.requestNotifications();
};
window.waveRiskThresholdChanged=function(){
 if(window.NativeMarket?.backgroundEnabled?.()&&!syncBackground())
  $("nativeRiskStatus").textContent="后台阈值保存失败，请重试";
 try{localStorage.setItem("shortHunterRiskThreshold",String(riskThreshold()));}catch(e){}
};
try {
 const stored=Number(localStorage.getItem("shortHunterRiskThreshold"));
 if(stored>=1&&stored<=30)$("riskStopPct").value=stored;
}catch(e){}
if(window.NativeMarket?.backgroundEnabled?.()&&!syncBackground())window.NativeMarket.setBackgroundEnabled(false);
window.waveNativeStatus();
if(window.NativeMarket?.versionName)$("appVersion").textContent="v"+window.NativeMarket.versionName();
let riskTimer=null;
function riskSession(){const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Shanghai",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());const v=t=>parts.find(p=>p.type===t)?.value;const m=Number(v("hour"))*60+Number(v("minute"));return !["Sat","Sun"].includes(v("weekday"))&&((m>=570&&m<690)||(m>=780&&m<900));}
window.waveToggleRiskMonitor=function(){
 if(riskTimer!==null){clearInterval(riskTimer);riskTimer=null;$("riskMonitorBtn").textContent="开启前台监控";$("riskMonitorStatus").textContent="已停止";return;}
 const tick=()=>{if(document.hidden||!riskSession()){$("riskMonitorStatus").textContent="等待前台及A股常规交易时段";return;}if(alertBusy)return;$("riskMonitorStatus").textContent="前台监控："+new Date().toLocaleTimeString("zh-CN",{timeZone:"Asia/Shanghai"});waveRiskScan();};
 riskTimer=setInterval(tick,120000);$("riskMonitorBtn").textContent="停止前台监控";tick();
};
renderHistory();try{showHoldings(holdings());showJournal();waveJournalStats();}catch(e){$("holdStatus").textContent="账本读取失败："+e.message;$("journalStatus").textContent="请使用有效备份恢复账本。";}showRiskHistory(riskHistory());
})();