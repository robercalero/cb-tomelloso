import { TestBed } from '@angular/core/testing';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
    service = TestBed.inject(ToastService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('añade notificaciones con su tipo y las descarta manualmente o por tiempo', () => {
    service.success('Guardado');
    service.error('Fallo crítico');
    service.warning('Cuidado');
    service.info('Dato');

    expect(service.toasts()).toHaveLength(4);
    expect(service.toasts().map(t => t.type)).toEqual(['success', 'error', 'warning', 'info']);

    const firstId = service.toasts()[0].id;
    service.dismiss(firstId);
    expect(service.toasts()).toHaveLength(3);

    vi.advanceTimersByTime(4000);
    // info (4000ms) expira; warning (5000ms) y error (6000ms) aún siguen.
    expect(service.toasts().map(t => t.type)).toEqual(['error', 'warning']);

    vi.advanceTimersByTime(2000);
    expect(service.toasts()).toEqual([]);
  });
});
