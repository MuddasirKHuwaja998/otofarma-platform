// Miko's Screening 112 report, exactly as his offline app makes it (December 2026).
//
//   node scripts/s112-report.mjs path/to/Otofarma_Screening_112_RevXX_Offline.html
//
// Copies his offline app to web/public/s112/report.html, unchanged except for one line added at the end of his code:
// a handle (window.__otoPaper) that lets the platform ask his own report code for the PDF of a check-up, with the
// results the platform saved (which are his engine's results), and his own code for reading attached documents. Run it
// again with each new revision of his file.
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src) throw new Error('Usage: node scripts/s112-report.mjs <Miko offline HTML>');
const html = fs.readFileSync(src, 'utf8');
const start = html.indexOf('<script>');
const end = html.indexOf('</script>', start);
if (start < 0 || end < 0) throw new Error('No app script found in the file');
const close = html.lastIndexOf('})();', end);
if (close < start) throw new Error('The app script does not end as expected');
for (const name of ['function makePaper(', 'function brand(', 'init_paper', 'paper_exports', 'function collectFiles(']) {
  if (!html.slice(start, end).includes(name)) throw new Error(`The app script has no ${name}: the report code changed, check by hand`);
}
// make(json, files): his makePaper with the check-up's results, patient and number (and the attachments read by collect).
// collect(items, scope, existing): his collectFiles, which checks the attachments (5 files, 20 pages, 10 MB, PDF / JPG /
// PNG, with his messages) and turns every page into an image, as his app does when a document is attached.
const hook =
  ';window.__otoPaper={make:async function(json,files){var a=JSON.parse(json);if(files)a.context.files=files;var mod=(init_paper(),paper_exports);var img=await brand();' +
  'var p=await mod.makePaper(a.results,a.ids,a.details!==false,a.created,img,false,a.context);return{bytes:p.bytes,pages:p.sheets.length}},' +
  'collect:async function(items,scope,existing){var fs=items.map(function(it){return new File([it.bytes],it.name,{type:it.type,lastModified:it.lastModified||0})});' +
  'return await collectFiles(fs,existing||[],scope||"",function(){return true},function(){})}};';
const out = html.slice(0, close) + hook + html.slice(close);
const dest = path.resolve(import.meta.dirname, '..', 'web', 'public', 's112', 'report.html');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, out);
console.log(`Written ${path.relative(process.cwd(), dest)} (${(out.length / 1e6).toFixed(1)} MB)`);
