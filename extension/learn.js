'use strict';
const $=s=>document.querySelector(s);
const $$=s=>Array.from(document.querySelectorAll(s));
const lessons=$$('.course article');
const steps=$$('.chapters a');
function section(scroll){
 const name=location.hash.slice(1);
 const raw=lessons.findIndex(e=>e.id===name);
 if(raw<0&&scroll)return;
 const index=raw>=0?raw:(document.body.classList.contains('offline')?1:0);
 lessons.forEach((el,i)=>{el.hidden=i!==index; if(i===index)steps[i].setAttribute('aria-current','step');else steps[i].removeAttribute('aria-current')});
 const prev=$('#prev'),next=$('#next');
 prev.hidden=index===0;prev.href=steps[Math.max(0,index-1)].hash;
 next.href=steps[index+1]?.hash||'#help';
 next.textContent=index===4?'查看常见问题 →':'下一步　'+steps[index+1].lastChild.textContent+' →';
 if(raw>=0&&scroll)$('#guide').scrollIntoView({block:'start'});
}
window.addEventListener('hashchange',()=>section(true));
section(false);
if(lessons.some(el=>'#'+el.id===location.hash))requestAnimationFrame(()=>section(true));
for(const a of $$('a[href^="#"]'))a.addEventListener('click',()=>{if(location.hash===a.hash&&lessons.some(el=>'#'+el.id===a.hash))section(true)});
const sample=[['林','天猫运营','独立管理直通车预算，按周复盘转化率。'],['陶','活动运营','参与大促投放，负责商品主图和报名。'],['周','推广专员','协助直通车投放，整理每周广告数据。']];
const search=$('.query input');
function demo(){
 const list=$('#candidates'); list.replaceChildren();
 const words=search.value.trim().split(/[，,、；;]+/).map(x=>x.trim()).filter(Boolean);
 sample.forEach(([name,job,desc],index)=>{
  const hits=words.filter(k=>(job+desc).includes(k));
  if(words.length&&!hits.length)return;
  const el=document.createElement('div');el.className='person p'+index;
  const av=document.createElement('b');av.textContent=name;
  const div=document.createElement('div');const title=document.createElement('strong');title.textContent=job;
  div.append(title);let str=desc;
  const kw=hits.find(w=>str.includes(w));
  if(kw){const i=str.indexOf(kw);const mark=document.createElement('mark');mark.textContent=kw;div.append(str.slice(0,i),mark,str.slice(i+kw.length));}else div.append(str);
  el.append(av,div);list.append(el);
 });
 $('#count').textContent=list.children.length?'显示 '+list.children.length+' 人　/　共 3 人':'没有匹配项，换个关键词试试。';
}
search.oninput=demo;
$('#try').onclick=()=>{search.value='直通车';demo()};
$('#clear').onclick=()=>{search.value='';demo();search.focus()};
demo();
const parts=[['岗位要求',34,40],['相关经历',20,25],['技能',16,20],['证据质量',8,10],['完整度',4,5]];
for(const [label,n,max] of parts){
 const line=document.createElement('div'),meter=document.createElement('progress'),v=document.createElement('span');
 meter.max=max;meter.value=n;meter.setAttribute('aria-label',label);v.textContent=n+' / '+max;line.append(label,meter,v);$('.measures').append(line);
}
function changeScore(show){
 $('#ask').hidden=show;$('#proof').hidden=!show;
 $('#question').setAttribute('aria-pressed',String(!show));$('#evidence').setAttribute('aria-pressed',String(show))
}
$('#question').onclick=()=>changeScore(false);$('#evidence').onclick=()=>changeScore(true);
function simulate(added){
 const on=$('#auto').checked;
 $('#done').textContent=added&&on?'30':'15';$('#todo').textContent=added&&!on?'15':'0';$('#loaded').textContent=added?'30':'15';
 $('#sim').textContent=added?(on?'模拟已评完新增的 15 人，达到人数上限后停止。':'新增的 15 人只显示为未评。勾选上方选项，看看开启后的效果。'):'先试一次下滑，再勾选续评对比效果。';
 $('#add').disabled=added;
}
$('#auto').onchange=()=>simulate($('#add').disabled);$('#add').onclick=()=>simulate(true);$('#reset').onclick=()=>{$('#auto').checked=false;simulate(false)};
for(const b of $$('.copy'))b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);b.textContent='已复制'}catch{const r=document.createRange();r.selectNodeContents(b.previousElementSibling);getSelection().removeAllRanges();getSelection().addRange(r);b.textContent='请手动复制'}};
const player=$('.media video');
if(player){
 const play=document.createElement('button'),label=document.createElement('span');
 play.className='startMovie';play.setAttribute('aria-label','播放 48 秒产品演示');
 label.textContent='播放演示　00:48';play.append(label);
 player.after(play);player.controls=false;
 play.onclick=async()=>{
   play.hidden=true;player.controls=true;
   try{await player.play();player.focus()}
   catch{player.controls=true;play.hidden=false;label.textContent='重新播放'}
 };
 player.addEventListener('ended',()=>{player.controls=false;play.hidden=false;label.textContent='再看一次　00:48'});
}
