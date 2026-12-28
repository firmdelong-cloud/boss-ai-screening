const {run}=require("./browser.cjs"),{markup}=require("./fixture.cjs"),mock=require("./mock.cjs");
const assert=require("node:assert/strict");
run(async({ctx,sw,p,url,work})=>{
  await mock(sw);
  const errors=[];
  ctx.on("weberror",e=>errors.push(e.error().message));
  const sent=()=>sw.evaluate(()=>testRequests);
  const b=await ctx.newPage();
  const page=markup.replace("<section>",'<section><div id="role">电商项目经理 _ 临沂 20-40K </div>');
  await b.setViewportSize({width:1200,height:870});
  await b.route('**/*',r=>r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:page}));
  await b.goto('https://www.zhipin.com/web/frame/recommend/');
  b.setDefaultTimeout(4500);
  const click=async s=>{await b.locator(s).first().click();if(s==='[data-act=run]')await b.waitForSelector('dialog[open]')};
  const title=b.locator('.score-title');
  await p.bringToFront();
  await p.fill('#deepseekApiKey','offline-only-local-no-outbound');
  await p.click('#saveDeepseekApiKey');
  await p.waitForSelector('#testScoring:enabled');
  await p.reload();await p.waitForSelector('#testScoring:enabled');
  assert.equal(await p.inputValue('#deepseekApiKey'),'');
  assert.equal(await p.inputValue('#jobTitle'),'');
  await p.click('#testScoring');
  assert.match(await p.locator('#testDestination').innerText(),/api.deepseek.com/);
  await p.click('#testCancel');
  assert.equal((await sent()).length,0);
  await p.click('#testScoring');await p.click('#testConfirm');
  await p.waitForSelector('#testScoringResult.success');
  const sample=await sent();
  assert.equal(sample.length,1);
  assert.equal(sample[0].session_candidate_id,"session-candidate-sample");
  assert(!JSON.stringify(sample).includes('天猫'));
  await sw.evaluate(()=>self.deny=true);
  await p.click('#testScoring');await p.click('#testConfirm');await p.waitForSelector('#testScoringResult.error');
  assert.match(await p.locator('#testScoringResult').innerText(),/拒绝/);assert.equal((await sent()).length,2);
  await sw.evaluate(()=>{self.deny=false;self.testRequests=[]});
  console.log("key save/reload, isolated synthetic scoring, 401, one request each: OK");
  await b.bringToFront();await b.reload();await b.waitForSelector('.job');
  await b.waitForSelector('[data-state=todo]');
  assert.equal(await b.locator('[data-state=todo]').count(),4);
  assert.match(await b.locator('.counts').innerText(),/未评\s*4/);
  assert.match(await b.locator('[data-act=run]').innerText(),/4 人/);
  assert.equal(await b.locator('li.card-item + .boss-helper-result').count(),4);
  await click('[data-act=run]');
  assert.equal(await title.inputValue(),"电商项目经理");assert.equal((await sent()).length,0);
  await b.screenshot({path:work+'/job-check.png'});
  await click('.rowend .ok');await b.waitForSelector('.num');
  await b.waitForTimeout(600);
  assert.equal((await sent()).length,4);assert.equal(await b.locator('.num').count(),4);
  assert.equal(await b.locator('[data-act=run]').isDisabled(),true);
  assert.equal((await sent()).length,4);
  assert.equal((await sw.evaluate(async()=>(await inlineConfig()).brief.hasJob)),false);
  await b.evaluate(()=>document.querySelector('#role').textContent="运营经理 _ 上海 15-20K");
  await b.waitForTimeout(400);assert.equal(await b.locator('.num').count(),0);
  await click('[data-act=run]');assert.equal(await title.inputValue(),"运营经理");
  await click('.rowend .close');await b.evaluate(()=>document.querySelector('#role').remove());await b.waitForTimeout(400);
  await click('[data-act=run]');assert.equal(await title.inputValue(),'');
  await click('.rowend .ok');assert.match(await b.locator('.err').innerText(),/请输入/);
  assert.equal((await sent()).length,4);
  await title.fill('内容运营');await click('.rowend .ok');await b.waitForSelector('.num');await b.waitForTimeout(510);
  assert.equal((await sent()).length,8);
  await p.bringToFront();await p.fill('#jobTitle','产品经理');await p.click('#saveSettings');await p.waitForTimeout(440);
  assert.equal(await sw.evaluate(async()=>(await inlineConfig()).brief.job),"产品经理");
  await p.selectOption('#jobProfileSelect','');await p.waitForTimeout(450);
  assert.equal(await sw.evaluate(async()=>(await inlineConfig()).brief.hasJob),false);
  assert.equal(await p.locator('#jobProfileSelect option').count(),2);
  assert.deepEqual(errors,[]);
  console.log("selected role, no filters, cache, changed role, blank fallback, title-only saved job: OK");
await sw.evaluate(()=>{ self.testRequests=[] })
await b.bringToFront()
await b.reload()
await b.waitForSelector('.job')
await b.locator('.query').fill('直通车')
assert.equal(await b.locator('li.card-item:visible').count(),2)
await click('[data-act=run]')
assert.match(await b.locator('dialog').innerText(),/本次.*2 人/)
await click('.rowend .close')
assert.equal((await sent()).length,0)
await click('[data-act=run]')
if(await title.count()&&!(await title.inputValue())) await title.fill('电商运营')
await click('.rowend .ok')
await b.locator('.num').nth(1).waitFor()
assert.equal((await sent()).length,2)
assert.ok((await sent()).every(x=>x.skill_tags.includes('直通车')))
assert.equal(await b.locator('.query').inputValue(),'直通车')
await b.locator('.query').fill('')
assert.equal(await b.locator('[data-state=todo]').count(),2)
const {card:makeCard}=require('./fixture.cjs')
const list15 = Array.from({length:15},(_,i)=>makeCard(
  ['样例'+i,'技术负责人','项目'+i+(i<3?' 产品上线':' 服务维护'),'协作','开发'],i
)).join('')
await b.evaluate(html=>{document.querySelector('#recommend-list').innerHTML=html},list15)
await b.locator('.boss-helper-result').nth(14).waitFor()
await b.locator('.query').fill('产品上线')
await b.locator('li.card-item:visible').nth(2).waitFor()
const countBefore=(await sent()).length
await click('[data-act=run]')
assert.match(await b.locator('dialog').innerText(),/本次.*3 人/)
if(await title.count()&&!(await title.inputValue())) await title.fill('电商运营')
await click('.rowend .ok')
await b.locator('.num').nth(2).waitFor()
const added=(await sent()).slice(countBefore)
assert.equal(added.length,3)
assert.equal(new Set(added.map(x=>x.session_candidate_id)).size,3)
assert.ok(added.every(x=>JSON.stringify(x).includes('产品上线')))
console.log("精确筛选 2/4、3/15、取消与零重复 OK");
});
