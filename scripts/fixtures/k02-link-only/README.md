# 1.1. Пример урока на `node:http`

Сервер из одного файла на встроенном модуле `node:http`, который отвечает на запрос текстом.

Проверено на Node.js 26.14.0. Все API урока стабильны в Node.js 26.

## Что понадобится

- Node.js 26.
- `curl`.

## Шаг 1. Сервер, который отвечает

Создайте файл сервера.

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

Полный файл - [server.js](examples/server.js).

## Как сервер отвечает

Обработчик получает `req` и `res`. Заголовки уходят раньше тела, поэтому код ответа нельзя поменять после первой записи.

> Внимание. Без `res.end()` запрос остаётся открытым до тайм-аута.

## Справка

| API | Что делает | Появился |
| --- | --- | --- |
| `http.createServer()` | Создаёт сервер. | v0.1.13 |

Источник: документация Node.js v26.14.0, страница `http`.

## Проверьте себя

1. Почему код ответа нельзя поменять после первой записи?
2. Что произойдёт без `res.end()`?
3. Откуда сервер берёт порт?

## Домашняя работа

Добавьте в сервер маршрут `GET /health`, который отвечает `200` и текстом `ok`.

Готово, когда `curl -i http://localhost:3000/health` показывает `200`.

## Источники

- [HTTP](https://nodejs.org/docs/latest-v26.x/api/http.html) - `createServer`.
