const {chromium}=require('playwright')
const {HOME,work}=process.env;const viz=work;const boss=process.env.boss||require('path').join(__dirname,'../extension')
const executablePath=process.env.BROWSER_PATH||chromium.executablePath()
async function run(fn){
const ctx=await chromium.launchPersistentContext('',{executablePath,headless:true, args:['--disable-extensions-except='+boss,'--load-extension='+boss,'--no-first-run','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],viewport:{width:390,height:820},locale:'zh-CN',deviceScaleFactor:1})
try {
 const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:6000});
 const url=new URL(sw.url()).protocol+'//'+new URL(sw.url()).host+'/';
 const p=ctx.pages()[0];
 p.setDefaultTimeout(3500)
 p.on('pageerror',e=>console.log('page error',e.message))
 await p.goto(url+'side_panel.html?settings')
 await p.waitForTimeout(390)
 await fn({ctx,sw,p,url,work,viz})
} finally {await ctx.close()}
}
module.exports={run,executablePath}
