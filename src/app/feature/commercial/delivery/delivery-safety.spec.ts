import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY, of } from 'rxjs';
import Swal from 'sweetalert2';
import { DeliveryRequestComponent } from './delivery-request.component';
import { ShotraService } from '../../../shared/services/shotra/shotra.service';

describe('DeliveryRequestComponent: reportar o bloquear', () => {
  let fixture: ComponentFixture<DeliveryRequestComponent>;
  let shotra: any;
  const proposal = { id: 'p1', price: 9000, description: 'voy', status: 'PENDING', provider: { id: 'd1', displayName: 'Carlos' } };
  const req: any = { id: 'r1', title: 'Llevar torta', description: 'd', status: 'IN_PROPOSALS', createdAt: new Date().toISOString(), proposals: [proposal] };
  const el = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) => [...Array.from(el().querySelectorAll('button'))].find((b) => b.textContent!.includes(text))!;

  const open = async (contract?: object) => {
    const detail = contract ? { ...req, status: 'ACCEPTED', contract: { id: 'c1', code: 'SHO-1', status: 'SIGNED' }, proposals: [{ ...proposal, status: 'ACCEPTED' }] } : req;
    shotra = new Proxy({
      getRequest: jasmine.createSpy().and.callFake(() => of({ ...detail })), getContract: () => of(contract), getMyRequests: () => of([detail]), getQuestions: () => of([]),
      reportPerson: jasmine.createSpy().and.returnValue(of({})), blockPerson: jasmine.createSpy().and.returnValue(of({})),
    } as any, { get: (t, k) => (k in t ? t[k] : () => EMPTY) });
    await TestBed.configureTestingModule({
      imports: [DeliveryRequestComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ShotraService, useValue: shotra }],
    }).compileComponents();
    fixture = TestBed.createComponent(DeliveryRequestComponent);
    fixture.componentInstance.open = true;
    fixture.componentInstance.openDetail(req);
    fixture.detectChanges();
  };
  beforeEach(() => spyOn(Swal, 'fire').and.resolveTo({} as any));
  afterEach(() => fixture.destroy());

  it('desde una oferta: exige motivo y texto, y envía el reporte con la solicitud', async () => {
    await open();
    button('Reportar o bloquear').click();
    fixture.detectChanges();
    expect(button('Enviar reporte').disabled).toBeTrue();
    button('Me sentí en peligro').click();
    const area = el().querySelector<HTMLTextAreaElement>('#safetyText')!;
    area.value = '  Me siguió hasta la puerta ';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el().querySelector('.safety-emergency')).not.toBeNull();
    button('Enviar reporte').click();
    fixture.detectChanges();
    expect(shotra.reportPerson).toHaveBeenCalledOnceWith({ profileId: 'd1', reason: 'UNSAFE', description: 'Me siguió hasta la puerta', block: true, requestId: 'r1' });
    expect(el().querySelector('#safetyText')).toBeNull();
    expect(shotra.getRequest).toHaveBeenCalledTimes(2);
  });

  it('muestra la insignia solo al domiciliario verificado', async () => {
    await open();
    expect(el().querySelector('.offer-verified')).toBeNull();
    fixture.componentInstance.selectedRequest!.proposals[0].provider!.identityVerifiedAt = '2027-01-02T15:00:00Z';
    fixture.detectChanges();
    expect(el().querySelector('.offer-verified')!.textContent).toContain('Identidad verificada');
  });

  it('desde el contrato: un solo acceso y permite solo bloquear', async () => {
    await open({ id: 'c1', code: 'SHO-1', status: 'SIGNED', agreedPrice: 9000, providerId: 'd1' });
    expect(el().querySelectorAll('.btn-safety').length).toBe(1);
    button('Reportar o bloquear').click();
    fixture.detectChanges();
    expect(el().textContent).toContain('¿Qué pasó con Carlos?');
    button('Solo bloquear').click();
    expect(shotra.blockPerson).toHaveBeenCalledOnceWith('d1');
    expect(shotra.reportPerson).not.toHaveBeenCalled();
  });
});
