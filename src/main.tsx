import '@fontsource/carlito/400.css';
import '@fontsource/carlito/700.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { App } from './App';
import { createBackend } from './lib/supabase';
import { ShopProvider } from './state/shop';

// View transitions need a data router, so the declarative routes hang from one catch-all.
const router = createBrowserRouter([{ path: '*', element: <App /> }]);

const backend = createBackend();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ShopProvider backend={backend}>
      <RouterProvider router={router} />
    </ShopProvider>
  </StrictMode>,
);
