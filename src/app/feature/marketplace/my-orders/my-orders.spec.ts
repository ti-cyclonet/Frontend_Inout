import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CustomerOrder, MyOrdersComponent } from './my-orders.component';

const pedido = (extra: Partial<CustomerOrder> = {}): CustomerOrder => ({
  token: 'abc', orderCode: 'PED-1', status: 'CONFIRMED', createdAt: '2026-12-20T10:00:00Z', scheduledStart: null,
  fulfillment: 'DELIVERY', total: 50000, balanceDue: 50000, itemsText: 'Bandeja paisa', ...extra,
});

describe('Mis pedidos (sesión del cliente)', () => {
  async function abrir() {
    TestBed.configureTestingModule({ imports: [MyOrdersComponent], providers: [provideRouter([])] });
    const f = TestBed.createComponent(MyOrdersComponent);
    Object.assign(f.componentInstance, { baseUrl: '/api', token: 'jwt', storeId: 'mi-tienda' });
    f.detectChanges();
    await f.componentInstance.load();
    f.detectChanges();
    return f;
  }

  it('pide los de la cuenta con su sesión y enlaza al seguimiento', async () => {
    const spy = spyOn(window, 'fetch').and.callFake(async () => new Response(JSON.stringify([pedido()])));
    const f = await abrir();
    const [url, init] = spy.calls.mostRecent().args;
    expect(url).toBe('/api/orders/marketplace/me/orders');
    expect((init!.headers as any).Authorization).toBe('Bearer jwt');
    expect(f.nativeElement.querySelector('.mo-item').getAttribute('href')).toBe('/marketplace/mi-tienda/pedido/abc');
    expect(f.nativeElement.textContent).toContain('Por pagar');
  });

  it('un pedido entregado no muestra saldo y uno para recoger lo dice', async () => {
    spyOn(window, 'fetch').and.callFake(async () => new Response(JSON.stringify([
      pedido({ status: 'DELIVERED' }), pedido({ token: 'x', status: 'READY', fulfillment: 'PICKUP', balanceDue: 0 }),
    ])));
    const texto = (await abrir()).nativeElement.textContent;
    expect(texto).not.toContain('Por pagar');
    expect(texto).toContain('Listo para recoger');
  });

  it('avisa si la sesión venció, si falla y si no hay pedidos', async () => {
    const spy = spyOn(window, 'fetch').and.callFake(async () => new Response('{}', { status: 401 }));
    const f = await abrir();
    expect(f.componentInstance.error).toContain('sesión venció');
    spy.and.rejectWith(new Error('sin red'));
    await f.componentInstance.load();
    expect(f.componentInstance.error).toContain('No pudimos');
    spy.and.callFake(async () => new Response('[]'));
    await f.componentInstance.load();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Todavía no tienes pedidos');
  });
});
