import {chromium} from '@playwright/test';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {designSystemTemplates,makeComposition} from '@alabuga/framework/compositions';
const dir=resolve('artifacts/template-comparison');await mkdir(dir,{recursive:true});
const serveRoot=resolve('..');
const server=createServer(async(req,res)=>{try{const path=resolve(serveRoot,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!path.startsWith(serveRoot+sep))throw Error('Invalid path');const body=await readFile(path);res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'})[extname(path)]??'application/octet-stream');res.end(body)}catch{res.statusCode=404;res.end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const framework=origin+'/alabuga-framework/dist/';
const browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1922,height:1200},deviceScaleFactor:1});
page.on('pageerror',e=>console.log('PAGE ERROR',e.message));const report=[];
for(const [id,, ,node] of designSystemTemplates){
 const doc={schemaVersion:7,kind:'presentation',title:id,pages:[makeComposition(id,'presentation')]};
 const json=JSON.stringify(doc).replace(/</g,'\\u003c');
 const html=`<!doctype html><html><meta charset="utf-8"><link rel="stylesheet" href="${framework}alabuga.css"><style>body{margin:0}.af-deck__controls{display:none!important}</style><div id="root"></div><script src="${framework}alabuga.iife.js"></script><script>window.controller=Alabuga.renderDocument(document.getElementById('root'),${json},{editing:true});</script></html>`;
 const path=resolve(dir,id+'.html');await writeFile(path,html);await page.goto(origin+'/alabugaframeworkconstructor/artifacts/template-comparison/'+id+'.html');
 await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))});
 await page.locator('.af-slide').screenshot({path:resolve(dir,id+'.png')});
 const issues=await page.evaluate(()=>({overflow:window.controller.checkOverflow(),images:[...document.images].filter(i=>!i.complete||!i.naturalWidth).map(i=>i.src),fonts:[...document.querySelectorAll('[data-slot=title] h2')].map(n=>({size:getComputedStyle(n).fontSize,font:getComputedStyle(n).fontFamily,rect:n.getBoundingClientRect().toJSON()}))}));
 const checks=await page.evaluate(async({doc,framework})=>{
   const fit=await Alabuga.fitSlide(doc.pages[0],{assetsBaseUrl:framework+'assets/'});
   const runtime={css:await(await fetch(framework+'alabuga.css')).text(),script:await(await fetch(framework+'alabuga.iife.js')).text()};
   const html=await Alabuga.exportHTML(doc,{runtime,assetsBaseUrl:framework+'assets/'});
   let diagnostic;
   if(!fit.success){const candidate=structuredClone(doc);candidate.pages[0].appearance.fitted=true;controller.update(candidate);diagnostic=[...document.querySelectorAll('.af-widget__content')].map(n=>({role:n.closest('[data-slot]').dataset.slot,client:[n.clientWidth,n.clientHeight],scroll:[n.scrollWidth,n.scrollHeight],html:n.innerHTML.slice(0,80)}));}
   return {fit:{success:fit.success,issues:fit.issues,diagnostic},html};
 },{doc,framework});
 await writeFile(resolve(dir,id+'-export.html'),checks.html);
 await page.route('**/*',route=>route.abort());await page.setContent(checks.html);await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()))});
 await page.locator('.af-slide').screenshot({path:resolve(dir,id+'-export.png')});
 await page.pdf({path:resolve(dir,id+'.pdf'),printBackground:true,preferCSSPageSize:true});
 await page.unroute('**/*');
 const exportIdentical=(await readFile(resolve(dir,id+'.png'))).equals(await readFile(resolve(dir,id+'-export.png')));
 report.push({id,node,...issues,fit:checks.fit,exportIdentical});
}
await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,2));console.log(report.map(r=>({id:r.id,overflow:r.overflow,images:r.images,fonts:r.fonts.map(f=>f.size)})));
const cards=report.map(r=>`<section id="${r.id}"><h2>${designSystemTemplates.find(([id])=>id===r.id)[1]}</h2><p><a href="https://www.figma.com/design/ObAoKiDwraibmQrxUNvGWI/Design-System?node-id=${r.node.replace(':','-')}">Figma</a> · <a href="${r.id}-export.html">Автономный HTML</a> · <a href="${r.id}.pdf">PDF</a></p><div class="pair"><figure><figcaption>Эталон Figma</figcaption><img src="${r.node==='666:2703'?'../ds-kpi-reference.png':'../../../alabuga-framework/design/figma/templates-2026-12-18/renders/'+r.node.replace(':','-')+'.png'}"></figure><figure><figcaption>Реализация</figcaption><img src="${r.id}.png"></figure></div></section>`).join('');
await writeFile(resolve(dir,'index.html'),`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Templates — сверка</title><style>body{margin:24px;font:16px/1.4 Arial;background:#f0f3f7;color:#161616}section{margin:32px 0;padding:24px;background:white;border-radius:16px}h2{margin:0}a{color:#0c6ff1}.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:0}img{width:100%;height:auto}figcaption{margin:8px 0;color:#526375}@media(max-width:900px){.pair{grid-template-columns:1fr}}</style><h1>Templates — сверка 11 макетов</h1><p>Сетка Framework 24×12, холст 1920×1080. Слева локальные эталоны, справа текущий рендер. Направляющие Figma входят в некоторые эталоны.</p>${cards}</html>`);
await browser.close();await new Promise(r=>server.close(r));
if(report.some(r=>!r.fit.success||r.overflow.length||r.images.length||!r.exportIdentical))process.exitCode=1;
