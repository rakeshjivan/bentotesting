const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {createServer} = require('node:http');
const {resolve, dirname, extname, sep} = require('node:path');
const {chromium} = require('playwright');
const root = fs.realpathSync(process.env.PARE_SNAPSHOT);
const pin = '83a1448ab26f8aba0dd820ccf9f370083e1bfd08f161544804d7a3d3f7e3fee9';
assert.equal(createHash('sha256').update(fs.readFileSync(resolve(root,'index.html'))).digest('hex'),pin);
const bento = new URL(process.env.BENTO_ORIGIN || 'http://127.0.0.1:47832');
assert.equal(bento.hostname,'127.0.0.1');
const viewport = process.env.BENCH_VIEWPORT === 'phone' ? {width:390,height:844} : {width:1440,height:1000};
const tools = fs.readFileSync(resolve(__dirname,'shared-tools.tsv'),'utf8').trimEnd().split('\n').slice(1)
  .map(line=>line.split('\t'));
const account = {authenticated:true,user:{name:'QA',email:'qa@example.invalid'},
  entitlement:{tier:'pro',plan:'pro_plus'},annual_contracts:[],business:null};
const mime = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.json':'application/json','.wasm':'application/wasm','.woff2':'font/woff2'};
const outputs = process.argv.includes('--outputs');
const server = createServer((req,res)=>{
  try {
    const relative = new URL(req.url,'http://127.0.0.1').pathname;
    const file = fs.realpathSync(resolve(root,'.'+(relative === '/' ? '/index.html' : relative)));
    if (!file.startsWith(root+sep) || !fs.statSync(file).isFile()) throw Error('Invalid asset');
    res.writeHead(200,{'content-type':mime[extname(file)] || 'application/octet-stream',
      'cross-origin-opener-policy':'same-origin','cross-origin-embedder-policy':'require-corp'});
    fs.createReadStream(file).pipe(res);
  } catch {res.writeHead(404).end();}
});

const workflows = {
  'Merge PDFs': ['paragraph.pdf','numeric-table.pdf'],
  'Rotate pages': ['paragraph.pdf'],
  'Compress': [process.env.COMPRESS_FIXTURE || 'shared-image.pdf'],
};
async function exportPdf(page, product, tool) {
  const filenames = workflows[tool].map(name=>resolve(__dirname,'fixtures',name));
  const compress = tool === 'Compress';
  const rotate = tool === 'Rotate pages';
  if (product === 'pare') {
    await page.waitForFunction(()=>window.PareAccess?.ready && document.documentElement.dataset.parePresentation==='ready');
    await page.locator(compress ? '#file' : '#ofile').setInputFiles(filenames);
    if (compress) await page.locator('#go').click({timeout:15000});
    else await page.locator('#oreview').waitFor({state:'visible',timeout:15000});
    if (rotate) {
      const range = page.locator('#orange');
      if (!await range.isVisible()) {
        await page.locator('details:not([open])').filter({has:range}).locator(':scope > summary').first().click();
      }
      await range.fill('1-2');
      await page.locator('#orangeselect').click();
      await page.locator('#oright').click();
    }
  } else {
    // The dev build can still be initializing its language module after navigation.
    await page.waitForLoadState('networkidle', {timeout:5000}).catch(()=>{});
    await page.locator('#file-input').setInputFiles(filenames);
    if (rotate) await page.locator('#rotate-all-right').click({timeout:15000});
  }
  const button = product==='pare' ? page.locator(compress ? '#save' : '#osave')
    : compress ? page.getByRole('button',{name:/^Compress PDF$/i}) : page.locator('#process-btn');
  const download = page.waitForEvent('download',{timeout:30000});
  void download.catch(()=>{});
  await button.click({timeout:15000});
  const file = resolve('local/shared-exports',product,tool.toLowerCase().replaceAll(' ','-')+'.pdf');
  fs.mkdirSync(dirname(file),{recursive:true});
  await (await download).saveAs(file);
  const data = fs.readFileSync(file);
  assert.equal(data.subarray(0,5).toString(),'%PDF-');
  return {exported:true,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),
    inputs:filenames.map(name=>createHash('sha256').update(fs.readFileSync(name)).digest('hex'))};
}

async function probe(browser, base, route, product, tool) {
  const context = await browser.newContext({serviceWorkers:'block',viewport,acceptDownloads:true});
  try {
    await context.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined}));
    await context.route('**/*', req=>{
      const {origin,pathname} = new URL(req.request().url());
      if (origin !== base.origin) return req.abort();
      if (product === 'pare' && pathname.startsWith('/api/')) return req.fulfill({json:account});
      return req.continue();
    });
    const page = await context.newPage();
    const [href,panel] = route.split(':');
    const url = new URL(product==='pare' ? href : '/src/pages/'+href+'.html',base);
    const response = await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:15000});
    if (!response?.ok()) return {opened:false,reason:`HTTP ${response?.status()}`};
    const surface = panel ? page.locator('#'+panel) : page.locator('h1,main').filter({visible:true}).first();
    await surface.waitFor({state:'visible',timeout:5000});
    if (outputs) {
      try {return {opened:true,output:await exportPdf(page,product,tool)};}
      catch (error) {return {opened:true,output:{exported:false,reason:error.message.split('\n')[0]}};}
    }
    const ui = await surface.evaluate(element=>{
      const visible = item => {
        const rect = item.getBoundingClientRect();
        return rect.height > 0 && rect.width > 0 && getComputedStyle(item).visibility === 'visible';
      };
      const controls = [...element.querySelectorAll('input,button,select')];
      const firstFile = controls.find(item => item.type === 'file');
      return {
        horizontalOverflowPx: Math.max(0,document.documentElement.scrollWidth-innerWidth),
        hasFileInput: Boolean(firstFile),
        fileInputAccept: firstFile?.getAttribute('accept') || null,
        controls: controls.filter(visible).slice(0,20).map(item => ({
          id:item.id || null,label:item.getAttribute('aria-label') || item.title || item.textContent.trim().replace(/\s+/g,' ').slice(0,70)
        }))
      };
    });
    return {opened:true,title:await page.title(),ui};
  } catch (error) {
    return {opened:false,reason:error.message.split('\n')[0]};
  } finally {await context.close();}
}

(async ()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const pare = new URL('http://127.0.0.1:'+server.address().port);
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {});
    const cached = new Map();
    const rows = [];
    const destination = process.env.SMOKE_RESULTS || 'local/shared-tool-smoke.json';
    fs.mkdirSync(dirname(destination),{recursive:true});
    function run(base, route, product, tool) {
      const key = product+route+(outputs ? tool : '');
      if (!cached.has(key)) cached.set(key,probe(browser,base,route,product,tool));
      return cached.get(key);
    }
    for (const [tool,pareRoute,bentoRoute,verification] of tools) {
      if (outputs && !(tool in workflows)) continue;
      const [p,b] = await Promise.all([run(pare,pareRoute,'pare',tool),run(bento,bentoRoute,'bento',tool)]);
      rows.push({tool,pareRoute,bentoRoute,pare:p,bento:b,verification});
      fs.writeFileSync(destination,JSON.stringify({browser:browser.version(),viewport,pareIndexSha256:pin,
        bentoRevision:process.env.BENTO_REVISION,rows},null,2)+'\n');
      console.log(tool,outputs ? [p.output,b.output] : [p.opened,b.opened]);
    }
  } finally {await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
