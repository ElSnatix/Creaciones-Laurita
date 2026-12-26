# Tienda Creaciones Laurita
Objective: online store (web + app from one codebase) for a Colombian baby/girl dress brand.
Branch: feature/tienda. Delivery: ask-on-risk. Test runner: Vitest + Testing Library (`npm test`).

## Specs
- S1 Header: "Que salga en la parte de arriba el logo, a la parte izquierda, y en la parte derecha el buscador, el wishlist, el de rastrear un pedido, el de iniciar sesión y el carrito o bolso."
- S2 Home: "en la parte más baja, mostrar de una las modelos con los vestidos y dividirlo, tener filtros para que la gente pueda elegir qué quiere"
- S10 Sizes: "Las tallas de bebes van de 0 a 6", "Las tallas de niña son de 8 a 16", "Si de 2 en 2".
- S3 Product: "muestre la imagen, muestre las tallas, la información de los tamaños de las tallas, y pues que se pueda obviamente seleccionar el corazón para el wishlist"
- S4 Accounts: "deben tener seguridad, deben poder iniciar sesión el usuario para poder guardar todos los datos y todas las interacciones". Decision: Supabase.
- S5 Contact: "un icono de WhatsApp, un icono de un teléfono que pueda redirigirlo a el número telefónico o al WhatsApp" with number "(310-326-5383)".
- S6 Checkout: "debe llenar los datos del comprador, el número, la dirección y todo, y además pues una pasarela de pagos [...] todo con seguridad, protección a los datos de pago". Decision: Wompi; card data never reaches our server.
- S7 Look: "un diseño moderno con algunas transiciones al interactuar con la pagina/aplicacion. Usa los colores amenos segun el logo"; reference stores: "Ella, H&M".
- S8 Web + app: "tener la página web y la aplicación". Decision: one codebase, installable, packageable for Play Store and App Store.
- S9 Catalogue: "vestidos para bebés y niñas. Además, vende accesorios como por ejemplo balacas o toreros". Client will supply more images, including another main image.

## Tasks
- [x] T1 Visual directions for the home page; user picks one (S1-S3, S5, S7) — inline — done, user chose 03-catalogo
- [x] T2 Project base, design system, header, home, contact (S1, S2, S5, S7, S9) — inline — done, see L9
- [x] T3 Product page, size guide, filters, search, local wishlist and bag (S2, S3, S10) — inline — done, see L9
- [ ] T4 Supabase schema, access rules, sign-in, saved wishlist and bag (S4) — pending, high risk: security
- [ ] T5 Checkout and Wompi, server-side prices, signed webhooks (S6) — pending, high risk: security
- [ ] T6 Order tracking (S1) — pending
- [ ] T7 Installable app and store packaging (S8) — pending

## Log
- L1 Original request, verbatim: "Bueno, te cuento. Voy a crear un proyecto de crear la página web y además hacer una plataforma de compra de los productos desde la página web y además a la vez en una aplicación. Es decir, tener la página web y la aplicación. Te cuento acerca de la empresa. Se llama Creaciones Laurita. Es una empresa colombiana que vende vestidos para bebés y niñas. Además, vende accesorios como por ejemplo balacas o toreros. Entonces, quiero que hagas la página y la aplicación con un estilo como las páginas de ropa de mujer. Por ejemplo, Ella, H&M, entre otras. ¿Qué quiero decir con esto? Que salga en la parte de arriba el logo, a la parte izquierda, y en la parte derecha el buscador, el wishlist, el de rastrear un pedido, el de iniciar sesión y el carrito o bolso. Además, en la parte más baja, mostrar de una las modelos con los vestidos y dividirlo, tener filtros para que la gente pueda elegir qué quiere, y además en las imágenes de los vestidos, en la parte inferior, cuando uno pueda entrar, pues muestre la imagen, muestre las tallas, la información de los tamaños de las tallas, y pues que se pueda obviamente seleccionar el corazón para el wishlist. La página y la aplicación deben tener seguridad, deben poder iniciar sesión el usuario para poder guardar todos los datos y todas las interacciones que te conté anteriormente. También debe tener un icono en alguna parte de la aplicación y página de comunicación. Es decir, un icono de WhatsApp, un icono de un teléfono que pueda redirigirlo a el número telefónico o al WhatsApp. Que en este caso el número es (310-326-5383). En la carpeta de este proyecto están algunas imágenes, no tengo todas, pero cuando tenga las imágenes voy a poder dártelas para ponerlas bien. También te quiero poner una buena imagen como una imagen principal. Ahí te dejé una, pero quiero otra. Solo además quiero, cuando ya se quiera hacerle la compra del carrito, pues debe llenar los datos del comprador, el número, la dirección y todo, y además pues una pasarela de pagos, no sé, la que más se usa en Colombia, pues para poder hacer el pago y directamente, todo con seguridad, protección a los datos de pago. Entonces, eso es todo.Recuerda tener un diseño moderno con algunas transiciones al interactuar con la pagina/aplicacion. Usa los colores amenos segun el logo, etc."
- L2 User decisions: web + app from one codebase; Wompi; Supabase; see visual directions first.
- L3 Assets: principal.jpg is 597x335; vestido3/4 about 205x245 (too small to publish); accesorios.jpg shows a blouse and denim skirt, not accessories. Prices, sizes and measurements are missing; prototypes use examples.
- L4 Design: `design/inicio-laurita/` with 01-vitrina.html, 02-album.html, 03-catalogo.html. Source templates in `src/`; run `node design/inicio-laurita/src/build.mjs`.
- L5 T1 check: headless Chrome at 1440 and 500 px, 15 interaction checks passed on each artboard. Sign-in, tracking and payment are mock-ups only. Next step: user picks a direction, then T2.
- L6 User comments on 03-catalogo.html, verbatim: "Quiero que esta parte sea como la segunda opcion, es decir portada fucsia, pero unicamente con esta foto pero mas grande." / "Vestidos con estilos únicos y diseños exclusivos" / "Quita esto" (hero subtitle) / "Las tallas de bebes van de 0 a 6" / "Las tallas de niña son de 8 a 16". Assumption: even sizes (0,2,4,6 and 8,10,12,14,16); to be confirmed.
- L7 User approval, verbatim: "1.Si de 2 en 2. 2.Si propuesta 3 con los comentarios que te di." Chosen artboard: 03-catalogo.html; 01 and 02 are alternatives.
- L8 Architecture: Vite + React + TypeScript single-page app, Supabase (Postgres with row-level security + Edge Functions), Capacitor for the stores. Why: one static bundle runs on the web and inside the native apps; prices are always computed on the server. Tradeoff: less SEO than server rendering.
- L9 T2 and T3 evidence: 11 Vitest tests and the build pass; checked in Chrome at 1440 and 500 px. The browser check found a crash the tests missed (an effect returned the promise of window.scrollTo); reproduced RED 11/11 under StrictMode, then GREEN. Catalogue, prices, stock and measurements are examples.
