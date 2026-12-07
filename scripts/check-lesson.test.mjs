import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';

const SCRIPT = resolve(import.meta.dirname, 'check-lesson.mjs');
const FIXTURES = resolve(import.meta.dirname, 'fixtures');

const check = (dir, extraArgs = []) => {
  const result = spawnSync(process.execPath, [SCRIPT, dir, ...extraArgs], { encoding: 'utf8' });
  const lines = result.stdout.split('\n').filter((line) => line !== '');
  return { status: result.status, lines, stdout: result.stdout, stderr: result.stderr };
};

const checkFixture = (name, extraArgs = []) => check(join(FIXTURES, name), extraArgs);

// Строка вывода: `<правило> <файл>:<строка> <сообщение>`.
const parse = (line) => {
  const match = line.match(/^(\S+) (\S+):(\d+) (.*)$/u);
  assert.ok(match, `строка вывода не по формату: ${line}`);
  return { rule: match[1], file: match[2], line: Number(match[3]), message: match[4] };
};

const hits = (result, rule) => result.lines.map(parse).filter((violation) => violation.rule === rule);

const CLEAN_README = readFileSync(join(FIXTURES, 'clean', 'README.md'), 'utf8');
const CLEAN_SERVER = readFileSync(join(FIXTURES, 'clean', 'examples', 'server.js'), 'utf8');

// Копия чистой фикстуры во временной папке с подменой README и файлов примера.
const checkVariant = async ({ readme = CLEAN_README, files = {}, remove = [] } = {}) => {
  const tmp = await mkdtemp(join(tmpdir(), 'check-lesson-'));
  try {
    await cp(join(FIXTURES, 'clean'), tmp, { recursive: true });
    await writeFile(join(tmp, 'README.md'), readme);
    for (const [name, content] of Object.entries(files)) await writeFile(join(tmp, 'examples', name), content);
    for (const name of remove) await rm(join(tmp, 'examples', name));
    return check(tmp);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
};

const insertBefore = (text, marker, addition) => {
  assert.ok(text.includes(marker), `в README нет «${marker}»`);
  return text.replace(marker, `${addition}\n${marker}`);
};

const assertFails = (result, rule) => {
  assert.equal(result.status, 1, `ожидался код 1, вывод:\n${result.stdout}${result.stderr}`);
  assert.ok(hits(result, rule).length > 0, `нет нарушений ${rule}, вывод:\n${result.stdout}`);
};

const assertRuleClean = (result, rule) => {
  assert.equal(hits(result, rule).length, 0, `лишние нарушения ${rule}:\n${result.stdout}`);
};

describe('чистая фикстура', () => {
  test('проходит все проверки с кодом 0 и пустым выводом', () => {
    const result = checkFixture('clean');
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stdout, '');
  });
});

describe('C01: состав вершины ветки', () => {
  test('лишний файл и .nvmrc не со значением 26 - нарушение', () => {
    const result = checkFixture('c01-bad');
    assertFails(result, 'C01');
    const messages = hits(result, 'C01');
    assert.ok(messages.some((v) => v.file === 'notes.txt'));
    assert.ok(messages.some((v) => v.file === '.nvmrc' && v.message.includes('24')));
  });

  test('чистая ветка - без нарушений', () => {
    assertRuleClean(checkFixture('clean'), 'C01');
  });
});

describe('C02: порядок разделов', () => {
  test('нет раздела объяснения и «Источники» стоят не на месте - нарушение', () => {
    const result = checkFixture('c02-bad');
    assertFails(result, 'C02');
    const messages = hits(result, 'C02').map((v) => v.message).join('\n');
    assert.match(messages, /нет раздела объяснения/);
    assert.match(messages, /«Источники» стоит раньше/);
  });

  test('второй абзац не строка о версии - нарушение', () => {
    assertFails(checkFixture('c02-no-version'), 'C02');
  });

  test('чистый урок - без нарушений', () => {
    assertRuleClean(checkFixture('clean'), 'C02');
  });
});

