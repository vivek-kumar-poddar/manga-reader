import { BrowserRouter } from 'react-router-dom';
import { mountApp } from './mountApp';

const basename = new URL(document.baseURI).pathname.replace(/\/$/, '') || '/';
if (location.hash.startsWith('#/')) {
  const legacy = location.hash.slice(1);
  if (legacy.startsWith('/') && !legacy.startsWith('//')) {
    const target =
      basename === '/' || legacy === basename || legacy.startsWith(basename + '/')
        ? legacy
        : basename.replace(/\/$/, '') + legacy;
    history.replaceState(null, '', target);
  }
}

mountApp((app) => <BrowserRouter basename={basename}>{app}</BrowserRouter>);
