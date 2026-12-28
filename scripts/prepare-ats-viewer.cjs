// Publish only the browser builds. No third-party document viewer or CDN receives the upload.
const {mkdirSync, copyFileSync, cpSync} = require('node:fs');
const {join} = require('node:path');
const target = join(__dirname, '../public/static/ats-viewer');
const deps = join(__dirname, '../node_modules');
mkdirSync(target, { recursive:true });
for (const [source,name] of [
  ['pdfjs-dist/legacy/build/pdf.min.mjs','pdf.mjs'],
  ['pdfjs-dist/legacy/build/pdf.worker.min.mjs','pdf.worker.mjs'],
  ['pdfjs-dist/LICENSE','pdfjs-license.txt'],
  ['jszip/dist/jszip.min.js','zip.js'],
  ['docx-preview/dist/docx-preview.min.js','word.js'],
  ['docx-preview/LICENSE','docx-license.txt'],
]) copyFileSync(join(deps,source), join(target,name));
for (const dir of ['cmaps','standard_fonts','wasm']) {
  cpSync(join(deps,'pdfjs-dist',dir),join(target,dir),{recursive:true});
}
