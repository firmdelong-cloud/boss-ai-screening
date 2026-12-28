// A session key belongs only to the loaded document. Cross-reload identity
// requires independent page evidence. No page identifiers go to the provider.
const BossIdentity = (() => {
  const compact = value => (value||"").trim().replace(/\s+/g," ").slice(0,160);
  function portrait(node){
    const src = node?.getAttribute("src") || node?.getAttribute("data-src") || "";
    if(!src)return "";
    try{
      const url=new URL(src,location.href);
      if(url.protocol!=="https:" || /default|placeholder|anonymous|icon|empty|blank|logo|nopic|nouser|avatar[-_.]?[0-9]?\./i.test(url.pathname))return "";
      return /[a-zA-Z0-9_-]{15,}/.test(url.pathname.split("/").pop())?url.host+url.pathname:"";
    }catch{return "";}
  }
  function account(){
    let doc;
    try {doc=window.top.document;}catch{return "";}
    const ids=new Set();
    for(const el of doc.querySelectorAll("[data-boss-id],[data-recruiter-id],header [data-user-id],.user-info[data-user-id]")){
      if(!el.getClientRects().length || el.closest("li.card-item"))continue;
      const key=compact(el.dataset.bossId||el.dataset.recruiterId||el.dataset.userId);
      if(key&&key!=="0")ids.add(key);
    }
    if(ids.size)return ids.size===1?"account/"+[...ids][0]:"";
    const portraits=new Set();
    for(const image of doc.querySelectorAll('header img,[class*="header"] img,[class*="user"] img,[class*="nav"] img,[class*="avatar"] img,img[class*="avatar"],[class*="figure"] img,[class*="boss-info"] img,[class*="top-bar"] img')){
      if(image.closest("li.card-item,.geek-info"))continue;
      const rect=image.getBoundingClientRect();
      if(rect.top<0 || rect.top>110 || rect.left<doc.documentElement.clientWidth*.48 || rect.width<15 || rect.width>85) continue;
      const src=portrait(image);
      const label=[image.parentElement,image.parentElement?.parentElement,image.parentElement?.parentElement?.parentElement]
        .map(n=>compact(n?.innerText)).find(t=>t&&t.length<=30&&!/招聘规范|客服|消息|面试|升级/.test(t));
      if(src&&label) portraits.add("profile/"+src+"/"+label);
    }
    return portraits.size===1?[...portraits][0]:"";
  }
  function candidate(card,profile) {
    const tag=compact(card.getAttribute("data-geekid")||card.getAttribute("data-geek-id")||card.getAttribute("data-encrypt-geek-id"));
    if(tag && !/^(0|null|undefined|false)$/.test(tag))return "geek/"+tag;
    const src=portrait(card.querySelector('[class*="avatar"] img,[class*="figure"] img,.head-box img,img[class*="avatar"],img[class*="figure"],.photo img,.head-img img,[class*="photo"] img,img[class*="head-img"]'));
    if(!src || !profile.display_name?.value || !profile.fields.work_experiences?.value?.length)return "";
    return "portrait/"+src+"/"+profile.display_name.value;
  }
  async function digest(value){
    if(!value)return "";
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("");
  }
  return {account,candidate,digest};
})();
