# Node.js Backend Course

Курс по серверной разработке на JavaScript: от устройства Node.js до проектирования, защиты и развёртывания Express-приложений.

Основной стек:

- Node.js 26 LTS;
- ECMAScript Modules;
- Express 5;
- PostgreSQL и MongoDB;
- встроенный test runner `node:test`;
- OpenAPI 3.1;
- WebSocket и Socket.IO.

Материал рассчитан на разработчиков, которые уже знают основы JavaScript и хотят системно разобраться в backend-разработке.

## Как устроен курс

Каждый урок находится в отдельной ветке. В ветке лежат:

- `README.md` - текст урока: шаги или рецепты, объяснение, справка по API с версиями, вопросы для самопроверки, домашняя работа и ссылки на официальную документацию;
- `examples/` - запускаемый пример урока в конечном состоянии: `package.json`, `.env.example` с именами переменных среды и файлы кода;
- `.nvmrc` - версия Node.js для примеров (`26`);
- `.gitignore` - только если примеру он нужен.

Других файлов в ветке нет. Каждая ветка - самостоятельный учебный материал со своим полным примером: её `examples/` запускается без других веток, даже когда пример продолжается от урока к уроку.

## Быстрый старт

Понадобятся Git и Node.js 26 (версия в `.nvmrc` каждой ветки).

```bash
git clone https://github.com/eternalvision/node.js-course.git
cd node.js-course
git branch --all
git switch <имя-ветки>
```

Текст и команды урока находятся в `README.md` выбранной ветки, запускаемый код - в каталоге `examples/` той же ветки.

Для практики с PostgreSQL, MongoDB и SMTP потребуются соответствующие сервисы и переменные среды.

## Программа

### 1. Основы Node.js

