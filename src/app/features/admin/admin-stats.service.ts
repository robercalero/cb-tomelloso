import { Injectable, inject, signal, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { ApiService } from '../../core/services/api.service';

export interface AdminStats {
  totalNews: number;
  pendingOrders: number;
  unreadMessages: number;
  totalActiveMembers: number;
  totalProducts: number;
  revenueThisMonth: number;
}

const EMPTY_STATS: AdminStats = {
  totalNews: 0,
  pendingOrders: 0,
  unreadMessages: 0,
  totalActiveMembers: 0,
  totalProducts: 0,
  revenueThisMonth: 0,
};

@Injectable({ providedIn: 'root' })
export class AdminStatsService {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);

  readonly stats = signal<AdminStats>({ ...EMPTY_STATS });

  load(): void {
    this.api.get<AdminStats>('admin/stats').pipe(
      catchError(() => of({ ...EMPTY_STATS })),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(s => this.stats.set({ ...EMPTY_STATS, ...s }));
  }
}
