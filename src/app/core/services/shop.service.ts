import { Injectable, inject, signal, DestroyRef } from '@angular/core';
import { Observable, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from './api.service';
import { Product, ProductCategory, CartItem, Order, CheckoutForm } from '../../models/shop.model';

@Injectable({ providedIn: 'root' })
export class ShopService {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);

  private _featuredProducts = signal<Product[]>([]);
  private _categories = signal<ProductCategory[]>([]);

  // `loaded` se marca al recibir la respuesta (aunque sea vacía o falle).
  private _loadedFeaturedProducts = signal(false);
  private _loadedCategories = signal(false);

  readonly featuredProducts = this._featuredProducts.asReadonly();
  readonly categories = this._categories.asReadonly();
  readonly loadedFeaturedProducts = this._loadedFeaturedProducts.asReadonly();
  readonly loadedCategories = this._loadedCategories.asReadonly();

  loadFeaturedProducts(): void {
    this.api.get<Product[]>('shop/products/featured').pipe(
      catchError(() => of([] as Product[])),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(p => {
      this._featuredProducts.set(p);
      this._loadedFeaturedProducts.set(true);
    });
  }

  loadCategories(): void {
    this.api.get<ProductCategory[]>('shop/categories').pipe(
      catchError(() => of([] as ProductCategory[])),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(c => {
      this._categories.set(c);
      this._loadedCategories.set(true);
    });
  }

  getProducts(filters: {
    category?: string;
    search?: string;
    page?: number;
    limit?: number;
  } = {}): Observable<{ products: Product[]; total: number; pages: number }> {
    const params: Record<string, string | number | undefined> = {};
    if (filters.category) params['category'] = filters.category;
    if (filters.search) params['search'] = filters.search;
    if (filters.page) params['page'] = filters.page;
    if (filters.limit) params['limit'] = filters.limit;
    return this.api.get<{ products: Product[]; total: number; pages: number }>('shop/products', params)
      .pipe(catchError(() => of({ products: [], total: 0, pages: 0 })));
  }

  /** Listado de administración: incluye inactivos y propaga errores a la vista. */
  getAdminProducts(filters: {
    page?: number;
    limit?: number;
  } = {}): Observable<{ products: Product[]; total: number; pages: number }> {
    const params: Record<string, string | number | undefined> = { includeInactive: 'true' };
    if (filters.page) params['page'] = filters.page;
    if (filters.limit) params['limit'] = filters.limit;
    return this.api.get<{ products: Product[]; total: number; pages: number }>('shop/products', params);
  }

  /** Reactiva un producto mediante el PATCH administrativo existente. */
  reactivateProduct(id: number): Observable<Product> {
    return this.api.patch<Product>(`shop/products/${id}`, { isActive: true });
  }

  getProductBySlug(slug: string): Observable<Product | null> {
    return this.api.get<Product>(`shop/products/${slug}`).pipe(
      catchError(() => of(null))
    );
  }

  getCart(sessionId: string): Observable<CartItem[]> {
    return this.api.get<CartItem[]>(`shop/cart/${sessionId}`).pipe(
      catchError(() => of([] as CartItem[]))
    );
  }

  addToCart(sessionId: string, item: {
    productId: number;
    quantity: number;
    size?: string;
    color?: string;
  }): Observable<CartItem | null> {
    return this.api.post<CartItem>(`shop/cart/${sessionId}`, item).pipe(
      catchError(() => of(null))
    );
  }

  updateCartItem(sessionId: string, itemId: number, quantity: number): Observable<CartItem | null> {
    return this.api.patch<CartItem | null>(`shop/cart/${sessionId}/${itemId}`, { quantity }).pipe(
      catchError(() => of(null))
    );
  }

  removeCartItem(sessionId: string, itemId: number): Observable<void> {
    return this.api.delete<void>(`shop/cart/${sessionId}/${itemId}`).pipe(
      catchError(() => of(undefined as unknown as void))
    );
  }

  clearCart(sessionId: string): Observable<void> {
    return this.api.delete<void>(`shop/cart/${sessionId}`).pipe(
      catchError(() => of(undefined as unknown as void))
    );
  }

  createCheckoutSession(data: {
    sessionId: string;
    form: CheckoutForm;
  }): Observable<{ url: string; sessionId: string } | null> {
    return this.api.post<{ url: string; sessionId: string }>('shop/payments/checkout', {
      ...data.form,
      sessionId: data.sessionId,
    }).pipe(
      catchError(() => of(null))
    );
  }

  getOrderByNumber(orderNumber: string, email?: string): Observable<Order | null> {
    const q = email ? `?email=${encodeURIComponent(email)}` : '';
    return this.api.get<Order>(`shop/orders/${orderNumber}${q}`).pipe(
      catchError(() => of(null))
    );
  }

  getOrderByStripeSession(stripeSessionId: string, email?: string): Observable<Order | null> {
    const q = email ? `?email=${encodeURIComponent(email)}` : '';
    return this.api.get<Order>(`shop/orders/by-stripe-session/${stripeSessionId}${q}`).pipe(
      catchError(() => of(null))
    );
  }
}
