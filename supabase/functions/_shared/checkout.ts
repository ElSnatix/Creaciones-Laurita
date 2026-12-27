/** Buyer and order rules shared by the checkout page and the server. The database enforces them too. */
export const DEPARTMENTS = [
  'Amazonas', 'Antioquia', 'Arauca', 'Atlántico', 'Bogotá D.C.', 'Bolívar', 'Boyacá', 'Caldas', 'Caquetá', 'Casanare',
  'Cauca', 'Cesar', 'Chocó', 'Córdoba', 'Cundinamarca', 'Guainía', 'Guaviare', 'Huila', 'La Guajira', 'Magdalena',
  'Meta', 'Nariño', 'Norte de Santander', 'Putumayo', 'Quindío', 'Risaralda', 'San Andrés y Providencia', 'Santander',
  'Sucre', 'Tolima', 'Valle del Cauca', 'Vaupés', 'Vichada',
];
export const MAX_LINES = 20;

export type Buyer = {
  name: string;
  email: string;
  phone: string;
  department: string;
  city: string;
  address: string;
  details: string;
  acceptPolicy: boolean;
};
export type BuyerErrors = Partial<Record<keyof Buyer, string>>;

export const isEmail = (value: string) => value.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);

/** Ten digits of a Colombian mobile or landline without the country code, or null. */
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/[\s().-]/g, '').replace(/^\+?57(?=\d{10}$)/, '');
  return /^(3\d{9}|60\d{8})$/.test(digits) ? digits : null;
}

/** Trims every value and writes the phone and email one way. */
export function cleanBuyer(buyer: Buyer): Buyer {
  return {
    name: buyer.name.trim(),
    email: buyer.email.trim().toLowerCase(),
    phone: normalizePhone(buyer.phone) ?? buyer.phone.trim(),
    department: buyer.department,
    city: buyer.city.trim(),
    address: buyer.address.trim(),
    details: buyer.details.trim(),
    acceptPolicy: buyer.acceptPolicy,
  };
}

/** Errors in Spanish by field, in form order. Empty when the buyer is valid. */
export function buyerErrors(buyer: Buyer): BuyerErrors {
  const b = cleanBuyer(buyer);
  const plain = (value: string, min: number, max: number) =>
    value.length >= min && value.length <= max && !/\p{Cc}/u.test(value);
  const errors: BuyerErrors = {};
  if (!plain(b.name, 3, 120)) errors.name = 'Escribe tu nombre completo.';
  if (!isEmail(b.email)) errors.email = 'Escribe un correo válido.';
  if (!normalizePhone(b.phone)) errors.phone = 'Escribe un celular o fijo colombiano de 10 números.';
  if (!DEPARTMENTS.includes(b.department)) errors.department = 'Elige el departamento.';
  if (!plain(b.city, 2, 80)) errors.city = 'Escribe la ciudad o municipio.';
  if (!plain(b.address, 5, 200)) errors.address = 'Escribe la dirección completa.';
  if (b.details.length > 300) errors.details = 'Las indicaciones deben tener máximo 300 caracteres.';
  if (b.acceptPolicy !== true) errors.acceptPolicy = 'Debes aceptar la política de datos para comprar.';
  return errors;
}
