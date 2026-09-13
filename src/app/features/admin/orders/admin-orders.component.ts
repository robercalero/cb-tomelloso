import { ChangeDetectionStrategy, Component, computed, inject, signal, DestroyRef } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { ToastService } from '../../../core/services/toast.service';
import { Order } from '../../../models/shop.model';

const STATUS_OPTIONS = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Pendiente',
  paid: 'Pagado',
  processing: 'Procesando',
  shipped: 'Enviado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
  refunded: 'Reembolsado',
};
const ORDER_TRANSITIONS: Record<string, string[]> = {
  // Idénticas al backend (orders.service validTransitions).
  pending: ['paid', 'cancelled'],
  paid: ['processing', 'refunded'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
  refunded: [],
};

@Component({
  selector: 'app-admin-orders',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, RouterLink],
  template: `
    <div class="page">
      <div class="page__header">
        <h1>Pedidos</h1>
      </div>

      <div class="table-wrapper">
        <table class="table">
          <thead>
            <tr>
              <th>Nº Pedido</th>
              <th>Cliente</th>
              <th>Email</th>
              <th>Total</th>
              <th>Estado</th>
              <th>Fecha</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            @for (order of orders(); track order.id) {
              <tr>
                <td><strong>#{{ order.orderNumber }}</strong></td>
                <td>{{ order.shippingName }}</td>
                <td>{{ order.shippingEmail }}</td>
                <td>{{ order.totalAmount | currency:'EUR':'symbol':'1.2-2':'es' }}</td>
                <td>
                  <select
                    class="status-select"
                    [value]="order.status"
                    [disabled]="updating() === order.id"
                    (change)="updateStatus(order.id, targetValue($event))"
                  >
                    @for (opt of allowedOptionsMap().get(order.id) ?? [order.status]; track opt) {
                      <option [value]="opt">{{ ORDER_STATUS_LABELS[opt] || opt }}</option>
                    }
                  </select>
                </td>
                <td>{{ order.createdAt | date:'dd/MM/yyyy HH:mm' }}</td>
                <td class="actions">
                  <a [routerLink]="['/admin/pedidos', order.orderNumber]" class="btn btn--sm" title="Ver">👁️</a>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="empty">No hay pedidos registrados</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (hasMore()) {
        <div class="load-more">
          <button type="button" class="btn btn--load" [disabled]="loading()" (click)="loadOrders(true)">
            {{ loading() ? 'Cargando…' : 'Cargar más pedidos' }}
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    .page { padding: 2rem; max-width: 1200px; margin: 0 auto; }
    .page__header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; }
    .page__header h1 { font-family: var(--font-heading); font-weight: 800; margin: 0; }
    .table-wrapper { background: white; border-radius: 12px; box-shadow: 0 1px 4px rgba(0,0,0,0.06); overflow-x: auto; }
    .table { width: 100%; border-collapse: collapse; }
    .table th, .table td { padding: 0.75rem 1rem; text-align: left; font-size: 0.85rem; border-bottom: 1px solid #eee; }
    .table th { font-weight: 700; color: var(--color-text-muted); background: #fafafa; }
    .table tbody tr:hover { background: #f8f9fa; }
    .empty { text-align: center; color: var(--color-text-muted); padding: 2rem !important; }
    .actions { display: flex; gap: 0.25rem; }
    .btn { border: none; cursor: pointer; padding: 0.35rem 0.6rem; border-radius: 6px; font-size: 0.8rem; text-decoration: none; display: inline-flex; align-items: center; }
    .btn--sm { padding: 0.25rem 0.5rem; font-size: 0.85rem; }
    .btn--load { background: #1a5276; color: white; padding: 0.6rem 1.5rem; font-weight: 600; }
    .btn--load:disabled { opacity: 0.5; cursor: not-allowed; }
    .load-more { display: flex; justify-content: center; padding: 1.5rem; }
    .status-select { padding: 0.3rem 0.5rem; border: 1px solid #ddd; border-radius: 6px; font-size: 0.8rem; background: white; cursor: pointer; }
    .status-select:disabled { opacity: 0.5; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminOrdersComponent {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);

  readonly orders = signal<Order[]>([]);
  readonly updating = signal<number | null>(null);
  readonly cursor = signal<string | null>(null);
  readonly hasMore = signal(false);
  readonly loading = signal(false);

  protected readonly STATUS_OPTIONS = STATUS_OPTIONS;
  protected readonly ORDER_STATUS_LABELS = ORDER_STATUS_LABELS;

  // Opciones de transicion por id de pedido (evita recalcular en cada CD).
  readonly allowedOptionsMap = computed(() => {
    const map = new Map<number, string[]>();
    for (const o of this.orders()) {
      const t = ORDER_TRANSITIONS[o.status];
      map.set(o.id, t ? [o.status, ...t] : [o.status]);
    }
    return map;
  });

  constructor() {
    this.loadOrders();
  }

  protected loadOrders(append = false): void {
    this.loading.set(true);
    const params: Record<string, string> = {};
    if (append && this.cursor()) {
      params['cursor'] = this.cursor()!;
    }
    this.api.get<{ orders: Order[]; nextCursor: string | null }>('shop/orders', params).pipe(
      catchError(() => of({ orders: [], nextCursor: null })),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(data => {
      if (append) {
        this.orders.update(o => [...o, ...data.orders]);
      } else {
        this.orders.set(data.orders);
      }
      this.cursor.set(data.nextCursor);
      this.hasMore.set(data.nextCursor !== null);
      this.loading.set(false);
    });
  }

  updateStatus(id: number, status: string): void {
    const prev = this.orders();
    this.updating.set(id);
    this.api.patch<Order>(`shop/orders/${id}/status`, { status }).pipe(
      catchError(() => of(null)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((result) => {
      this.updating.set(null);
      if (result !== null) {
        this.orders.set(prev.map(o => o.id === id ? { ...o, status: result.status } : o));
      } else {
        // Error: restaura el snapshot previo y avisa.
        this.orders.set(prev);
        this.toast.error('No se pudo actualizar el estado del pedido.');
      }
    });
  }

  protected targetValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
