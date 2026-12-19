import { enableOffline } from '../../site/src/offline.ts';
import { createRoot } from 'react-dom/client';
import sprite from './generated/symbols.svg?raw';
import { App } from './App.tsx';
import './styles.css';

// Inline the symbol sprite once so every card can <use> it with no network hop.
document.body.insertAdjacentHTML('afterbegin', sprite);

// Greyscale twist. An SVG filter rather than CSS grayscale(), because Safari
// ignores CSS filter functions on SVG elements. It turns each symbol grey,
// and darkens pale ones so they don't fade into the card. The dark outline
// comes from each symbol's underlay in Card, which this filter skips.
document.body.insertAdjacentHTML(
  'afterbegin',
  `<svg aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden">
    <filter id="glint-mono" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
      <feColorMatrix in="SourceGraphic" type="matrix" values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0" result="grey"/>
      <feComponentTransfer in="grey" result="toned">
        <feFuncR type="gamma" amplitude="0.95" exponent="1.35" offset="0"/>
        <feFuncG type="gamma" amplitude="0.95" exponent="1.35" offset="0"/>
        <feFuncB type="gamma" amplitude="0.95" exponent="1.35" offset="0"/>
      </feComponentTransfer>
    </filter>
    <filter id="glint-shadow" x="-10%" y="-10%" width="120%" height="125%" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="1.8" stdDeviation="1.6" flood-color="#141a55" flood-opacity="0.3"/>
    </filter>
  </svg>`,
);

enableOffline();
createRoot(document.getElementById('root')!).render(<App />);
