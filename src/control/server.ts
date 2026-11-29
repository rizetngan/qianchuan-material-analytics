import { createServer } from 'node:http';

export function startControlServer(port = 4173): { close: () => void } {
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'application/json; charset=utf-8');
    if (request.url === '/health') {
      response.end(JSON.stringify({ ok: true, service: 'qianchuan-control' }));
      return;
    }
    response.end(JSON.stringify({ ok: true, message: '控制页骨架已启动，确认动作将在网页适配阶段接入' }));
  });
  server.listen(port, '127.0.0.1');
  return { close: () => server.close() };
}
