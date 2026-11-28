import './ui/styles.css';
import './ui/storybook.css';
import './ui/loading.css';
import { GameEngine } from './engine/GameEngine';
import { loadStorybookArt } from './engine/StorybookArt';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const loading = document.createElement('section');
loading.className = 'valley-loading interactive';
loading.setAttribute('aria-live', 'polite');
const title = document.createElement('h1');
title.textContent = 'Ashen Tangent';
const status = document.createElement('p');
status.textContent = 'Opening Sunlit Valley…';
loading.append(title, status);
uiRoot.append(loading);

function loadArt() {
  const archive = document.getElementById('offline-models');
  if (!archive?.textContent) return loadStorybookArt();

  const files = JSON.parse(archive.textContent) as Record<string, [mime: string, base64: string]>;
  const folder = new URL('.', document.baseURI).href;
  const urls = new Map<string, string>();
  return loadStorybookArt('./', (url) => {
    const path = new URL(url, document.baseURI).href;
    if (!path.startsWith(folder)) return url;
    const entry = files[path.slice(folder.length)];
    if (!entry) return url;
    const cached = urls.get(path);
    if (cached) return cached;
    const [type, data] = entry;
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const embedded = URL.createObjectURL(new Blob([bytes], { type }));
    urls.set(path, embedded);
    return embedded;
  }).finally(() => urls.forEach((url) => URL.revokeObjectURL(url)));
}

void Promise.resolve().then(loadArt).then((art) => {
  const engine = new GameEngine(canvas, uiRoot, art);
  loading.remove();
  engine.start();
}).catch((error: unknown) => {
  console.error('Unable to open Sunlit Valley', error);
  status.textContent = 'The valley could not load.';
  const retry = document.createElement('button');
  retry.className = 'adv-btn';
  retry.textContent = 'Try again';
  retry.addEventListener('click', () => location.reload());
  loading.append(retry);
});
