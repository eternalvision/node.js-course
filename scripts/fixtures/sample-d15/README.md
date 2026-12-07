# 4.1. HTTP-сервер на `node:http`

Сервер заметок на встроенном модуле `node:http`: маршруты, чтение JSON из тела запроса, ответы с кодами состояния и остановка без оборванных запросов.

Проверено на Node.js 26.3.0. Все API урока стабильны в Node.js 26; версии, в которых они появились, собраны в разделе «Справка».

## Что понадобится

- Node.js 26 (`node --version` показывает `v26.x.x`).
- `curl` или другой HTTP-клиент.
- Урок 3.1: тело запроса читается как поток.

## Шаг 1. Сервер, который отвечает

Создайте папку `notes-api` и в ней два файла.

`package.json`:

```json
{
  "name": "notes-api",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "node --watch server.js"
  }
}
```

`server.js`:

```js
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 3000);

const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('сервер работает\n');
});

server.listen(PORT, () => {
  console.log(`сервер слушает http://localhost:${PORT}`);
});
```

Запустите сервер:

```bash
npm run dev
```

В другом терминале:

```bash
curl -i http://localhost:3000/
```

В ответе - строка `HTTP/1.1 200 OK`, заголовок `content-type` и текст `сервер работает`. С флагом `--watch` Node.js перезапускает сервер после каждого сохранения файла, поэтому дальше терминал с сервером можно не трогать.

## Шаг 2. Ответ в JSON и свой класс ошибки

Добавьте под `PORT` хранилище, класс ошибки и функцию ответа.

`server.js`, фрагмент:

```js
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
```

`content-length` считается в байтах, а не в символах: в строке `"хлеб"` четыре символа и восемь байт. Поэтому здесь `Buffer.byteLength(body)`, а не `body.length`.

## Шаг 3. Маршруты

Маршрут - это пара из метода и пути. Путь берётся из `req.url`, но там лежит только часть адреса после хоста, например `/notes/1?full=1`. Класс `URL` разбирает её, если дать вторым аргументом любую базу.

Добавьте функцию `route` и замените обработчик в `createServer`:

```js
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
      return sendJson(res, error.status, { error: error.message });
    }
    console.error(error);
    sendJson(res, 500, { error: 'внутренняя ошибка' });
  }
});
```

Проверьте три адреса:

```bash
curl -i http://localhost:3000/notes
curl -i http://localhost:3000/notes/7
curl -i http://localhost:3000/other
```

Первый запрос вернёт `200` и `[]`, второй - `404` и `{"error":"заметки 7 нет"}`, третий - `404` и `{"error":"нет такого адреса"}`.

Обработчик в `createServer` объявлен как `async`, и весь его код стоит внутри `try`. Без `try` ошибка из `route` стала бы необработанным отклонением промиса: Node.js завершил бы процесс, а клиент не получил бы ответа.

## Шаг 4. Тело запроса

Объект `req` - поток для чтения. Тело приходит частями, и пока оно не прочитано целиком, разбирать JSON рано. Размер тела задаёт клиент, поэтому чтение ограничено: после 64 КБ сервер отвечает `413` и закрывает соединение.

Добавьте константу и функцию:

```js
const BODY_LIMIT = 64 * 1024;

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
```

Части склеиваются как байты и превращаются в строку один раз, в конце. Если переводить в строку каждую часть отдельно, символ кириллицы, попавший на границу двух частей, превратится в два знака `�`.

В `route` добавьте ветку `POST` перед строкой с заголовком `allow`:

```js
    if (req.method === 'POST') {
      const { text } = await readJson(req);
      if (typeof text !== 'string' || text === '') throw new HttpError(422, 'поле text обязательно');
      const note = { id: nextId++, text };
      notes.set(note.id, note);
      return sendJson(res, 201, note);
    }
```

В обработчике ошибок добавьте закрытие соединения для `413`:

```js
    if (error instanceof HttpError) {
      if (error.status === 413) res.setHeader('connection', 'close');
      return sendJson(res, error.status, { error: error.message });
    }
