import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY, of } from 'rxjs';
import { DeliveryRequestComponent } from './delivery-request.component';
import { ShotraQuestion, ShotraService } from '../../../shared/services/shotra/shotra.service';

describe('DeliveryRequestComponent: preguntas antes de ofertar', () => {
  let fixture: ComponentFixture<DeliveryRequestComponent>;
  let shotra: any;
  const req: any = { id: 'r1', title: 'Llevar torta', description: 'd', status: 'PUBLISHED', createdAt: new Date().toISOString(), proposals: [], pendingQuestions: 1 };
  const pending: ShotraQuestion = { id: 'q1', question: '¿Hay parqueadero?', answer: null, askerName: 'Carlos' };
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    shotra = new Proxy(
      {
        getRequest: jasmine.createSpy().and.callFake(() => of({ ...req })),
        getQuestions: jasmine.createSpy().and.returnValue(of([pending])),
        answerQuestion: jasmine.createSpy().and.returnValue(of([{ ...pending, answer: 'Sí, gratis' }])),
        getMyRequests: () => of([req]),
      } as any,
      { get: (t, k) => (k in t ? t[k] : () => EMPTY) },
    );
    await TestBed.configureTestingModule({
      imports: [DeliveryRequestComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ShotraService, useValue: shotra }],
    }).compileComponents();
    fixture = TestBed.createComponent(DeliveryRequestComponent);
    fixture.componentInstance.open = true;
    fixture.componentInstance.openDetail(req);
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());

  it('muestra la pregunta, envía la respuesta y deja de pedirla', async () => {
    expect(el().querySelector('.question-text')!.textContent).toContain('¿Hay parqueadero?');
    const button = () => el().querySelector<HTMLButtonElement>('.question-card .btn-accept');
    expect(button()!.disabled).toBeTrue();
    const area = el().querySelector<HTMLTextAreaElement>('.question-card textarea')!;
    area.value = '  Sí, gratis ';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button()!.click();
    fixture.detectChanges();
    expect(shotra.answerQuestion).toHaveBeenCalledOnceWith('r1', 'q1', 'Sí, gratis');
    expect(el().querySelector('.question-answer')!.textContent).toContain('Sí, gratis');
    expect(button()).toBeNull();
  });

  it('en una solicitud cerrada no se puede responder', () => {
    fixture.componentInstance.selectedRequest!.status = 'CANCELLED';
    fixture.detectChanges();
    expect(el().querySelector('.question-card')).not.toBeNull();
    expect(el().querySelector('.question-card textarea')).toBeNull();
  });
});
