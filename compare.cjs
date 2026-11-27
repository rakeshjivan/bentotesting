const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const {createServer} = require('node:http');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright');
const jobs = require('./fixtures/cases.json');
const args = process.argv.slice(2);
const root = path.resolve(process.env.PARE_SNAPSHOT || '');
const bentoUrl = new URL(process.env.BENTO_URL || 'http://127.0.0.1:47832/src/pages/edit-pdf-text.html');
assert.equal(bentoUrl.hostname,'127.0.0.1');
const expectedPare = process.env.PARE_INDEX_SHA256 || '83a1448ab26f8aba0dd820ccf9f370083e1bfd08f161544804d7a3d3f7e3fee9';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(hash(fs.readFileSync(path.join(root,'index.html'))),expectedPare);
const normalize = text => text.replace(/\s+/g,' ').trim();
const out = path.resolve(process.env.RESULTS_DIR || 'local/run');
const chrome = process.env.CHROME_BIN;
const mime = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.json':'application/json','.wasm':'application/wasm',
  '.png':'image/png','.svg':'image/svg','.woff2':'font/woff2'};
const server = createServer(async (req,res) => {
  const pathname = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const file = path.resolve(root,'.'+(pathname === '/' ? '/index.html' : pathname));
  try {
    if (!file.startsWith(root+path.sep) || !fs.realpathSync(file).startsWith(fs.realpathSync(root)+path.sep)) {
      return res.writeHead(404).end();
    }
    const data = await fsp.readFile(file);
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream',
      'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'});
    res.end(data);
  } catch {res.writeHead(404).end();}
});
const pareAccount = {authenticated:true,user:{id:4251,name:'QA',email:'qa@example.invalid'},
  entitlement:{tier:'pro',plan:'pro_plus'},annual_contracts:[],business:null};

