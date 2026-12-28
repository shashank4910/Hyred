// Opaque-origin sandbox. Do not allow an uploaded document to navigate or load external resources.
const pages = document.getElementById('pages');
let started = false;
let zoom = 1;
function fit() {
  pages.style.zoom = '1';
  const width = Math.max(1, ...Array.from(pages.children, p => p.offsetWidth));
  pages.style.zoom = String(Math.min(1, (innerWidth - 22) / width) * zoom);
}
addEventListener('resize', fit);
addEventListener('message', async event => {
  if (parent === window || event.source !== parent || event.origin !== location.origin) return;
  const {bytes, scale} = event.data || {};
  if (typeof scale === 'number') { zoom = Math.min(3,Math.max(1,scale)); fit(); }
  if (started || !(bytes instanceof ArrayBuffer)) return;
  started = true;
  try {
    await docx.renderAsync(bytes, pages, document.head.appendChild(document.createElement('div')), {
      inWrapper:false, renderAltChunks:false, renderComments:false, useBase64URL:true,
      ignoreLastRenderedPageBreak:false, breakPages:true,
    });
    if (!pages.querySelector('section')) throw new Error();
    await document.fonts.ready;
    fit();
    parent.postMessage('word-ready',event.origin);
  } catch { parent.postMessage('word-failed',event.origin); }
});
