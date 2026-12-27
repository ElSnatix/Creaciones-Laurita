export const CATEGORIES = ['Vestidos', 'Conjuntos', 'Accesorios'] as const;
export const AUDIENCES = ['Bebé', 'Niña'] as const;
/** The same strings the database accepts, in catalogue order. */
export const BABY_SIZES = ['0-6 meses', '6-12 meses', '12-18 meses', '18-24 meses', '24-36 meses'];
export const GIRL_SIZES = ['4', '6', '8', '10', '12', '14', '16'];
export const SIZES = [...BABY_SIZES, ...GIRL_SIZES];

export type ProductColor = {
  /** Free text, unique within its product. */
  name: string;
  swatch: string;
  image: string;
  imageAlt: string;
  /** The picture stands in for a photo still to come. */
  isSample: boolean;
  /** Units available per size. */
  stock: Record<string, number>;
};

export type Product = {
  id: string;
  name: string;
  category: (typeof CATEGORIES)[number];
  audience: (typeof AUDIENCES)[number];
  price: number;
  /** At least one; the first is the one shown in the catalogue. */
  colors: ProductColor[];
};

/** Example body measurements in centimetres. Replace with the brand's real chart. */
export const MEASUREMENTS: Record<string, { chest: number; waist: number; height: number }> = {
  '0-6 meses': { chest: 43, waist: 42, height: 62 },
  '6-12 meses': { chest: 46, waist: 45, height: 74 },
  '12-18 meses': { chest: 49, waist: 47, height: 82 },
  '18-24 meses': { chest: 51, waist: 49, height: 88 },
  '24-36 meses': { chest: 53, waist: 51, height: 95 },
  '4': { chest: 56, waist: 52, height: 102 },
  '6': { chest: 60, waist: 55, height: 114 },
  '8': { chest: 64, waist: 58, height: 126 },
  '10': { chest: 69, waist: 61, height: 138 },
  '12': { chest: 75, waist: 64, height: 150 },
  '14': { chest: 81, waist: 67, height: 158 },
  '16': { chest: 86, waist: 70, height: 163 },
};

const everySize = (sizes: string[]) => Object.fromEntries(sizes.map((size) => [size, 5]));
const baby = everySize(BABY_SIZES);
const girl = everySize(GIRL_SIZES);
const color = (name: string, swatch: string, file: string, imageAlt: string, stock: Record<string, number>, isSample = false) =>
  ({ name, swatch, image: `/products/${file}.jpg`, imageAlt, isSample, stock });

/** Example catalogue: names, prices, colors and stock are placeholders until the client sends the real ones. */
export const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'vestido-elefantita', name: 'Vestido Elefantita', category: 'Vestidos', audience: 'Bebé', price: 89900,
    colors: [
      color('Rojo', '#cf1f34', 'vestido1', 'Bebé con vestido de falda a cuadros rojos y elefante bordado', baby),
      color('Azul', '#1f62c4', 'vestido-elefantita-azul', 'Bebé con vestido de falda a cuadros azules y elefante bordado', baby, true),
      color('Rosado', '#f0609a', 'vestido-elefantita-rosado', 'Bebé con vestido de falda a cuadros rosados y elefante bordado', baby, true),
    ],
  },
  {
    id: 'vestido-cuadros-gris', name: 'Vestido Cuadros Gris', category: 'Vestidos', audience: 'Bebé', price: 89900,
    colors: [
      color('Gris', '#a9abb1', 'vestido2', 'Bebé con vestido de falda a cuadros grises y lazo', baby),
    ],
  },
  {
    id: 'vestido-tul-y-rosas', name: 'Vestido Tul y Rosas', category: 'Vestidos', audience: 'Niña', price: 94900,
    colors: [
      color('Rosado', '#f0609a', 'vestido3', 'Vestido con flores y falda de tul rosada en capas', girl),
      color('Lila', '#a77bd6', 'vestido-tul-y-rosas-lila', 'Vestido con flores y falda de tul lila en capas', girl, true),
      color('Coral', '#ff8a5c', 'vestido-tul-y-rosas-coral', 'Vestido con flores y falda de tul coral en capas', girl, true),
    ],
  },
  {
    id: 'vestido-globos', name: 'Vestido Globos', category: 'Vestidos', audience: 'Niña', price: 79900,
    colors: [
      color('Rojo', '#cf1f34', 'vestido4', 'Vestido rojo con globos y falda negra de puntos', girl),
      color('Azul', '#1f56c4', 'vestido-globos-azul', 'Vestido azul con globos y falda negra de puntos', girl, true),
      color('Fucsia', '#d1178a', 'vestido-globos-fucsia', 'Vestido fucsia con globos y falda negra de puntos', girl, true),
    ],
  },
  {
    id: 'conjunto-denim', name: 'Conjunto Denim', category: 'Conjuntos', audience: 'Niña', price: 84900,
    colors: [
      color('Azul', '#2b4a86', 'conjunto-denim', 'Blusa blanca y falda de denim azul con encaje', girl),
      color('Negro', '#222222', 'conjunto-denim-negro', 'Blusa blanca y falda de denim negro con encaje', girl, true),
    ],
  },
];