```

Проверьте:

```bash
curl -i -X POST -d '{"text":"купить хлеб"}' http://localhost:3000/notes
curl -i -X POST -d '{oops' http://localhost:3000/notes
curl -i -X POST -d '{}' http://localhost:3000/notes
curl -i -X DELETE http://localhost:3000/notes/1
```

Ответы по порядку: `201` с заметкой, `400`, `422`, `204` без тела.

## Шаг 5. Остановка

Сигнал `SIGTERM` процесс получает от системы при остановке, `SIGINT` - от `Ctrl+C` в терминале. По умолчанию оба обрывают процесс сразу, вместе с запросами, на которые сервер ещё не ответил.

Добавьте в конец файла.

`server.js`, фрагмент:

```js
const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
```

`server.close()` перестаёт принимать новые соединения, закрывает простаивающие и ждёт, пока завершатся запросы в работе. После этого вызывается функция из аргумента.

Полный файл лежит в `examples/server.js`.

## Как сервер обрабатывает запрос

На каждый запрос `node:http` вызывает обработчик с двумя объектами. `req` - поток для чтения: метод, адрес и заголовки в нём уже есть, тело ещё идёт по сети. `res` - поток для записи.

Строка состояния и заголовки уходят клиенту раньше первого байта тела. После `res.writeHead()` или первой записи в `res` поменять код ответа нельзя. Поэтому `sendJson` сначала собирает тело целиком и только потом пишет заголовки: если `JSON.stringify` бросит ошибку, клиент получит `500`, а не половину ответа с кодом `200`.

Обработчик не возвращает ответ, он пишет его в `res`. Запрос, на который не вызвали `res.end()`, остаётся открытым, пока не сработает тайм-аут сервера. По умолчанию на получение запроса целиком отводится 300 секунд (`server.requestTimeout`), на заголовки - 60 секунд (`server.headersTimeout`).

Один процесс Node.js обслуживает все соединения в одном потоке. Пока обработчик ждёт `await`, поток свободен для других запросов. Синхронный код, например разбор очень большого JSON, занимает поток целиком, и остальные запросы ждут. Это вторая причина ограничивать размер тела.

## Справка

| API | Что делает | Появился | Изменения, важные для урока |
| --- | --- | --- | --- |
| `http.createServer([options][, requestListener])` | Создаёт сервер. Обработчик вызывается на каждый запрос. | v0.1.13 | v18.0.0: опции `requestTimeout`, `headersTimeout`, `keepAliveTimeout` |
| `server.listen(port[, callback])` | Начинает принимать соединения на порту. | v0.1.90 | - |
| `server.close([callback])` | Перестаёт принимать соединения и ждёт запросы в работе. | v0.1.90 | v19.0.0: закрывает простаивающие соединения |
| `server.requestTimeout` | Время на получение запроса целиком, в миллисекундах. | v14.11.0 | v18.0.0: по умолчанию 300 000 вместо «без ограничения» |
| `server.headersTimeout` | Время на получение заголовков, в миллисекундах. | v11.3.0, v10.14.0 | v19.4.0, v18.14.0: минимум из 60 000 и `requestTimeout` |
| `node --watch` | Перезапускает процесс при изменении файлов. | v18.11.0, v16.19.0 | v22.0.0, v20.13.0: стабилен |
| `url.parse()` | Старый разбор адреса. В новом коде не используется. | v0.1.25 | v24.0.0: устарел (DEP0169), замена - класс `URL` |

Источник: документация Node.js v26.14.0, страницы `http`, `cli`, `url`.

## Проверьте себя

1. Почему `content-length` считается через `Buffer.byteLength`, а не через `length` строки?
2. Что получит клиент, если из обработчика убрать `try` и запросить `/notes/7`?
3. В какой момент ответа ещё можно сменить код состояния, а в какой уже нет?
4. Зачем серверу ограничение на размер тела запроса? Назовите две причины.

## Домашняя работа

Добавьте в сервер заметок:

1. `PUT /notes/:id` - заменяет текст заметки. Несуществующая заметка даёт `404`, пустой `text` - `422`.
2. `GET /notes?q=хлеб` - возвращает заметки, в тексте которых есть подстрока. Параметр берётся из `searchParams` того же объекта `URL`.
3. Журнал запросов: одна строка в консоли на запрос с методом, путём, кодом ответа и временем обработки в миллисекундах. Время измеряется через `performance.now()`.
4. Ответ `415`, если у `POST` или `PUT` заголовок `content-type` не `application/json`.

Готово, когда каждый пункт проверен запросом `curl`, а после `Ctrl+C` процесс завершается с кодом 0.

## Источники

- [HTTP](https://nodejs.org/docs/latest-v26.x/api/http.html) - `createServer`, `server.close`, тайм-ауты.
- [URL](https://nodejs.org/docs/latest-v26.x/api/url.html) - класс `URL` и статус `url.parse()`.
- [Command-line API](https://nodejs.org/docs/latest-v26.x/api/cli.html#--watch) - флаг `--watch`.
- [Deprecated APIs, DEP0169](https://nodejs.org/docs/latest-v26.x/api/deprecations.html#DEP0169) - почему `url.parse()` не используется.
