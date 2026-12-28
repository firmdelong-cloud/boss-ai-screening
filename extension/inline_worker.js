// List state belongs to its document. Only a user-initiated run opens a worker port.
const inlineChannel = "boss-inline-v1";
const runningLists = new Map();

function inlineSender(sender) {
  return sender?.id === chrome.runtime.id && Number.isInteger(sender.tab?.id)
    && isAllowedBossUrl(sender.tab.url) && isAllowedBossUrl(sender.url);
}

async function inlineConfig() {
  const [settings, provider, jobs] = await Promise.all([getSettings(),aiProviderStatus(),getActiveJobProfileState()]);
  const job = settings.job_profile.title || jobs.active?.name || "";
  const rule = BossExtensionSettingsSchema.keywordRuleValidation(settings);
  const hasJob = !!(settings.job_profile.title || settings.job_profile.must_have.length);
  const fingerprint = JSON.stringify([screeningSettingsSignature(settings),jobs.active_job_profile_key,
    provider.provider_id,provider.configured,provider.model,provider.endpoint]);
  return {settings, brief:{
    hasRequirements:settings.job_profile.must_have.length>0, requirements:settings.job_profile.must_have,
    ready: rule.ok && provider.configured, job, hasJob, provider: provider.provider,
    configured: provider.configured, origin:provider.configured ? new URL(provider.endpoint).origin : "",
    words: settings.screening_policy.expected_title_keywords,
    rule: settings.screening_policy.keyword_match_rule,
    missing: !provider.configured ? "请先设置 AI 服务并保存 API Key" : rule.ok ? "" : rule.message,
    signature: await BossScoreCache.digest(fingerprint),
  }};
}

async function handleInlineMessage(message,sender) {
  const popup = sender?.id === chrome.runtime.id && sender.url === chrome.runtime.getURL("popup.html");
  if (!popup && !inlineSender(sender)) return {ok:false};
  if (message.action === "config") return {ok:true, ...(await inlineConfig()).brief};
  if (inlineSender(sender) && message.action==="eligibility")return inspectInline(message,sender);
  if (inlineSender(sender) && message.action==="clearScores"){
    await BossScoreCache.clear(sender.tab.id);return {ok:true};
  }
  if (message.action === "settings" && sender.tab?.active) {
    await chrome.tabs.create({url:chrome.runtime.getURL("side_panel.html?settings")});
    return {ok:true};
  }
  return {ok:false};
}

// Chrome can keep a background frame visible during fast tab switches.
chrome.tabs.onActivated.addListener(({windowId,tabId})=>{
  const time=Date.now();
  chrome.tabs.query({windowId,url:"https://*.zhipin.com/*"}).then(tabs=>{
    for(const t of tabs)if(t.id!==tabId){
      chrome.tabs.sendMessage(t.id,{channel:inlineChannel,action:"deactivate",time}).catch(()=>{});
    }
  }).catch(()=>{});
});

async function notifyInlineSettings() {
  const tabs = await chrome.tabs.query({url:"https://*.zhipin.com/*"});
  for (const tab of tabs) {
    chrome.tabs.sendMessage(tab.id,{channel:inlineChannel,action:"refresh"}).catch(()=>{});
  }
}

chrome.storage.onChanged.addListener(changes=>{
  const serviceKeys=[LOCAL_KEYS.aiProviderConfigsDevice, SESSION_KEYS.aiProviderConfigsSession,
    LOCAL_KEYS.deepseekApiKeyDevice,SESSION_KEYS.deepseekApiKeySession];
  if(serviceKeys.some(key=>Object.hasOwn(changes,key))) void notifyInlineSettings();
});

// The new library tab asks its own opener for labels, even after the worker has gone idle.
async function linkedCandidates(sourceTab) {
  if(!Number.isInteger(sourceTab)) return [];
  try {
    const source=await chrome.tabs.get(sourceTab);
    if(!isAllowedBossUrl(source.url)) return [];
    const answer=await sendTabMessage(sourceTab,{channel:inlineChannel,action:"links"},{timeout_ms:1200});
    return Array.isArray(answer?.links) ? answer.links.slice(0,MAX_SESSION_PROFILES) : [];
  } catch { return []; }
}

