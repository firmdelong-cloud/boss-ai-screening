// Worker-only, bounded and scoped to one Chrome tab. No raw profile or site IDs.
const BossScoreCache = (() => {
  const ttl=2*60*60*1000;
  const prefix="boss.list.scores.v1/";
  const queues=new Map();
  const valid=v=>typeof v==="string" && /^[a-f0-9]{64}$/.test(v);
  async function digest(value){
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)));
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
  }
  async function index(brief,settings,profiles,identity){
    if(!valid(identity?.account) || !settings.job_profile.title && !settings.job_profile.must_have?.length)return {};
    const known=identity.people || {};
    const keys={};
    const context=[identity.account,brief.signature,screeningSettingsSignature(settings),
      BossAIPrescreen.PROMPT_VERSION,BossAIPrescreen.RESULT_SCHEMA];
    await Promise.all(profiles.map(async p=>{
      const key=p.session_candidate_key, token=known[key];
      if(!valid(token))return;
      const fields=BossAIPrescreen.cacheFields(p);
      keys[key]=await digest([...context,token,fields]);
    }));
    return keys;
  }
  function compact(result) {
    if(result?.ai_status!=="AI_COMPLETED" || !["CONTACTABLE","RECOMMEND_CONTACT"].includes(result.decision))return null;
    const parts={};
    let sum=0;
    for(const [key,max] of Object.entries(BossAIPrescreen.SCORE_COMPONENT_LIMITS)){
      const value=result.score_breakdown?.[key];
      if(!Number.isInteger(value)||value<0||value>max)return null;
      sum+=value;parts[key]=value;
    }
    if(sum!==result.match_score)return null;
    const take=(v,n)=>Array.isArray(v)?v.filter(s=>typeof s==="string").slice(0,n).map(s=>s.slice(0,180)):[];
    return {ai_status:"AI_COMPLETED",decision:result.decision,match_score:sum,score_breakdown:parts,
      reason:String(result.reason||"").slice(0,600),evidence:take(result.evidence,6),
      confirmation_points:take(result.confirmation_points,4),communication_directions:take(result.communication_directions,4)};
  }
  function sequence(tab,fn){
    const task=(queues.get(tab)||Promise.resolve()).catch(()=>{}).then(()=>fn(prefix+tab));
    queues.set(tab,task);
    const release=()=>{if(queues.get(tab)===task)queues.delete(tab);};
    task.then(release,release);
    return task;
  }
  async function entries(key) {
    const saved=(await chrome.storage.session.get(key))[key]||{};
    const active=Object.entries(saved).filter(([,r])=>r?.until>Date.now());
    if(active.length!==Object.keys(saved).length)await chrome.storage.session.set({[key]:Object.fromEntries(active)});
    return Object.fromEntries(active);
  }
  async function read(tab,keys){
    if(!Object.keys(keys).length)return {};
    return sequence(tab,async key=>{
      const saved=await entries(key),found={};
      for(const [id,hash] of Object.entries(keys)){
        const result=compact(saved[hash]?.value);
        if(result)found[id]={...result,session_candidate_id:id,restored:true};
      }
      return found;
    });
  }
  function save(tab,keys,results){
    const add={};
    for(const [id,row] of Object.entries(results)){
      const value=compact(row);
      if(keys[id]&&value)add[keys[id]]={until:Date.now()+ttl,value};
    }
    if(!Object.keys(add).length)return Promise.resolve();
    return sequence(tab,async key=>{
      const rows={...await entries(key),...add};
      const latest=Object.entries(rows).sort((a,b)=>b[1].until-a[1].until).slice(0,240);
      await chrome.storage.session.set({[key]:Object.fromEntries(latest)});
    });
  }
  const clear=tab=>sequence(tab,key=>chrome.storage.session.remove(key));
  chrome.tabs.onRemoved.addListener(id=>void clear(id).catch(()=>{}));
  return {index,read,save,clear,digest};
})();
