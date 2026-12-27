import { Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { Account } from './pages/Account';
import { Bag } from './pages/Bag';
import { Checkout } from './pages/Checkout';
import { Favorites } from './pages/Favorites';
import { Home } from './pages/Home';
import { MyOrders } from './pages/MyOrders';
import { NotFound } from './pages/Messages';
import { Order, Track } from './pages/Order';
import { Privacy } from './pages/Privacy';
import { ProductPage } from './pages/ProductPage';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="producto/:id" element={<ProductPage />} />
        <Route path="favoritos" element={<Favorites />} />
        <Route path="bolso" element={<Bag />} />
        <Route path="rastrear" element={<Track />} />
        <Route path="cuenta" element={<Account />} />
        <Route path="cuenta/pedidos" element={<MyOrders />} />
        <Route path="comprar" element={<Checkout />} />
        <Route path="pedido/:code" element={<Order />} />
        <Route path="privacidad" element={<Privacy />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
