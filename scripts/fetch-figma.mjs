import { readFile, writeFile, mkdir } from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const FILE_KEY = 'xmsxPtYjHKyVOWSOAF68R2';
const DARK = /dark/i;
const SKIP = /skeleton|loading|popup|modal|forgot|otp|onboarding|sign[\s_-]*up|welcome|step/i;
const CATEGORIES = [
  ['sign-in', /sign[\s_-]*in|log[\s_-]*in/i],
  ['home', /home|dashboard/i],
  ['employee', /employee/i],
  ['job', /job|vacanc|recruitment/i],
  ['candidate', /candidate|kanban|funnel/i],
  ['analytics', /analytic|report/i],
];
const downloaded = [];
const failures = [];
const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
const top = (map, count) =>
  [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, count);
const slug = (name) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100) || 'unnamed';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, token) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      headers: token ? { 'X-Figma-Token': token } : {},
      signal: AbortSignal.timeout(120_000),
    });
    if (response.ok) return response;
    if ((response.status === 429 || response.status >= 500) && attempt < 3) {
      const retry = response.headers.get('retry-after');
      const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : 2 ** (attempt + 1);
      await response.body?.cancel();
      if (seconds > 60)
        throw new Error(`HTTP ${response.status}: повторите запуск через ${seconds} с.`);
      console.warn(`HTTP ${response.status}; повтор через ${seconds} с.`);
      await pause(seconds * 1000);
      continue;
    }
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }
}

async function exportNodes(nodes, format, directory, token) {
  const used = new Set();
  for (let start = 0; start < nodes.length; start += 50) {
    const batch = nodes.slice(start, start + 50);
    const url = new URL(`https://api.figma.com/v1/images/${FILE_KEY}`);
    url.searchParams.set('ids', batch.map((item) => item.node.id).join(','));
    url.searchParams.set('format', format);
    if (format === 'png') url.searchParams.set('scale', '1');
    console.log(`Экспорт ${format}: ${start + 1}–${start + batch.length} из ${nodes.length}`);
    let result;
    try {
      result = await (await request(url, token)).json();
      if (result.err || !result.images) throw new Error(result.err || 'Нет images в ответе Figma');
    } catch (error) {
      failures.push(
        ...batch.map((item) => ({ id: item.node.id, name: item.node.name, error: error.message })),
      );
      console.error(`Батч ${format}: ${error.message}`);
      continue;
    }
    for (const item of batch) {
      const { node, category } = item;
      const base = `${category ? `${category}__` : ''}${slug(node.name)}`;
      const name = used.has(base) ? `${base}--${slug(node.id)}` : base;
      used.add(base);
      const path = `${directory}/${name}.${format}`;
      try {
        const imageURL = result.images[node.id];
        if (!imageURL) throw new Error('Figma вернула null вместо URL');
        // Token is sent only to api.figma.com, never to the asset host.
        const bytes = new Uint8Array(await (await request(imageURL)).arrayBuffer());
        if (
          format === 'png' &&
          ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)
        ) {
          throw new Error('Ответ не является PNG');
        }
        if (format === 'svg' && !/<svg[\s>]/i.test(new TextDecoder().decode(bytes))) {
          throw new Error('Ответ не является SVG');
        }
        await writeFile(new URL(path, ROOT), bytes);
        downloaded.push({ path, id: node.id, name: node.name });
        console.log(path);
      } catch (error) {
        failures.push({ id: node.id, name: node.name, error: error.message });
        console.error(`Не удалось скачать ${node.id} (${node.name}): ${error.message}`);
      }
    }
  }
}