function effectiveJob(settings,brief,message) {
  const title=typeof message.title==="string"?message.title.trim().replace(/\s+/g," ").slice(0,120):"";
  if(message.pageOnly===true){
    if(!brief.hasJob || !title)throw new Error("invalid role");
    return BossExtensionSettingsSchema.normalizeSettings({job_profile:{title}});
  }
  if(!brief.hasJob)settings.job_profile.title=title;
  return settings;
}
function inlineProfiles(message){
  if(!Array.isArray(message.profiles)||!message.profiles.length||message.profiles.length>MAX_SESSION_PROFILES)throw new Error("invalid count");
  const profiles=message.profiles.map(sanitizeProfile);
  if(profiles.some(p=>!/^session-candidate-[a-z0-9]+$/.test(p.session_candidate_key)) ||
    new Set(profiles.map(p=>p.session_candidate_key)).size!==profiles.length) throw new Error("ambiguous profiles");
  return profiles;
}
async function inspectInline(message,sender){
  const current=await inlineConfig();
  if(current.brief.signature!==message.signature)return {ok:false,changed:true};
  const settings=effectiveJob(current.settings,current.brief,message);
  const profiles=inlineProfiles(message);
  const eligibility=BossAIPrescreen.previewEligibility(profiles,settings);
  const keys=await BossScoreCache.index(current.brief,settings,profiles,message.identity);
  const restored=await BossScoreCache.read(sender.tab.id,keys).catch(()=>({}));
  return {ok:true,eligibility,restored,cacheable:Object.keys(keys)};
}

chrome.runtime.onConnect.addListener(port=>{
  if(port.name!==inlineChannel || !inlineSender(port.sender))return;
  const {tab,frameId}=port.sender;
  const key=tab.id+"/"+frameId;
  let ended=false,started=false,requests=0;
  const checks=new Map(),submitted=new Set(),limited=new Set();
  const finish=()=>{
    ended=true;
    for(const resolve of checks.values())resolve(false);
    checks.clear();
    if(runningLists.get(key)===port)runningLists.delete(key);
  };
  const push=payload=>{
    if(ended)return;
    try {port.postMessage({...payload,requests});} catch {finish();}
  };
  function verify(id){
    if(ended)return Promise.resolve(false);
    return new Promise(resolve=>{
      const nonce=crypto.randomUUID();
      const timer=setTimeout(()=>{checks.delete(nonce);resolve(false);},4500);
      checks.set(nonce,allowed=>{clearTimeout(timer);resolve(allowed);});
      push({verify:id,nonce});
    });
  }
  port.onDisconnect.addListener(finish);
  port.onMessage.addListener(async message=>{
    if(message?.type==="verified"){
      checks.get(message.nonce)?.(message.allowed===true);
      checks.delete(message.nonce);
      return;
    }
    if(started || ended || message?.type!=="screen")return;
    started=true;
    try {
      if(runningLists.has(key))return push({error:"本页正在筛选。"});
      runningLists.set(key,port);
      const active=await chrome.tabs.get(tab.id);
      if(!active.active || active.url!==tab.url)return push({error:"请回到原候选人页面重新筛选。"});
      const current=await inlineConfig(),brief=current.brief;
      if(!brief.configured||(!brief.ready&&!message.pageOnly)||message.signature!==brief.signature)
        return push({error:brief.missing||"设置已更新，请重新筛选。",reset:true});
      const settings=effectiveJob(current.settings,brief,message);
      if(!settings.job_profile.title&&!settings.job_profile.must_have.length)return push({error:"请确认本次评分岗位。"});
      const noFilter = !settings.screening_policy.expected_title_keywords.length;
      const profiles=inlineProfiles(message);
      if(noFilter!==(message.allConfirmed===true)||message.count!==profiles.length||
         !BossAIPrescreen.previewEligibility(profiles,settings).every(r=>r.eligible))
        return push({error:"评分人数或岗位条件有变化，请重新确认。"});
      const auto=message.auto===true;
      const max=auto?message.budget:Infinity;
      if(auto&&(!Number.isInteger(max)||max<1||max>240||profiles.length>max||message.retry))
        return push({error:"自动补评上限无效，已停止。"});
      const provider=await makeConfiguredAiProvider();
      if(!provider.configured || new URL(provider.endpoint).origin!==brief.origin || (await inlineConfig()).brief.signature!==brief.signature)
        return push({error:"AI 服务已切换，请重新确认。",reset:true});
      const keys=await BossScoreCache.index(brief,settings,profiles,message.identity);
      const previous=BossAIPrescreen.emptyState();
      previous.results=message.previous||{};
      if(message.retry && profiles.some(p=>previous.results[p.session_candidate_key]?.ai_status!=="AI_FAILED"))
        return push({error:"失败名单有变化，请重新确认。"});
      // This boundary is also used by transport retries and format repair.
      const call=provider.prescreen.bind(provider);
      provider.prescreen=async(payload,options)=>{
        const id=payload.candidates[0].session_candidate_id;
        if(!ended){
          const [now,latest]=await Promise.all([chrome.tabs.get(tab.id),inlineConfig()]);
          if(now.url!==tab.url||auto&&!now.active||latest.brief.signature!==brief.signature||!(await verify(id))){
            push({error:"页面、岗位或资料已变化，已停止后续请求。"});finish();
          }
        }
        if(ended)throw new Error("AI_PROVIDER_CANCELLED");
        if(requests>=max){limited.add(id);throw new Error("AI_PROVIDER_BUDGET");}
        requests++;submitted.add(id);push({sent:id});
        return call(payload,options);
      };
      let saveFailed=false;
      const writes=[];
      const result=await BossAIPrescreen.runKeywordAiPrescreen({
        candidateList:{profiles},settings,provider,previousState:previous,allow_unfiltered:noFilter,
        retry_failed_only:message.retry===true,shouldCancel:()=>ended,
        acquireRequest:acquireAiRequestSlot,
        onProgress(state) {
          if(ended||state.status!=="RUNNING")return;
          const id=state.progress.changed_session_candidate_id;
          const item=state.results[id];
          if(item?.ai_status==="AI_COMPLETED"){
            writes.push(BossScoreCache.save(tab.id,keys,{[id]:item}).catch(()=>{saveFailed=true;}));
          }
          if(!limited.has(id))push({progress:state.progress,delta:id?{[id]:item}:{}});
        },
      });
      await Promise.all(writes);
      if(result.reason_code==="KEYWORDS_NOT_CONFIGURED")return push({error:"请核对岗位和筛选词，未调用 AI。"});
      for(const id of limited){
        if(!submitted.has(id))delete result.results[id];
        else if(result.results[id])result.results[id].reason="AI_PROVIDER_BUDGET";
      }
      push({done:true,results:result.results,reason:result.reason_code,saveFailed});
    } catch {push({error:"筛选中断，请核对当前岗位和服务设置。"});}
    finally {finish();}
  });
});

