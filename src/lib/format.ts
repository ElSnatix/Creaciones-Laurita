export const cop = (value: number) => `$ ${value.toLocaleString('es-CO')}`;

const longDate = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: 'America/Bogota' });
/** The day in Colombia, spelled out. */
export const dateText = (iso: string) => longDate.format(new Date(iso));

export const LEGAL_NAME = 'Creaciones Laurita';
export const NIT = '63517158';
export const PHONE_DISPLAY = '310 326 5383';
export const PHONE_URL = 'tel:+573103265383';
export const whatsappUrl = (text?: string) =>
  `https://wa.me/573103265383${text ? `?text=${encodeURIComponent(text)}` : ''}`;
