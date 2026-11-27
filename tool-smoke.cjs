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
const selected = (process.env.OUTPUT_TOOL || '').split('|').filter(Boolean);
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
  'Compare PDFs': ['paragraph.pdf','comparison-revised.pdf'],
  'PDF to Excel': ['ruled-table.pdf'],
  'Extract tables': ['ruled-table.pdf'],
  'Sanitize PDF': ['sanitize-control.pdf'],
  'Flatten PDF': ['widget-link.pdf'],
  'Extract images': ['shared-image.pdf'],
  'Page numbers': ['paragraph.pdf'],
  'Bates numbering': ['paragraph.pdf'],
  'Watermark': ['paragraph.pdf'],
  'Protect': ['paragraph.pdf'],
  'Unlock': ['protected-control.pdf'],
  'Repair': ['repair-control.pdf'],
  'PDF/A': ['paragraph.pdf'],
  'Organise pages': ['paragraph.pdf'],
  'Extract pages': ['paragraph.pdf'],
  'Remove pages': ['paragraph.pdf'],
  'Booklet': ['paragraph.pdf'],
  'JPG to PDF': ['original.jpg'],
  'PDF to JPG': ['paragraph.pdf'],
  'PDF to PNG': ['paragraph.pdf'],
  'Remove metadata': ['paragraph.pdf'],
  'N-up': ['paragraph.pdf'],
  'Remove blank pages': ['blank-control.pdf'],
  'Images to PDF': ['original.png'],
  'PNG to PDF': ['original.png'],
  'Edit metadata': ['paragraph.pdf'],
  'Merge PDFs': ['paragraph.pdf','numeric-table.pdf'],
  'Split PDF': ['paragraph.pdf'],
  'Rotate pages': ['paragraph.pdf'],
  'Fill PDF form': ['widget-link.pdf'],
  'Compress': [process.env.COMPRESS_FIXTURE || 'shared-image.pdf'],
};
async function exportPdf(page, product, tool) {
  const filenames = workflows[tool].map(name=>resolve(__dirname,'fixtures',name));
  if(tool==='Remove blank pages' && !fs.existsSync(filenames[0])) {
    const {PDFDocument,StandardFonts}=require('pdf-lib');
    const doc=await PDFDocument.create({updateMetadata:false});
    const font=await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([400,450]).drawText('Keep this page',{x:40,y:390,size:20,font});
    doc.addPage([400,450]);
    fs.writeFileSync(filenames[0],await doc.save());
  }
  const compress = tool === 'Compress';
  const rotate = tool === 'Rotate pages';
  const split = tool === 'Split PDF';
  const fill = ['Fill PDF form','Flatten PDF'].includes(tool);
  const compare=tool==='Compare PDFs';
  const tables=['PDF to Excel','Extract tables'].includes(tool);
  const extractImages = tool==='Extract images';
  const image = ['Images to PDF','PNG to PDF','JPG to PDF'].includes(tool);
  const raster=tool==='PDF to PNG'?'png':tool==='PDF to JPG'?'jpg':null;
  const organise=['Organise pages','Extract pages','Remove pages'].includes(tool);
  const pageMode = {'N-up':'nup','Booklet':'booklet','Remove blank pages':'blank'}[tool];
  const metadata = tool==='Edit metadata';
  const stamp = ['Page numbers','Bates numbering','Watermark'].includes(tool);
  const password = 'fixture-pass-2026';
  const protect = ['Protect','Unlock','Repair','Remove metadata','Sanitize PDF'].includes(tool);
  const pdfa = tool==='PDF/A';
  const paperRoute = {'Page numbers':'#stamp','Bates numbering':'#stamp','Repair':'#repair-pdf',
    'Unlock':'#unlock-pdf','Remove metadata':'#repair-pdf'}[tool];
  if (product === 'pare') {
    await page.waitForFunction(()=>window.PareAccess?.ready && document.documentElement.dataset.parePresentation==='ready');
    await page.locator(compare ? '#cpfile' : tables ? '#tablesFile' : extractImages ? '#extractFile' : stamp ? '#stfile' : protect ? '#ptfile' : pdfa ? '#pafile' : compress ? '#file' : fill ? '#fmfile' : image ? '#jpfile' : metadata ? '#dtfile' : pageMode ? '#pgfile' : raster ? '#ifile' : '#ofile').setInputFiles(filenames);
    if (compress) await page.locator('#go').click({timeout:15000});
    else if (stamp) {
      if(tool!=='Page numbers') {
        await page.locator('#stnum').uncheck();
        await page.locator(tool==='Watermark'?'#stwm':'#stbates').check();
      }
      if(tool==='Watermark') await page.locator('#stwmtext').fill('BENCH WATERMARK');
      if(tool==='Bates numbering') await page.locator('#stbprefix').fill('BENCH-');
    } else if(protect) {
      await page.locator('#ptbody').waitFor();
      if(tool==='Protect') {
        await page.locator('#ptpass').fill(password);
        await page.locator('#ptpass2').fill(password);
      } else if(tool==='Unlock') await page.locator('#ptopen').fill(password);
      else if(tool==='Remove metadata') await page.locator('#ptcinfo').check();
      else if(tool==='Sanitize PDF') {
        for(const id of ['#ptcinfo','#ptcatt','#ptcann']) await page.locator(id).check();
      }
    } else if(pdfa) {
      await page.locator('#pabody').waitFor();
    } else if (compare) {
      await page.locator('#cpsave').waitFor();
    } else if (tables) {
      await page.getByRole('button',{name:/Download Excel/}).first().waitFor();
    } else if (extractImages) {
      await page.locator('#extractGo').waitFor();
    } else if (fill) {
      if(tool==='Flatten PDF') {
        await page.locator('#fmbody').waitFor();
        await page.locator('#fmflatten').check();
      } else await page.locator('#fmFieldList [data-field="EmployeeName"]').fill('Jordan Example');
    } else if (metadata) {
      const title=page.locator('#dttitle');
      await title.waitFor();
      if(tool==='Edit metadata') await title.fill('Updated résumé for QA');
      else {
        for(const field of ['#dttitle','#dtauthor','#dtsubject','#dtkeywords']) await page.locator(field).fill('');
      }
    } else if(pageMode) {
      await page.locator('#pageTask').selectOption(pageMode);
      if(pageMode==='nup') await page.locator('#pgnper').selectOption('2');
    } else if(raster) {
      await page.locator('#irange').fill('1,2');
      await page.locator('#iopt [data-l="'+(raster==='png'?'png':'small')+'"]').click();
      await page.locator('#iout [data-o=zip]').click();
    } else if (!image) await page.locator('#oreview').waitFor({state:'visible',timeout:15000});
    if (organise) {
      const range=page.locator('#orange');
      if(!await range.isVisible()) await page.locator('details:not([open])').filter({has:range}).locator(':scope > summary').first().click();
      await range.fill(tool==='Organise pages'?'1-2':tool==='Extract pages'?'2':'1');
      await page.locator('#orangeselect').click();
      if(tool==='Organise pages') await page.locator('#oreverse').click();
      if(tool==='Remove pages') await page.locator('#odelete').click();
    }
    if (split) {
      const settings = page.locator('#osplit');
      if (!await page.locator('#osplitmode [data-s=single]').isVisible()) {
        await settings.locator(':scope > summary').click();
      }
      await page.locator('#osplitmode [data-s=single]').click();
    }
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
    if(compare) {
      await page.locator('#file-input-1').setInputFiles(filenames[0]);
      await page.locator('#file-input-2').setInputFiles(filenames[1]);
      await page.locator('#export-dropdown-btn').click();
    } else await page.locator('#file-input').setInputFiles(filenames);
    if (tool==='Fill PDF form') {
      const field = page.frameLocator('#pdf-viewer-container iframe').locator('.annotationLayer input[type=text]').first();
      await field.fill('Jordan Example');
      await field.press('Tab');
    }
    if (tool==='Watermark') await page.locator('#watermark-text').fill('BENCH WATERMARK');
    if (tool==='Bates numbering') await page.locator('#bates-template').fill('BENCH-[BATES]');
    if (tool==='Protect') await page.locator('#user-password-input').fill(password);
    if (tool==='Unlock') await page.locator('#password-input').fill(password);
    if (pageMode==='nup') await page.locator('#pages-per-sheet').selectOption('2');
    if (pageMode==='blank') await page.locator('#detect-btn').click({timeout:15000});
    if (tool==='Edit metadata') await page.locator('#meta-title').fill('Updated résumé for QA');
    if (tool==='Booklet') await page.locator('#preview-btn').click();
    if (extractImages) {
      await page.locator('#process-btn').click({timeout:15000});
      await page.locator('#download-all-btn').waitFor({state:'visible',timeout:12000});
      if(await page.locator('#alert-ok').isVisible()) await page.locator('#alert-ok').click();
    }
    if (tool==='Organise pages') { await page.locator('#page-order-input').fill('2,1'); await page.locator('#apply-order-btn').click(); await page.locator('#alert-ok').click(); }
    if (tool==='Extract pages') await page.locator('#pages-to-extract').fill('2');
    if (tool==='Remove pages') await page.locator('#pages-to-delete').fill('1');
    if (split) await page.locator('#page-range').fill('1,2');
    if (rotate) await page.locator('#rotate-all-right').click({timeout:15000});
  }
  const button = product==='pare' && tables ? (tool==='Extract tables' ? page.getByRole('button',{name:/Download table 1 as CSV/}).first() : page.getByRole('button',{name:/Download Excel/}).first()) : product==='pare' ? page.locator(compare ? '#cpsave' : extractImages ? '#extractGo' : stamp ? '#stgo' : protect ? '#ptgo' : pdfa ? '#pago' : compress ? '#save' : split ? '#osplitgo' : fill ? '#fmgo' : image ? '#jpsave' : metadata ? '#dtsave' : pageMode ? '#pggo' : raster ? '#igo' : tool==='Extract pages' ? '#oextract' : '#osave')
    : compress ? page.getByRole('button',{name:/^Compress PDF$/i}) : page.locator(compare ? '[data-export-mode=right]' : tool==='Booklet' ? '#download-btn' : extractImages ? '#download-all-btn' : '#process-btn');
  const download = page.waitForEvent('download',{timeout:30000});
  void download.catch(()=>{});
  await button.click({timeout:15000});
  if(raster && product==='pare') {
    await Promise.race([download, page.locator('#isave').waitFor({state:'visible',timeout:20000})]);
    if(await page.locator('#isave').isVisible()) await page.locator('#isave').click();
  }
  const file = resolve('local/shared-exports',product,tool.toLowerCase().replaceAll(' ','-')+(tables ? (tool==='PDF to Excel' ? '.xlsx' : '.csv') : raster || (split && product==='pare') ? '.zip' : '.pdf'));
  fs.mkdirSync(dirname(file),{recursive:true});
  await (await download).saveAs(file);
  const data = fs.readFileSync(file);
  const container=tool==='Extract tables'?'csv':data.subarray(0,2).toString()==='PK'?'zip': 'pdf';
  if(container==='pdf') assert.equal(data.subarray(0,5).toString(),'%PDF-');
  return {exported:true,container,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),
    inputs:filenames.map(name=>createHash('sha256').update(fs.readFileSync(name)).digest('hex'))};
}