async function main() {
  const env = await readFile(new URL('.env', ROOT), 'utf8');
  let token = env.match(/^\s*FIGMA_TOKEN\s*=\s*(.*?)\s*$/m)?.[1];
  if (token?.startsWith('"') || token?.startsWith("'")) {
    token = token.slice(1, token.indexOf(token[0], 1));
  } else {
    token = token?.replace(/\s+#.*$/, '').trim();
  }
  if (!token) throw new Error('В .env не найден FIGMA_TOKEN');
  console.log('Получение дерева Figma…');
  const file = await (
    await request(`https://api.figma.com/v1/files/${FILE_KEY}?geometry=paths`, token)
  ).json();
  if (!file.document) throw new Error('В ответе Figma отсутствует document');

  const colors = new Map(),
    fonts = new Map(),
    radii = new Map();
  const frames = [],
    icons = [];
  let imageFills = 0;
  function walk(node, path = [], excluded = false, insideIcon = false) {
    if (DARK.test(node.name ?? '')) return;
    const currentPath = [...path, node.name ?? node.id];
    const skip = excluded || SKIP.test(node.name ?? '');
    for (const paint of [...(node.fills ?? []), ...(node.strokes ?? [])]) {
      if (paint.visible === false || paint.opacity === 0) continue;
      if (paint.type === 'IMAGE') imageFills++;
      const values =
        paint.type === 'SOLID'
          ? [paint.color]
          : (paint.gradientStops ?? []).map((stop) => stop.color);
      for (const color of values) {
        if (!color || color.a === 0) continue;
        const hex =
          '#' +
          ['r', 'g', 'b']
            .map((key) =>
              Math.round(Math.max(0, Math.min(1, color[key])) * 255)
                .toString(16)
                .padStart(2, '0'),
            )
            .join('')
            .toUpperCase();
        bump(colors, hex);
      }
    }
    if (node.type === 'TEXT' && node.style) {
      // One occurrence per distinct font combination within a text node.
      const styles = new Set();
      const overrides = new Set(node.characterStyleOverrides ?? []);
      if (!overrides.size) overrides.add(0);
      for (const id of overrides) {
        const style = { ...node.style, ...(node.styleOverrideTable?.[id] ?? {}) };
        if (style.fontFamily)
          styles.add(
            `${style.fontFamily} / ${style.fontSize ?? '?'}px / ${style.fontWeight ?? '?'}`,
          );
      }
      for (const style of styles) bump(fonts, style);
    }
    const corners =
      node.rectangleCornerRadii ??
      (typeof node.cornerRadius === 'number' ? [node.cornerRadius] : []);
    for (const radius of new Set(corners)) bump(radii, String(radius));
    const box = node.absoluteBoundingBox;
    if (!skip && node.type === 'FRAME') {
      frames.push({
        node,
        path: currentPath.join(' / '),
        light: currentPath.some((name) => /light/i.test(name)),
        category: CATEGORIES.find(([, pattern]) => pattern.test(node.name))?.[0],
      });
    }
    const isIcon =
      !skip &&
      !insideIcon &&
      /icon/i.test(node.name ?? '') &&
      box &&
      box.width > 0 &&
      box.height > 0 &&
      box.width <= 96 &&
      box.height <= 96;
    if (isIcon) icons.push({ node });
    for (const child of node.children ?? []) walk(child, currentPath, skip, insideIcon || isIcon);
  }
  walk(file.document);
  const screens = frames.filter((item) => item.category && item.light);
  console.log(`Найдено фреймов: ${screens.length}; иконок: ${icons.length}.`);
  if (screens.length < 5) {
    console.log('Крупные фреймы Light Mode (без Dark):');
    const large = frames.filter(
      ({ node, light }) =>
        light && node.absoluteBoundingBox?.width >= 300 && node.absoluteBoundingBox?.height >= 200,
    );
    for (const { node, path } of large.sort(
      (a, b) =>
        b.node.absoluteBoundingBox.width * b.node.absoluteBoundingBox.height -
        a.node.absoluteBoundingBox.width * a.node.absoluteBoundingBox.height,
    )) {
      console.log(
        `${node.id}\t${node.absoluteBoundingBox.width}×${node.absoluteBoundingBox.height}\t${path}`,
      );
    }
  }
  await mkdir(new URL('docs/ui/screens/', ROOT), { recursive: true });
  await mkdir(new URL('docs/ui/icons/', ROOT), { recursive: true });
  const table = (heading, label, entries) =>
    `## ${heading}\n\n| ${label} | Количество |\n| --- | ---: |\n${entries.map(([key, count]) => `| ${key.replace(/\|/g, '\\|')} | ${count} |`).join('\n')}\n`;
  const report = [
    '# Стили Figma (автоматическая выгрузка)',
    `Файл: ${FILE_KEY}\n\nДата: ${new Date().toISOString()}`,
    'Подсчёт по дереву без узлов Dark и их потомков. Цвета: видимые fill/stroke и точки градиентов, RGB hex без учёта прозрачности. Шрифты: уникальные family/size/weight на текстовый узел, с учётом overrides. Радиусы: уникальные значения на узел, включая 0. Частоты отражают узлы и вхождения, а не площадь пикселей. Для экспорта экранов требуется Light в имени страницы или узла в пути. Responsive Design содержит обе темы без меток в именах, поэтому не экспортируется.',
    `Ограничения исходника: растровых заливок IMAGE — ${imageFills}; подходящих иконок (имя содержит icon, обе стороны ≤ 96 px) — ${icons.length}. Стили внутри растровых изображений через дерево недоступны. Найдено уникальных цветов: ${colors.size}, сочетаний шрифтов: ${fonts.size}, радиусов: ${radii.size}; таблицы содержат только доступные значения, без дополнения до лимита.`,
    table('Топ-25 цветов', 'HEX', top(colors, 25)),
    table('Топ-20 шрифтов', 'Family / size / weight', top(fonts, 20)),
    table('Топ-15 радиусов', 'Радиус, px', top(radii, 15)),
  ].join('\n\n');
  await writeFile(new URL('docs/ui/style-autogen.md', ROOT), report + '\n');
  await exportNodes(screens, 'png', 'docs/ui/screens', token);
  // Avoid exporting repeated instances of the same named icon.
  const uniqueIcons = [
    ...new Map(icons.map((item) => [item.node.name.toLowerCase(), item])).values(),
  ].slice(0, 30);
  await exportNodes(uniqueIcons, 'svg', 'docs/ui/icons', token);
  await writeFile(
    new URL('docs/ui/manifest.json', ROOT),
    JSON.stringify(
      { fileKey: FILE_KEY, generatedAt: new Date().toISOString(), downloaded, failures },
      null,
      2,
    ) + '\n',
  );
  console.log('\nСкачанные файлы:');
  for (const item of downloaded) console.log(item.path);
  console.log('\nТоп-15 цветов:');
  for (const [hex, count] of top(colors, 15)) console.log(`${hex}\t${count}`);
  console.log(
    `\nСкачано: ${downloaded.length}; ошибок: ${failures.length}. Стили: docs/ui/style-autogen.md`,
  );
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`Ошибка: ${error.message}`);
  process.exitCode = 1;
});
