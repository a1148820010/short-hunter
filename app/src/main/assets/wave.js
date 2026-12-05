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
window.setWaveView=function(el){
 document.querySelectorAll(".tabs .tab").forEach(x=>x.classList.remove("on"));
 el.classList.add("on");
 document.querySelectorAll(".wrap > .card").forEach(x=>x.style.display="none");
 const footer=document.querySelector(".wrap > .footer");if(footer)footer.style.display="none";
 $("wavePanel").style.display="block";renderHistory();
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
window.waveScan=async function(){
 const list=$("waveStocks").value.split(/[\n,，]/).map(x=>x.trim()).filter(Boolean).slice(0,30);
 if(!list.length){$("waveStatus").textContent="请先输入候选股票";return;}
 $("waveStatus").textContent="正在读取行情与历史K线…";rows=[];
 for(const q of list){
  try{
   const s=await window.analyze(q),ks=s.lines;
   const ma20=ks.slice(-20).reduce((a,b)=>a+b.close,0)/Math.min(20,ks.length);
   const ma60=ks.slice(-60).reduce((a,b)=>a+b.close,0)/Math.min(60,ks.length);
   const mom20=ks.length>20?(s.price/ks[ks.length-21].close-1)*100:null;
   const mom60=ks.length>60?(s.price/ks[ks.length-61].close-1)*100:null;
   const fresh=s.quality&&s.quality.valid;
   const technical=(s.price>=ma20?10:0)+(s.price>=ma60?10:0)+(s.ma5>=s.ma10?5:0)+(mom20!==null&&mom20>0?5:0)+(mom60!==null&&mom60>0?5:0)+(fresh?5:0);
   const flow=(s.main>0?10:0)+(s.turn>=2&&s.turn<=15?5:0)+(s.amount>=1e8?5:0);
   rows.push(Object.assign({},s,{ma20:ma20,ma60:ma60,mom20:mom20,mom60:mom60,technical:technical,flow:flow,marketScore:technical+flow,complete:fresh}));
  }catch(e){rows.push({name:q,error:e.message,marketScore:0,complete:false});}
 }
 rows.sort((a,b)=>b.marketScore-a.marketScore);
 $("waveStatus").textContent="完成："+rows.filter(x=>!x.error).length+"/"+list.length+"只。展示行情/技术与资金分（满分60）；基本面20、行业10、估值10需由AI结合财报和公告补证。";
 $("waveResults").innerHTML=rows.map(s=>{
  if(s.error)return '<div class="waveStock"><b>'+esc(s.name)+'</b><div class="waveHint">数据读取失败：'+esc(s.error)+'</div></div>';
  return '<div class="waveStock"><div class="waveStockTop"><span>'+esc(s.name)+' <small>'+esc(s.code)+'</small></span><span class="waveScore">'+s.marketScore+'/60</span></div>'+
   '<span class="wavePill">现价 '+fmt(s.price)+'</span><span class="wavePill">MA20 '+fmt(s.ma20)+'</span><span class="wavePill">MA60 '+fmt(s.ma60)+'</span>'+
   '<span class="wavePill">20日 '+fmt(s.mom20)+'%</span><span class="wavePill">60日 '+fmt(s.mom60)+'%</span><span class="wavePill">换手 '+fmt(s.turn)+'%</span>'+
   '<span class="wavePill">'+(s.complete?"报价有效":"报价需核验")+'</span><div class="waveHint">技术结构 '+s.technical+'/40；资金/流动性 '+s.flow+'/20。行业、基本面和估值尚未计分。</div></div>';
 }).join("");
 promptText=buildPrompt();$("waveReport").textContent="行情快照已生成。点击“生成研究报告”进入所选AI模式。";
};
function fmt(v){return v==null||!Number.isFinite(Number(v))?"--":Number(v).toFixed(2);}
function buildPrompt(){
 const snap=rows.filter(x=>!x.error).map(s=>({
  name:s.name,code:s.code,quote_time:s.quoteTime?s.quoteTime.toISOString():null,price:s.price,change_pct:s.pct,turnover_pct:s.turn,
  amount:s.amount,main_net_inflow:s.main,ma5:s.ma5,ma10:s.ma10,ma20:s.ma20,ma60:s.ma60,
  momentum_20d_pct:s.mom20,momentum_60d_pct:s.mom60,technical_score_40:s.technical,flow_liquidity_score_20:s.flow,
  quote_valid:s.complete,quote_age_seconds:s.quality?s.quality.age:null,dual_source_diff_pct:s.quality?s.quality.diff:null
 }));
 return "你是一名审慎、独立的A股波段研究分析师，投资周期1-3个月。请研究候选股，不得编造数据，不得把缺失数据当作零或利好。\\n\\n"+
 "研究要求：核实最新公告和财报日期；分析行业景气、政策催化、产业链；分析营收、利润、ROE、经营现金流、负债及盈利质量；分析估值历史分位及同业比较；分析资金、成交额、换手率和机构持仓并说明数据口径；分析日线/周线趋势、MA20/MA60、量价；主动提出看空论据和逻辑失效条件；给出未来1-3个月情景分析、买入触发条件、分批计划、止损和仓位上限。\\n\\n"+
 "评分权重：行业20、基本面20、资金20、技术20、估值10、催化10。每项都要有证据、来源和日期；缺数据标记待核实，不得强行凑分。区分事实、推断和假设。不要承诺收益。\\n\\n"+
 "当前行情快照（仅作输入，可能延迟，请重新核验）：\\n"+JSON.stringify(snap,null,2)+
 "\\n\\n请输出：总排名、逐股分析、最优先研究标的、风险清单、未来1-3个月观察指标、交易计划和数据缺口。";
}
window.waveGenerate=async function(){
 if(!rows.length){$("waveReport").textContent="请先读取行情并评分。";return;}
 promptText=buildPrompt();
 if(mode==="manual"){reportText=promptText;$("waveReport").textContent="手动协作提示词已生成。复制后粘贴到ChatGPT、Claude或其他AI即可。\\n\\n"+promptText;saveHistory("手动提示词已生成");return;}
 const provider=$("waveProvider").value,key=$("waveKey").value.trim(),endpoint=$("waveEndpoint").value.trim(),model=$("waveModel").value.trim();
 if(!key||!endpoint||!model){$("waveReport").textContent="请填写API Endpoint、模型名称和API Key。";return;}
 if(!/^https:\/\//i.test(endpoint)){$("waveReport").textContent="出于密钥安全考虑，只允许HTTPS接口。";return;}
 let headers={},body={};
 if(provider==="anthropic"){headers={"x-api-key":key,"anthropic-version":"2023-06-01","content-type":"application/json"};body={model:model,max_tokens:3500,messages:[{role:"user",content:promptText}]};}
 else{headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"};body={model:model,temperature:0.2,max_tokens:3500,messages:[{role:"system",content:"你是谨慎的A股研究分析师。严禁编造来源、实时数据和财务数据。明确区分事实与推断。"}, {role:"user",content:promptText}]};}
 $("waveReport").textContent="正在调用"+provider+"…";
 try{
  const raw=await nativePost(endpoint,headers,JSON.stringify(body)),data=JSON.parse(raw);
  const answer=provider==="anthropic"?(data.content||[]).map(x=>x.text||"").join("\n"):(data.choices&&data.choices[0]&&data.choices[0].message?data.choices[0].message.content:"");
  if(!answer)throw new Error(data.error&&data.error.message?data.error.message:"服务商没有返回文本，请检查模型名称、额度和API权限。");
  reportText=answer;$("waveReport").textContent=answer;saveHistory("API分析完成："+provider+"/"+model);
 }catch(e){$("waveReport").textContent="API调用失败："+e.message+"\\n\\n你仍可切换到手动协作模式，复制研究提示词。";reportText=promptText;}
};
function nativePost(url,headers,body){
 return new Promise((resolve,reject)=>{
  if(!window.NativeMarket||!NativeMarket.post)return reject(new Error("当前安装包尚不支持API请求，请安装新版APK。"));
  const id="ai"+Date.now()+Math.random().toString(36).slice(2);
  window.pending[id]={resolve:resolve,reject:reject};NativeMarket.post(id,url,JSON.stringify(headers),body);
  setTimeout(()=>{if(window.pending[id]){delete window.pending[id];reject(new Error("AI请求超时"));}},70000);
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
 const h=JSON.parse(localStorage.getItem("waveResearchHistory")||"[]");
 $("waveHistory").innerHTML=h.length?h.map(x=>"<div class='waveStock'><b>"+esc(x.label)+"</b><div class='waveHint'>"+esc(x.date)+" · "+x.count+"只候选</div></div>").join(""):"暂无记录。";
}
window.waveClear=function(){rows=[];promptText="";reportText="";$("waveResults").innerHTML='<div class="empty">等待扫描</div>';$("waveReport").textContent="尚未生成报告。";$("waveStatus").textContent="已清空候选结果。";};
renderHistory();
})();