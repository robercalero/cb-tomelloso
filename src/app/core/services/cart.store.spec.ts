import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { of } from 'rxjs';
import { CartStore } from './cart.store';
import { ShopService } from './shop.service';
import { CartItem, Product } from '../../models/shop.model';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 1,
    categoryId: null,
    category: null,
    name: 'Camiseta',
    slug: 'camiseta',
    description: null,
    price: 19.99,
    comparePrice: null,
    images: null,
    sizes: ['S', 'M'],
    colors: null,
    stock: 10,
    sku: null,
    isActive: true,
    isFeatured: false,
    season: null,
    tags: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function cartItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    id: 1,
    sessionId: 's',
    userId: null,
    productId: 1,
    product: product(),
    quantity: 1,
    size: 'M',
    color: null,
    addedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('CartStore', () => {
  let shop: {
    getCart: ReturnType<typeof vi.fn>;
    addToCart: ReturnType<typeof vi.fn>;
    updateCartItem: ReturnType<typeof vi.fn>;
    removeCartItem: ReturnType<typeof vi.fn>;
    clearCart: ReturnType<typeof vi.fn>;
  };

  function createStore(): CartStore {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ShopService, useValue: shop },
      ],
    });
    return TestBed.inject(CartStore);
  }

  beforeEach(() => {
    localStorage.clear();
    shop = {
      getCart: vi.fn().mockReturnValue(of([])),
      addToCart: vi.fn().mockReturnValue(of(null)),
      updateCartItem: vi.fn().mockReturnValue(of(null)),
      removeCartItem: vi.fn().mockReturnValue(of(undefined)),
      clearCart: vi.fn().mockReturnValue(of(undefined)),
    };
  });

  afterEach(() => localStorage.clear());

  it('calcula cantidad, total redondeado y vacío tras cargar', () => {
    shop.getCart.mockReturnValue(
      of([cartItem({ id: 1, quantity: 2 }), cartItem({ id: 2, quantity: 1, product: product({ id: 2, price: 5 }) })]),
    );
    const store = createStore();

    store.loadCart();

    expect(store.items()).toHaveLength(2);
    expect(store.itemCount()).toBe(3);
    expect(store.total()).toBe(44.98); // 2 * 19.99 + 5
    expect(store.isEmpty()).toBe(false);
    expect(store.isLoading()).toBe(false);
  });

  it('redondea a céntimos para evitar errores de coma flotante', () => {
    shop.getCart.mockReturnValue(of([cartItem({ product: product({ price: 0.1 }), quantity: 3 })]));
    const store = createStore();

    store.loadCart();

    expect(store.total()).toBe(0.3);
  });

  it('añade un producto nuevo y fusiona cantidades del mismo producto/talla/color', () => {
    const store = createStore();
    const existing = cartItem({ id: 1, quantity: 2, size: 'M' });
    shop.getCart.mockReturnValue(of([existing]));
    store.loadCart();

    // Producto distinto: se añade.
    const other = cartItem({
      id: 2,
      productId: 2,
      product: product({ id: 2, name: 'Gorra', price: 10 }),
      size: 'Única',
    });
    shop.addToCart.mockReturnValue(of(other));
    store.addItem(2, 1, 'Única');
    expect(store.items()).toHaveLength(2);

    // Misma combinación: incrementa cantidad.
    shop.addToCart.mockReturnValue(of(cartItem({ id: 1, quantity: 1, size: 'M' })));
    store.addItem(1, 1, 'M');
    expect(store.items()).toHaveLength(2);
    expect(store.items().find(i => i.id === 1)?.quantity).toBe(3);
  });

  it('cantidad 0 elimina el artículo y no llama a actualizar', () => {
    const store = createStore();
    store.updateQuantity(5, 0);

    expect(shop.removeCartItem).toHaveBeenCalledWith(store.sessionId(), 5);
    expect(shop.updateCartItem).not.toHaveBeenCalled();
  });

  it('abre, cierra y alterna el carrito', () => {
    const store = createStore();
    expect(store.isOpen()).toBe(false);
    store.openCart();
    expect(store.isOpen()).toBe(true);
    store.toggleCart();
    expect(store.isOpen()).toBe(false);
    store.openCart();
    store.closeCart();
    expect(store.isOpen()).toBe(false);
  });
});
