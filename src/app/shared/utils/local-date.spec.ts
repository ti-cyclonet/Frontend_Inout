import { todayLocal, toLocalDateInput } from './local-date';

describe('local-date', () => {
  it('usa el día local, no el de UTC', () => {
    // 16 dic, 11:30 pm local: en UTC (Colombia) ya es 17 dic
    expect(toLocalDateInput(new Date(2026, 11, 16, 23, 30))).toBe('2026-12-16');
  });

  it('rellena mes y día con cero', () => {
    expect(toLocalDateInput(new Date(2027, 0, 5, 0, 1))).toBe('2027-01-05');
  });

  it('todayLocal coincide con la fecha local de ahora', () => {
    const d = new Date();
    expect(todayLocal()).toBe(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  });
});
