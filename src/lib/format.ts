export const cop = (value: number) => `$ ${value.toLocaleString('es-CO')}`;

export const PHONE_DISPLAY = '310 326 5383';
export const PHONE_URL = 'tel:+573103265383';
export const whatsappUrl = (text?: string) =>
  `https://wa.me/573103265383${text ? `?text=${encodeURIComponent(text)}` : ''}`;
