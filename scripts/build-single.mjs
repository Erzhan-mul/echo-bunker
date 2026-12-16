// Собирает dist/ в один файл dist-single/index.html: JS и CSS встраиваются в страницу.
// Нужно для артефакта Claude: там страница работает в песочнице с origin "null",
// и браузер не даёт ей загрузить отдельные файлы assets/*.js и assets/*.css.
// Запуск: npm run build:single
import fs from 'node:fs';
import path from 'node:path';

const dist = 'dist';
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');

const scriptRe = /<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>\s*/;
const styleRe = /<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">\s*/;

const js = scriptRe.exec(html);
const css = styleRe.exec(html);
if (!js || !css) throw new Error('В dist/index.html не найдены теги скрипта или стилей: сначала npm run build');

const jsCode = fs.readFileSync(path.join(dist, js[1]), 'utf8');
const cssCode = fs.readFileSync(path.join(dist, css[1]), 'utf8');
if (/<\/script/i.test(jsCode)) throw new Error('В JS есть "</script" — встроить нельзя');
if (/<\/style/i.test(cssCode)) throw new Error('В CSS есть "</style" — встроить нельзя');

// Функции-замены, чтобы "$&" и похожее в коде не трактовалось как шаблон замены.
html = html.replace(styleRe, () => `<style>\n${cssCode}\n</style>\n`);
html = html.replace(scriptRe, () => '');
// Скрипт — в конец body: разметка меню к этому моменту уже есть.
html = html.replace('</body>', () => `<script type="module">\n${jsCode}\n</script>\n</body>`);

if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('Остались ссылки на assets/');
fs.mkdirSync('dist-single', { recursive: true });
fs.writeFileSync(path.join('dist-single', 'index.html'), html);
console.log(`dist-single/index.html: ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
