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
const account = {authenticated:true,user:{name:'QA',email:'qa@example.invalid'},
  entitlement:{tier:'pro',plan:'pro_plus'},annual_contracts:[],business:null};
const inputs = process.argv.slice(2).map(resolveInput);
function resolveInput(file) {return resolve(file);}
assert.ok(inputs.length);
const mime = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.json':'application/json','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf','.png':'image/png','.svg':'image/svg'};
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

const {PDFDocument}=require('pdf-lib');
const out=resolve(process.env.OFFICE_OUTPUT || 'local/office-output');
async function run(page, base, product, file) {
  const format=file.endsWith('.xlsx') ? 'excel' : 'powerpoint';
  const url=new URL(product==='pare' ? '/#word' : '/src/pages/'+format+'-to-pdf.html',base);
  const row={product,file:file.split(sep).pop(),inputSha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex')};
  const diagnostics=[];
  const report=response=>{if(response.status()>=400) diagnostics.push(response.status()+' '+new URL(response.url()).pathname);};
  const pageError=error=>diagnostics.push(error.message);
  page.on('response',report);page.on('pageerror',pageError);
  try {
    await page.goto(url.href,{waitUntil:'load'});
    if (product==='pare') await page.waitForFunction(()=>window.PareAccess?.ready && document.documentElement.dataset.parePresentation==='ready');
    else await page.waitForLoadState('networkidle',{timeout:5000}).catch(()=>{});
    const input=page.locator(product==='pare'?'#wfile':'#file-input');
    await input.setInputFiles(file);
    const button=page.locator(product==='pare'?'#wsave':'#process-btn');
    const download=page.waitForEvent('download',{timeout:75000});
    void download.catch(()=>{});
    await button.click({timeout:12000});
    const target=resolve(out,product,row.file+'.pdf');
    fs.mkdirSync(dirname(target),{recursive:true});
    await (await download).saveAs(target);
    const data=fs.readFileSync(target);
    row.pages=(await PDFDocument.load(data)).getPageCount();
    row.outputSha256=createHash('sha256').update(data).digest('hex');
  } catch(error) {
    row.error=error.message.split('\n')[0];
    row.feedback=await page.locator('#alert-message,#wmsg').filter({visible:true}).allTextContents().catch(()=>[]);
  } finally {
    page.off('response',report);page.off('pageerror',pageError);
  }
  row.diagnostics=[...new Set(diagnostics)].slice(0,20);
  return row;
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const pare=new URL('http://127.0.0.1:'+server.address().port);
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
  fs.mkdirSync(out,{recursive:true});
  try {
    const results=await Promise.all([['pare',pare],['bento',bento]].map(async ([product,base])=>{
      const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true});
      await context.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined}));
      await context.route('**/*',req=>{
        const url=new URL(req.request().url());
        if (url.origin!==base.origin) return req.abort();
        if(product==='pare'&&url.pathname.startsWith('/api/')) return req.fulfill({json:account});
        return req.continue();
      });
      const page=await context.newPage();
      const rows=[];
      for(const file of inputs) {
        rows.push(await run(page,base,product,file));
        fs.writeFileSync(resolve(out,product+'.json'),JSON.stringify(rows,null,2)+'\n');
        console.log(JSON.stringify(rows.at(-1)));
      }
      await context.close();
      return rows;
    }));
    assert.equal(results[0].length,results[1].length);
  } finally {await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
