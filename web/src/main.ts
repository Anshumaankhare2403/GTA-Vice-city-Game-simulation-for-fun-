import './style.css';
import { Game } from './engine/Game';

const canvas = document.getElementById('game-canvas');
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('Could not find #game-canvas element.');
}

const game = new Game(canvas);
void game.init();

window.addEventListener('beforeunload', () => {
  game.dispose();
});