describe('C03: резюме и предупреждения', () => {
  test('длинное резюме из двух предложений, пять предупреждений - нарушение', () => {
    const result = checkFixture('c03-bad');
    assertFails(result, 'C03');
    const messages = hits(result, 'C03').map((v) => v.message).join('\n');
    assert.match(messages, /длиннее 25 слов/);
    assert.match(messages, /2 предложений/);
    assert.match(messages, /подряд/);
    assert.match(messages, /не больше 2/);
  });

  test('одно предложение до 25 слов и два предупреждения не подряд - чисто', () => {
    assertRuleClean(checkFixture('clean'), 'C03');
  });
});

describe('T03 и T02: список из docs/style.md', () => {
  test('оборот в прозе и в цитате-предупреждении - нарушение; в блоке кода и в обратных кавычках - нет', () => {
    const result = checkFixture('t03-bad');
    assertFails(result, 'T03');
    const found = hits(result, 'T03');
    assert.deepEqual(found.map((v) => v.line), [14, 33, 39]);
    assert.match(found[0].message, /позволяет/);
    assert.match(found[1].message, /легко/);
    // строка 39 - цитата-предупреждение: она проверяется как проза
    assert.match(found[2].message, /Данный/);
  });

  test('слово в блоке кода и в обратных кавычках не считается', () => {
    const result = checkFixture('clean');
    assertRuleClean(result, 'T03');
    assert.equal(result.stdout, '');
  });

  test('неиспользуемый вариант термина печатается как T02', () => {
    const result = checkFixture('t02-glossary');
    assertFails(result, 'T02');
  });

  test('список читается из файла, путь можно заменить через --style', () => {
    const defaultRun = checkFixture('style-override');
    assert.equal(defaultRun.status, 0, defaultRun.stdout);
    const custom = checkFixture('style-override', ['--style', join(FIXTURES, 'style-custom.md')]);
    assertFails(custom, 'T03');
    assert.match(custom.stdout, /X01/);
  });

  test('нечитаемый файл правил - код 2 и понятное сообщение', () => {
    const result = checkFixture('clean', ['--style', join(FIXTURES, 'нет-такого-файла.md')]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /не удалось прочитать/);
  });
});

describe('AC-06: границы кириллических слов', () => {
  test('«данный» отдельным словом - нарушение', () => {
    const result = checkFixture('boundary-violation');
    assertFails(result, 'T03');
    assert.match(hits(result, 'T03')[0].message, /Данный/);
  });

  test('«данный» внутри «данными» и «подданный» - не нарушение', () => {
    const result = checkFixture('boundary-clean');
    assert.equal(result.status, 0, result.stdout);
    assert.equal(result.stdout, '');
  });
});

describe('T04: тире, «Вы», точка в заголовке', () => {
  test('оба тире, «Вы» в середине предложения и точка в заголовке - нарушения', () => {
    const result = checkFixture('t04-bad');
    assertFails(result, 'T04');
    const messages = hits(result, 'T04').map((v) => v.message).join('\n');
    assert.match(messages, /«—»/);
    assert.match(messages, /«–»/);
    assert.match(messages, /«Вы» с прописной/);
    assert.match(messages, /заголовок оканчивается точкой/);
    // «Вы» в начале предложения не считается
    assert.equal(hits(result, 'T04').filter((v) => v.message.includes('«Вы»')).length, 1);
  });

  test('чистый урок - без нарушений', () => {
    assertRuleClean(checkFixture('clean'), 'T04');
  });
});

describe('K02: привязка блока кода к файлу', () => {
  test('блок не совпадает, фрагмент не найден, файла нет - нарушения', () => {
    const result = checkFixture('k02-mismatch');
    assertFails(result, 'K02');
    const messages = hits(result, 'K02').map((v) => v.message);
    assert.equal(messages.length, 3);
    assert.match(messages[0], /целиком/);
    assert.match(messages[1], /фрагмент/);
    assert.match(messages[2], /missing\.js/);
  });

  test('в уроке с шагами нет сверяемого блока и нет ссылки на файл - нарушение', () => {
    const result = checkFixture('k02-unbound');
    assertFails(result, 'K02');
    assert.match(hits(result, 'K02')[0].message, /нет сверяемого блока/);
  });

  test('сверяемые блоки совпадают с файлом - чисто', () => {
    const result = checkFixture('clean');
    assertRuleClean(result, 'K02');
  });

  test('ссылка на файл в examples/ в последнем шаге заменяет сверяемый блок', () => {
    const result = checkFixture('k02-link-only');
    assert.equal(result.status, 0, result.stdout);
  });
});

