import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { of } from 'rxjs';
import { OrderConfirmationComponent } from './order-confirmation.component';
import { ShopService } from '../../../../core/services/shop.service';
import { Order } from '../../../../models/shop.model';

registerLocaleData(localeEs);

const order: Order = {
  id: 1,
  orderNumber: 'CBT-2026-0001',
  status: 'paid',
  totalAmount: 19.99,
  shippingName: 'Ana',
  shippingEmail: 'ana@test.local',
  shippingAddress: 'Calle Mayor 1',
  shippingCity: 'Tomelloso',
  shippingPostalCode: '13700',
  shippingCountry: 'España',
  items: [],
  paidAt: new Date().toISOString(),
  shippedAt: null,
  trackingNumber: null,
  createdAt: new Date().toISOString(),
};

function setup(orderNumber: string, email?: string) {
  const shop = {
    getOrderByNumber: vi.fn().mockReturnValue(of(order)),
    getOrderByStripeSession: vi.fn().mockReturnValue(of(order)),
  };
  const route = {
    paramMap: of(convertToParamMap({ orderNumber })),
    snapshot: {
      queryParamMap: convertToParamMap(email ? { email } : {}),
      paramMap: convertToParamMap({ orderNumber }),
    },
  };

  TestBed.configureTestingModule({
    imports: [OrderConfirmationComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: route },
      { provide: ShopService, useValue: shop },
      { provide: Title, useValue: { setTitle: vi.fn() } },
    ],
  });

  const fixture = TestBed.createComponent(OrderConfirmationComponent);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, shop };
}

describe('OrderConfirmationComponent', () => {
  it('consulta el pedido por número pasando el email de la URL', () => {
    const { component, shop } = setup('CBT-2026-0001', 'ana@test.local');

    expect(shop.getOrderByNumber).toHaveBeenCalledWith('CBT-2026-0001', 'ana@test.local');
    expect(shop.getOrderByStripeSession).not.toHaveBeenCalled();
    expect(component.order()?.orderNumber).toBe('CBT-2026-0001');
    expect(component.isLoading()).toBe(false);
  });

  it('para IDs de sesión Stripe usa el endpoint de sesión con email', () => {
    const { component, shop } = setup('cs_test_123', 'ana@test.local');

    expect(shop.getOrderByStripeSession).toHaveBeenCalledWith('cs_test_123', 'ana@test.local');
    expect(shop.getOrderByNumber).not.toHaveBeenCalled();
    expect(component.order()?.id).toBe(1);
  });

  it('traduce los estados del pedido', () => {
    const { component } = setup('CBT-2026-0001', 'ana@test.local');

    expect(component.statusLabel('paid')).toBe('Pagado');
    expect(component.statusLabel('shipped')).toBe('Enviado');
    expect(component.statusLabel('desconocido')).toBe('desconocido');
  });
});
