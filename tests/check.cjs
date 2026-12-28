const {run}=require("./browser.cjs"),{markup,card,users}=require("./fixture.cjs"),mock=require("./mock.cjs");
const assert=require("node:assert/strict"),fs=require("fs");
run(async({ctx,sw,p,url,work})=>{
  const open=process.env.OPEN==='1';
  const errors=[];
  ctx.on('weberror',e=>errors.push(e.error().message));
  await mock(sw);
  const active=async()=>{
    const x=await ctx.newPage();
    x.setDefaultTimeout(2700);
    await x.setViewportSize({width:1220,height:862});
    await x.route('**/*',r=>r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:markup}));
    await x.goto('https://www.zhipin.com/web/boss/recommend');
    await x.bringToFront();await x.waitForTimeout(420);
    return x;
  };
  const b=await active();
  const shot=name=>b.screenshot({path:work+'/'+name+'.png',fullPage:true});
  const txt=()=>b.locator('.boss-helper-toolbar').count();
  await shot('local');assert.equal(await txt(),1);
  assert.equal(await b.locator('.boss-helper-result').count(),4);
  assert.equal(await sw.evaluate(()=>testRequests.length),0);
  if(!open){
    await b.keyboard.press('Tab');await b.keyboard.press('Tab');await b.keyboard.insertText('直通车');await b.waitForTimeout(300);
    assert.equal(await b.locator('li.card-item:visible').count(),2);console.log('closed production build: auto toolbar, local filter OK');return;
  }
  const pick=s=>b.locator(s).first(),click=async s=>{await pick(s).click();if(['[data-act=run]','[data-act=retry]'].includes(s))await b.waitForSelector('dialog[open]')};
  const bodyText=()=>b.locator('.boss-helper-toolbar .box').innerText();
  await pick('.query').fill('直通车');assert.equal(await b.locator('li:visible').count(),2);await pick('.query').fill('');assert.equal(await b.locator('li:visible').count(),4);
  await pick('.query').fill('直通车');assert.equal(await b.locator('li:visible').count(),2);
  await click('[data-act=all]');await click('.acts [data-act=star]');await click('.metric [data-act=star]');assert.equal(await b.locator('li:visible').count(),1);
  await click('[data-act=all]');await click('.acts input');await b.locator('.acts input:visible').nth(1).click();await click('[data-act=compare]');
  assert.equal(await b.locator('dialog td').count(),26);await click('.rowend .ok')
  await pick('.query').fill('');await click('[data-act=more]');await click('[data-act=export]');const will=b.waitForEvent('download');await click('.rowend .ok');const exportFile=await will;
  assert.equal(fs.readFileSync(await exportFile.path(),'utf8').trim().split('\r\n').length,5);
  await click('[data-act=run]');await b.locator('dialog[open]').waitFor();assert.match(await pick('dialog').innerText(),/先设置/);await click('.close');
  assert.equal(await sw.evaluate(()=>testRequests.length),0);console.log('local, filter, mark, compare, CSV: OK')
  await p.bringToFront();
  await p.fill('#deepseekApiKey','offline-only-local-no-outbound');await p.click('#saveDeepseekApiKey');await p.waitForTimeout(200);
  await p.fill('#jobTitle','电商运营');await p.fill('#titleKeywords','直通车，淘宝运营');await p.fill('#mustHave','可独立投放与复盘。');await p.click('#saveSettings');await p.waitForTimeout(250);
  console.log('config',await sw.evaluate(async()=>{const {brief}=await inlineConfig();return brief;}));
  await b.bringToFront();await b.waitForTimeout(260);
  await b.evaluate(()=>document.querySelector('.geek-desc .content').textContent+=' 29岁，年龄：29，出生日期：1997-03-02。')
  await b.waitForTimeout(290);
  await click('[data-act=run]');await click('.rowend .ok');await b.waitForTimeout(800);
  await shot('actual-run');console.log('after',await bodyText());
  const sent=await sw.evaluate(()=>testRequests);
  console.log('sent',sent.length,'errors',errors);
  assert.equal(sent.length,3);assert(!/29岁|1997-03-02|"age"|"gender"|陈先生|年龄：29/.test(JSON.stringify(sent)));
  assert.equal(await b.locator('.num').count(),3);assert.match(await bodyText(),/已评\s*3/);
  await click('[data-act=detail]');await click('[data-act=report]');await click('[data-act=ask]');assert.match(await pick('.extra').innerText(),/追问/);
  await click('[data-act=ask]');assert.equal(await pick('[data-act=run]').isDisabled(),true);
  assert.equal(await sw.evaluate(()=>testRequests.length),3);console.log('age, hit count, cache: OK');
  const popup=await ctx.newPage();await popup.goto(url+'popup.html');await b.bringToFront();
  const bId=await sw.evaluate(async()=>(await chrome.tabs.query({active:true}))[0].id);
  const fromPopup=(id,action)=>popup.evaluate(async({id,action})=>chrome.tabs.sendMessage(id,{channel:"boss-inline-v1",action}),{id,action});
  assert.equal((await fromPopup(bId,"status")).counts.all,4);
  await fromPopup(bId,"star");assert.equal(await b.locator('li:visible').count(),1);
  await fromPopup(bId,"all");assert.equal(await b.locator('li:visible').count(),4);
  const libraryTab=ctx.waitForEvent('page');
  await sw.evaluate(async id=>{await chrome.tabs.create({url:chrome.runtime.getURL('resume_review.html'),openerTabId:id})},bId);
  const lib=await libraryTab;await lib.waitForTimeout(500);
  console.log('linked',await lib.locator('#candidateLinkSelect option').allTextContents());assert.equal(await lib.locator('#candidateLinkSelect option').count(),5)
  await lib.close();await popup.close();await b.bringToFront();await b.waitForTimeout(450);assert.equal(await b.locator('.num').count(),3);
  const b2=await active();assert.equal(await b2.locator('.num').count(),0);await b2.close();await b.bringToFront();await b.waitForTimeout(300);assert.equal(await b.locator('.num').count(),3)
  await b.evaluate(html=>document.querySelector('ul').insertAdjacentHTML('beforeend',html),card(['郑先生','淘宝运营','独立投放','淘宝运营','SEO'],5));
  await b.waitForTimeout(370);assert.equal(await b.locator('.boss-helper-result').count(),5);assert.equal(await b.locator('.num').count(),3);
  await sw.evaluate(()=>self.deny=true);await click('[data-act=run]');await click('.rowend .ok');await b.waitForTimeout(550);console.log('failed',await bodyText());assert.equal(await b.locator('[data-act=retry]').count(),1)
