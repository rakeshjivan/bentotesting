const {PDFDocument, PDFName, PDFOperator, StandardFonts, degrees, rgb} = require('pdf-lib');
const {readFileSync, writeFileSync, mkdirSync} = require('node:fs');
const {createHash} = require('node:crypto');
const jobs = [
  {id:'paragraph', before:'Supplier shall delvier all goods.', after:'Supplier shall deliver all goods.', keep:'Payment terms remain unchanged.', second:true},
  {id:'numeric-table', before:'128.00', after:'136.50', keep:'Printer service', table:true},
  {id:'rotated', before:'Stock register version 2', after:'Stock register version 3', keep:'Inventory summary', rotation:90},
  {id:'widget-link', before:'Complete this form by Monday.', after:'Complete this form by Friday.', keep:'Read the instructions on page two', second:true, form:true},
  {id:'shaded', before:'Induction begins at eight.', after:'Induction begins at nine.', keep:'Keep this note on the gradient-free panel.', shade:true},
  {id:'accent', before:'Contact: Etienne Martin', after:'Contact: Étienne Martin', keep:'After-hours reception'},
  {id:'mail-link', before:'service@example.invalid', after:'support@example.invalid', keep:'Service notice', mail:true},
  {id:'tagged-paragraph', before:'Confirm receipt by Tuesday.', after:'Confirm receipt by Wednesday.', keep:'Store a copy for your records.', tagged:true},
  {id:'shared-image', before:'', after:'', keep:'Two copies of the same image', image:true, second:true},
  {id:'longer-line', before:'Delivery closes at four.', after:'Delivery closes at four. Please arrange late access through reception.', keep:'Keep the right column intact.', columns:true}
];
const N = PDFName.of;
const artwork = {'original': 'iVBORw0KGgoAAAANSUhEUgAAAFoAAAA8CAIAAABpZzoSAAAAt0lEQVR4nO3bMQrCMBiA0Va8iEdw8/5TN4/gUeJk6Scodiy+NyXrx08CgcxjjImX07pCjnemI87bzXK5Tv/n9riva9MRcoQcIUfI8flm+X7q/uLod5PpCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5NjzGrYc/HVrL9MRcoQcIUfIEXKEHCFHyBFyhBwhR8gRcoQcIUfIEXKEHCFHyBFyhBwhR8gRcoQcMftHu2U6Qo6QY9p6Agv1DZFmFTZMAAAAAElFTkSuQmCC', 'replacement': 'iVBORw0KGgoAAAANSUhEUgAAAFoAAAA8CAIAAABpZzoSAAAAtklEQVR4nO3bMQrCMBiA0VZcejCP5Ck8kgdzjJOln6DYsfjelKwfPwkEMo8xJl5O6wo53pmOOG83y+0y/Z/H9b6uTUfIEXKEHCHH55vl+6n7i6PfTaYj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QY89r2HLw1629TEfIEXKEHCFHyBFyhBwhR8gRcoQcIUfIEXKEHCFHyBFyhBwhR8gRcoQcIUfIEXLE7B/tlukIOUKOaesJRpUNUBsDFd0AAAAASUVORK5CYII='};
function addLink(doc, page, rect, properties) {
  const annotation = doc.context.register(doc.context.obj({
    Type:N('Annot'), Subtype:N('Link'), Rect:rect, ...properties
  }));
  page.node.addAnnot(annotation);
}
async function pdf(job) {
  const doc = await PDFDocument.create({updateMetadata:false});
  doc.setTitle('Synthetic edit comparison - ' + job.id, {showInWindowTitleBar:false});
  const page = doc.addPage([560, 660]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  if (job.rotation) page.setRotation(degrees(job.rotation));
  if (job.second) {
    doc.addPage([560, 660]).drawText('Page two is unchanged.', {x:40,y:500,size:15,font});
  }
  const x = job.table ? 350 - font.widthOfTextAtSize(job.before, 15) : 42;
  const keepX = job.columns ? 318 : 42;
  const keepY = job.table || job.columns ? 530 : 418;
  if (job.shade) page.drawRectangle({x:33,y:509,width:340,height:49,color:rgb(.82,.91,.97)});
  if (job.columns) page.drawLine({start:{x:300,y:405},end:{x:300,y:580},thickness:1});
  if (job.table) {
    page.drawRectangle({x:33,y:510,width:350,height:51,borderWidth:1,borderColor:rgb(.2,.2,.2)});
    page.drawLine({start:{x:270,y:510},end:{x:270,y:561},thickness:1});
  }
  if (job.tagged) {
    const structure = doc.context.obj({Type:N('StructTreeRoot')});
    const tree = doc.context.register(structure);
    const item = doc.context.register(doc.context.obj({Type:N('StructElem'),S:N('P'),P:tree,Pg:page.ref,K:0}));
    structure.set(N('K'),doc.context.obj([item]));
    structure.set(N('ParentTree'),doc.context.register(doc.context.obj({Nums:[0,[item]]})));
    structure.set(N('ParentTreeNextKey'),doc.context.obj(1));
    doc.catalog.set(N('MarkInfo'),doc.context.obj({Marked:true}));
    doc.catalog.set(N('StructTreeRoot'),tree);
    page.node.set(N('StructParents'),doc.context.obj(0));
    page.pushOperators(PDFOperator.of('BDC',[N('P'),doc.context.obj({MCID:0})]));
  }
  if (job.before) page.drawText(job.before,{x,y:530,size:15,font});
  if (job.image) {
    const img = await doc.embedPng(readFileSync('fixtures/original.png'));
    for (const p of doc.getPages()) p.drawImage(img,{x:42,y:490,width:135,height:90});
    page.drawImage(img,{x:305,y:490,width:135,height:90});
  }
  if (job.tagged) page.pushOperators(PDFOperator.of('EMC'));
  page.drawText(job.keep,{x:keepX,y:keepY,size:15,font});
  if (job.form) {
    const field = doc.getForm().createTextField('EmployeeName');
    field.setText('Casey Sample');
    field.addToPage(page,{x:42,y:340,width:180,height:24});
    addLink(doc,page,[40,414,255,437],{Dest:[doc.getPage(1).ref,N('Fit')]});
  }
  if (job.mail) {
    addLink(doc,page,[40,526,222,547],{
      A:doc.context.obj({S:N('URI'),URI:require('pdf-lib').PDFString.of('mailto:'+job.before)})
    });
  }
  return doc.save();
}
(async () => {
  mkdirSync('fixtures',{recursive:true});
  for (const [name, data] of Object.entries(artwork)) {
    writeFileSync('fixtures/'+name+'.png', Buffer.from(data,'base64'));
  }
  for (const job of jobs) {
    const bytes = await pdf(job);
    writeFileSync('fixtures/'+job.id+'.pdf', bytes);
    job.sha256 = createHash('sha256').update(bytes).digest('hex');
    job.mask = job.image ? [38,76,182,175] : job.rotation ? [505,32,560,325]
      : job.columns ? [30,103,299,203]
      : job.table ? [278,105,376,148] : [33,105,390,148];
  }
  writeFileSync('fixtures/cases.json',JSON.stringify(jobs,null,2)+'\n');
})().catch(error => {console.error(error);process.exitCode=1;});
