import type { BusinessModules } from '../services/business-modules.service';

/**
 * Rol de la pantalla de preparación (kitchenInout). Solo tiene sentido si el
 * negocio tiene activa esa pantalla, y se llama como ella según el sector:
 * Cocina (restaurante), Producción (manufactura) o Alistamiento (los demás).
 */
export const PREP_ROLE = 'kitchenInout';

/** ¿Está activa la pantalla de preparación? Sin datos aún: no (igual que el menú). */
export function prepScreenOn(modules: BusinessModules | null | undefined): boolean {
  return !!modules?.modules?.find((m) => m.key === 'kitchen')?.enabled;
}

/** Nombre del rol según el negocio. */
export function prepRoleLabel(modules: BusinessModules | null | undefined): string {
  return modules?.kitchenLabel || 'Preparación';
}

/**
 * ¿Se muestra este rol de staff? El de preparación, solo con la pantalla activa
 * o si alguien ya lo tiene (`inUse`), para no esconder un rol asignado.
 */
export function showStaffRole(roleName: string | undefined, modules: BusinessModules | null | undefined, inUse = false): boolean {
  return roleName !== PREP_ROLE || inUse || prepScreenOn(modules);
}
