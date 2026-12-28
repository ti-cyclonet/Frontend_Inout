import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';

import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    })
    .compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  describe('cuenta de cliente', () => {
    const submit = () => {
      component.loginForm.setValue({ username: 'cliente@x.co', password: 'Clave123*' });
      component.onSubmit();
      return TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/auth/login'));
    };
    const links = () => Array.from(fixture.nativeElement.querySelectorAll('a.customer-store') as NodeListOf<HTMLAnchorElement>)
      .map((a) => [a.textContent!.trim(), a.getAttribute('href')]);
    beforeEach(() => sessionStorage.clear());

    it('no entra: muestra el enlace a cada una de sus tiendas', () => {
      const nav = spyOn(TestBed.inject(Router), 'navigate');
      submit().flush({ code: 'CUSTOMER_ONLY', stores: [{ tenantId: 't1', name: 'A' }, { tenantId: 't2', name: 'B' }] }, { status: 403, statusText: 'Forbidden' });
      expect(links()).toEqual([['Ir a A', '/marketplace/t1'], ['Ir a B', '/marketplace/t2']]);
      expect(sessionStorage.getItem('authToken')).toBeNull();
      expect(nav).not.toHaveBeenCalled();
    });

    it('tampoco entra si un Authoriza sin actualizar le da sesión', () => {
      const token = `x.${btoa(JSON.stringify({ tenantId: 't1' }))}.y`;
      submit().flush({ access_token: token, user: { rol: 'clienteInout' }, contract: { clientName: 'A' } });
      expect(links()).toEqual([['Ir a A', '/marketplace/t1']]);
      expect(sessionStorage.getItem('authToken')).toBeNull();
    });
  });
});
