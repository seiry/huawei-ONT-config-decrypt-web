import { spawnSync } from 'node:child_process';
import { readFileSync, watch } from 'node:fs';
import { createServer } from 'node:http';

let page: Buffer | null;
function rebuild() {
  const result = spawnSync(process.execPath, ['scripts/build.ts'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  page = result.status === 0 ? readFileSync('huawei-config-web.html') : null;
}

let timer: NodeJS.Timeout | undefined;
watch('src', { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(rebuild, 100);
});
rebuild();

createServer((req, res) => {
  const path = req.url?.split('?')[0];
  if (path !== '/' && path !== '/huawei-config-web.html') return res.writeHead(404).end();
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  res.setHeader('Cache-Control', 'no-store');
  if (!page) return res.writeHead(503).end('Build failed. See terminal for details.');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
}).listen(5173, '127.0.0.1', () => console.log('http://127.0.0.1:5173/'));
