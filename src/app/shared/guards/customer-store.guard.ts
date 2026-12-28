import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { decodeJwtPayload } from '../utils/jwt.util';

/** Rol de quien compra en la tienda del negocio; no es del equipo. */
export const CUSTOMER_ROLE = 'clienteInout';

/**
 * El cliente no entra a la aplicación, solo a la tienda. Authoriza ya no le da
 * sesión aquí; esto cubre las sesiones abiertas antes de ese cambio.
 */
export const customerStoreGuard: CanActivateFn = () => {
  if (typeof window === 'undefined' || sessionStorage.getItem('user_rol') !== CUSTOMER_ROLE) return true;
  const router = inject(Router);
  const tenantId = decodeJwtPayload(sessionStorage.getItem('authToken') || '')?.tenantId;
  // Solo la sesión de la aplicación: la de la tienda y su carrito se conservan
  for (const key of ['authToken', 'token', 'user_id', 'user_email', 'user_name', 'user_rol', 'user_rolDescription',
    'user_image', 'user_displayName', 'must_change_password', 'codePrefix', 'user_contracts']) {
    sessionStorage.removeItem(key);
  }
  return router.createUrlTree(tenantId ? ['/marketplace', tenantId] : ['/login']);
};