| Урок | Содержание |
| --- | --- |
| [1. Введение в Node.js](https://github.com/eternalvision/node.js-course/tree/1.Введение-в-Node.js) | Среда выполнения, V8, цикл событий, модули CommonJS и ES, установка, отладка в VS Code и первый сервер |
| [2.1. CLI и npm](https://github.com/eternalvision/node.js-course/tree/2.1.Взаимодействие-с-средой-Node.js.-Менеджер-пакетов-npm) | REPL, команды npm, свой модуль, CRUD по JSON-файлу на util.parseArgs(), --env-file и node --run |
| [2.2. Асинхронность и события](https://github.com/eternalvision/node.js-course/tree/2.2.Блокирующие-и-неблокирующие-вызовы.-Работа-с-событиями.-Класс-EventEmitter) | Блокирующие и неблокирующие вызовы, колбэки, EventEmitter, events.once(), отмена через AbortSignal и журнал событий |
| [2.3. Возможности Node.js 26](https://github.com/eternalvision/node.js-course/tree/2.3.Современные-возможности-Node.js-24) | Рецепты: удаление типов, Permission Model, node:sqlite и встроенные Web API; у каждого API статус и версия |

### 2. Данные и ввод-вывод

| Урок | Содержание |
| --- | --- |
| [3.1. Buffer и потоки](https://github.com/eternalvision/node.js-course/tree/3.1.Использование-буферов,-потоков) | Buffer, четыре вида потоков, pipeline из node:stream/promises, обратное давление, большой файл и gzip |
| [3.2. Файлы и глобальные API](https://github.com/eternalvision/node.js-course/tree/3.2.Файлы.Глобальные-объекты) | node:fs/promises, fs.glob(), fsPromises.cp(), fs.rm(), таймеры, console, process и глобальные fetch, crypto, structuredClone и Temporal |

### 3. HTTP и тестирование

| Урок | Содержание |
| --- | --- |
| [4.1. HTTP-сервер](https://github.com/eternalvision/node.js-course/tree/4.1.Основы-веб-модуля.Создание-веб-сервера) | Сервер заметок на node:http: маршруты, тело запроса, коды состояния и остановка без обрыва запросов |
| [4.2. HTTP-клиент](https://github.com/eternalvision/node.js-course/tree/4.2.Создание-веб-клиента.Углубление-в-архитектуру) | Клиент на fetch для локального сервера заметок: тайм-аут через AbortSignal.timeout(), ошибки, клиент, сервер и слои |
| [4.3. Тестирование и диагностика](https://github.com/eternalvision/node.js-course/tree/4.3.Тестирование-диагностика-и-качество) | Тесты сервера заметок на node:test: снимки, таймеры, покрытие (экспериментально) и диагностика |

### 4. Базы данных

| Урок | Содержание |
| --- | --- |
| [5.1. PostgreSQL](https://github.com/eternalvision/node.js-course/tree/5.1.Введение-в-базы-данных.Практика-с-PostgreSQL) | Модели БД, DDL, DML и DCL, установка PostgreSQL, таблицы, CRUD через pg и параметризованные запросы |
| [5.2. Продвинутый SQL](https://github.com/eternalvision/node.js-course/tree/5.2.Расширенные-SQL-запросы.Многотабличные-базы-данных) | UNION, JOIN, агрегаты, подзапросы, индексы, транзакции через pool.connect() и план запроса |
| [5.3. MongoDB](https://github.com/eternalvision/node.js-course/tree/5.3.MongoDB-и-Нормализация) | Документы и коллекции, CRUD, нормальные формы 1-3, драйвер mongodb 7, Mongoose 9 и сервер MongoDB 8.0 |

### 5. Express 5

| Урок | Содержание |
| --- | --- |
| [6.1. Основы Express](https://github.com/eternalvision/node.js-course/tree/6.1.Введение-в-Express-Framework) | Express 5.3: первый сервер, middleware, маршруты, Router и обработка ошибок |
| [6.2. Маршрутизация](https://github.com/eternalvision/node.js-course/tree/6.2.Продвинутая-маршрутизация.Обработка-запросов-в-Express) | Синтаксис путей Express 5, req.params, req.query, express.json() и тело запроса |
| [6.3. Представления и конфигурация](https://github.com/eternalvision/node.js-course/tree/6.3.Шаблонизаторы.Генерация-динамического-контента.Переменные-среды) | express-handlebars 10: переменные, условия, циклы, частичные шаблоны, экранирование и переменные среды через --env-file |
| [6.4. Аутентификация](https://github.com/eternalvision/node.js-course/tree/6.4.Управление-сессиями-и-аутентификация) | express-session с хранилищем в MongoDB, JWT на jsonwebtoken и хеширование паролей через crypto.argon2() |
| [6.5. Доступ к данным](https://github.com/eternalvision/node.js-course/tree/6.5.Подключение-и-работа-с-базами-данных-в-Express) | Mongoose 9: подключение, схемы и модели, проверка входных данных через Joi 18 и CRUD |
| [6.6. Безопасность](https://github.com/eternalvision/node.js-course/tree/6.6.Безопасность-в-Express-приложениях) | Рецепты: проверка ввода, Helmet 8, ограничение частоты, защита от CSRF через Sec-Fetch-Site, хранение паролей и HTTPS локально |
| [6.7. Производительность](https://github.com/eternalvision/node.js-course/tree/6.7.Оптимизация-и-управление-производительностью) | Рецепты: кеш ответов своей функцией middleware, Cache-Control и ETag, compression и запуск нескольких процессов; скорость - только с измерением |
| [6.8. Production](https://github.com/eternalvision/node.js-course/tree/6.8.Развертывание.Масштабирование-Express-приложений.Документирование-через-Swagger) | OpenAPI 3.1 и swagger-ui-express, образ Docker на Node.js 26, остановка по SIGTERM и масштабирование |

### 6. Проектирование приложения

| Урок | Содержание |
| --- | --- |
| [7.1. Архитектура](https://github.com/eternalvision/node.js-course/tree/7.1.Создание-приложения-и-организация-структуры) | REST, методы HTTP, приложение project-manager на Express 5 и Mongoose 9: маршруты, обработчики и модели |
| [7.2. Авторизация](https://github.com/eternalvision/node.js-course/tree/7.2.Реализация-системы-аутентификации-и-авторизации) | Регистрация, вход, middleware проверки токена, смена пароля и удаление аккаунта |
| [7.3. Развёртывание](https://github.com/eternalvision/node.js-course/tree/7.3.Развертывание-Node.js-приложения-на-Amazon-Elastic-Beanstalk) | Платформа Node.js 26 на Amazon Linux 2023: аккаунт AWS и IAM, AWS CLI и EB CLI, eb init, create и deploy, журналы и удаление окружения |

### 7. Интеграции и real-time

| Урок | Содержание |
| --- | --- |
| [8. Электронная почта](https://github.com/eternalvision/node.js-course/tree/8.Почта.SendGrid.Nodemailer) | Nodemailer 10: SMTP, шаблоны, вложения, проверка через перехватчик maildev и ошибки отправки |
| [9. WebSocket](https://github.com/eternalvision/node.js-course/tree/9.Сокеты.WebSockets.Socket.io.Создание-простого-чата) | Сокеты, WebSocket и HTTP, чат на ws, чат на Socket.IO и проверка встроенным клиентом WebSocket |

## Принципы курса

- Сначала модель и устройство технологии, затем библиотека.
- Внешняя зависимость добавляется только тогда, когда она решает реальную задачу.
- Все входные данные считаются недоверенными.
- Ошибки, завершение процесса и деградация проектируются заранее.
- Производительность измеряется, а не угадывается.
- Официальная документация имеет приоритет перед статьями и видео.

## Основные источники

- [Node.js 26 API](https://nodejs.org/docs/latest-v26.x/api/)
- [Поддерживаемые версии Node.js](https://nodejs.org/en/about/previous-releases)
- [Express 5 API](https://expressjs.com/en/5x/api.html)
- [Express 5 migration guide](https://expressjs.com/en/guide/migrating-5.html)
- [PostgreSQL documentation](https://www.postgresql.org/docs/current/)
- [MongoDB documentation](https://www.mongodb.com/docs/)
- [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/)
- [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.1.html)

## Автор

[Sasha Priadchenko](https://www.linkedin.com/in/priadchenko/)
