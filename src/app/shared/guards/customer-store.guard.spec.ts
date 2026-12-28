import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { customerStoreGuard } from './customer-store.guard';
import { routes } from '../../app.routes';

const jwt = (payload: object) => `x.${btoa(JSON.stringify(payload))}.y`;

describe('customerStoreGuard', () => {
  const run = () => TestBed.runInInjectionContext(() => customerStoreGuard({} as any, {} as any));
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });
  afterEach(() => sessionStorage.clear());

  it('manda al cliente a su tienda, cierra su sesión de la aplicación y conserva la de la tienda', () => {
    sessionStorage.setItem('authToken', jwt({ tenantId: 't-1', rol: 'clienteInout' }));
    sessionStorage.setItem('token', 'x');
    sessionStorage.setItem('user_rol', 'clienteInout');
    sessionStorage.setItem('marketplace_client_token_t-1', 'tienda');
    const r = run() as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(r)).toBe('/marketplace/t-1');
    expect(sessionStorage.getItem('authToken')).toBeNull();
    expect(sessionStorage.getItem('token')).toBeNull();
    expect(sessionStorage.getItem('marketplace_client_token_t-1')).toBe('tienda');
  });

  it('deja pasar al equipo del negocio', () => {
    for (const rol of ['adminInout', 'operatorInout', 'viewerInout', 'kitchenInout']) {
      sessionStorage.setItem('user_rol', rol);
      expect(run()).toBeTrue();
    }
  });

  it('toda ruta que exige sesión pasa por el guard', () => {
    for (const r of routes.filter((x) => x.canActivate?.length)) {
      expect(r.canActivate).withContext(r.path || '(aplicación)').toContain(customerStoreGuard);
    }
  });
});