describe('K05a: секреты и .env', () => {
  test('адрес с паролем и process.env без .env.example - нарушения', () => {
    const result = checkFixture('k05a-bad');
    assertFails(result, 'K05a');
    const messages = hits(result, 'K05a').map((v) => v.message).join('\n');
    assert.match(messages, /логином и паролем/);
    assert.match(messages, /нет \.env\.example/);
  });

  test('файл .env в выгрузке - нарушение', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'check-lesson-'));
    try {
      await cp(join(FIXTURES, 'clean'), tmp, { recursive: true });
      await writeFile(join(tmp, 'examples', '.env'), 'PORT=3000\n');
      const result = check(tmp);
      assertFails(result, 'K05a');
      assert.ok(hits(result, 'K05a').some((v) => v.file === 'examples/.env'));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test('есть .env.example и нет адресов с паролем - чисто', () => {
    assertRuleClean(checkFixture('clean'), 'K05a');
  });
});

describe('K07: запрещённые пакеты', () => {
  test('axios, dotenv и nodemon в package.json - нарушения', () => {
    const result = checkFixture('k07-bad');
    assertFails(result, 'K07');
    const found = hits(result, 'K07');
    assert.deepEqual(found.map((v) => v.line), [7, 10, 11]);
    assert.ok(found.every((v) => v.file === 'examples/package.json'));
  });

  test('package.json без запрещённых пакетов - чисто', () => {
    assertRuleClean(checkFixture('clean'), 'K07');
  });
});

describe('AC-06: папка без README.md', () => {
  test('код 1 и понятное сообщение, без исключения', () => {
    const result = checkFixture('no-readme');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /C01 README\.md:1 в папке нет README\.md/);
    assert.equal(result.stderr, '');
  });
});

describe('AC-08: вид урока по тексту', () => {
  test('набор рецептов без шагов и без раздела объяснения проходит', () => {
    const result = checkFixture('recipe');
    assert.equal(result.status, 0, result.stdout);
  });

  test('урок без шагов и без рецептов не проходит', () => {
    const result = checkFixture('recipe-nothing');
    assertFails(result, 'C02');
    assert.match(hits(result, 'C02')[0].message, /ни шагов, ни рецептов/);
  });

  test('урок с шагами без раздела объяснения не проходит', () => {
    const result = checkFixture('c02-bad');
    assert.match(result.stdout, /нет раздела объяснения/);
  });
});

describe('AC-07: образец sample/ и README слоя 2026', () => {
  test('sample/ в составе D15 и с привязкой K02 завершается кодом 0', () => {
    const result = checkFixture('sample-d15');
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stdout, '');
  });

  test('README урока 4.1 слоя 2026 завершается кодом 1', () => {
    const result = checkFixture('lesson-4.1-2026');
    assert.equal(result.status, 1);
    // не только состав ветки: нарушает сам текст
    assertFails(result, 'C02');
    assertFails(result, 'T03');
    assertFails(result, 'T04');
  });
});

describe('запуск', () => {
  test('без аргументов - код 2 и подсказка', () => {
    const result = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /использование/);
  });

  test('несуществующая папка - код 2 и сообщение', () => {
    const result = check(join(FIXTURES, 'нет-такой-папки'));
    assert.equal(result.status, 2);
    assert.match(result.stderr, /нет/);
  });
});

describe('K02: отступ блока, ссылки на файлы', () => {
  test('блок с отступом внутри пункта списка сверяется без отступа', async () => {
    const indented = CLEAN_SERVER.trimEnd().split('\n').map((line) => (line === '' ? '' : `   ${line}`)).join('\n');
    const addition = `1. Весь файл:\n\n   \`server.js\`, целиком:\n\n   \`\`\`js\n${indented}\n   \`\`\`\n`;
    const result = await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', addition) });
    assert.equal(result.status, 0, result.stdout);
  });

  test('ссылка на несуществующий файл в examples/ - нарушение', async () => {
    const readme = insertBefore(CLEAN_README, '## Как сервер отвечает', 'Подробности: [код](examples/missing.js).\n');
    const result = await checkVariant({ readme });
    assertFails(result, 'K02');
    assert.match(hits(result, 'K02')[0].message, /missing\.js: файла нет/);
  });

  test('ссылка на несуществующий файл не заменяет сверяемый блок', async () => {
    const readme = insertBefore(CLEAN_README, '## Как сервер отвечает', 'Подробности: [код](examples/missing.js).\n')
      .replaceAll('`server.js`, целиком:', 'Код:')
      .replaceAll('`server.js`, фрагмент:', 'Код:');
    const result = await checkVariant({ readme });
    assert.ok(hits(result, 'K02').some((v) => /нет сверяемого блока/.test(v.message)));
  });
});

