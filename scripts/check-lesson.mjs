#!/usr/bin/env node
// Проверка папки урока: каркас, запрещённые обороты, привязка кода, секреты, пакеты.
// Использование: node scripts/check-lesson.mjs <папка> [--style <docs/style.md>]
// Вывод: строки `<правило> <файл>:<строка> <сообщение>`. Код 1 - есть нарушения, 0 - нет, 2 - ошибка запуска.
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

const SCRIPT_DIR = import.meta.dirname;
const DEFAULT_STYLE = resolve(SCRIPT_DIR, '..', 'docs', 'style.md');
const SKIP_DIRS = new Set(['node_modules', '.git']);
const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts']);
const ALLOWED_TOP = new Set(['README.md', '.nvmrc', '.gitignore', 'examples']);
const BANNED_PACKAGES = new Set([
  'csurf', 'apicache', 'passport', 'passport-jwt', 'pg-promise', 'node-session', 'moment',
  'body-parser', 'uuid', 'axios', 'dotenv', 'nodemon', 'commander', 'bcrypt', 'bcryptjs',
  'fs', 'https', 'path',
]);
// Чтение переменных среды: process.env, process.loadEnvFile, import { env } / { loadEnvFile } из node:process.
const READS_ENV = /\bprocess\.(?:env|loadEnvFile)\b|\bloadEnvFile\s*\(|import\s*\{[^}]*\b(?:env|loadEnvFile)\b[^}]*\}\s*from\s*['"](?:node:)?process['"]/;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const FIXED_HEADINGS = {
  needs: 'Что понадобится',
  reference: 'Справка',
  quiz: 'Проверьте себя',
  homework: 'Домашняя работа',
  sources: 'Источники',
};
const MAX_SUMMARY_WORDS = 25;
const MAX_WARNINGS = 2;
// «т. е.», «т. д.», «т. п.», «т. к.», «и др.», «и пр.»: точка в них не конец предложения.
const ABBREVIATIONS = /(?<![\p{L}\p{N}])(т)\.\s?([едпк])\.|(?<![\p{L}\p{N}])(и)\s(др|пр)\./giu;

class ConfigError extends Error {}

const makeViolation = (rule, file, line, message) => ({ rule, file, line, message });

const isTextBuffer = (buffer) => buffer.length < 2_000_000 && !buffer.includes(0);

const walk = async (root, dir = root) => {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(root, full)));
    else files.push(full);
  }
  return files;
};

const toPosix = (path) => path.split(sep).join('/');

// Разбор списка регулярных выражений из docs/style.md (блок regex-list).
const loadPatterns = async (stylePath) => {
  let text;
  try {
    text = await readFile(stylePath, 'utf8');
  } catch {
    throw new ConfigError(`не удалось прочитать ${stylePath}`);
  }
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^```regex-list\s*$/.test(line));
  if (start === -1) throw new ConfigError(`в ${stylePath} нет блока regex-list`);
  const patterns = [];
  for (let i = start + 1; i < lines.length && !/^```\s*$/.test(lines[i]); i += 1) {
    const raw = lines[i].trim();
    if (raw === '' || raw.startsWith('#')) continue;
    const match = raw.match(/^(\S+)\s+\/(.+)\/([a-z]*)$/u);
    if (!match) throw new ConfigError(`${stylePath}:${i + 1} строка списка не разобрана`);
    const [, id, source, flags] = match;
    if (!flags.includes('u')) throw new ConfigError(`${stylePath}:${i + 1} у выражения нет флага u`);
    try {
      patterns.push({ id, regex: new RegExp(source, flags.includes('g') ? flags : `${flags}g`) });
    } catch (error) {
      throw new ConfigError(`${stylePath}:${i + 1} выражение не компилируется: ${error.message}`);
    }
  }
  if (patterns.length === 0) throw new ConfigError(`блок regex-list в ${stylePath} пуст`);
  return patterns;
};