async function probe(browser, base, route, product, tool) {
  const context = await browser.newContext({serviceWorkers:'block',viewport,acceptDownloads:true});
  try {
    await context.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined}));
    if(product==='bento' && process.env.BENTO_AUDIT_LOCAL_ENGINES==='1') {
      await context.addInitScript(origin=>localStorage.setItem('bentopdf:wasm-providers',JSON.stringify({
        pymupdf:origin+'/audit-engine/pymupdf/',ghostscript:origin+'/audit-engine/gs/assets/', cpdf:origin+'/audit-engine/cpdf/'
      })),base.origin);
    }
    await context.route('**/*', req=>{
      const {origin,pathname} = new URL(req.request().url());
      if (origin !== base.origin) return req.abort();
      if (product === 'pare' && pathname.startsWith('/api/')) return req.fulfill({json:account});
      return req.continue();
    });
    const page = await context.newPage();
    const [href,panel] = route.split(':');
    const mapped = {'Page numbers':['#stamp','tabStamp'],'Bates numbering':['#stamp','tabStamp'],
      'Repair':['#repair-pdf','tabProtect'],'Unlock':['#unlock-pdf','tabProtect'],
      'Remove metadata':['#repair-pdf','tabProtect'],'Sanitize PDF':['#repair-pdf','tabProtect'],'Flatten PDF':['#fillform','tabFillForm']}[tool];
    const url = new URL(product==='pare' ? (outputs && mapped ? mapped[0] : outputs && tool==='Split PDF' ? '#pdf-split' : outputs && ['N-up','Booklet'].includes(tool) ? '#pagetools' : href) : '/src/pages/'+href+'.html',base);
    const response = await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:45000});
    if (!response?.ok()) return {opened:false,reason:`HTTP ${response?.status()}`};
    const surface = (panel || (outputs && product==='pare' && mapped)) ? page.locator('#'+(outputs && product==='pare' && mapped ? mapped[1] : outputs && product==='pare' && ['N-up','Booklet'].includes(tool)?'tabPages':panel)) : page.locator('h1,main').filter({visible:true}).first();
    await surface.waitFor({state:'visible',timeout:5000});
    if (outputs) {
      try {return {opened:true,output:await exportPdf(page,product,tool)};}
      catch (error) {return {opened:true,output:{exported:false,feedback:await page.locator('#alert-message,#ptmsg').filter({visible:true}).allTextContents().catch(()=>[]),reason:error.message.replace(/\x1b\[[0-9;]*m/g,'').split('\n').slice(0,5).join('\n')}};}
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
    return {opened:false,reason:error.message.replace(/\x1b\[[0-9;]*m/g,'').split('\n').slice(0,5).join('\n')};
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
      if (outputs && (!(tool in workflows) || (selected.length && !selected.includes(tool)))) continue;
      const [p,b] = await Promise.all([run(pare,pareRoute,'pare',tool),run(bento,bentoRoute,'bento',tool)]);
      rows.push({tool,pareRoute,bentoRoute,pare:p,bento:b,verification});
      fs.writeFileSync(destination,JSON.stringify({browser:browser.version(),viewport,pareIndexSha256:pin,
        bentoRevision:process.env.BENTO_REVISION,rows},null,2)+'\n');
      console.log(tool,outputs ? [p.output,b.output] : [p.opened,b.opened]);
    }
  } finally {await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
