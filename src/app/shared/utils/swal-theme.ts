/**
 * Aspecto común de las alertas (SweetAlert). main.ts pasa por aquí todas las
 * llamadas a Swal.fire, así que cada alerta solo dice qué muestra: el estilo
 * sale de las clases io-swal / io-toast (src/io-forms.css).
 */

/** Rojos usados históricamente en confirmButtonColor para acciones que se deshacen. */
const RED_BUTTONS = ['#dc3545', '#dc2626', '#b91c1c', '#d33', '#ef4444'];

/** Texto del botón que delata una acción destructiva: «Sí, eliminar», «Anular venta»… */
const DANGER_TEXT = /^\s*(s[ií],?\s+)?(eliminar|borrar|anular|quitar|retirar|desactivar|desconectar|suspender|rechazar|cancelar)(?![a-záéíóúñ])/i;

export function isDangerAlert(options: any): boolean {
  if (!options?.showCancelButton) return false; // sin alternativa no hay nada que confirmar
  return RED_BUTTONS.includes(String(options.confirmButtonColor || '').toLowerCase())
    || DANGER_TEXT.test(String(options.confirmButtonText || ''));
}

export function themedAlert(options: any): any {
  // Los diálogos con botones propios (Domicilios de Shotra) conservan su diseño
  if (options.buttonsStyling === false) return options;

  const { confirmButtonColor, cancelButtonColor, denyButtonColor, ...rest } = options;
  const own = options.customClass || {};
  const theme = options.toast ? 'io-toast' : isDangerAlert(options) ? 'io-swal io-swal-danger' : 'io-swal';
  const popup = [...new Set(`${theme} ${own.popup || ''}`.split(/\s+/).filter((c) => c && c !== 'swal-rounded'))].join(' ');
  return { ...rest, customClass: { ...own, popup } };
}
