import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { of, throwError } from 'rxjs';
import { CheckoutComponent } from './checkout.component';
import { CartStore } from '../../../../core/services/cart.store';
import { ShopService } from '../../../../core/services/shop.service';

registerLocaleData(localeEs);

describe('CheckoutComponent (formularios y pago)', () => {
  function setup(emptyCart = false) {
    const items = emptyCart
      ? []
      : [
          {
            id: 1,
            sessionId: 'sess-test-12345',
            userId: null,
            productId: 10,
            product: {
              id: 10,
              categoryId: null,
              category: null,
              name: 'Camiseta',
              slug: 'camiseta',
              description: null,
              price: 25,
              comparePrice: null,
              images: ['/images/camiseta.jpg'],
              sizes: ['M'],
              colors: null,
              stock: 5,
              sku: null,
              isActive: true,
              isFeatured: false,
              season: null,
              tags: null,
              createdAt: new Date().toISOString(),
            },
            quantity: 2,
            size: 'M',
            color: null,
            addedAt: new Date().toISOString(),
          },
        ];

    const cartStore = {
      items: signal(items),
      isEmpty: signal(emptyCart),
      formattedTotal: signal('50,00 €'),
      sessionId: signal('sess-test-12345'),
    };
    const shopService = {
      createCheckoutSession: vi.fn().mockReturnValue(of({ error: 'Stripe mock detenido' })),
    };

    TestBed.configureTestingModule({
      imports: [CheckoutComponent],
      providers: [
        provideRouter([]),
        { provide: CartStore, useValue: cartStore },
        { provide: ShopService, useValue: shopService },
        { provide: Title, useValue: { setTitle: vi.fn() } },
        { provide: PLATFORM_ID, useValue: 'server' },
      ],
    });

    const fixture = TestBed.createComponent(CheckoutComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, shopService };
  }

  it('valida código postal de 5 dígitos y campos obligatorios', () => {
    const { component, shopService } = setup();
    component.checkoutForm.patchValue({
      shippingName: 'A',
      shippingEmail: 'mal',
      shippingAddress: 'C/',
      shippingCity: 'T',
      shippingPostalCode: '123',
    });

    component.placeOrder();

    expect(component.checkoutForm.invalid).toBe(true);
    expect(component.checkoutForm.touched).toBe(true);
    expect(shopService.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('envía formulario válido limpiando opcionales vacíos a undefined', () => {
    const { component, shopService } = setup();
    component.checkoutForm.setValue({
      shippingName: 'Ana López',
      shippingEmail: 'ana@test.local',
      shippingPhone: '   ',
      shippingAddress: 'Calle Mayor 10',
      shippingCity: 'Tomelloso',
      shippingPostalCode: '13700',
      shippingCountry: 'España',
      notes: '',
    });

    component.placeOrder();

    expect(shopService.createCheckoutSession).toHaveBeenCalledWith({
      sessionId: 'sess-test-12345',
      form: {
        shippingName: 'Ana López',
        shippingEmail: 'ana@test.local',
        shippingPhone: undefined,
        shippingAddress: 'Calle Mayor 10',
        shippingCity: 'Tomelloso',
        shippingPostalCode: '13700',
        shippingCountry: 'España',
        notes: undefined,
      },
    });
    expect(component.errorMessage()).toBe('Stripe mock detenido');
    expect(component.isProcessing()).toBe(false);
  });

  it('muestra el mensaje de error HTTP cuando falla el checkout', () => {
    const { component, shopService } = setup();
    shopService.createCheckoutSession.mockReturnValue(
      throwError(() => ({ error: { message: ['Stock insuficiente'] } })),
    );
    component.checkoutForm.setValue({
      shippingName: 'Ana López',
      shippingEmail: 'ana@test.local',
      shippingPhone: '600000000',
      shippingAddress: 'Calle Mayor 10',
      shippingCity: 'Tomelloso',
      shippingPostalCode: '13700',
      shippingCountry: 'España',
      notes: 'Urgente',
    });

    component.placeOrder();

    expect(component.errorMessage()).toBe('Stock insuficiente');
    expect(component.isProcessing()).toBe(false);
  });
});