const previouslySent=await sw.evaluate(()=>self.testRequests)
const failedId=previouslySent.at(-1).session_candidate_id
await b.evaluate(html=>document.querySelector('ul').insertAdjacentHTML('beforeend',html),
  card(['新增样例','淘宝运营','新增项目','淘宝运营','SEO'],6))
await b.locator('.boss-helper-result').nth(5).waitFor()
await sw.evaluate(()=>{self.deny=false})
await click('[data-act=retry]')
await click('.rowend .ok')
await b.locator('.num').nth(3).waitFor()
const afterRetry=await sw.evaluate(()=>self.testRequests)
assert.equal(afterRetry.length,previouslySent.length+1)
assert.equal(afterRetry.at(-1).session_candidate_id,failedId)
assert.equal(await b.locator('[data-state=todo]').count(),1)
  await click('[data-act=more]');await click('[data-act=toggle]');assert.equal(await b.locator('.boss-helper-result:visible').count(),0);
  await click('[data-act=more]');assert.equal(await b.locator('.boss-helper-result:visible').count(),6);
  await b.evaluate(()=>document.querySelector('.name').textContent='新人');await b.waitForTimeout(400);assert.equal(await b.locator('.num').count(),3)
  const framed=await ctx.newPage();
  await framed.route('**/*',r=>r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:r.request().url().endsWith('frame-list')?markup:'<iframe src="https://www.zhipin.com/frame-list" width="720" height="750"></iframe>'}));
  await framed.goto('https://www.zhipin.com/web/boss/recommend');
  await framed.waitForTimeout(480);
  const frame=framed.frameLocator("iframe");
  assert.equal(await frame.locator('.boss-helper-toolbar').count(),1);
  await frame.locator('.query').fill('生意参谋');assert.equal(await frame.locator('li:visible').count(),2);
  const frameId=await sw.evaluate(async()=>(await chrome.tabs.query({active:true}))[0].id);
  await p.goto(url+'popup.html');
  assert.equal((await p.evaluate(async id=>chrome.tabs.sendMessage(id,{channel:'boss-inline-v1',action:'status'}),frameId)).counts.hit,2);
  await p.goto(url+'guide.html');assert.match(await p.locator('h1').innerText(),/推荐牛人/);
  await p.locator('a[href="side_panel.html?settings"]').click();await p.waitForTimeout(200);assert.equal(await p.locator('#jobTitle').inputValue(),'电商运营');
  console.log("iframe, popup controls, guide, saved job: OK");
  assert.deepEqual(errors,[]);console.log('tab isolation, library, append, retry, hide, stale cards: OK')
});
