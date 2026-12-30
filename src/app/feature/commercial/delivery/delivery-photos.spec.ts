import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY, of } from 'rxjs';
import { DeliveryRequestComponent } from './delivery-request.component';
import { ShotraService } from '../../../shared/services/shotra/shotra.service';

describe('DeliveryRequestComponent: fotos de la entrega', () => {
  let fixture: ComponentFixture<DeliveryRequestComponent>;
  const pixel = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  const req: any = {
    id: 'r1', title: 'Llevar torta', description: 'd', status: 'ACCEPTED', createdAt: new Date().toISOString(), proposals: [],
    contract: { id: 'c1', code: 'SHO-1', status: 'PENDING_CONFIRMATION' },
  };
  const el = () => fixture.nativeElement as HTMLElement;

  const open = async (extra: object) => {
    const contract = { id: 'c1', code: 'SHO-1', status: 'PENDING_CONFIRMATION', agreedPrice: 9000, requesterSignedAt: 'x', providerSignedAt: 'x', ...extra };
    const shotra = new Proxy({ getRequest: () => of(req), getContract: () => of(contract), getMyRequests: () => of([req]) } as any, {
      get: (t, k) => (k in t ? t[k] : () => EMPTY),
    });
    await TestBed.configureTestingModule({
      imports: [DeliveryRequestComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ShotraService, useValue: shotra }],
    }).compileComponents();
    fixture = TestBed.createComponent(DeliveryRequestComponent);
    fixture.componentInstance.open = true;
    fixture.componentInstance.openDetail(req);
    fixture.detectChanges();
  };
  afterEach(() => fixture.destroy());

  it('muestra las fotos y la nota junto al botón de confirmar', async () => {
    await open({ deliveryPhotos: [{ id: '1', url: pixel, createdAt: '' }, { id: '2', url: pixel, createdAt: '' }], deliveryNote: 'Lo recibió el portero' });
    expect(el().querySelectorAll('.delivery-photos img').length).toBe(2);
    expect(el().querySelector('.delivery-note')!.textContent).toContain('Lo recibió el portero');
    expect(el().querySelector('.contract-box')!.textContent).toContain('Recibí a satisfacción');
  });

  it('sin fotos ni nota no agrega nada', async () => {
    await open({ deliveryPhotos: [], deliveryNote: null });
    expect(el().querySelector('.contract-box')).not.toBeNull();
    expect(el().querySelector('.delivery-photos-title')).toBeNull();
  });
});
