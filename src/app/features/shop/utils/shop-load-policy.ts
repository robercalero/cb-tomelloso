/**
 * Política de espera antes de pedir productos en la tienda.
 *
 * La carga inicial (sin búsqueda) y los cambios de categoría/página deben ser
 * inmediatos: el SSR necesita la petición en el primer render. El debounce se
 * reserva para el texto que escribe el usuario.
 */
export const SHOP_SEARCH_DEBOUNCE_MS = 300;

export interface ShopLoadFilters {
  category?: string;
  search?: string;
  page: number;
  limit: number;
}

export function shopFetchDelayMs(filters: Pick<ShopLoadFilters, 'search'>): number {
  return filters.search ? SHOP_SEARCH_DEBOUNCE_MS : 0;
}
