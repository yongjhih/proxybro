import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ProxybroApp, resolveDefaultHostBridge } from '@proxybro/ui';
import './index.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ProxybroApp hostBridge={resolveDefaultHostBridge()} />
    </StrictMode>
  );
}
