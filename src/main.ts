import './ui/styles.css';
import { SoundManager } from './audio/sound';
import { GameStorage, createDefaultStorage } from './storage/storage';
import { App } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('#app not found');

const storage = new GameStorage(createDefaultStorage());
const sound = new SoundManager(storage.loadSettings().muted);
const app = new App(root, sound, storage);
app.showTitle();
