/** Leaves the store for another site (Wompi). A module of its own so tests can replace it. */
export function leaveTo(url: string) {
  window.location.assign(url);
}
