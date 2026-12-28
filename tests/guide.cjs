const assert=require('node:assert/strict'),path=require('path'),fs=require('fs');
const {run}=require('./browser.cjs')
run(async({ctx,p,url,work})=>{
 const errors=[];ctx.on('weberror',e=>errors.push(e.error().message))
 {
  const mode='ext';
  const link=url+'guide.html';
  await p.setViewportSize({width:1440,height:980})
  await p.goto(link);await p.waitForSelector('#search')
  await p.screenshot({path:work+'/'+mode+'.png'})
  const go=async name=>{await p.locator('.chapters a[href="#'+name+'"]').click();await p.locator('#'+name).waitFor()}
  await go('search');await p.click('#try');assert.equal(await p.locator('.person').count(),2)
  await p.fill('.query input','大促，协助');assert.equal(await p.locator('.person').count(),2);
  await p.fill('.query input','<img src=x>');assert.equal(await p.locator('.person').count(),0);
  await p.click('#clear');assert.equal(await p.locator('.person').count(),3);
  await go('score');await p.click('#question');assert(await p.locator('#ask').isVisible())
  await p.click('#evidence');assert.equal(await p.locator('progress').count(),5)
  await go('follow');await p.click('#add');assert.equal(await p.textContent('#todo'),'15');await p.check('#auto');assert.equal(await p.textContent('#done'),'30')
  await p.click('#reset');assert.equal(await p.textContent('#loaded'),'15')
  await go('compare');let promise=p.waitForEvent('download');await p.locator('#compare [download]').click();const d=await promise;assert(fs.readFileSync(await d.path(),'utf8').includes('虚构'))
  for(const width of [1024,800,390,320]){
   await p.setViewportSize({width,height:850});
   for(const id of ['install','search','score','follow','compare']){
    await go(id)
    const diff=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
    assert(diff<=1,[mode,width,id,diff].join(' '))
   }
   if(width===390){await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:work+'/'+mode+'-phone.png'})}
  }
  await go('score');await p.locator('#score a').click();await p.getByText('用自己的密钥开启评分').waitFor();
  await p.locator('a').last().click();await p.locator('#score').waitFor();
  console.log(mode+' guide interactions and accessibility widths OK')
 }
 assert.deepEqual(errors,[])
})
