import { HashRouter } from 'react-router-dom';
import { mountApp } from './mountApp';
import { desktopAPI } from './tauriBridge';

if (!location.hash || location.hash === '') {
  location.hash = '#/';
}

if (typeof window !== 'undefined') {
  void desktopAPI.showMainWindow?.();
}

mountApp((app) => <HashRouter>{app}</HashRouter>);
