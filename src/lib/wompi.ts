/** Only Wompi Web Checkout links are followed, whatever the server answers. */
export function isWompiCheckout(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === 'https://checkout.wompi.co' && parsed.pathname === '/p/';
  } catch {
    return false;
  }
}
