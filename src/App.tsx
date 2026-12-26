import { Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { Account } from './pages/Account';
import { Bag } from './pages/Bag';
import { Favorites } from './pages/Favorites';
import { Home } from './pages/Home';
import { ComingSoon, NotFound } from './pages/Messages';
import { ProductPage } from './pages/ProductPage';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="producto/:id" element={<ProductPage />} />
        <Route path="favoritos" element={<Favorites />} />
        <Route path="bolso" element={<Bag />} />
        <Route path="rastrear" element={<ComingSoon title="Rastrear un pedido" />} />
        <Route path="cuenta" element={<Account />} />
        <Route path="comprar" element={<ComingSoon title="Finalizar la compra" />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