// Разметка README: какие строки внутри блоков кода и где эти блоки.
// Ограждение может стоять в цитате (`> ```) и с отступом (внутри пункта списка).
const FENCE = /^(\s*(?:>\s?)*\s*)(`{3,}|~{3,})(.*)$/;
const QUOTE_LINE = /^\s*>/;

const parseBlocks = (lines) => {
  const inCode = new Array(lines.length).fill(false);
  const quotedCode = new Array(lines.length).fill(false);
  const blocks = [];
  let open = null;
  const mark = (index) => {
    inCode[index] = true;
    quotedCode[index] = open.quoted;
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = line.match(FENCE);
    if (open) {
      if (open.quoted && !QUOTE_LINE.test(line)) {
        // цитата кончилась без закрывающего ограждения
        open.endIndex = index - 1;
        blocks.push(open);
        open = null;
        index -= 1;
        continue;
      }
      mark(index);
      const closes = match && match[2][0] === open.char && match[2].length >= open.length && match[3].trim() === '';
      if (closes) {
        open.endIndex = index;
        blocks.push(open);
        open = null;
      }
    } else if (match) {
      const prefix = match[1];
      open = {
        char: match[2][0],
        length: match[2].length,
        startIndex: index,
        endIndex: lines.length - 1,
        quoted: prefix.includes('>'),
        indent: prefix.replace(/>/g, '').length,
      };
      mark(index);
    }
  }
  if (open) blocks.push(open);
  return { inCode, quotedCode, blocks };
};

// Строка блока без отступа ограждения или без знака цитаты, как в CommonMark.
const stripBlockLine = (line, block) =>
  block.quoted
    ? line.replace(/^\s*>\s?/, '')
    : line.replace(new RegExp(`^ {0,${block.indent}}`), '');

// Прозой считается всё вне блоков кода и вне обратных кавычек; адреса ссылок тоже не проза.
const maskInline = (line) =>
  line
    .replace(/(`+)(?!`)(.+?)(?<!`)\1(?!`)/g, (m) => ' '.repeat(m.length))
    .replace(/\]\([^)]*\)/g, (m) => `](${' '.repeat(m.length - 3)})`)
    .replace(/https?:\/\/\S+/g, (m) => ' '.repeat(m.length));

const normalizeLines = (text) => text.replace(/\r\n/g, '\n').split('\n').map((line) => line.trimEnd());

const trimTrailingBlank = (lines) => {
  const copy = [...lines];
  while (copy.length > 0 && copy[copy.length - 1] === '') copy.pop();
  return copy;
};

const findSubsequence = (haystack, needle) => {
  if (needle.length === 0) return false;
  for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    if (needle.every((line, offset) => haystack[i + offset] === line)) return true;
  }
  return false;
};

// C01: состав вершины ветки.
const checkComposition = async (root) => {
  const violations = [];
  const entries = await readdir(root, { withFileTypes: true });
  const names = new Set(entries.map((entry) => entry.name));
  for (const entry of entries) {
    if (!ALLOWED_TOP.has(entry.name)) {
      violations.push(makeViolation('C01', entry.name, 1, 'лишний файл в вершине ветки: разрешены README.md, examples/, .nvmrc, .gitignore'));
    }
  }
  if (!names.has('README.md')) {
    violations.push(makeViolation('C01', 'README.md', 1, 'в папке нет README.md: проверять нечего'));
  }
  if (!names.has('examples') || !entries.find((entry) => entry.name === 'examples').isDirectory()) {
    violations.push(makeViolation('C01', 'examples', 1, 'нет папки examples/'));
  }
  if (!names.has('.nvmrc')) {
    violations.push(makeViolation('C01', '.nvmrc', 1, 'нет файла .nvmrc'));
  } else {
    const value = (await readFile(join(root, '.nvmrc'), 'utf8')).trim();
    if (value !== '26') violations.push(makeViolation('C01', '.nvmrc', 1, `в .nvmrc стоит «${value}», нужно 26`));
  }
  return violations;
};

const headingsOf = (lines, inCode) => {
  const headings = [];
  lines.forEach((line, index) => {
    if (inCode[index]) return;
    const match = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (match) headings.push({ level: match[1].length, title: match[2].trim(), line: index + 1, index });
  });
  return headings;
};

// Первый абзац после заголовка и следующий за ним: резюме и строка о версии.
const paragraphsAfterTitle = (lines, inCode, titleIndex) => {
  const paragraphs = [];
  let i = titleIndex + 1;
  while (paragraphs.length < 2 && i < lines.length) {
    while (i < lines.length && lines[i].trim() === '') i += 1;
    if (i >= lines.length || inCode[i] || /^#{1,6}\s/.test(lines[i])) break;
    const startIndex = i;
    const parts = [];
    while (i < lines.length && lines[i].trim() !== '' && !inCode[i] && !/^#{1,6}\s/.test(lines[i])) {
      parts.push(lines[i].trim());
      i += 1;
    }
    paragraphs.push({ text: parts.join(' '), line: startIndex + 1 });
  }
  return paragraphs;
};

// C02: порядок разделов.
const checkStructure = (lines, inCode, headings) => {
  const violations = [];
  const file = 'README.md';
  const h1 = headings.find((heading) => heading.level === 1);
  const firstContent = lines.findIndex((line) => line.trim() !== '');
  if (!h1 || h1.index !== firstContent) {
    violations.push(makeViolation('C02', file, 1, 'README не начинается с заголовка первого уровня'));
  }
  const paragraphs = h1 ? paragraphsAfterTitle(lines, inCode, h1.index) : [];
  const versionLine = paragraphs[1];
  if (paragraphs.length < 2) {
    violations.push(makeViolation('C02', file, h1 ? h1.line : 1, 'после заголовка нет резюме и строки о версии'));
  } else if (!/Проверено на Node\.js 26\.\d+\.\d+/.test(versionLine.text)) {
    violations.push(makeViolation('C02', file, versionLine.line, 'второй абзац - не строка о версии («Проверено на Node.js 26.x.y.»)'));
  }

  const h2 = headings.filter((heading) => heading.level === 2).map((heading) => ({
    ...heading,
    isStep: /^Шаг\s+\d+\./.test(heading.title),
  }));
  const fixed = {};
  for (const [key, title] of Object.entries(FIXED_HEADINGS)) {
    fixed[key] = h2.find((heading) => heading.title === title);
    if (!fixed[key]) violations.push(makeViolation('C02', file, 1, `нет раздела «${title}»`));
  }
  for (const title of Object.values(FIXED_HEADINGS)) {
    for (const duplicate of h2.filter((heading) => heading.title === title).slice(1)) {
      violations.push(makeViolation('C02', file, duplicate.line, `раздел «${title}» повторяется`));
    }
  }
  if (fixed.needs) {
    for (const early of h2.filter((heading) => heading.index < fixed.needs.index)) {
      violations.push(makeViolation('C02', file, early.line, `раздел «${early.title}» стоит перед «Что понадобится»`));
    }
  }
  const present = ['needs', 'reference', 'quiz', 'homework', 'sources'].filter((key) => fixed[key]);
  for (let i = 1; i < present.length; i += 1) {
    const previous = fixed[present[i - 1]];
    const current = fixed[present[i]];
    if (current.index < previous.index) {
      violations.push(makeViolation('C02', file, current.line, `раздел «${current.title}» стоит раньше раздела «${previous.title}»`));
    }
  }

  const steps = h2.filter((heading) => heading.isStep);
  const isRecipeLesson = steps.length === 0;
  if (fixed.needs && fixed.reference) {
    const between = h2.filter((heading) => heading.index > fixed.needs.index && heading.index < fixed.reference.index);
    const lastStepIndex = steps.length > 0 ? Math.max(...steps.map((step) => step.index)) : -1;
    if (isRecipeLesson) {
      if (between.length === 0) violations.push(makeViolation('C02', file, fixed.needs.line, 'между «Что понадобится» и «Справкой» нет ни шагов, ни рецептов'));
    } else {
      const outside = steps.filter((step) => step.index > fixed.reference.index);
      for (const step of outside) {
        violations.push(makeViolation('C02', file, step.line, 'шаг стоит после «Справки»'));
      }
      const firstStepIndex = Math.min(...steps.map((step) => step.index));
      for (const heading of between) {
        if (!heading.isStep && heading.index < lastStepIndex) {
          const where = heading.index < firstStepIndex ? 'перед первым шагом' : 'между шагами';
          violations.push(makeViolation('C02', file, heading.line, `раздел «${heading.title}» стоит ${where}`));
        }
      }
      const explanation = between.filter((heading) => !heading.isStep && heading.index > lastStepIndex);
      if (explanation.length === 0) {
        violations.push(makeViolation('C02', file, fixed.reference.line, 'между последним шагом и «Справкой» нет раздела объяснения'));
      }
    }
  }
  return { violations, steps, isRecipeLesson };
};

const countWords = (text) =>
  text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;

const WARNING = /^(?:\*\*Внимание\*\*\.|\*\*Внимание\.\*\*|Внимание\.)/;

// Предупреждения L10: цитата с первым словом «Внимание.». Подряд - когда между ними нет ничего, кроме пустых строк.
// Цитата без «Внимание.» между двумя предупреждениями их разделяет.
const findWarnings = (lines, inCode, quotedCode) => {
  const warnings = [];
  let seenWarning = false;
  let contentSince = false;
  let runActive = false;
  let runHasWarning = false;
  const endRun = () => {
    if (runActive && !runHasWarning) contentSince = true;
    runActive = false;
    runHasWarning = false;
  };
  lines.forEach((line, index) => {
    const isQuote = QUOTE_LINE.test(line) && (!inCode[index] || quotedCode[index]);
    if (isQuote) {
      runActive = true;
      if (WARNING.test(line.replace(/^\s*>\s?/, '').trimStart())) {
        warnings.push({ line: index + 1, consecutive: seenWarning && !contentSince });
        seenWarning = true;
        contentSince = false;
        runHasWarning = true;
      }
    } else {
      endRun();
      if (line.trim() !== '') contentSince = true;
    }
  });
  endRun();
  return warnings;
};

// C03: резюме и предупреждения.
const checkSummaryAndWarnings = (lines, inCode, quotedCode, headings) => {
  const violations = [];
  const file = 'README.md';
  const h1 = headings.find((heading) => heading.level === 1);
  if (h1) {
    const [summary] = paragraphsAfterTitle(lines, inCode, h1.index);
    if (summary) {
      const plain = summary.text
        .replace(/(`+)(?!`)(.+?)(?<!`)\1(?!`)/g, 'код')
        .replace(ABBREVIATIONS, (_, a, b, c, d) => (a ? `${a}${b}` : `${c} ${d}`))
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*_]/g, '');
      const words = countWords(plain);
      const sentences = (plain.match(/[.!?…]+(?=\s|$)/g) ?? []).length;
      if (words > MAX_SUMMARY_WORDS) {
        violations.push(makeViolation('C03', file, summary.line, `резюме длиннее ${MAX_SUMMARY_WORDS} слов: ${words}`));
      }
      if (sentences > 1) {
        violations.push(makeViolation('C03', file, summary.line, `резюме из ${sentences} предложений, нужно одно`));
      }
    }
  }

  const warnings = findWarnings(lines, inCode, quotedCode);
  if (warnings.length > MAX_WARNINGS) {
    violations.push(makeViolation('C03', file, warnings[MAX_WARNINGS].line, `предупреждений «Внимание.» ${warnings.length}, не больше ${MAX_WARNINGS}`));
  }
  for (const warning of warnings) {
    if (warning.consecutive) {
      violations.push(makeViolation('C03', file, warning.line, 'два предупреждения подряд'));
    }
  }
  return violations;
};

const CAPITAL_YOU = /(?<![\p{L}\p{N}_])(?:Вы|Вам|Вас|Вами|Ваш(?:а|е|и|его|ему|им|ем|ей|у|их|ими)?)(?![\p{L}\p{N}_])/gu;
const SENTENCE_END = /[.!?…][*_)»"]*$/;

// Слово стоит в начале предложения: после точки, после маркера списка или заголовка,
// а в начале перенесённой строки абзаца - если предыдущая строка кончилась точкой.
const isSentenceStart = (proseLines, index, column) => {
  const prefix = proseLines[index].slice(0, column);
  if (SENTENCE_END.test(prefix.trimEnd())) return true;
  const rest = prefix.replace(/^\s*(?:>\s*)*/, '');
  const marker = rest.match(/^(?:#{1,6}|[-*+]|\d+[.)]|\|)\s/);
  if (marker) return rest.slice(marker[0].length).replace(/[\s*_|]/g, '') === '';
  if (rest.replace(/[\s*_]/g, '') !== '') return false;
  const previous = index > 0 ? proseLines[index - 1] : null;
  if (previous === null || previous === undefined) return true;
  const previousText = previous.replace(/^\s*(?:>\s*)*/, '').trim();
  if (previousText === '' || /^#{1,6}\s/.test(previousText) || previousText.startsWith('|')) return true;
  return SENTENCE_END.test(previousText);
};

// T03, T02 (список из style.md) и T04: проза.
const checkProse = (lines, inCode, patterns) => {
  const violations = [];
  const file = 'README.md';
  const proseLines = lines.map((line, index) => (inCode[index] ? null : maskInline(line)));
  proseLines.forEach((prose, index) => {
    if (prose === null) return;
    const lineNumber = index + 1;

    for (const { id, regex } of patterns) {
      regex.lastIndex = 0;
      for (const match of prose.matchAll(regex)) {
        const rule = id === 'R11' ? 'T02' : 'T03';
        violations.push(makeViolation(rule, file, lineNumber, `${id}: запрещённый оборот «${match[0].trim()}»`));
      }
    }

    for (const match of prose.matchAll(/[—–]/g)) {
      violations.push(makeViolation('T04', file, lineNumber, `тире «${match[0]}» вместо дефиса`));
    }
    for (const match of prose.matchAll(CAPITAL_YOU)) {
      if (!isSentenceStart(proseLines, index, match.index)) {
        violations.push(makeViolation('T04', file, lineNumber, `«${match[0]}» с прописной в середине предложения`));
      }
    }
    const heading = prose.match(/^#{1,6}\s+(.*?)\s*$/);
    if (heading && heading[1].endsWith('.')) {
      violations.push(makeViolation('T04', file, lineNumber, 'заголовок оканчивается точкой'));
    }
  });
  return violations;
};

const BINDING = /^`([^`]+)`,\s*(целиком|фрагмент):\s*$/;
const EXAMPLES_REFERENCE = /(?:\]\(\.?\/?|`)examples\/([^\s)`#]+)/g;

const exists = async (path) => {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
};

// K02: сверка блоков с файлами examples/.
const checkBinding = async (root, lines, inCode, blocks, steps, isRecipeLesson, headings) => {
  const violations = [];
  const file = 'README.md';
  let bound = 0;

  const blockStartingAt = new Map(blocks.map((block) => [block.startIndex, block]));

  const bindingLines = [];
  lines.forEach((line, index) => {
    if (!inCode[index] && BINDING.test(line.trim())) bindingLines.push(index);
  });

  for (const index of bindingLines) {
    const [, rawName, mode] = lines[index].trim().match(BINDING);
    const name = rawName.replace(/^\.?\/?examples\//, '');
    let next = index + 1;
    while (next < lines.length && lines[next].trim() === '') next += 1;
    const block = blockStartingAt.get(next);
    if (!block) {
      violations.push(makeViolation('K02', file, index + 1, `после строки «${rawName}, ${mode}:» нет блока кода`));
      continue;
    }
    bound += 1;
    const target = resolve(root, 'examples', name);
    const inside = relative(resolve(root, 'examples'), target);
    let fileText;
    try {
      if (inside.startsWith('..')) throw new Error('вне examples');
      fileText = await readFile(target, 'utf8');
    } catch {
      violations.push(makeViolation('K02', file, block.startIndex + 1, `файла examples/${name} нет`));
      continue;
    }
    const blockLines = trimTrailingBlank(
      normalizeLines(lines.slice(block.startIndex + 1, block.endIndex).map((line) => stripBlockLine(line, block)).join('\n')),
    );
    const fileLines = trimTrailingBlank(normalizeLines(fileText));
    if (mode === 'целиком') {
      const same = blockLines.length === fileLines.length && blockLines.every((line, i) => line === fileLines[i]);
      if (!same) violations.push(makeViolation('K02', file, block.startIndex + 1, `блок не совпадает с examples/${name} целиком`));
    } else if (!findSubsequence(fileLines, blockLines)) {
      violations.push(makeViolation('K02', file, block.startIndex + 1, `блок не найден в examples/${name} как непрерывный фрагмент`));
    }
  }

  // ссылки на файлы examples/ в прозе: файл должен существовать
  const referencesByLine = new Map();
  for (let i = 0; i < lines.length; i += 1) {
    if (inCode[i]) continue;
    for (const match of lines[i].matchAll(EXAMPLES_REFERENCE)) {
      const name = match[1].replace(/[.,:;]+$/, '');
      const present = await exists(resolve(root, 'examples', name));
      if (!present) violations.push(makeViolation('K02', file, i + 1, `ссылка на examples/${name}: файла нет`));
      referencesByLine.set(i, [...(referencesByLine.get(i) ?? []), present]);
    }
  }

  if (!isRecipeLesson && bound === 0) {
    const h2 = headings.filter((heading) => heading.level === 2);
    const lastStep = steps[steps.length - 1];
    const nextHeading = h2.find((heading) => heading.index > lastStep.index);
    const end = nextHeading ? nextHeading.index : lines.length;
    let linked = false;
    for (let i = lastStep.index; i < end; i += 1) {
      if ((referencesByLine.get(i) ?? []).includes(true)) linked = true;
    }
    if (!linked) {
      violations.push(makeViolation('K02', file, lastStep.line, 'нет сверяемого блока («`файл`, целиком:» или «фрагмент:») и нет ссылки на существующий файл в examples/ в последнем шаге'));
    }
  }
  return violations;
};

// K05a: секреты и .env.
const checkSecrets = async (root, files) => {
  const violations = [];
  const examplesRoot = join(root, 'examples');
  const exampleEnvDirs = new Set();
  for (const full of files) {
    if (full.endsWith(`${sep}.env.example`)) exampleEnvDirs.add(dirname(full));
  }
  for (const full of files) {
    const rel = toPosix(relative(root, full));
    const base = full.split(sep).pop();
    if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
      violations.push(makeViolation('K05a', rel, 1, 'файл с переменными среды не должен лежать в ветке: оставьте только .env.example'));
    }
    let buffer;
    try {
      buffer = await readFile(full);
    } catch {
      continue;
    }
    if (!isTextBuffer(buffer)) continue;
    const text = buffer.toString('utf8');
    const fileLines = text.split('\n');
    fileLines.forEach((line, index) => {
      if (/:\/\/[^\s/:@'"`${}]*:[^\s/@'"`${}]+@/.test(line)) {
        violations.push(makeViolation('K05a', rel, index + 1, 'в тексте адрес с логином и паролем (://user:pass@)'));
      }
    });
    const ext = base.includes('.') ? `.${base.split('.').pop()}` : '';
    if (full.startsWith(examplesRoot + sep) && CODE_EXTENSIONS.has(ext)) {
      const envMatch = text.match(READS_ENV);
      if (envMatch) {
        const lineIndex = text.slice(0, envMatch.index).split('\n').length - 1;
        let dir = dirname(full);
        let found = false;
        while (dir.startsWith(examplesRoot)) {
          if (exampleEnvDirs.has(dir)) found = true;
          if (dir === examplesRoot) break;
          dir = dirname(dir);
        }
        if (!found) {
          violations.push(makeViolation('K05a', rel, lineIndex + 1, 'код читает process.env, а рядом нет .env.example'));
        }
      }
    }
  }
  return violations;
};

// K07: запрещённые пакеты в package.json примеров.
const checkPackages = async (root, files) => {
  const violations = [];
  const examplesRoot = join(root, 'examples') + sep;
  for (const full of files) {
    if (!full.startsWith(examplesRoot) || full.split(sep).pop() !== 'package.json') continue;
    const rel = toPosix(relative(root, full));
    const text = await readFile(full, 'utf8');
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      violations.push(makeViolation('K07', rel, 1, 'package.json не разобран как JSON'));
      continue;
    }
    const fileLines = text.split('\n');
    for (const field of DEPENDENCY_FIELDS) {
      for (const name of Object.keys(parsed[field] ?? {})) {
        if (!BANNED_PACKAGES.has(name)) continue;
        const lineIndex = fileLines.findIndex((line) => line.includes(`"${name}"`));
        violations.push(makeViolation('K07', rel, lineIndex === -1 ? 1 : lineIndex + 1, `пакет ${name} в ${field} не используется в курсе`));
      }
    }
  }
  return violations;
};

const checkLesson = async (root, patterns) => {
  const violations = [...(await checkComposition(root))];
  const files = await walk(root);
  let readme = null;
  try {
    readme = await readFile(join(root, 'README.md'), 'utf8');
  } catch {
    readme = null;
  }
  if (readme !== null) {
    const lines = readme.replace(/\r\n/g, '\n').split('\n');
    const { inCode, quotedCode, blocks } = parseBlocks(lines);
    const headings = headingsOf(lines, inCode);
    const structure = checkStructure(lines, inCode, headings);
    violations.push(
      ...structure.violations,
      ...checkSummaryAndWarnings(lines, inCode, quotedCode, headings),
      ...checkProse(lines, inCode, patterns),
      ...(await checkBinding(root, lines, inCode, blocks, structure.steps, structure.isRecipeLesson, headings)),
    );
  }
  violations.push(...(await checkSecrets(root, files)), ...(await checkPackages(root, files)));
  return violations;
};

const compareViolations = (a, b) =>
  a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule) || a.message.localeCompare(b.message);

const main = async () => {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: { style: { type: 'string' } },
    allowPositionals: true,
  });
  if (positionals.length !== 1) {
    console.error('использование: node scripts/check-lesson.mjs <папка> [--style <путь к style.md>]');
    return 2;
  }
  const root = resolve(positionals[0]);
  try {
    const patterns = await loadPatterns(resolve(values.style ?? DEFAULT_STYLE));
    const violations = await checkLesson(root, patterns);
    violations.sort(compareViolations);
    for (const v of violations) console.log(`${v.rule} ${v.file}:${v.line} ${v.message}`);
    return violations.length > 0 ? 1 : 0;
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`ошибка: ${error.message}`);
      return 2;
    }
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      console.error(`ошибка: папки ${root} нет`);
      return 2;
    }
    throw error;
  }
};

process.exitCode = await main();
