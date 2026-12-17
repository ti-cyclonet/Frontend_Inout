/**
 * Fechas 'YYYY-MM-DD' en la hora local del navegador (Colombia, UTC−5).
 *
 * `new Date().toISOString().slice(0, 10)` da la fecha en UTC: después de las
 * 7 pm en Colombia ya es mañana, y los formularios (compras, Kardex, ventas…)
 * proponían como "hoy" la fecha del día siguiente.
 */
export function toLocalDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Hoy en la hora local, para inputs de fecha y nombres de archivo. */
export function todayLocal(): string {
  return toLocalDateInput(new Date());
}
