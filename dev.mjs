import './build.mjs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
const { default: worker } = await import('./dist/server/index.js');

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || (process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1');
createServer(async (req, res) => {
  const init = { method: req.method, headers: req.headers };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    init.body = Readable.toWeb(req);
    init.duplex = 'half';
  }
  try {
    const response = await worker.fetch(new Request(`http://127.0.0.1:${port}${req.url}`, init), process.env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
  } catch {
    res.writeHead(500).end('Request failed');
  }
}).listen(port, host, () => console.log(`http://${host}:${port}`));
