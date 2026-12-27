import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const base = process.argv[2] || 'https://www.hyred.in';
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = await mkdtemp(join(tmpdir(), 'hyred-live-check-'));
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true });
let ws;
try {
  const port = await new Promise((accept, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Chrome debugging endpoint timed out')), 30000);
    browser.on('error', reject);
    browser.stderr.on('data', (chunk) => {
      output += chunk.toString();
      const match = output.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
      if (match) { clearTimeout(timer); accept(Number(match[1])); }
    });
  });
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {method:'PUT'})).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((accept, reject) => { ws.onopen = accept; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const responses = [];
  ws.onmessage = ({data}) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const {accept, reject} = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else accept(message.result);
    }
    if (message.method === 'Network.responseReceived' && message.params.response.url.includes('/api/ats-checker'))
      responses.push({status:message.params.response.status, url:message.params.response.url});
  };
  const send = (method, params = {}) => new Promise((accept, reject) => {
    const requestId = ++id;
    pending.set(requestId, {accept, reject});
    ws.send(JSON.stringify({id:requestId, method, params}));
  });
  const evaluate = async (expression) => (await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true})).result.value;
  const waitFor = async (expression, timeout) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) { const value = await evaluate(expression); if (value) return value; await sleep(500); }
    throw new Error('Rendered condition timed out: ' + expression);
  };
  await send('Page.enable');
  await send('Network.enable');
  await send('Page.navigate', {url:base + '/free-tools/ats-score-checker'});
  const button = (label) => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(${JSON.stringify(label)}))`;
  await waitFor(`Boolean(${button('Try sample')})`, 90000);
  await sleep(1500);
  await evaluate(`(${button('Try sample')}).click()`);
  await waitFor(`Boolean(${button('Check my resume score')} && !(${button('Check my resume score')}).disabled)`, 15000);
  await evaluate(`(${button('Check my resume score')}).click()`);
  await waitFor(`document.body.innerText.includes('Your resume report')`, 120000);
  const rendered = await evaluate(`document.body.innerText`);
  if (!responses.some(r => r.status === 200) || !rendered.includes('Hyred layout'))
    throw new Error('The report or successful API response was missing');
  console.log(JSON.stringify({url:base, responses, renderedReport:rendered.slice(rendered.indexOf('Your resume report'), 3500)}, null, 2));
  if (process.env.CHECK_SCREENSHOT) {
    await evaluate(`document.querySelector('h2') && [...document.querySelectorAll('h2')].find(e=>e.textContent.includes('Your resume report'))?.scrollIntoView()`);
    await sleep(500);
    const shot = await send('Page.captureScreenshot', {format:'png'});
    await writeFile(process.env.CHECK_SCREENSHOT, Buffer.from(shot.data, 'base64'));
  }
} finally {
  ws?.close();
  browser.kill();
  await sleep(1000);
  if (resolve(profile).startsWith(resolve(tmpdir(), 'hyred-live-check-') + '') && resolve(profile).startsWith(resolve(tmpdir()) + sep))
    await rm(profile, {recursive:true, force:true, maxRetries:5, retryDelay:500}).catch(() => {});
}
