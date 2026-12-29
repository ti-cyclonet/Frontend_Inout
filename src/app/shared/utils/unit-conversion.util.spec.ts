import { shortUnit } from './unit-conversion.util';

describe('shortUnit', () => {
  it('traduce los códigos en inglés', () => {
    expect(['units', 'pcs', 'doz', 'pack', 'box'].map(shortUnit)).toEqual(['und', 'pza', 'doc', 'paq', 'caja']);
  });

  it('deja igual las demás unidades y vacío lo que no viene', () => {
    expect(['kg', 'ml', 'bandeja'].map(shortUnit)).toEqual(['kg', 'ml', 'bandeja']);
    expect(shortUnit(null)).toBe('');
    expect(shortUnit(undefined)).toBe('');
  });
});
