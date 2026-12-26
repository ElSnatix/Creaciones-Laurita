-- Example catalogue, the same as SAMPLE_PRODUCTS in src/lib/catalog.ts.
-- Names, prices and stock are placeholders until the client sends the real ones.
insert into public.products (id, name, category, audience, color, price_cop, image, image_alt, sort_order) values
  ('vestido-elefantita', 'Vestido Elefantita', 'Vestidos', 'Bebé', 'Rojo', 89900, '/products/vestido1.jpg', 'Bebé con vestido de falda a cuadros rojos y elefante bordado', 1),
  ('vestido-cuadros-gris', 'Vestido Cuadros Gris', 'Vestidos', 'Bebé', 'Gris', 89900, '/products/vestido2.jpg', 'Bebé con vestido de falda a cuadros grises y lazo', 2),
  ('vestido-tul-y-rosas', 'Vestido Tul y Rosas', 'Vestidos', 'Niña', 'Rosado', 94900, '/products/vestido3.jpg', 'Vestido con flores y falda de tul rosada en capas', 3),
  ('vestido-globos', 'Vestido Globos', 'Vestidos', 'Niña', 'Rojo', 79900, '/products/vestido4.jpg', 'Vestido rojo con globos y falda negra de puntos', 4),
  ('conjunto-denim', 'Conjunto Denim', 'Conjuntos', 'Niña', 'Azul', 84900, '/products/conjunto-denim.jpg', 'Blusa blanca y falda de denim con encaje', 5)
on conflict (id) do nothing;

insert into public.product_sizes (product_id, size, stock)
select p.id, s.size, 5
from public.products p
join (values ('Bebé', 0), ('Bebé', 2), ('Bebé', 4), ('Bebé', 6),
             ('Niña', 8), ('Niña', 10), ('Niña', 12), ('Niña', 14), ('Niña', 16)) as s (audience, size)
  on s.audience = p.audience
where p.id in ('vestido-elefantita', 'vestido-cuadros-gris', 'vestido-tul-y-rosas', 'vestido-globos', 'conjunto-denim')
on conflict (product_id, size) do nothing;
