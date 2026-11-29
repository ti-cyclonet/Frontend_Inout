import { billingProfileErrors, emptyBillingProfile } from './billing-profile.service';

const EMPRESA = {
  ...emptyBillingProfile(),
  personType: 'J' as const, businessName: 'Restaurante El Faro S.A.S.', documentType: 'NIT' as const,
  documentNumber: '890.903.938', checkDigit: 8, address: 'Cra 5 # 10-20', city: 'Cartagena',
  phone: '300 123 4567', billingEmail: 'facturas@elfaro.co', taxRegime: '48' as const,
};

describe('Datos de facturación · validación (igual a Authoriza)', () => {
  it('una empresa completa con NIT y DV correctos no tiene errores', () => {
    expect(billingProfileErrors(EMPRESA)).toEqual([]);
  });

  it('detecta el dígito de verificación equivocado o faltante', () => {
    expect(billingProfileErrors({ ...EMPRESA, checkDigit: 3 })).toEqual(['El dígito de verificación no coincide con el NIT. Revisa el número en tu RUT.']);
    expect(billingProfileErrors({ ...EMPRESA, checkDigit: null })).toEqual(['Escribe el dígito de verificación del NIT.']);
  });

  it('persona natural con cédula', () => {
    const p = { ...EMPRESA, personType: 'N' as const, businessName: '', firstNames: 'Juan', lastNames: 'Gómez', documentType: 'CC' as const, documentNumber: '1047000111', checkDigit: null };
    expect(billingProfileErrors(p)).toEqual([]);
    expect(billingProfileErrors({ ...p, documentNumber: '12' })).toEqual(['Escribe un número de cédula válido (solo dígitos).']);
  });

  it('una persona jurídica solo con NIT', () => {
    expect(billingProfileErrors({ ...EMPRESA, documentType: 'CC' })).toContain('Una persona jurídica se factura con NIT.');
  });
});
