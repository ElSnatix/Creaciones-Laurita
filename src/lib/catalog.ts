export const CATEGORIES = ['Vestidos', 'Conjuntos', 'Accesorios'] as const;
export const AUDIENCES = ['Bebé', 'Niña'] as const;
export const COLORS: Record<string, string> = { Rojo: '#cf1f34', Rosado: '#f0609a', Gris: '#a9abb1', Azul: '#2b4a86' };
export const SIZES = [0, 2, 4, 6, 8, 10, 12, 14, 16] as const;

export type Product = {
  id: string;
  name: string;
  category: (typeof CATEGORIES)[number];
  audience: (typeof AUDIENCES)[number];
  color: string;
  price: number;
  image: string;
  imageAlt: string;
  /** Units available per size. */
  stock: Record<number, number>;
};

/** Example body measurements in centimetres. Replace with the brand's real chart. */
export const MEASUREMENTS: Record<number, { chest: number; waist: number; height: number }> = {
  0: { chest: 44, waist: 43, height: 62 },
  2: { chest: 52, waist: 49, height: 88 },
  4: { chest: 56, waist: 52, height: 102 },
  6: { chest: 60, waist: 55, height: 114 },
  8: { chest: 64, waist: 58, height: 126 },
  10: { chest: 69, waist: 61, height: 138 },
  12: { chest: 75, waist: 64, height: 150 },
  14: { chest: 81, waist: 67, height: 158 },
  16: { chest: 86, waist: 70, height: 163 },
};

const baby = { 0: 5, 2: 5, 4: 5, 6: 5 };
const girl = { 8: 5, 10: 5, 12: 5, 14: 5, 16: 5 };

/** Example catalogue: names, prices and stock are placeholders until the client sends the real ones. */
export const SAMPLE_PRODUCTS: Product[] = [
  { id: 'vestido-elefantita', name: 'Vestido Elefantita', category: 'Vestidos', audience: 'Bebé', color: 'Rojo', price: 89900, image: '/products/vestido1.jpg', imageAlt: 'Bebé con vestido de falda a cuadros rojos y elefante bordado', stock: baby },
  { id: 'vestido-cuadros-gris', name: 'Vestido Cuadros Gris', category: 'Vestidos', audience: 'Bebé', color: 'Gris', price: 89900, image: '/products/vestido2.jpg', imageAlt: 'Bebé con vestido de falda a cuadros grises y lazo', stock: baby },
  { id: 'vestido-tul-y-rosas', name: 'Vestido Tul y Rosas', category: 'Vestidos', audience: 'Niña', color: 'Rosado', price: 94900, image: '/products/vestido3.jpg', imageAlt: 'Vestido con flores y falda de tul rosada en capas', stock: girl },
  { id: 'vestido-globos', name: 'Vestido Globos', category: 'Vestidos', audience: 'Niña', color: 'Rojo', price: 79900, image: '/products/vestido4.jpg', imageAlt: 'Vestido rojo con globos y falda negra de puntos', stock: girl },
  { id: 'conjunto-denim', name: 'Conjunto Denim', category: 'Conjuntos', audience: 'Niña', color: 'Azul', price: 84900, image: '/products/conjunto-denim.jpg', imageAlt: 'Blusa blanca y falda de denim con encaje', stock: girl },
];

export const sizesOf = (p: Product) => Object.keys(p.stock).map(Number).sort((a, b) => a - b);

export function sizeRange(p: Product): string {
  const sizes = sizesOf(p);
  if (!sizes.length) return 'sin tallas disponibles';
  return sizes.length === 1 ? `talla ${sizes[0]}` : `tallas ${sizes[0]} a ${sizes.at(-1)}`;
}

/** Lower-cases and strips accents so "bebe" finds "Bebé". */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function filterProducts(products: Product[], params: URLSearchParams): Product[] {
  const [category, audience, size, color] = ['categoria', 'para', 'talla', 'color'].map((name) => params.get(name));
  const words = plain(params.get('q') ?? '').split(/\s+/).filter(Boolean);
  return products.filter((p) => {
    const text = plain(`${p.name} ${p.category} ${p.audience} ${p.color}`);
    return (
      (!category || p.category === category) &&
      (!audience || p.audience === audience) &&
      (!size || (p.stock[Number(size)] ?? 0) > 0) &&
      (!color || p.color === color) &&
      words.every((w) => text.includes(w))
    );
  });
}