const adapters = {
  pare:{
    file:'#efile', save:'#esave', editable: () => '#pareEditHost',
    async edit(page, job) {
      if (job.image) {
        await page.getByRole('button',{name:'Edit images',exact:true}).click();
        await page.getByRole('button',{name:'Image. Select to move, resize or replace',exact:true}).first().click();
        await page.locator('#pareEditHost input[accept="image/png,image/jpeg"]:not([aria-label])')
          .setInputFiles(path.join(__dirname,'fixtures/replacement.png'));
        return 1;
      }
      await page.getByRole('button',{name:'Edit paragraph: '+job.before,exact:true}).click();
      await page.getByRole('textbox',{name:'Paragraph text'}).fill(job.after);
      await page.getByRole('button',{name:'Done',exact:true}).click();
      return 1;
    }
  },
  bento:{
    file:'#file-input', save:'#save', editable: () => '#overlay .para-box:not(.block-box)',
    async edit(page, job) {
      if (job.image) {
        const bounds = await page.locator('#page').boundingBox();
        await page.locator('#page').click({position:{x:bounds.width*100/560,y:bounds.height*125/660}});
        await page.locator('#replImg').waitFor({state:'visible'});
        await page.locator('#replImgFile').setInputFiles(path.join(__dirname,'fixtures/replacement.png'));
        await page.locator('#undo').waitFor({state:'attached'});
        await page.waitForFunction(() => !document.getElementById('undo').disabled);
        return 1;
      }
      const boxes = page.locator('#overlay .para-box:not(.block-box)');
      const editor = page.locator('#overlay .editor [contenteditable=true]');
      const count = await boxes.count();
      for (let i=0;i<count;i++) {
        await boxes.nth(i).click({timeout:5000});
        await editor.waitFor({state:'visible',timeout:5000});
        if (normalize(await editor.innerText()) === job.before) {
          await editor.press('ControlOrMeta+a');
          await page.keyboard.insertText(job.after);
          return i+1;
        }
        await editor.press('Escape');
        await editor.waitFor({state:'hidden',timeout:5000});
      }
      throw Error('Target paragraph was not offered as an isolated editable region');
    }
  }
};
async function run(browser, tool, url, job, viewport) {
  const context = await browser.newContext({
    acceptDownloads:true, serviceWorkers:'block',
    viewport:viewport === 'phone' ? {width:390,height:844} : {width:1440,height:1000},
    isMobile:viewport === 'phone', hasTouch:viewport === 'phone',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  const prefix = path.join(out,viewport,tool,job.id);
  const row = {tool,viewport,case:job.id,sha256:job.sha256,errors:[]};
  await fsp.mkdir(path.dirname(prefix),{recursive:true});
  page.on('pageerror', error => row.errors.push(error.message));
  await context.addInitScript(() => Object.defineProperty(window,'showSaveFilePicker',{value:undefined}));
  await context.route('**/*',route => {
    const request = new URL(route.request().url());
    if (request.origin !== url.origin) return route.abort();
    if (tool === 'pare' && request.pathname.startsWith('/api/')) return route.fulfill({json:pareAccount});
    return route.continue();
  });
  try {
    const input = path.join(__dirname,'fixtures',job.id+'.pdf');
    assert.equal(hash(await fsp.readFile(input)),job.sha256);
    const adapter = adapters[tool];
    const response = await page.goto(url.href,{waitUntil:'load'});
    assert.ok(response?.ok(),'Editor failed to load: '+response?.status());
    if (tool === 'pare') await page.waitForFunction(() => window.PareNav?.current() === 'edit');
    else await page.locator('#inspector .stepper').first().waitFor({state:'attached'});
    const start = Date.now();
    const ready = job.image && tool === 'bento' ? '#page' : adapter.editable();
    const rendered = page.locator(ready).first();
    await page.locator(adapter.file).setInputFiles(input);
    row.openAttempts = 1;
    try {
      await rendered.waitFor({state:'visible',timeout:8000});
    } catch (error) {
      // The local Vite server can reload during dependency optimization.
      if (tool !== 'bento' || !await page.locator(adapter.file).isVisible()) throw error;
      await page.locator('#inspector .stepper').first().waitFor({state:'attached'});
      await page.locator(adapter.file).setInputFiles(input);
      row.openAttempts++;
      await rendered.waitFor({state:'visible',timeout:22000});
    }
    row.openMs = Date.now()-start;
    if (job.id === 'paragraph') {
      const bounds = await page.locator(tool === 'pare' ? '#pareEditHost .pe-page' : '#page').first().evaluate(element => {
        const {top,bottom,height} = element.getBoundingClientRect();
        const visible = Math.max(0, Math.min(bottom,innerHeight)-Math.max(top,0));
        return {top:Math.round(top),pageHeight:Math.round(height),
          visiblePagePercent:Math.round(100*visible/height),viewportHeight:innerHeight};
      });
      row.pageVisibility = bounds;
      await page.screenshot({path:prefix+'-ready.png'});
      row.layout = await page.evaluate(() => ({
        viewport:innerWidth, document:document.documentElement.scrollWidth,
        visibleToolbarButtons:[...document.querySelectorAll('button')].filter(button => {
          const r=button.getBoundingClientRect();
          return r.width && r.height && r.top>=0 && r.bottom<=innerHeight &&
            r.left>=0 && r.right<=innerWidth && getComputedStyle(button).visibility==='visible';
        }).map(button=>button.getAttribute('aria-label')||button.getAttribute('title')||button.innerText.trim())
          .filter(Boolean).slice(0,35)
      }));
    }
    row.selections = await adapter.edit(page,job);
    if (job.id === 'paragraph') await page.screenshot({path:prefix+'-edited.png'});
    const download = page.waitForEvent('download',{timeout:30000});
    void download.catch(()=>{});
    const saving = Date.now();
    await page.locator(adapter.save).click();
    await (await download).saveAs(prefix+'.pdf');
    row.exportMs = Date.now()-saving;
    row.status = 'exported';
  } catch (error) {
    row.status='blocked';
    row.detail=error.message.split('\n').slice(0,6).join('\n');
    await page.screenshot({path:prefix+'-blocked.png'}).catch(()=>{});
  } finally {
    await context.close();
  }
  return row;
}
(async () => {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch(chrome ? {executablePath:chrome} : {});
    await fsp.mkdir(out,{recursive:true});
    const pareUrl = new URL('http://127.0.0.1:'+server.address().port+'/#edit');
    const rows = [];
    const selected = args.length ? jobs.filter(job=>args.includes(job.id)) : jobs;
    assert.ok(selected.length,'No matching test cases');
    for (const viewport of process.env.BENCH_VIEWPORT ? [process.env.BENCH_VIEWPORT] : ['desktop','phone']) {
      assert.ok(['desktop','phone'].includes(viewport),'BENCH_VIEWPORT must be desktop or phone');
      for (const job of selected) {
        if (viewport === 'phone' && !['paragraph','numeric-table'].includes(job.id)) continue;
        const pair = await Promise.all([
          run(browser,'pare',pareUrl,job,viewport),run(browser,'bento',bentoUrl,job,viewport)
        ]);
        rows.push(...pair);
        for (const row of pair) console.log(JSON.stringify(row));
        await fsp.writeFile(path.join(out,'browser.json'),JSON.stringify({
          pareIndexSha256:expectedPare,bentoRevision:process.env.BENTO_REVISION||null,
          browser:browser.version(),rows
        },null,2)+'\n');
      }
    }
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
