import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { build } from 'vite';

const mimeTypes = { '.glb': 'model/gltf-binary', '.png': 'image/png' };

async function collectModels(root, dir = 'models') {
  const entries = await readdir(join(root, dir), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...await collectModels(root, path));
      continue;
    }
    const mime = mimeTypes[extname(entry.name)];
    if (mime) files.push([path, [mime, (await readFile(join(root, path))).toString('base64')]]);
  }
  return files;
}

const [bundle, modelFiles] = await Promise.all([
  build({
    mode: 'offline',
    publicDir: false,
    build: { write: false, assetsInlineLimit: Number.POSITIVE_INFINITY, cssCodeSplit: false, modulePreload: false },
  }),
  collectModels('public'),
]);

const outputs = Array.isArray(bundle) ? bundle.flatMap(({ output }) => output) : bundle.output;
const html = outputs.find((file) => file.type === 'asset' && file.fileName === 'index.html');
const css = outputs.find((file) => file.type === 'asset' && file.fileName.endsWith('.css'));
const chunks = outputs.filter((file) => file.type === 'chunk');
const entry = chunks.find((file) => file.isEntry);
if (!html || !css || !entry || chunks.length !== 1 || entry.imports.length || entry.dynamicImports.length || outputs.length !== 3) {
  throw new Error('The offline build needs one self-contained JavaScript bundle, one stylesheet, and one HTML entry.');
}

const app = entry.code.replace(/<\/script/gi, '<\\/script');
const models = JSON.stringify(Object.fromEntries(modelFiles));
const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src data: blob:";
const htmlSource = String(html.source)
  .replace(/<link\b[^>]+href="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]+>/g, '')
  .replace(/<script\b[^>]+src="[^"]+"[^>]*><\/script>/, '')
  .replace(/<link\b[^>]+rel="stylesheet"[^>]*>/, () => `<style>${css.source}</style>`)
  .replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
  .replace('</body>', () => `<script id="offline-models" type="application/json">${models}</script>\n<script type="module">${app}</script>\n</body>`);

const filename = join('offline', 'Ashen Tangent.html');
await mkdir('offline', { recursive: true });
await writeFile(filename, htmlSource);
console.log(`Built ${basename(filename)} (${(Buffer.byteLength(htmlSource) / 1_000_000).toFixed(1)} MB) in offline/.`);
