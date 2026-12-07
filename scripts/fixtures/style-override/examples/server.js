import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 3000);

const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('сервер работает\n');
});

server.listen(PORT, () => {
  console.log(`сервер слушает http://localhost:${PORT}`);
});
