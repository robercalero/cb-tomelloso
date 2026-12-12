import { SHOP_SEARCH_DEBOUNCE_MS, shopFetchDelayMs } from './shop-load-policy';

describe('shopFetchDelayMs', () => {
  it('no espera en la carga inicial', () => {
    expect(shopFetchDelayMs({})).toBe(0);
  });

  it('no espera al cambiar de categoría o página', () => {
    expect(shopFetchDelayMs({ search: undefined })).toBe(0);
  });

  it('espera el debounce solo cuando hay texto de búsqueda', () => {
    expect(shopFetchDelayMs({ search: 'camiseta' })).toBe(SHOP_SEARCH_DEBOUNCE_MS);
  });

  it('mantiene el debounce en 300 ms', () => {
    expect(SHOP_SEARCH_DEBOUNCE_MS).toBe(300);
  });
});
