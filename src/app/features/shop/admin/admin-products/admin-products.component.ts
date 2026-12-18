import { ChangeDetectionStrategy, Component, computed, inject, signal, DestroyRef } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ShopService } from '../../../../core/services/shop.service';
import { AuthService } from '../../../../core/services/auth.service';
import { Product } from '../../../../models/shop.model';

const PAGE_LIMIT = 20;

@Component({
  selector: 'app-admin-products',
  standalone: true,
  imports: [RouterLink, CurrencyPipe],
  template: `
    @if (!authService.isEditor()) {
      <div class="admin-access-denied">
        <p>Necesitas permisos de administrador o editor para acceder.</p>
        <a routerLink="/">Volver al inicio</a>
      </div>
    } @else {
      <div class="admin-products">
        <div class="admin-header">
          <h1>Gesti&oacute;n de productos</h1>
          <a routerLink="/admin/tienda/nuevo" class="btn-add">+ Nuevo producto</a>
        </div>

        @if (initialLoading()) {
          <div class="state">Cargando productos…</div>
        } @else if (initialError()) {
          <div class="state state--error">
            <p>{{ error() }}</p>
            <button type="button" class="btn-retry" (click)="retry()">Reintentar</button>
          </div>
        } @else {
          @if (error()) {
            <div class="inline-error">
              <span>{{ error() }}</span>
              <button type="button" class="btn-retry" (click)="retry()">Reintentar</button>
            </div>
          }
          @if (actionError()) {
            <div class="inline-error">{{ actionError() }}</div>
          }

          <table class="admin-table">
            <thead>
              <tr>
                <th>Producto</th>
                <th>Categor&iacute;a</th>
                <th>Precio</th>
                <th>Stock</th>
                <th>Destacado</th>
                <th>Activo</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              @for (product of products(); track product.id) {
                <tr [class.row--inactive]="!product.isActive">
                  <td>
                    <div class="product-cell">
                      @if (product.images?.[0]) {
                        <img [src]="product.images![0]" [alt]="product.name" class="product-thumb" width="40" height="40" loading="lazy" />
                      }
                      <div>
                        <span class="product-name">{{ product.name }}</span>
                        <span class="product-slug">{{ product.slug }}</span>
                      </div>
                    </div>
                  </td>
                  <td>{{ product.category?.name || '-' }}</td>
                  <td>{{ product.price | currency:'EUR':'symbol':'1.2-2':'es' }}</td>
                  <td>
                    @if (product.stock > 0 && product.stock < 5) {
                      <span class="stock-low">¡Solo {{ product.stock }}!</span>
                    } @else if (product.stock === 0) {
                      <span class="stock-none">Sin stock</span>
                    } @else {
                      {{ product.stock }}
                    }
                  </td>
                  <td>{{ product.isFeatured ? 'S&iacute;' : 'No' }}</td>
                  <td>
                    @if (product.isActive) {
                      <span class="badge badge--active">Activo</span>
                    } @else {
                      <span class="badge badge--inactive">Inactivo</span>
                    }
                  </td>
                  <td>
                    <div class="actions">
                      <a [routerLink]="['/admin/tienda', product.slug]" [state]="{ product }" class="btn-edit">Editar</a>
                      @if (!product.isActive) {
                        <button
                          type="button"
                          class="btn-reactivate"
                          [disabled]="reactivatingId() === product.id"
                          (click)="reactivate(product)"
                        >
                          {{ reactivatingId() === product.id ? 'Reactivando…' : 'Reactivar' }}
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="empty">No hay productos</td>
                </tr>
              }
            </tbody>
          </table>

          @if (hasMore() && !error()) {
            <div class="load-more">
              <button type="button" class="btn-load" [disabled]="loading()" (click)="loadMore()">
                {{ loading() ? 'Cargando…' : 'Cargar más' }}
              </button>
            </div>
          }
        }
      </div>
    }
  `,
  styles: [`
    .admin-products { padding: 2rem; max-width: 1200px; margin: 0 auto; }
    .admin-header {
      display: flex; justify-content: space-between;
      align-items: center; margin-bottom: 2rem;
    }
    .admin-header h1 { font-family: var(--font-heading); font-weight: 800; margin: 0; }
    .btn-add {
      padding: 0.6rem 1.25rem; background: var(--color-primary);
      color: white; text-decoration: none; border-radius: var(--radius-md);
      font-weight: 600;
    }
    .admin-table {
      width: 100%; border-collapse: collapse;
      background: white; border-radius: var(--radius-lg);
      overflow: hidden; box-shadow: var(--shadow-card);
    }
    .admin-table th {
      text-align: left; padding: 0.75rem 1rem;
      background: var(--color-dark); color: white;
      font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.05em;
    }
    .admin-table td { padding: 0.75rem 1rem; border-bottom: 1px solid var(--color-border); font-size: 0.9rem; }
    .product-cell { display: flex; align-items: center; gap: 0.75rem; }
    .product-thumb { width: 40px; height: 40px; object-fit: cover; border-radius: 4px; }
    .product-name { display: block; font-weight: 600; }
    .product-slug { font-size: 0.75rem; color: var(--color-text-muted); }
    .stock-low { background: #fef9e7; color: #e67e22; padding: 0.15rem 0.5rem; border-radius: 10px; font-size: 0.75rem; font-weight: 700; white-space: nowrap; }
    .stock-none { background: #fdedec; color: #c0392b; padding: 0.15rem 0.5rem; border-radius: 10px; font-size: 0.75rem; font-weight: 700; }
    .btn-edit {
      padding: 0.35rem 0.75rem; background: var(--color-secondary);
      color: white; text-decoration: none; border-radius: 4px; font-size: 0.8rem;
    }
    .actions { display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap; }
    .row--inactive { background: #fafafa; opacity: 0.72; }
    .badge { font-size: 0.75rem; font-weight: 600; padding: 0.15rem 0.45rem; border-radius: 4px; }
    .badge--active { background: #e6f7e6; color: #27ae60; }
    .badge--inactive { background: #fde8e8; color: #c0392b; }
    .btn-reactivate {
      padding: 0.35rem 0.75rem; background: #e8f0fe; color: #1a73e8;
      border: none; border-radius: 4px; font-size: 0.8rem; font-weight: 600; cursor: pointer;
    }
    .btn-reactivate:disabled { opacity: 0.5; cursor: not-allowed; }
    .state {
      display: flex; flex-direction: column; align-items: center; gap: 0.75rem;
      text-align: center; color: var(--color-text-muted); padding: 2.5rem 1rem;
      background: white; border-radius: var(--radius-lg); box-shadow: var(--shadow-card);
    }
    .state--error { color: #c0392b; }
    .state p { margin: 0; }
    .inline-error {
      display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;
      background: #fde8e8; color: #c0392b; padding: 0.75rem 1rem;
      border-radius: 6px; margin-bottom: 1rem; font-size: 0.85rem;
    }
    .btn-retry { background: #e8f0fe; color: #1a73e8; border: none; border-radius: 6px; padding: 0.35rem 0.75rem; font-size: 0.8rem; font-weight: 600; cursor: pointer; }
    .empty { text-align: center; color: var(--color-text-muted); padding: 2rem 1rem; }
    .admin-access-denied {
      text-align: center; padding: 4rem 2rem; color: var(--color-text-muted);
    }
    .load-more { display: flex; justify-content: center; padding: 1.5rem 0; }
    .btn-load {
      padding: 0.6rem 1.5rem; background: var(--color-primary);
      color: white; border: none; border-radius: var(--radius-md);
      font-weight: 600; cursor: pointer;
    }
    .btn-load:disabled { opacity: 0.5; cursor: not-allowed; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminProductsComponent {
  private shopService = inject(ShopService);
  private destroyRef = inject(DestroyRef);
  readonly authService = inject(AuthService);

  readonly page = signal(1);
  readonly products = signal<Product[]>([]);
  readonly totalPages = signal(1);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);
  readonly reactivatingId = signal<number | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly initialLoading = computed(() => this.loading() && !this.loaded());
  readonly initialError = computed(() => !this.loading() && !this.loaded() && this.error() !== null);
  readonly hasMore = computed(() => this.page() < this.totalPages());

  constructor() {
    this.loadProducts();
  }

  protected loadMore(): void {
    if (this.loading() || !this.hasMore()) return;
    this.loadProducts(true, this.page() + 1);
  }

  protected retry(): void {
    const append =
      this.loaded() && this.products().length > 0 && this.page() < this.totalPages();
    this.loadProducts(append, append ? this.page() + 1 : 1);
  }

  protected reactivate(product: Product): void {
    if (this.reactivatingId() !== null) return;
    this.reactivatingId.set(product.id);
    this.actionError.set(null);
    this.shopService.reactivateProduct(product.id).pipe(
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: updated => {
        this.products.update(list =>
          list.map(p => (p.id === product.id ? { ...p, ...updated, isActive: true } : p)),
        );
        this.reactivatingId.set(null);
      },
      error: () => {
        this.actionError.set('No se pudo reactivar el producto');
        this.reactivatingId.set(null);
      },
    });
  }

  private loadProducts(append = false, targetPage = this.page()): void {
    this.loading.set(true);
    this.error.set(null);
    this.shopService.getAdminProducts({ page: targetPage, limit: PAGE_LIMIT }).pipe(
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: res => {
        this.page.set(targetPage);
        this.totalPages.set(Math.max(1, res.pages || 1));
        if (append) {
          this.products.update(p => [...p, ...res.products]);
        } else {
          this.products.set(res.products);
        }
        this.loaded.set(true);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No se pudieron cargar los productos');
        this.loading.set(false);
      },
    });
  }
}
