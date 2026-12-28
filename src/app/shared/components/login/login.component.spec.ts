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
    const notice = () => fixture.nativeElement.querySelector('.customer-only')?.textContent || '';
    beforeEach(() => sessionStorage.clear());

    it('no entra: le indica que inicie sesión en el MarketPlace de la tienda', () => {
      const nav = spyOn(TestBed.inject(Router), 'navigate');
      submit().flush({ code: 'CUSTOMER_ONLY' }, { status: 403, statusText: 'Forbidden' });
      expect(notice()).toContain('No puedes iniciar sesión aquí');
      expect(sessionStorage.getItem('authToken')).toBeNull();
      expect(nav).not.toHaveBeenCalled();
    });

    it('tampoco entra si un Authoriza sin actualizar le da sesión', () => {
      submit().flush({ access_token: 'x.y.z', user: { rol: 'clienteInout' } });
      expect(notice()).toContain('MarketPlace de la tienda');
      expect(sessionStorage.getItem('authToken')).toBeNull();
    });

    it('con otro error no muestra el aviso', () => {
      submit().flush({ message: 'Incorrect credentials' }, { status: 401, statusText: 'Unauthorized' });
      fixture.detectChanges();
      expect(notice()).toBe('');
    });
  });
});