describe('K05a: способы читать переменные среды и адреса', () => {
  const withoutExample = { remove: ['.env.example'] };

  test('import { env } из node:process без .env.example - нарушение', async () => {
    const result = await checkVariant({
      ...withoutExample,
      files: { 'db.js': "import { env } from 'node:process';\n\nexport const port = env.PORT;\n" },
    });
    assert.ok(hits(result, 'K05a').some((v) => v.file === 'examples/db.js'), result.stdout);
  });

  test('многострочный import { loadEnvFile } и process.loadEnvFile - нарушения', async () => {
    const result = await checkVariant({
      ...withoutExample,
      files: {
        'a.js': "import {\n  loadEnvFile,\n} from 'node:process';\n\nloadEnvFile();\n",
        'b.js': "import process from 'node:process';\n\nprocess.loadEnvFile();\n",
      },
    });
    const files = hits(result, 'K05a').map((v) => v.file);
    assert.ok(files.includes('examples/a.js'), result.stdout);
    assert.ok(files.includes('examples/b.js'), result.stdout);
  });

  test('с .env.example те же импорты не нарушают', async () => {
    const result = await checkVariant({
      files: { 'db.js': "import { env } from 'node:process';\n\nexport const port = env.PORT;\n" },
    });
    assert.equal(result.status, 0, result.stdout);
  });

  test('адрес с пустым логином и паролем - нарушение', async () => {
    const result = await checkVariant({ files: { 'cache.js': "export const url = 'redis://:secret@localhost:6379';\n" } });
    assert.ok(hits(result, 'K05a').some((v) => v.file === 'examples/cache.js' && /паролем/.test(v.message)), result.stdout);
  });
});

describe('C03: предупреждения и резюме', () => {
  const FIRST = '> Внимание. Порт задаётся переменной `PORT`, иначе сервер слушает порт 3000.';
  const SECOND = '> Внимание. Без `res.end()` запрос остаётся открытым до тайм-аута.';

  test('формы «**Внимание**.» и «**Внимание.**» тоже предупреждения', async () => {
    const readme = CLEAN_README.replace(FIRST, '> **Внимание**. Первое.')
      .replace(SECOND, '> **Внимание.** Второе.\n\nОбычный абзац.\n\n> Внимание. Третье.');
    const result = await checkVariant({ readme });
    assertFails(result, 'C03');
    assert.match(hits(result, 'C03')[0].message, /предупреждений «Внимание\.» 3/);
  });

  test('обычная цитата между двумя предупреждениями их разделяет', async () => {
    const readme = CLEAN_README.replace(FIRST, `${FIRST}\n\n> Обычная цитата без предупреждения.\n\n> Внимание. Вторая.`)
      .replace(SECOND, 'Заголовки уходят раньше тела.');
    const result = await checkVariant({ readme });
    assertRuleClean(result, 'C03');
  });

  test('два предупреждения подряд через пустую строку - нарушение', async () => {
    const readme = CLEAN_README.replace(FIRST, `${FIRST}\n\n> Внимание. Вторая.`).replace(SECOND, 'Заголовки уходят раньше тела.');
    const result = await checkVariant({ readme });
    assert.match(hits(result, 'C03').map((v) => v.message).join('\n'), /подряд/);
  });

  test('«т. е.», «т. д.», «и др.» и точки в обратных кавычках не делят резюме', async () => {
    const summary = 'Сервер на `node:http`, т. е. без Express, отвечает на запросы к `v26.x.x`, `/` и т. д. и др.';
    const readme = CLEAN_README.replace(/^Сервер из одного файла.*$/m, summary);
    assert.ok(readme.includes(summary));
    const result = await checkVariant({ readme });
    assertRuleClean(result, 'C03');
  });

  test('без сокращений то же резюме из двух предложений - нарушение', async () => {
    const readme = CLEAN_README.replace(/^Сервер из одного файла.*$/m, 'Сервер на `node:http` отвечает. Он слушает порт.');
    assertFails(await checkVariant({ readme }), 'C03');
  });
});

