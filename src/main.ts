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

void loadStorybookArt().then((art) => {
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
