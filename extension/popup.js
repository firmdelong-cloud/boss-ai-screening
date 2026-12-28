"use strict";
const $=s=>document.querySelector(s);
const channel="boss-inline-v1";
const sections=[
  [["查关键词","search","search"],["AI 评分","people","run"],["自动补评","time","auto"],["分数排序","file","scores"],
   ["已标记","star","star"],["人选对比","compareicon","compare"],["批量导出","out","export"],["筛选设置","switch","settings"]],
  [["全部人选","people","all"],["优先沟通","bars","good"],["待核实","time","check"],["未达条件","search","skip"],
   ["已标记","star","star"],["未评分","time","todo"],["已评分","file","done"],["评分失败","reset","fail"]],
  [["简历分析","file","resume"],["本地简历库","people","library"],["重试失败","reset","retry"],["清空结果","reset","clear"],
   ["岗位设置","switch","settings"],["服务设置","bars","settings"],["使用说明","ask","guide"],["显示切换","eye","toggle"]]
];
let tab,info={},section=0;
function tip(text,error=false){
  $("#tip").textContent=text;
  $("#tip").className=error?"error":"";
}
function paint(){
  document.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-pressed",Number(b.dataset.tab)===section));
  $("#popToggle").textContent=info.hidden?"显示分析":"隐藏分析";
  $("#tiles").replaceChildren(...sections[section].map(([label,icon,act])=>{
    const tile=document.createElement("button");
    tile.className="tile"; tile.dataset.act=act;
    const iconBox=document.createElement("i");
    const symbol=document.getElementById(icon);
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    for(const child of symbol.children)svg.append(child.cloneNode(true));
    iconBox.append(svg);
    if(section===1&&info.counts?.[act]) {
      const badge=document.createElement("b");
      badge.textContent=info.counts[act];iconBox.append(badge);
    }
    tile.append(iconBox,label);
    return tile;
  }));
}
async function send(action){
  if(!tab?.id||!/^https:\/\/([\w-]+\.)*zhipin\.com\//i.test(tab.url||""))return null;
  try{return await chrome.tabs.sendMessage(tab.id,{channel,action});}catch{return null;}
}
document.addEventListener("click",async e=>{
  const b=e.target.closest("button");
  if(!b)return;
  if(b.dataset.tab!=null){section=Number(b.dataset.tab);paint();return;}
  const a=b.dataset.act;
  if(a==="closePop")return window.close();
  try{
    if(a==="resume"){
      if(!tab?.url?.match(/^https:\/\/([\w-]+\.)*zhipin\.com\//i))return tip("请先在 BOSS 中打开完整简历。",true);
      await chrome.sidePanel.open({tabId:tab.id});return window.close();
    }
    if(["guide","library","settings","job"].includes(a)){
      const path=a==="guide"?"guide.html":a==="library"?"resume_review.html":"side_panel.html?settings";
      await chrome.tabs.create({url:chrome.runtime.getURL(path),...(tab?.id?{openerTabId:tab.id}:{})});
      return window.close();
    }
    const answer=await send(a);
    if(!answer)return tip("请打开推荐牛人列表。刚更新过插件时，请刷新 BOSS 页面。",true);
    if(answer.error)return tip(answer.error,true);
    window.close();
  }catch{tip("请刷新 BOSS 页面后再试。",true);}
});
paint();
(async()=>{
 [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 const config=await chrome.runtime.sendMessage({channel,action:"config"});
 info=await send("status")||{};
 tip(info.counts ? (info.job||config.job||"本地筛选")+" · 已加载 "+info.loaded+" 人 · 未评 "+info.counts.todo+" 人" : "请打开 BOSS 推荐牛人列表");
 paint();
})();
