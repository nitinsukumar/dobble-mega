import { createRoot } from 'react-dom/client';
import sprite from './generated/symbols.svg?raw';
import { App } from './App.tsx';
import './styles.css';

// Inline the symbol sprite once so every card can <use> it with no network hop.
document.body.insertAdjacentHTML('afterbegin', sprite);

createRoot(document.getElementById('root')!).render(<App />);
