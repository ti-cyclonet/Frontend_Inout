import { isDangerAlert, themedAlert } from './swal-theme';

describe('swal-theme', () => {
  it('pone el estilo común y quita los colores sueltos', () => {
    const r = themedAlert({ title: 'Listo', confirmButtonColor: '#0d6efd', cancelButtonColor: '#6c757d' });
    expect(r).toEqual({ title: 'Listo', customClass: { popup: 'io-swal' } });
  });

  it('marca como peligro lo que elimina o anula, por color o por texto', () => {
    expect(isDangerAlert({ showCancelButton: true, confirmButtonColor: '#DC3545' })).toBeTrue();
    expect(isDangerAlert({ showCancelButton: true, confirmButtonText: 'Sí, eliminar' })).toBeTrue();
    expect(isDangerAlert({ showCancelButton: true, confirmButtonText: 'Guardar' })).toBeFalse();
    expect(isDangerAlert({ confirmButtonColor: '#dc3545', confirmButtonText: 'Entendido' })).toBeFalse();
  });

  it('usa el estilo compacto en los avisos breves y conserva las clases propias', () => {
    expect(themedAlert({ toast: true }).customClass.popup).toBe('io-toast');
    const r = themedAlert({ customClass: { popup: 'io-swal swal-rounded mia', title: 't' } });
    expect(r.customClass).toEqual({ popup: 'io-swal mia', title: 't' });
  });

  it('respeta los diálogos con botones propios', () => {
    const o = { buttonsStyling: false, customClass: { popup: 'shotra-suggest-popup' } };
    expect(themedAlert(o)).toBe(o);
  });
});
