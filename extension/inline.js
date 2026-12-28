(() => {
  "use strict";
  if (!isAllowedBossOrigin() || !readerAvailable()) return;
  const channel = "boss-inline-v1";
  const reader = window.BossListCardReader;
  const seed = crypto.randomUUID();
  const dimensions = { requirement_match:"要求", experience_match:"经验", skill_match:"技能", evidence_quality:"证据", information_completeness:"完整度" };
  const escape = x => String(x ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  const field = (p,k) => p.fields[k]?.value || "";
  const join = v => Array.isArray(v) ? v.join("、") : String(v||"");
  const reason = code => BossUiTextZhCn.reasonText(code) || "请检查服务设置";
  const starred = new Set(), picked = new Set(), expanded = new Map();
  const mounts = new Map(), cache = new Map(), clipped = new Map(), snapshots = new WeakMap();
  let items=[], results={}, group="all", hidden=false, config={}, query="";
  let pageJob="", confirmedJob="";
  let bar=null, container=null, lastLocation=location.href, running=null, timer, notice="", progress="", version=0;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(bossInlineCSS);
  const owned = new WeakSet();
  function makeMount(type) {
    const host = document.createElement("div");
    host.className="boss-helper-"+type;
    owned.add(host);
    const shadow=host.attachShadow({mode:"closed"});
    shadow.adoptedStyleSheets=[sheet];
    const box=document.createElement("div");
    box.className="box";
    shadow.append(box);
    for (const evt of ["pointerdown","mousedown","click","dblclick","keydown","keyup","submit","change"]) {
      shadow.addEventListener(evt,e=>e.stopPropagation());
    }
    return {host,shadow,box};
  }
  function labelButton(text,act,cls="sbtn"){
    return '<button type="button" class="'+cls+'" data-act="'+act+'">'+escape(text)+'</button>';
  }
  function setNotice(text){notice=text;drawBar();}
  // Only inspect visible controls preceding the list, never infer the role from a résumé.
  function selectedPageJob(list){
    const candidates=new Set();
    const pattern=/^([^_\n]{1,100}?)\s*[_＿]\s*[^_\n]{1,28}?\s*(?:\d+(?:\.\d+)?\s*[-~至]\s*\d+(?:\.\d+)?\s*[kK万千]|面议|薪资面议)/;
    for(let node=list;node && node!==document.body;node=node.parentElement){
      for(let el=node.previousElementSibling;el;el=el.previousElementSibling){
        if(owned.has(el)||el.matches("script,style,template,ul,li")||el.querySelector("li.card-item"))continue;
        if(!el.getClientRects().length || !/[_＿]/.test(el.textContent))continue;
        for(const part of el.innerText?.split(/\n/)||[]){
          const m=part.trim().match(pattern);
          if(m)candidates.add(m[1].trim());
        }
      }
      if(candidates.size)break;
    }
    return candidates.size===1?[...candidates][0]:"";
  }
  const scopeApi=BossInlineScope;
  const meta=new Map(), uncertain=new Set();
  const labels={all:"全部",todo:"未评",done:"已评",busy:"处理中",fail:"失败",uncertain:"待确认",skip:"未达条件",star:"已标记",hit:"已命中",good:"优先沟通",check:"待核实",miss:"未命中",verifying:"核对中"};
  let pendingUntil=0,refreshTimer,scrollTimer,seenBatch=null;
  let account="",roleChoice="",auto=null,epoch=0,dupes=0,clearing=false,focusScore=null;
  const hasConflict=()=>config.hasJob && config.job && pageJob && pageJob!==config.job;
  const pageOnly=()=>hasConflict()&&roleChoice==="page";
  const fixed=()=>config.hasJob&&!pageOnly();
  const currentJob=()=>fixed()?config.job:(confirmedJob||pageJob);
  const keywords=()=>pageOnly()?[]:(config.words||[]);
  const queryWords=()=>[...new Set(query.split(/[,，;；、\n]+/).map(x=>x.trim().toLowerCase()).filter(Boolean))];
  const role=()=>({title:currentJob(),signature:config.signature,pageOnly:!!pageOnly()});
  const context=()=>JSON.stringify([epoch,account,pageJob,config.signature,roleChoice,currentJob(),location.href]);
  const req=message=>chrome.runtime.sendMessage({channel,...message});
  const send=action=>req({action});
  const clue=code=>code==="AI_PROVIDER_BUDGET"?"达到本次请求上限，修复未完成。":reason(code);
  function endRun(interrupted){
    const task=running;
    running=null;progress="";
    if(!task)return;
    if(interrupted)for(const id of task.sent)if(task.busy.has(id))uncertain.add(id);
    clearInterval(task.keep);
    task.port.disconnect();
  }
  function stop(msg=""){
    auto=null;
    endRun(true);
    if(msg)notice=msg;
  }
  function resetScores(){
    stop();pendingUntil=0;clearTimeout(refreshTimer);seenBatch=null;epoch++;meta.clear();results={};cache.clear();uncertain.clear();expanded.clear();focusScore=null;
    bar?.dialog.close();group="all";notice="";
  }
  function reset(){
    resetScores();confirmedJob="";roleChoice="";starred.clear();picked.clear();hidden=false;query="";
    if(bar)bar.input.value="";
  }
  async function loadConfig(){
    const seq=++version;
    try{
      const next=await send("config");
      if(seq!==version||!bar)return false;
      if(!next?.ok)throw new Error();
      if(config.signature && config.signature!==next.signature){
        resetScores();roleChoice="";confirmedJob="";
        notice="岗位或服务已切换，已停止旧任务。";
      }
      config=next;
      inspectRows();draw();
      return true;
    }catch{if(bar)setNotice("未读取到设置，请刷新 BOSS 页面。");return false;}
  }
  function identity(list){
    return {account:meta.get(list[0]?.key)?.account||"",
      people:Object.fromEntries(list.map(r=>[r.key,meta.get(r.key)?.identity||""]))};
  }
  function inspectRows(){
    if(!bar||!config.signature||clearing)return;
    const pending=[];
    for(const row of items){
      const id=row.identity;
      const prior=meta.get(row.key);
      if(prior?.stamp===row.stamp && prior.raw===id)continue;
      const lookup=!!(account && id && currentJob() && (!hasConflict()||roleChoice));
      const needs=lookup||keywords().length>0;
      const m={stamp:row.stamp,raw:id,eligible:needs?null:true,checking:!!needs};
      meta.set(row.key,m);
      if(needs)pending.push({row,m,lookup});
    }
    for(let i=0;i<pending.length;i+=120)void inspectBatch(pending.slice(i,i+120),context());
  }
  async function inspectBatch(batch,source){
    try{
      const digest=await BossIdentity.digest(account);
      await Promise.all(batch.map(async({m,lookup})=>{
        m.account=digest;
        m.identity=lookup?await BossIdentity.digest(m.raw):"";
      }));
      if(source!==context())return;
      const list=batch.map(x=>x.row);
      const reply=await req({action:"eligibility",...role(),profiles:list.map(r=>r.profile),identity:identity(list)});
      if(source!==context())return;
      if(reply?.changed){void loadConfig();return;}
      if(!reply?.ok)throw new Error();
      for(const {row:{key,stamp},m} of batch){
        if(meta.get(key)!==m)continue;
        const match=reply.eligibility.find(x=>x.key===key);
        if(!match)throw new Error();
        Object.assign(m,match,{checking:false,cacheable:reply.cacheable.includes(key)});
        const stored=reply.restored[key];
        if(stored && m.eligible && !results[key] && !uncertain.has(key) && !running?.busy.has(key)){
          results[key]=stored;cache.set(key,stamp);
        }
      }
    }catch{
      if(source!==context())return;
      for(const {m} of batch)if(m.checking)Object.assign(m,{checking:false,error:true});
      stop("本地核对未完成，未提交资料。请点「重新核对」。");
    }
    if(bar)draw();
  }
  function rows(){
    const tokens=queryWords();
    return items.map(entry=>{
      const {key,profile:p}=entry,m=meta.get(key);
      const text=tokens.length?["expected_position","expectation_summary","skill_tags","work_experiences","advantage_summary","education_experiences"]
        .map(k=>join(field(p,k))).join("\n").toLowerCase():"";
      const matched=tokens.filter(w=>text.includes(w));
      const r=results[key],row={...entry,r,m,matched,eligible:m?.eligible,uncertain:uncertain.has(key),
        local:tokens.length?(matched.length?"hit":"miss"):"all"};
      row.state=m?.eligible==null?"verifying":scopeApi.state(row,running?.busy);
      row.ai=row.state==="done"?(r.decision==="RECOMMEND_CONTACT"?"good":"check"):row.state;
      return row;
    });
  }
  function inSearch(r){
    return r.local!=="miss" && (!focusScore || r.state==="done"&&r.r.match_score>=focusScore.min&&r.r.match_score<=focusScore.max);
  }
  function inGroup(r,g){
    if(g==="miss")return r.local==="miss";
    if(!inSearch(r))return false;
    if(g==="all")return true;
    if(g==="star")return starred.has(r.key);
    if(g==="hit")return r.local==="hit";
    return r.state===g||r.ai===g;
  }
  const visible=()=>rows().filter(r=>inGroup(r,group));
  const targets=(list,retry=false,only=null)=>scopeApi.targets(list,{retry,only,busy:running?.busy});
  function counts(all){
    return Object.fromEntries(Object.keys(labels).map(k=>[k,all.filter(x=>inGroup(x,k)).length]));
  }
  function summary(){
    const n=counts(rows());
    return {counts:n,complete:n.done,hidden,job:currentJob(),loaded:items.length};
  }
  function setupBar(){
    bar=makeMount("toolbar");
    bar.host.style.cssText="position:sticky;top:0;z-index:12;display:block;clear:both;min-width:0;width:100%;flex:0 0 100%;grid-column:1/-1;margin:0 0 8px";
    const {box,shadow}=bar;
    box.innerHTML='<div class="tools"><button class="job" data-act="role" title="查看岗位要求"></button>'+
      '<input type="search" class="query" maxlength="1200" placeholder="搜索经历、项目、技能，多个词用逗号分隔" aria-label="本地查关键词">'+
      labelButton("AI 评分","run")+labelButton("自动补评","auto","plain")+labelButton("人选对比","compare","plain")+
      labelButton("更多 ▾","more","plain")+'</div><div class="counts"></div><div class="notice" role="status" hidden></div>';
    bar.dialog=document.createElement("dialog");shadow.append(bar.dialog);
    bar.input=box.querySelector(".query");bar.input.value=query;
    bar.input.addEventListener("input",()=>{
      notice="";if(auto)stop("筛选词已变化，自动补评已停止。");
      query=bar.input.value;hidden=false;group="all";focusScore=null;draw();
    });
    bar.input.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing)execute("search");});
    box.addEventListener("click",e=>{
      const b=e.target.closest("button");
      if(e.isTrusted&&b&&!b.disabled)execute(b.dataset.act);
    });
    void loadConfig();
  }
  function drawBar(all=rows()){
    if(!bar)return;
    const box=bar.box,n=counts(all),view=all.filter(r=>inGroup(r,group));
    const btn=a=>box.querySelector('[data-act="'+a+'"]');
    const conflict=hasConflict()&&!roleChoice;
    btn("role").textContent=conflict?"请选择评分岗位":currentJob()||"设置评分岗位";
    btn("role").title=(currentJob()||"岗位设置")+" · "+(fixed()&&config.hasRequirements?"已设岗位要求":"仅按岗位名初评");
    const main=btn("run"),todo=targets(view).length,fail=targets(view,true).length;
    const checking=!!n.verifying||!!pendingUntil;
    main.disabled=!running && (!!auto || clearing || !conflict && (checking||(!todo&&!fail)));
    main.textContent=running?"停止 "+progress:conflict?"选择岗位":auto?"等待新增":checking?"核对中":
      todo?(all.some(r=>r.state==="done")?"补评 ":"AI 评分 · ")+todo+" 人":
      fail?"重试失败 "+fail+" 人":view.length&&view.every(r=>r.state==="done")?"当前已评完":"暂无可评";
    main.title=running?"停止排队，已发送请求可能计费":config.ready?"仅提交本次确认的人选":config.missing||"正在读取服务";
    btn("compare").textContent=picked.size?"对比 ("+picked.size+")":"人选对比";
    btn("auto").textContent=auto?"停止自动补评":"自动补评";
    btn("auto").disabled=!auto&&!!running;
    btn("auto").classList.toggle("active",!!auto);
    btn("more").textContent=hidden?"显示分析":"更多 ▾";
    const metrics=box.querySelector(".counts");
    metrics.hidden=hidden;
    const keys=["all","todo","done","busy","fail","uncertain","skip","star"].filter(k=>["all","todo","done","fail","star"].includes(k)||n[k]||group===k);
    if(!keys.includes(group))keys.push(group);
    const note=auto?"下滑续评 "+auto.used+"/"+auto.people+" 人 · "+auto.sent+"/"+auto.budget+" 次":
      running?"已请求 "+running.requests+" 次":all.filter(r=>r.r?.restored).length?"已恢复 "+all.filter(r=>r.r?.restored).length+" 人":
      config.configured?config.provider+" · 密钥已保存":"本地筛选";
    metrics.innerHTML='<div class="metric">'+keys.map(k=>'<button data-act="'+k+'" aria-pressed="'+(group===k)+'">'+
      (k==="all"&&(query||focusScore)?"筛选结果":labels[k])+' <b>'+n[k]+'</b></button>').join("")+'</div>'+
      labelButton(focusScore?focusScore.min+"–"+focusScore.max+" 分 ×":"分数筛选",focusScore?"unscore":"scores","lnk")+
      '<span class="note">已加载 '+all.length+' 人　'+escape(note)+'</span>';
    const hint=box.querySelector(".notice");
    const failures=view.filter(r=>r.state==="fail");
    const error=all.some(r=>r.m?.error);
    const updates=seenBatch?view.filter(r=>!seenBatch.has(r.key)&&r.state==="todo"):[];
    let msg=notice;
    if(pendingUntil)msg="正在加载列表，等待核对新卡片…";
    else if(auto&&!running){
      const manual=view.filter(r=>r.state==="todo"&&!r.identity).length;
      msg="下滑续评已开启，等待符合条件的新卡片。"+(manual?manual+" 人缺少稳定标识，只能手动评分。":"");
    }else if(!running&&!auto&&updates.length&&!failures.length&&!error){
      msg=(notice.includes("停止")||notice.includes("上限")?notice+" ":"")+"新加载 "+updates.length+" 人待评。可点「补评」处理当前范围，或开启「自动补评」。";
    }
    if(!msg&&conflict)msg="已保存岗位与当前职位不同，请先选择。";
    if(!msg&&failures.length)msg=failures.length+" 人评分失败。"+clue(failures[0].r.reason);
    if(!msg&&dupes)msg="有 "+dupes+" 张卡片无法唯一识别，已排除。";
    if(!msg&&!view.length&&!hidden)msg="当前范围没有人选。";
    if(!msg&&n.uncertain)msg="部分请求已发送但未收到结果，重评可能再次计费。";
    hint.hidden=!(msg||error||failures.length&&!running);
    hint.innerHTML=escape(msg)+(error?labelButton("重新核对","inspect","lnk"):"")+
      (failures.length&&!running?labelButton("重试失败项","retry","lnk"):"")+
      ((group!=="all"||query||focusScore)&&!view.length?labelButton("显示全部","resetView","lnk"):"")+
      (notice?labelButton("关闭","dismiss","lnk"):"");
  }
  function status(r){
    return ({todo:"未评分",busy:running?.sent.has(r.key)?"评分中":"排队中",fail:"评分失败",skip:"未达条件",uncertain:"结果待确认",verifying:r.m?.error?"核对失败":"核对中"})[r.state]||labels[r.ai];
  }
  function rowMarkup(r){
    const a=r.r||{},done=r.state==="done",mode=expanded.get(r.key);
    const left=done?'<b class="num">'+a.match_score+' 分</b>':'<b class="state">'+status(r)+'</b>';
    const matches=r.matched.length?"命中 "+r.matched.join("、"):"";
    let note=matches;
    if(done)note=[a.reason?.split(/[。！？\n]/)[0]||a.evidence?.[0],a.confirmation_points?.[0]?"待核实　"+a.confirmation_points[0]:""].filter(Boolean).join("　·　");
    if(r.state==="fail")note=clue(a.reason);
    if(r.state==="skip")note="未达到岗位关键词条件　"+(r.m?.missing?.slice(0,3).join("、")||"");
    if(r.state==="uncertain")note="请求已发出，重新提交可能再次计费";
    const act={todo:"只评此人",fail:"单独重试",uncertain:"确认重评"}[r.state];
    return '<div class="datarow" data-state="'+r.state+'"><div class="inline-value">'+left+
      (note?'<span class="question" title="'+escape(note)+'">'+escape(note)+'</span>':"")+'</div><div class="acts">'+
      (act&&!running&&!auto?labelButton(act,"single","lnk"):"")+
      labelButton(mode==="detail"?"收起明细":done?"评分明细":"查看依据","detail","lnk")+
      (done?labelButton(mode==="ask"?"收起追问":"建议追问","ask","lnk"):"")+
      labelButton(starred.has(r.key)?"★ 已标记":"☆ 标记","star",starred.has(r.key)?"saved":"lnk")+
      '<label><input type="checkbox" '+(picked.has(r.key)?"checked":"")+'>加入对比</label></div></div>'+evidence(r);
  }
  function evidence(r){
    const mode=expanded.get(r.key);
    if(!mode)return "";
    const a=r.r||{};
    const parts=Object.entries(dimensions).map(([k,title])=>title+" "+(a.score_breakdown?.[k]??"—")).join("　");
    const pairs=mode==="ask"?[["建议追问",join(a.confirmation_points)],["沟通方向",join(a.communication_directions)]]:
      [["原文",join(field(r.profile,"advantage_summary"))],["页面标签",join(field(r.profile,"skill_tags"))],
      ["工作经历",join(field(r.profile,"work_experiences"))],["岗位依据",r.ai==="fail"?clue(a.reason):a.reason],
      ["证据",join(a.evidence)],["评分明细",a.score_breakdown?parts:""]];
    return '<dl class="extra">'+pairs.filter(x=>x[1]).map(([k,v])=>'<dt>'+k+'</dt><dd>'+escape(v)+'</dd>').join("")+
      '<dt>报告</dt><dd>'+labelButton("导出个人 HTML 报告","report","lnk")+'</dd></dl>';
  }
  function mountRow(row){
    const {card,key}=row;
    let m=mounts.get(card);
    if(!m){
      m=makeMount("result");mounts.set(card,m);
      m.host.style.cssText="clear:both;width:100%;flex:0 0 100%;grid-column:1/-1;min-width:0";
      m.box.addEventListener("click",e=>{
        if(!e.isTrusted)return;
        const b=e.target.closest("button");if(!b)return;
        const {key}=m.row;
        const act=b.dataset.act;
        if(act==="single")return void run(m.row.state==="fail",key,m.row.state==="uncertain");
        if(act==="star")starred.has(key)?starred.delete(key):starred.add(key);
        if(act==="detail"||act==="ask")expanded.get(key)===act?expanded.delete(key):expanded.set(key,act);
        if(act==="report")return singleReport(m.row);
        draw();
      });
      m.box.addEventListener("change",e=>{
        if(!e.isTrusted)return;
        const k=m.row.key;
        if(picked.size>=4&&e.target.checked){e.target.checked=false;setNotice("一次最多对比 4 人。");return;}
        e.target.checked?picked.add(k):picked.delete(k);drawBar();
      });
    }
    m.row=row;
    // A sibling keeps site click handlers and the original card's flex layout untouched.
    if(card.nextElementSibling!==m.host){
      card.after(m.host);
      const gap=Math.max(0,parseFloat(getComputedStyle(card).marginBottom)||0);
      m.host.style.marginTop=-Math.min(gap,16)+"px";
      m.host.style.marginBottom="11px";
    }
    const html=rowMarkup(row);
    if(html!==m.html){m.box.innerHTML=html;m.html=html;}
    return m;
  }
  function restore(){
    for(const [card,[old,priority]] of clipped){
      if(card.style.display==="none")card.style.setProperty("display",old,priority);
    }
    clipped.clear();
  }
  function draw(){
    if(!bar)return;
    const list=rows();
    drawBar(list);
    restore();
    for(const entry of list){
      const {card}=entry;
      const show=hidden||inGroup(entry,group);
      if(!show){
        clipped.set(card,[card.style.display,card.style.getPropertyPriority("display")]);
        card.style.setProperty("display","none","important");
      }
      if(!hidden&&show)mountRow(entry).host.hidden=false;
      else if(mounts.has(card))mounts.get(card).host.hidden=true;
    }
    if(auto&&!running)queueMicrotask(pump);
  }
  function scan(){
    if(!chrome.runtime?.id){clean();observer.disconnect();document.removeEventListener("scroll",afterScroll,true);return;}
    if(location.href!==lastLocation){lastLocation=location.href;reset();clean();}
    restore();
    const found=reader.discoverConfirmedCandidateCards(document,window);
    // Infinite scroll may briefly replace the list with a skeleton. Do not
    // discard a live grant or completed results while waiting for the same list.
    if(found.ambiguous){clean();return;}
    if(!found.listRoot||!found.cards.length){
      if(!bar||document.hidden||account!==BossIdentity.account()){clean();return;}
      if(!pendingUntil)pendingUntil=Date.now()+8000;
      if(Date.now()>=pendingUntil){clean();return;}
      clearTimeout(refreshTimer);refreshTimer=setTimeout(scan,300);
      drawBar();
      return;
    }
    pendingUntil=0;clearTimeout(refreshTimer);
    const nextJob=selectedPageJob(found.listRoot),nextAccount=BossIdentity.account();
    if(nextJob!==pageJob || nextAccount!==account){
      if(bar){
        const changed=nextAccount!==account;
        if(changed)reset();
        else{resetScores();roleChoice="";confirmedJob="";}
        notice=changed?"账号信息已变化，已重新核对。":"职位已切换，请核对评分岗位。";
      }
      pageJob=nextJob;account=nextAccount;
    }
    container=found.listRoot;
    if(!bar)setupBar();
    if(bar.host.nextElementSibling!==container)container.before(bar.host);
    const next=[],freq=new Map(),ids=new Set();
    for(const card of found.cards){
      const id=reader.sessionCandidateKey(card,0,seed,window);
      const stamp=cardStamp(card,id);
      let item=snapshots.get(card);
      if(!item||item.stamp!==stamp){
        const profile=reader.buildProfile(card,next.length,seed,window);
        item={profile,key:id,card,stamp};
        snapshots.set(card,item);
      }
      const identity=BossIdentity.candidate(card,item.profile);
      next.push({...item,identity});
      for(const key of [id,identity].filter(Boolean))freq.set(key,(freq.get(key)||0)+1);
    }
    items=next.filter(r=>freq.get(r.key)===1);
    dupes=next.length-items.length;
    const cardSet=new Set(items.map(r=>r.card));
    for(const [card,m] of mounts)if(!cardSet.has(card)){m.host.remove();mounts.delete(card);}
    for(const item of items){
      const {key,stamp}=item;
      ids.add(key);
      if(freq.get(item.identity)>1)item.identity="";
      if(cache.has(key)&&cache.get(key)!==stamp){
        delete results[key];cache.delete(key);expanded.delete(key);uncertain.delete(key);
      }
    }
    for(const set of [picked,starred,expanded,meta])for(const k of set.keys())if(!ids.has(k))set.delete(k);
    if(running&&items.some(r=>running.busy.has(r.key)&&running.stamps.get(r.key)!==r.stamp)){
      stop("评分资料已变化，停止后续请求。");
    }
    inspectRows();draw();
  }
  function clean(){
    resetScores();restore();bar?.dialog.close();bar?.host.remove();bar=null;container=null;
    mounts.forEach(m=>m.host.remove());mounts.clear();items=[];
  }
  function schedule(){
    if(timer)return;
    timer=setTimeout(()=>{timer=null;scan();},180);
  }
  function changedJobControl(node){
    return !!container && !!node && !!(node.compareDocumentPosition(container)&Node.DOCUMENT_POSITION_FOLLOWING)
      && (node.textContent?.includes("_") || node.textContent?.includes("＿")
        || (pageJob && node.textContent?.includes(pageJob)));
  }
  // Some cards already exist as hidden placeholders before the scroll.
  // Coalesce scroll events and observe lazy images without polling the list.
  function afterScroll(){
    if(!bar||document.hidden)return;
    clearTimeout(scrollTimer);
    scrollTimer=setTimeout(schedule,140);
  }
  document.addEventListener("scroll",afterScroll,{capture:true,passive:true});
  document.addEventListener("load",event=>{
    if(event.target?.matches?.("li.card-item img"))schedule();
  },true);
  const observer=new MutationObserver(changes=>{
    if(!bar&&!document.querySelector("li.card-item .name-wrap .name"))return;
    if(changes.some(m=>m.type==="attributes"? !owned.has(m.target)&&
      (m.attributeName!=="style"||(!clipped.has(m.target)&&m.target.matches("li.card-item")))&&
      (m.target.matches('li.card-item,[role=tab],ul,#recommend-list')||m.target.contains(container)||m.target.matches("li.card-item img")):
      m.type==="characterData"?!!m.target.parentElement?.closest("li.card-item")||changedJobControl(m.target.parentElement):
      [...m.addedNodes,...m.removedNodes].some(n=>!owned.has(n)&&(n===container||n.nodeType===1||m.target.closest?.("li.card-item")||changedJobControl(m.target)))))schedule();
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["class","aria-selected","data-geekid","data-geek-id","data-encrypt-geek-id","data-id","hidden","src","data-src","style","aria-hidden"]});
  function modal(title,html,ok,callback,width=460){
    const d=bar.dialog;
    d.style.width=width+"px";
    d.innerHTML='<div class="itemHead">'+escape(title)+'<button aria-label="关闭" class="close">×</button></div>'+
      '<div class="dialogbody">'+html+'<p class="err" role="alert"></p></div><div class="rowend"><button class="basic close">'+(ok?"取消":"关闭")+'</button>'+
      (ok?'<button class="basic ok">'+escape(ok)+'</button>':"")+'</div>';
    d.querySelectorAll(".close").forEach(b=>b.onclick=()=>d.close());
    if(ok)d.querySelector(".ok").onclick=e=>{
      if(!e.isTrusted||!d.open)return;
      const result=callback(d);
      if(typeof result==="string")d.querySelector(".err").textContent=result;
      else if(result!==false)d.close();
    };
    if(!d.open)d.showModal();
  }
  const columns=[
    ["候选人",r=>r.profile.display_name.value],["期望岗位",r=>field(r.profile,"expected_position")],
    ["工作年限",r=>field(r.profile,"work_years")],["期望薪资",r=>field(r.profile,"expected_salary")],
    ["技能",r=>join(field(r.profile,"skill_tags"))],["岗位分析",status],["匹配分",r=>r.r?.match_score??""],
    ["命中词",r=>r.matched.join("、")],["优势原文",r=>field(r.profile,"advantage_summary")],
    ["工作经历",r=>join(field(r.profile,"work_experiences"))],
    ["分析依据",r=>r.r?.ai_status==="AI_COMPLETED"?r.r.reason:""],
    ["待确认",r=>join(r.r?.confirmation_points)],["沟通建议",r=>join(r.r?.communication_directions)],
  ];
  function table(entries){
    return "<table>"+columns.map(([label,get])=>"<tr><th>"+label+"</th>"+entries.map(x=>"<td>"+escape(get(x)||"—")+"</td>").join("")+"</tr>").join("")+"</table>";
  }
  function compare(){
    const list=rows(),people=list.filter(r=>picked.has(r.key));
    if(people.length>=2){
      modal("人选对比",table(people),"清空对比",()=>{picked.clear();draw();},160+people.length*225);return;
    }
    modal("选择 2 至 4 人",list.map((r,i)=>'<label><input type="checkbox" value="'+i+'" '+(picked.has(r.key)?"checked":"")+'>'+
      escape(r.profile.display_name.value+"　"+field(r.profile,"expected_position")+"　"+field(r.profile,"work_years"))+'</label>').join(""),"查看对比",d=>{
        const chosen=Array.from(d.querySelectorAll("input:checked")).map(input=>list[+input.value].key);
        if(chosen.length<2||chosen.length>4)return "请选择 2 至 4 人。";
        picked.clear();chosen.forEach(key=>picked.add(key));draw();compare();return false;
      });
  }
  function download(data,type,name){
    const url=URL.createObjectURL(new Blob([data],{type}));
    const a=document.createElement("a");
    a.href=url;a.download=name.replace(/[\\/:*?"<>|]/g,"_");a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function singleReport(r){
    const name=String(r.profile.display_name.value||"候选人");
    const a=r.r;
    const score=a?.score_breakdown?Object.entries(dimensions).map(([key,k])=>k+" "+a.score_breakdown[key]).join("　"):"";
    const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>个人报告</title><style>body{max-width:800px;margin:36px auto;font:15px/1.7 sans-serif;color:#29394c}table{border-collapse:collapse;width:100%}th,td{padding:8px;border:1px solid #d8e2eb;text-align:left;overflow-wrap:anywhere}th{width:100px;background:#f1f7ff}</style><h2>'+
      escape(name+" · "+(currentJob()||"列表摘要"))+"</h2>"+table([r])+"<p>"+escape(score)+"</p><p>"+escape(join(a?.evidence))+"</p><p>仅供招聘人员复核，请妥善保管。</p></html>";
    download(html,"text/html;charset=utf-8",name+"-个人报告.html");
  }
  function exportList(){
    const all=rows();
    const sets=[["当前分组",all.filter(r=>inGroup(r,group))],["本页全部",all],["已标记",all.filter(r=>starred.has(r.key))],["对比人选",all.filter(r=>picked.has(r.key))]];
    modal("批量导出",sets.map(([name,people],i)=>'<label><input type="radio" name="range" value="'+i+'" '+(people.length?"":"disabled ")+(i===(sets[0][1].length?0:1)?"checked":"")+'>'+name+"　"+people.length+" 人</label>").join("")+'<p class="sub">文件包含候选人资料。仅用于本次招聘，请妥善保管。</p>',"导出 CSV",d=>{
      const selection=sets[+d.querySelector("input:checked").value][1];
      const cell=value=>{
        const text=String(value??"").replace(/"/g,'""');
        return '"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(text)?"'":"")+text+'"';
      };
      const records=[columns.map(x=>x[0]),...selection.map(r=>columns.map(([,get])=>get(r)))];
      download("\uFEFF"+records.map(record=>record.map(cell).join(",")).join("\r\n"),"text/csv;charset=utf-8",(currentJob()||"本地筛选")+"-候选人.csv");
    });
  }
  function showSettings(){
    send("settings").catch(()=>setNotice("请从浏览器工具栏的筛选助手打开设置。"));
  }
  function menu(){
    if(hidden)return execute("toggle");
    const actions=[["scores","分数筛选与排序"],["export","批量导出"],["settings","筛选设置"],
      ["details","全部明细"],["asks","全部追问"],["collapse","收起明细"],["resetView","显示全部"],["toggle","隐藏分析"],["clear","清空结果"]];
    modal("更多操作",'<div class="menu">'+actions.map(([act,text])=>labelButton(text,act,"plain")).join("")+
      '</div><p class="sub">当前有 '+items.filter(r=>meta.get(r.key)?.cacheable).length+
      ' 人具备同标签页刷新恢复条件。只缓存可核对身份的成功结果，最长 2 小时。其他结果请先导出。</p>');
    bar.dialog.querySelector(".menu").onclick=e=>{
      const button=e.target.closest("button");
      if(!e.isTrusted||!button)return;
      bar.dialog.close();execute(button.dataset.act);
    };
  }
  function scores(){
    const list=rows().filter(r=>r.state==="done"&&r.local!=="miss");
    modal("分数筛选与排序",'<div class="range">匹配分 <input class="min" type="number" min="0" max="100" aria-label="最低分" value="'+
      (focusScore?.min??0)+'"> 至 <input class="max" aria-label="最高分" type="number" min="0" max="100" value="'+(focusScore?.max??100)+
      '"><select aria-label="顺序"><option value="desc">从高到低</option><option value="asc">从低到高</option></select></div>'+
      '<p class="sub">只统计当前搜索结果中有分数的人。点击人选定位原卡片。</p><div class="ranking"></div>',
      "筛选列表",()=>{
        const range=getRange();
        if(!range)return "请填写 0 至 100 的整数，最低分不得高于最高分。";
        stop();focusScore=range;group="all";hidden=false;draw();
      });
    const d=bar.dialog;
    function getRange(){
      const [min,max]=[".min",".max"].map(s=>d.querySelector(s).valueAsNumber);
      if(Number.isInteger(min)&&Number.isInteger(max)&&min>=0&&max>=min&&max<=100)return {min,max};
    }
    const paint=()=>{
      const range=getRange(),dir=d.querySelector("select").value==="asc"?1:-1;
      const people=list.filter(r=>range&&r.r.match_score>=range.min&&r.r.match_score<=range.max)
        .sort((a,b)=>dir*(a.r.match_score-b.r.match_score));
      const target=d.querySelector(".ranking");
      target.innerHTML=people.map((r,i)=>'<button data-rank="'+i+'"><b>'+r.r.match_score+' 分</b> '+escape(r.profile.display_name.value)+
        '　'+escape(field(r.profile,"expected_position"))+'</button>').join("")||'<p class="sub">当前区间没有评分结果。</p>';
      target.onclick=e=>{
        const b=e.target.closest("button");
        if(!e.isTrusted||!b)return;
        const row=people[+b.dataset.rank];
        if(!items.some(r=>r.key===row.key&&r.stamp===row.stamp))return;
        d.close();stop();focusScore=null;group="all";hidden=false;draw();
        row.card.scrollIntoView({block:"center"});
      };
    };
    d.querySelector(".range").oninput=paint;paint();
  }
  function roleInfo(){
    if(hasConflict()&&!roleChoice)return chooseJob();
    const info=fixed()?config.requirements?.map(escape).join("<br>"):"";
    modal("岗位要求","<p><b>"+escape(currentJob()||"尚未识别岗位")+"</b>　"+(fixed()?"自定义岗位":"本次页面岗位")+"</p>"+
      "<p>"+(info||"仅按岗位名初评。可在设置里补充具体职责和要求。")+"</p>"+
      "<p>岗位关键词　"+(keywords().map(escape).join("、")||"不限")+"</p>"+
      (hasConflict()?labelButton("重新选择评分岗位","choose","lnk"):""),"编辑岗位要求",showSettings);
    const b=bar.dialog.querySelector("[data-act=choose]");
    if(b)b.onclick=()=>chooseJob();
  }
  function chooseJob(){
    modal("选择本次评分岗位",'<p>已保存岗位和 BOSS 当前职位不同。请选择本次采用的标准。</p>'+
      '<label><input type="radio" name="role" value="page">BOSS 当前岗位　'+escape(pageJob)+'（仅按岗位名）</label>'+
      '<label><input type="radio" name="role" value="saved">已保存岗位　'+escape(config.job)+'（沿用岗位条件）</label>'+
      '<p class="sub">不会覆盖设置。切换后重新核对评分范围。</p>',"应用岗位",d=>{
        const choice=d.querySelector("input:checked")?.value;
        if(!choice)return "请选择评分岗位。";
        resetScores();confirmedJob="";roleChoice=choice;inspectRows();draw();
      });
  }
  function conditionText(){
    const rule=config.rule==="MATCH_ALL"?"全部命中":config.rule==="MATCH_AT_LEAST_TWO"?"至少两个":"任意一个";
    const requirements=fixed()&&config.hasRequirements?'<p>岗位要求　'+config.requirements.map(escape).join("、")+'</p>':
      '<p class="sub">仅按岗位名初评，依据可见经历和技能。'+labelButton("补充岗位要求","settings","lnk")+'</p>';
    return requirements+(keywords().length?'<p>岗位关键词（'+rule+'）　'+keywords().map(escape).join("、")+'</p>':'')+
      (query?'<p>当前搜索　'+escape(query)+'</p>':'');
  }
  function linkSettings(){
    const d=bar.dialog,b=d.querySelector('[data-act="settings"]');
    if(b)b.onclick=e=>{if(e.isTrusted){d.close();showSettings();}};
  }
  const privacy=()=>'将职业资料提交给 '+escape(config.provider)+'（'+escape(config.origin)+'），可能产生费用。格式修复和网络重试也可能计费。不会自动打招呼。';
  async function prepare(){
    if(!bar||running||auto||clearing||!(await loadConfig()))return false;
    scan();
    if(!bar||running||auto||pendingUntil)return false;
    if(hasConflict()&&!roleChoice){chooseJob();return false;}
    if(!config.configured||!config.ready&&!pageOnly()){
      modal("AI 评分",'<p>'+escape(config.missing||"请先设置 AI 服务")+'</p><p class="sub">本地搜索、对比和导出可以直接使用。</p>',"去设置",showSettings);
      return false;
    }
    if(visible().some(r=>r.state==="verifying")){setNotice("正在本地核对，请稍后再试。");return false;}
    return true;
  }
  async function run(retry=false,only=null,again=false){
    if(running){stop("排队已停止，已提交的请求可能计费。");draw();return;}
    if(!(await prepare()))return;
    const view=visible();
    if(!only&&!targets(view).length&&targets(view,true).length)retry=true;
    const collect=list=>again?list.filter(r=>r.key===only&&r.state==="uncertain"):targets(list,retry,only);
    const scope=collect(view);
    if(!scope.length){setNotice("当前范围没有可提交的人选。");return;}
    if(scope.length>120){setNotice("单次最多 120 人，请缩小搜索范围或只评单人。");return;}
    const source=context(),job=currentJob(),filter=JSON.stringify([query,group,focusScore]);
    const frozen=scope.map(({key,stamp})=>({key,stamp}));
    const title=fixed()?'<p>自定义岗位　<b>'+escape(job)+'</b></p>':
      '<label class="score-label">评分岗位<input class="score-title" maxlength="120" aria-label="评分岗位" placeholder="请输入岗位名称" value="'+escape(job)+'"></label>';
    const missing=scope.filter(r=>!r.m.cacheable).length;
    const canFollow=!only&&!retry&&!focusScore&&["all","todo"].includes(group)&&account&&job&&items.some(r=>r.identity);
    const follow=canFollow?'<div class="follow-box"><label><input type="checkbox" class="follow">下滑时自动评分新加载的人选</label>'+
      '<div class="follow-options" hidden><div class="range">额外最多 <input type="number" class="follow-people" aria-label="新增人数上限" value="15" min="1" max="120"> 人，<input type="number" class="follow-budget" aria-label="新增请求上限" value="20" min="1" max="240"> 次请求</div>'+
      '<p class="sub">首批之后，只自动提交同一岗位、符合当前搜索且能核对身份的新人。额外请求单独计费，重试也计入上限。切换标签、岗位或搜索即停止。</p></div></div>':"";
    const label=retry?"重试失败项":again?"确认重新评分":"AI 评分";
    modal(label+" · 本次 "+scope.length+" 人",title+conditionText()+
      '<p class="summary">当前范围 '+view.length+' 人　已评 '+view.filter(r=>r.state==="done").length+' 人　未达条件 '+view.filter(r=>r.state==="skip").length+
      ' 人<br>首批仅提交 <b>'+scope.length+' 人</b>，其余 '+(items.length-scope.length)+' 人不会提交。</p>'+
      (only?'<p>本次人选　'+escape(scope[0].profile.display_name.value)+'</p>':'')+
      (again?'<p class="warn">上次请求是否成功尚不确定，重新评分可能重复计费。</p>':'')+
      follow+
      (missing?'<p class="sub">其中 '+missing+' 人缺少稳定身份信息，分数仅在本页保留。</p>':'')+
      '<p class="sub">确认后'+privacy()+'</p>',retry?"开始重试":"开始评分",d=>{
        if(running||auto)return "请等待当前任务完成。";
        const title=(d.querySelector(".score-title")?.value??job).trim().replace(/\s+/g," ");
        if(!title&&!fixed())return "请输入本次评分的岗位名称。";
        scan();
        if(!bar||pendingUntil||!d.open||source!==context()||filter!==JSON.stringify([query,group,focusScore])||!scopeApi.unchanged(frozen,collect(visible())))
          return "名单或条件已变动，请关闭后重新确认。";
        if(!fixed()&&title!==job){
          const mustReview=!!job||Object.keys(results).length>0;
          resetScores();confirmedJob=title;inspectRows();draw();
          if(mustReview||scope.some(r=>meta.get(r.key)?.checking)){
            setNotice("本次岗位已更新，请核对新范围后再评分。");return;
          }
        }
        if(again)uncertain.delete(only);
        const track=canFollow&&d.querySelector(".follow")?.checked;
        if(track){
          if(document.hidden||source!==context()||!account)return "页面已变化，请重新确认。";
          auto=BossAutoQueue.create({source,filter:query,baseline:items,
            people:d.querySelector(".follow-people").valueAsNumber,budget:d.querySelector(".follow-budget").valueAsNumber});
          if(!auto)return "新增人数须为 1 至 120，请求次数须为 1 至 240，均为整数。";
        }
        if(!only&&!retry)seenBatch=new Set(items.map(r=>r.key));
        start(scope,retry,null);
      },510);
    linkSettings();
    const d=bar.dialog,checkbox=d.querySelector(".follow");
    if(checkbox)checkbox.onchange=()=>{
      d.querySelector(".follow-options").hidden=!checkbox.checked;
      d.querySelector(".ok").textContent=checkbox.checked?"开始评分并下滑续评":"开始评分";
    };
  }
  function start(scope,retry=false,session=auto){
    const port=chrome.runtime.connect({name:channel}),previous={},stamps=new Map();
    for(const row of scope){
      if(retry&&results[row.key])previous[row.key]=results[row.key];
      stamps.set(row.key,row.stamp);cache.set(row.key,row.stamp);
    }
    const keep=setInterval(()=>{try{port.postMessage({type:"ping"});}catch{stop("评分中断。");draw();}},18000);
    const task=running={port,keep,stamps,source:context(),sent:new Set(),busy:new Set(stamps.keys()),requests:0};
    progress="0/"+scope.length;hidden=false;notice="";
    port.onDisconnect.addListener(()=>{
      void chrome.runtime.lastError;
      if(running===task){stop("评分中断，已完成的结果已保留。");draw();}
    });
    port.onMessage.addListener(async message=>{
      if(running!==task)return;
      if(message.verify){
        // A background request is still gated on the exact card and role.
        // Wait briefly for an in-flight DOM rebuild, within the worker timeout.
        const deadline=Date.now()+3100;
        while(running===task && (pendingUntil||!items.find(r=>r.key===message.verify)?.card.isConnected) && Date.now()<deadline){
          schedule();await new Promise(resolve=>setTimeout(resolve,100));
        }
        if(running!==task)return;
        const row=items.find(r=>r.key===message.verify);
        const live=row?.card;
        const valid=!pendingUntil&&live?.isConnected && task.source===context() && account===BossIdentity.account()
          && pageJob===selectedPageJob(container)&&(!session||row.identity===BossIdentity.candidate(live,row.profile)&&!document.hidden&&auto===session&&session.filter===query)
          && stamps.get(row.key)===cardStamp(live,reader.sessionCandidateKey(live,0,seed,window));
        port.postMessage({type:"verified",nonce:message.nonce,allowed:!!valid});
        return;
      }
      if(message.error){stop(message.error);draw();if(message.reset)void loadConfig();return;}
      if(message.sent){
        task.sent.add(message.sent);
        if(session)session.sent+=message.requests-task.requests;
        task.requests=message.requests;
      }
      for(const [key,r] of Object.entries(message.results||message.delta||{})){
        if(!r||!stamps.has(key)||stamps.get(key)!==cache.get(key)||r.session_candidate_id!==key)continue;
        if(["AI_COMPLETED","AI_FAILED","NOT_SENT_TO_AI"].includes(r.ai_status)){
          results[key]=r;task.busy.delete(key);
        }
      }
      if(message.progress)progress=message.progress.completed_count+"/"+message.progress.total_count;
      if(message.done){
        endRun(false);
        if(message.saveFailed)notice="会话存储不可用，刷新前请导出。";
        else if(message.reason==="AI_RETRY_CONTEXT_CHANGED")notice="失败人选的资料或岗位已变化，请重新核对。";
        else if(!session)notice="本次已提交 "+task.sent.size+" 人，共请求 "+message.requests+" 次。";
        if(auto&&[...task.sent].some(k=>results[k]?.ai_status==="AI_FAILED"))stop("有请求失败，已暂停自动补评。请核对失败原因。");
        if(["todo","fail","uncertain"].includes(group)&&!visible().length)group="all";
      }
      draw();
    });
    port.postMessage({type:"screen",...role(),profiles:scope.map(r=>r.profile),count:scope.length,previous,retry,
      identity:identity(scope),auto:!!session,budget:session?session.budget-session.sent:0,allConfirmed:!keywords().length});
    draw();
  }
  function cardStamp(card,id){
    return JSON.stringify([id,...Array.from(card.querySelectorAll(".name-wrap .name,.base-info,.salary-wrap,.expect-wrap,.geek-desc,.tags-wrap,.timeline-wrap"),el=>el.textContent)]);
  }
  async function automatic(){
    if(auto){stop("自动补评已停止。已提交的请求可能计费。");draw();return;}
    if(!(await prepare()))return;
    if(!currentJob())return setNotice("请先选择岗位。");
    if(!account)return setNotice("未能可靠识别当前账号，仅开放手动评分。");
    if(!items.some(r=>r.identity))return setNotice("当前页面缺少稳定的人选标识，请先使用手动评分。");
    if(!["all","todo"].includes(group)||focusScore)return setNotice("请切换到全部或未评分组后开启自动补评。");
    const source=context(),term=query;
    const count=targets(visible()).filter(r=>r.identity).length;
    modal("本次浏览自动补评",'<p><b>'+escape(currentJob())+'</b>　'+(query?"仅限当前搜索结果":"全部已加载范围")+'</p>'+conditionText()+
      '<label><input type="radio" name="include" value="new" checked>仅后续新增人选</label>'+
      '<label><input type="radio" name="include" value="all">包含当前可自动补评的 '+count+' 人</label>'+
      '<div class="range">最多 <input type="number" class="people" aria-label="人数上限" value="5" min="1" max="120"> 人，共 <input class="budget" aria-label="请求上限" type="number" min="1" max="240" value="7"> 次请求</div>'+
      '<p class="sub">仅处理身份可核对、符合条件的未评分人选。到达任一上限，或切换页面、账号、岗位、条件时停止。</p>'+
      '<p class="sub">开启后自动'+privacy()+'</p>',"确认开启",d=>{
        const people=d.querySelector(".people").valueAsNumber,budget=d.querySelector(".budget").valueAsNumber;
        const include=d.querySelector("input:checked").value==="all";
        scan();
        if(pendingUntil||source!==context()||term!==query||running||document.hidden||!d.open||include&&count!==targets(visible()).filter(r=>r.identity).length)return "页面状态有变化，请重新确认。";
        auto=BossAutoQueue.create({source,filter:query,people,budget,baseline:include?[]:items});
        if(!auto)return "人数须为 1 至 120，请求次数须为 1 至 240，均为整数。";
        seenBatch=new Set(items.map(r=>r.key));
        notice="已开启本次自动补评。无稳定身份的人选仍须手动评分。";draw();
      });
    linkSettings();
  }
  function pump(){
    const session=auto;
    if(!session||running||!bar||pendingUntil)return;
    if(document.hidden||session.source!==context()||query!==session.filter||hidden){
      stop("页面条件变化，自动补评已停止。");draw();return;
    }
    if(session.used>=session.people||session.sent>=session.budget){
      stop("自动补评已到上限，已排入 "+session.used+" 人，共请求 "+session.sent+" 次。");draw();return;
    }
    const scope=BossAutoQueue.take(session,targets(visible()));
    if(scope.length){
      if(seenBatch)scope.forEach(row=>seenBatch.add(row.key));
      start(scope);
    }
  }
  function execute(action){
    if(!bar)return;
    notice="";
    if(Object.hasOwn(labels,action)){
      if(auto)stop("范围变化，自动补评已停止。");
      if(["hit","miss"].includes(action)&&!queryWords().length){execute("search");return;}
      group=action;hidden=false;draw();return;
    }
    switch(action){
      case "run":case "retry":void run(action==="retry");break;
      case "role":roleInfo();break;
      case "settings":showSettings();break;
      case "more":menu();break;
      case "compare":compare();break;
      case "export":exportList();break;
      case "scores":scores();break;
      case "auto":void automatic();break;
      case "inspect":
        for(const [key,m] of meta)if(m.error)meta.delete(key);
        inspectRows();draw();break;
      case "resetView":case "unscore":
        if(auto)stop("筛选范围已变，自动补评已停止。");
        if(action==="resetView"){query="";bar.input.value="";}
        focusScore=null;hidden=false;group="all";draw();break;
      case "toggle":
        if(auto)stop("自动补评已停止。");
        hidden=!hidden;group="all";draw();break;
      case "search":
        if(auto)stop("筛选范围已变，自动补评已停止。");
        hidden=false;group="all";draw();bar.input.focus();bar.input.select();break;
      case "details":case "asks":case "collapse":
        hidden=false;expanded.clear();
        if(action!=="collapse")for(const r of visible())if(action==="details"||r.state==="done")expanded.set(r.key,action==="details"?"detail":"ask");
        if(!expanded.size&&action==="asks")notice="完成 AI 分析后可查看追问。";
        draw();break;
      case "clear":
        modal("清空结果","<p>清空此标签页所有岗位的临时评分、标记和对比选择。保留已保存的岗位与密钥。</p>","清空",()=>{
          clearing=true;reset();draw();
          send("clearScores").then(r=>{if(!r?.ok)throw new Error();notice="已清空本标签页评分。";})
            .catch(()=>{notice="暂时无法清空会话结果。";}).finally(()=>{clearing=false;inspectRows();draw();});
        });break;
      case "dismiss":drawBar();break;
    }
  }
  chrome.runtime.onMessage.addListener((m,sender,respond)=>{
    if(m?.channel!==channel||sender.id!==chrome.runtime.id)return;
    if(sender.tab&&sender.url!==chrome.runtime.getURL("popup.html"))return;
    if(!bar)return;
    if(m.action==="deactivate"){
      if(auto&&auto.since<=m.time){stop("已切换标签页，自动补评已停止。");draw();}
      respond({ok:true});return;
    }
    if(m.action==="refresh"){void loadConfig();respond({ok:true});return;}
    if(m.action==="links"){
      respond({links:items.map(({key,profile})=>({session_candidate_key:key,display_name:profile.display_name.value}))});return;
    }
    if(sender.url!==chrome.runtime.getURL("popup.html"))return;
    if(m.action!=="status"){
      bar.host.scrollIntoView({block:"nearest"});
      execute(m.action);
    }
    respond(summary());
  });
  window.addEventListener("pageshow",schedule);
  window.addEventListener("popstate",schedule);
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){
      if(auto){stop("离开页面，自动补评已停止。");draw();}
    }else {schedule();if(bar)void loadConfig();}
  });
  const identityCheck=setInterval(()=>{
    if(!chrome.runtime?.id){clearInterval(identityCheck);clean();return;}
    if(bar&&!document.hidden&&account!==BossIdentity.account())schedule();
  },1500);
  window.addEventListener("pagehide",()=>{stop();restore();});
  scan();
})();