// Test one fixed fictional profile through the production scoring and validation code.
// No list, saved job or untrusted sample text can enter this request.
let scoreTestRunning = false;
async function testAiScoring({providerId,endpoint,model}) {
  if(scoreTestRunning)return {ok:false,errors:["正在测试，请稍候。"]};
  scoreTestRunning = true;
  try {
    const active = await aiProviderStatus();
    if(!active.configured || providerId !== active.provider_id || endpoint !== active.endpoint || model !== active.model)
      return {ok:false,errors:["服务设置有变化，请先保存当前配置，再测试评分。"]};
    const provider = await makeConfiguredAiProvider();
    if (provider.endpoint !== endpoint || provider.model_identifier !== model)
      return {ok:false,errors:["服务设置有变化，请重新确认。"]};
    const settings = BossExtensionSettingsSchema.normalizeSettings({job_profile:{title:"电商运营"}});
    const profile = sanitizeProfile({
      session_candidate_key:"session-candidate-sample",
      fields:{
        expected_position:{value:"电商运营"},
        work_years:{value:"3年"},
        skill_tags:{value:["直通车","淘宝运营","数据分析"]},
        advantage_summary:{value:"负责虚构店铺的日常运营、广告投放和大促复盘，通过测试商品主图，将商品点击率从百分之二提高至百分之三。"},
        work_experiences:{value:["示例网店 电商运营 负责商品上架、推广预算及转化分析。"]}
      }
    },0);
    // Only keep the numeric diagnostics of this fictional test, never the provider response.
    let diagnostics="";
    const scoreSample=provider.prescreen.bind(provider);
    provider.prescreen=async (...args)=>{
      const raw=await scoreSample(...args);
      const item=raw?.results?.[0];
      if(item?.session_candidate_id===profile.session_candidate_key) {
        const parts=item.score_breakdown ?? item.scoreBreakdown;
        const limits=BossAIPrescreen.SCORE_COMPONENT_LIMITS;
        const fields=Object.keys(limits);
        if (!parts || typeof parts!=="object")diagnostics="未提供五项评分对象";
        else {
          diagnostics=fields.map((key,i)=>{
            const v=parts[key];
            const label=["要求","经验","技能","证据","完整度"][i];
            return label+(Number.isFinite(v)?v+"/"+limits[key]:v==null?"缺失":"格式异常");
          }).join("　");
        }
      }
      return raw;
    };
    const response=await BossAIPrescreen.runKeywordAiPrescreen({
      candidateList:{profiles:[profile]},settings,provider,allow_unfiltered:true,
      single_attempt:true,acquireRequest:acquireAiRequestSlot
    });
    const row=response.results[profile.session_candidate_key];
    if(row?.ai_status!=="AI_COMPLETED")return {ok:false,error_code:row?.reason || response.reason_code,
      detail:row?.reason==="AI_RESPONSE_SCORE_BREAKDOWN_INVALID"?diagnostics:""};
    return {ok:true,score:row.match_score,breakdown:row.score_breakdown};
  } finally { scoreTestRunning=false; }
}
