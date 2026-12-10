import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import App from './App';
import './updates';

export function mountApp(wrapWithRouter: (app: ReactNode) => ReactNode): void {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>{wrapWithRouter(<App />)}</StrictMode>,
  );
}
