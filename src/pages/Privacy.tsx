import { PHONE_DISPLAY, whatsappUrl } from '../lib/format';

/**
 * Personal data policy accepted at checkout (Ley 1581 de 2012). The owner's legal name, tax
 * identifier and address are still pending and must be added before launch.
 */
export function Privacy() {
  return (
    <div className="wrap page prose">
      <h1>Tratamiento de datos personales</h1>
      <p>
        Creaciones Laurita trata tus datos personales según la Ley 1581 de 2012 y sus normas reglamentarias.
      </p>
      <h2>Qué datos pedimos</h2>
      <p>
        Para entregarte tu compra pedimos tu nombre, correo, celular, departamento, ciudad, dirección e
        indicaciones para la entrega. No pedimos tu documento de identidad.
      </p>
      <h2>Para qué los usamos</h2>
      <p>
        Para preparar, enviar y hacer seguimiento a tu pedido, y para contactarte sobre él. No los vendemos ni
        los usamos para publicidad sin tu autorización.
      </p>
      <h2>Pagos</h2>
      <p>
        Pagas en Wompi: nunca vemos los datos de tu tarjeta ni de tu cuenta. Wompi nos informa solo el
        resultado y el valor del pago.
      </p>
      <h2>Tus derechos</h2>
      <p>
        Puedes conocer, actualizar, rectificar y pedir que eliminemos tus datos, o revocar esta autorización,
        escribiéndonos por <a href={whatsappUrl()} target="_blank" rel="noreferrer">WhatsApp</a> o llamando
        al {PHONE_DISPLAY}. Guardamos los datos de tus pedidos el tiempo que exige la ley.
      </p>
    </div>
  );
}