describe('C02: лишние и повторные разделы', () => {
  test('раздел перед «Что понадобится» - нарушение', async () => {
    const readme = insertBefore(CLEAN_README, '## Что понадобится', '## Введение\n\nТекст.\n');
    const result = await checkVariant({ readme });
    assertFails(result, 'C02');
    assert.match(hits(result, 'C02')[0].message, /«Введение» стоит перед «Что понадобится»/);
  });

  test('повторный обязательный раздел - нарушение', async () => {
    const result = await checkVariant({ readme: `${CLEAN_README}\n## Источники\n\n- Ещё раз.\n` });
    assertFails(result, 'C02');
    assert.match(hits(result, 'C02')[0].message, /«Источники» повторяется/);
  });
});

describe('разметка: ограждения, цитаты, CRLF', () => {
  test('ограждение в цитате - код: проза внутри не проверяется', async () => {
    const quoted = '> ```bash\n> curl -i http://localhost:3000/ легко — просто\n> ```\n';
    const result = await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', quoted) });
    assert.equal(result.status, 0, result.stdout);
  });

  test('ограждение ~~~ и заголовок внутри блока кода', async () => {
    const block = '~~~text\n## Шаг 9. Лишний.\nлегко — просто\nВы пишете\n~~~\n';
    const result = await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', block) });
    assert.equal(result.status, 0, result.stdout);
  });

  test('ограждение из четырёх обратных кавычек с тремя внутри', async () => {
    const block = '````md\n```js\nлегко\n```\n## Справка\n````\n';
    const result = await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', block) });
    assert.equal(result.status, 0, result.stdout);
  });

  test('короткое ограждение не закрывает длинное', async () => {
    const block = '````md\n```\nлегко\n````\n';
    const bad = insertBefore(CLEAN_README, '## Как сервер отвечает', '````md\n```\n````\nлегко проверить\n');
    assert.equal((await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', block) })).status, 0);
    assertFails(await checkVariant({ readme: bad }), 'T03');
  });

  test('README с переводами строк CRLF проходит так же, как с LF', async () => {
    const result = await checkVariant({ readme: CLEAN_README.replaceAll('\n', '\r\n') });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(result.stdout, '');
  });
});

describe('T04 и список: «Вам», «Вас», «Ваш» и причастия', () => {
  test('«Вам», «Вас», «Ваш» с прописной в середине предложения - нарушения', async () => {
    const text = 'Сервер отвечает. Тогда Вам нужен другой терминал, а Вас ждёт ответ и Ваш запрос пройдёт.\n';
    const result = await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', text) });
    const messages = hits(result, 'T04').map((v) => v.message).join('\n');
    assert.match(messages, /«Вам»/);
    assert.match(messages, /«Вас»/);
    assert.match(messages, /«Ваш»/);
  });

  test('в начале перенесённой строки: после точки - начало предложения, без точки - середина', async () => {
    const text = 'Проверьте порт.\nВам нужен другой терминал, потому что\nВас ждёт ответ.\n';
    const result = await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', text) });
    const found = hits(result, 'T04');
    assert.equal(found.length, 1, result.stdout);
    assert.match(found[0].message, /«Вас»/);
  });

  test('«Вы» в начале предложения не нарушение', async () => {
    const text = 'Запрос не прошёл. Вы видите ошибку в консоли.\n';
    const result = await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', text) });
    assertRuleClean(result, 'T04');
  });

  test('формы «производится», «производились», «являющийся», «осуществляющий» - нарушения', async () => {
    const text = 'Запись производится сервером. Вызовы производились раньше. Узел, являющийся входом, и вызов, осуществляющий запись.\n';
    const result = await checkVariant({ readme: insertBefore(CLEAN_README, '## Как сервер отвечает', text) });
    const words = hits(result, 'T03').map((v) => v.message.match(/«(.*)»/)[1].toLowerCase());
    assert.deepEqual(words.sort(), ['осуществляющий', 'производились', 'производится', 'являющийся']);
  });
});
