import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 3000);
const BODY_LIMIT = 64 * 1024;

const notes = new Map();
let nextId = 1;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sendJson = (res, status, data) => {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
};

const readJson = async (req) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw new HttpError(413, 'тело запроса больше 64 КБ');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'тело запроса - не JSON');
  }
};

const findNote = (id) => {
  const note = notes.get(Number(id));
  if (!note) throw new HttpError(404, `заметки ${id} нет`);
  return note;
};

const route = async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const [, resource, id, extra] = pathname.split('/');
  if (resource !== 'notes' || extra !== undefined) throw new HttpError(404, 'нет такого адреса');

  if (id === undefined) {
    if (req.method === 'GET') return sendJson(res, 200, [...notes.values()]);
    if (req.method === 'POST') {
      const { text } = await readJson(req);
      if (typeof text !== 'string' || text === '') throw new HttpError(422, 'поле text обязательно');
      const note = { id: nextId++, text };
      notes.set(note.id, note);
      return sendJson(res, 201, note);
    }
    res.setHeader('allow', 'GET, POST');
    throw new HttpError(405, 'метод не поддерживается');
  }

  if (req.method === 'GET') return sendJson(res, 200, findNote(id));
  if (req.method === 'DELETE') {
    notes.delete(findNote(id).id);
    res.writeHead(204);
    return res.end();
  }
  res.setHeader('allow', 'GET, DELETE');
  throw new HttpError(405, 'метод не поддерживается');
};

const server = createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 413) res.setHeader('connection', 'close');
      return sendJson(res, error.status, { error: error.message });
    }
    console.error(error);
    sendJson(res, 500, { error: 'внутренняя ошибка' });
  }
});

server.listen(PORT, () => {
  console.log(`сервер слушает http://localhost:${PORT}`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
