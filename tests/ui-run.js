'use strict';
/* Запускает tests/ui.html в отдельном безголовом Chrome с временным профилем и превращает отчёт страницы в результаты node:test. */
const { test } = require('node:test'), A = require('node:assert/strict'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const root = path.join(__dirname, '..'), MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(p => p && fs.existsSync(p));
module.exports = part => test('интерфейс в браузере, часть ' + part, { skip: !chrome && 'Chrome не найден: откройте tests/ui.html вручную', timeout: 400000 }, async t => {
  let done; const result = new Promise(r => done = r);
  const srv = http.createServer((q, r) => {
    if (q.url === '/__result') { let b = ''; q.on('data', d => b += d); q.on('end', () => { r.end(); done(JSON.parse(b)); }); return; }
    const p = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', (MIME[path.extname(p)] || 'application/octet-stream') + '; charset=utf-8'); fs.createReadStream(p).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'rbmk-ui-')), only = process.env.ONLY ? '?only=' + encodeURIComponent(process.env.ONLY) : '?part=' + part;
  const c = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--window-size=2000,1400', '--user-data-dir=' + prof, `http://127.0.0.1:${srv.address().port}/tests/ui.html${only}`], { stdio: 'ignore' });
  const timer = setTimeout(() => done([{ name: 'ожидание отчёта', err: 'страница не ответила за 6 минут' }]), 360000);
  const rep = await result; clearTimeout(timer);
  const gone = new Promise(r => c.on('exit', r)); c.kill(); await gone; srv.closeAllConnections(); srv.close(); fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  A.ok(rep.length > 0); for (const x of rep) await t.test(`${x.name} (${x.ms} мс)`, () => { if (x.err) A.fail(x.err); });
});