/** Every size of the product, in any color, in catalogue order. */
export function sizesOf(p: Product): string[] {
  const sizes = new Set(p.colors.flatMap((c) => Object.keys(c.stock)));
  return SIZES.filter((size) => sizes.has(size));
}

export const stockOf = (p: Product, colorName: string, size: string) =>
  p.colors.find((c) => c.name === colorName)?.stock[size] ?? 0;

export function sizeRange(p: Product): string {
  const sizes = sizesOf(p);
  if (!sizes.length) return 'sin tallas disponibles';
  const [first, last] = [sizes[0], sizes.at(-1)!];
  // Month sizes read as one span: the start of the first and the end of the last.
  if (BABY_SIZES.includes(last)) return `${first.split('-')[0]} a ${last.split('-')[1]}`;
  return sizes.length === 1 ? `talla ${first}` : `tallas ${first} a ${last}`;
}

/** Today's photo of an ordered article, if its product and color are still in the catalogue. */
export const photoOf = (products: Product[], item: { productId?: string; name: string; color: string }) =>
  products.find((p) => (item.productId ? p.id === item.productId : p.name === item.name))
    ?.colors.find((c) => c.name === item.color)?.image;

/** A product line as named everywhere: "Vestido Globos, Rojo, talla 8". */
export const lineName = (name: string, colorName: string, size: string) => `${name}, ${colorName}, talla ${size}`;

/** The sizes that can be chosen with this category and audience. */
export function sizesFor(category: string | null, audience: string | null): string[] {
  if (audience === 'Bebé') return BABY_SIZES;
  return audience === 'Niña' || category === 'Conjuntos' ? GIRL_SIZES : SIZES;
}

/**
 * The filters without impossible combinations: sets have no baby sizes, and a size must exist for
 * the audience and category. A leftover color filter is dropped too.
 */
export function possibleFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete('color');
  if (next.get('categoria') === 'Conjuntos' && next.get('para') === 'Bebé') next.delete('para');
  const size = next.get('talla');
  if (size !== null && !sizesFor(next.get('categoria'), next.get('para')).includes(size)) next.delete('talla');
  return next;
}

/** Lower-cases and strips accents so "bebe" finds "Bebé". */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function filterProducts(products: Product[], params: URLSearchParams): Product[] {
  const chosen = possibleFilters(params);
  const [category, audience, size] = ['categoria', 'para', 'talla'].map((name) => chosen.get(name));
  const words = plain(chosen.get('q') ?? '').split(/\s+/).filter(Boolean);
  return products.filter((p) => {
    const text = plain([p.name, p.category, p.audience, ...p.colors.map((c) => c.name)].join(' '));
    return (
      (!category || p.category === category) &&
      (!audience || p.audience === audience) &&
      (!size || p.colors.some((c) => (c.stock[size] ?? 0) > 0)) &&
      words.every((w) => text.includes(w))
    );
  });
}
