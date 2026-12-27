-- Example catalogue, the same as SAMPLE_PRODUCTS in src/lib/catalog.ts. Run it after 0001 and 0002.
-- Names, prices, colors and stock are placeholders until the client sends the real ones. Running it
-- again changes nothing that already exists.
insert into public.products (id, name, category, audience, price_cop, sort_order) values
  ('vestido-elefantita', 'Vestido Elefantita', 'Vestidos', 'Bebé', 89900, 1),
  ('vestido-cuadros-gris', 'Vestido Cuadros Gris', 'Vestidos', 'Bebé', 89900, 2),
  ('vestido-tul-y-rosas', 'Vestido Tul y Rosas', 'Vestidos', 'Niña', 94900, 3),
  ('vestido-globos', 'Vestido Globos', 'Vestidos', 'Niña', 79900, 4),
  ('conjunto-denim', 'Conjunto Denim', 'Conjuntos', 'Niña', 84900, 5)
on conflict (id) do nothing;

insert into public.product_colors (product_id, name, swatch, image, image_alt, image_is_sample, sort_order) values
  ('vestido-elefantita', 'Rojo', '#cf1f34', '/products/vestido1.jpg', 'Bebé con vestido de falda a cuadros rojos y elefante bordado', false, 1),
  ('vestido-elefantita', 'Azul', '#1f62c4', '/products/vestido-elefantita-azul.jpg', 'Bebé con vestido de falda a cuadros azules y elefante bordado', true, 2),
  ('vestido-elefantita', 'Rosado', '#f0609a', '/products/vestido-elefantita-rosado.jpg', 'Bebé con vestido de falda a cuadros rosados y elefante bordado', true, 3),
  ('vestido-cuadros-gris', 'Gris', '#a9abb1', '/products/vestido2.jpg', 'Bebé con vestido de falda a cuadros grises y lazo', false, 1),
  ('vestido-tul-y-rosas', 'Rosado', '#f0609a', '/products/vestido3.jpg', 'Vestido con flores y falda de tul rosada en capas', false, 1),
  ('vestido-tul-y-rosas', 'Lila', '#a77bd6', '/products/vestido-tul-y-rosas-lila.jpg', 'Vestido con flores y falda de tul lila en capas', true, 2),
  ('vestido-tul-y-rosas', 'Coral', '#ff8a5c', '/products/vestido-tul-y-rosas-coral.jpg', 'Vestido con flores y falda de tul coral en capas', true, 3),
  ('vestido-globos', 'Rojo', '#cf1f34', '/products/vestido4.jpg', 'Vestido rojo con globos y falda negra de puntos', false, 1),
  ('vestido-globos', 'Azul', '#1f56c4', '/products/vestido-globos-azul.jpg', 'Vestido azul con globos y falda negra de puntos', true, 2),
  ('vestido-globos', 'Fucsia', '#d1178a', '/products/vestido-globos-fucsia.jpg', 'Vestido fucsia con globos y falda negra de puntos', true, 3),
  ('conjunto-denim', 'Azul', '#2b4a86', '/products/conjunto-denim.jpg', 'Blusa blanca y falda de denim azul con encaje', false, 1),
  ('conjunto-denim', 'Negro', '#222222', '/products/conjunto-denim-negro.jpg', 'Blusa blanca y falda de denim negro con encaje', true, 2)
on conflict (product_id, name) do nothing;

-- Five units of every size for the example colors only.
insert into public.product_variants (product_id, color, size, stock)
select c.product_id, c.name, s.size, 5
from public.product_colors c
join public.products p on p.id = c.product_id
join (values ('Bebé', '0-6 meses'), ('Bebé', '6-12 meses'), ('Bebé', '12-18 meses'), ('Bebé', '18-24 meses'),
             ('Bebé', '24-36 meses'), ('Niña', '4'), ('Niña', '6'), ('Niña', '8'), ('Niña', '10'), ('Niña', '12'),
             ('Niña', '14'), ('Niña', '16')) as s (audience, size)
  on s.audience = p.audience
where (c.product_id, c.name) in (
  ('vestido-elefantita', 'Rojo'),
  ('vestido-elefantita', 'Azul'),
  ('vestido-elefantita', 'Rosado'),
  ('vestido-cuadros-gris', 'Gris'),
  ('vestido-tul-y-rosas', 'Rosado'),
  ('vestido-tul-y-rosas', 'Lila'),
  ('vestido-tul-y-rosas', 'Coral'),
  ('vestido-globos', 'Rojo'),
  ('vestido-globos', 'Azul'),
  ('vestido-globos', 'Fucsia'),
  ('conjunto-denim', 'Azul'),
  ('conjunto-denim', 'Negro'))
on conflict (product_id, color, size) do nothing;
