// Opaque-origin sandbox. Do not allow an uploaded document to navigate or load external resources.
const pages = document.getElementById('pages');
let nodes = [];
let active = [];
let positive = false;
function draw(scroll) {
  document.querySelectorAll('body > .annotation').forEach(el=>el.remove());
  let first;
  for(const {run,start,end} of active) {
    const node=nodes[run];
    if(!node || end>node.length) continue;
    const range=new Range();
    range.setStart(node,start);
    range.setEnd(node,end);
    for(const rect of range.getClientRects()) {
      if(!rect.width) continue;
      const mark=document.createElement('div');
      mark.className='annotation';
      mark.dataset.highlight=positive?'positive':'issue';
      Object.assign(mark.style,{left:rect.left+scrollX+'px',top:rect.top+scrollY+'px',width:rect.width+'px',height:rect.height+'px'});
      document.body.appendChild(mark);
      first ??= mark;
    }
  }
  if(scroll) first?.scrollIntoView({block:'center',inline:'nearest'});
}
let started = false;
let zoom = 1;
function fit() {
  pages.style.zoom = '1';
  const width = Math.max(1, ...Array.from(pages.children, p => p.offsetWidth));
  pages.style.zoom = String(Math.min(1, (innerWidth - 22) / width) * zoom);
  draw(true);
}
addEventListener('resize', fit);
addEventListener('message', async event => {
  if (parent === window || event.source !== parent || event.origin !== location.origin) return;
  const {bytes, scale} = event.data || {};
  if (typeof scale === 'number') { zoom = Math.min(3,Math.max(1,scale)); fit(); }
  if (Array.isArray(event.data?.parts)) {
    active=event.data.parts;
    positive=event.data.positive;
    draw(true);
  }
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
    const walker=document.createTreeWalker(pages, NodeFilter.SHOW_TEXT);
    while(walker.nextNode()) nodes.push(walker.currentNode);
    parent.postMessage({runs:nodes.map(n=>n.data)},event.origin);
  } catch { parent.postMessage('word-failed',event.origin); }
});
