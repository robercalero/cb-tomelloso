import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import { AdminMessagesComponent } from './admin-messages.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { ContactMessage } from '../../../models/contact-message.model';

function makeMessage(overrides: Partial<ContactMessage> = {}): ContactMessage {
  return {
    id: 1,
    name: 'Ana',
    email: 'ana@test.local',
    subject: 'general',
    message: 'Hola',
    isRead: false,
    isActive: true,
    repliedAt: null,
    createdAt: '2026-12-17T10:00:00.000Z',
    ...overrides,
  };
}

describe('AdminMessagesComponent', () => {
  let api: { get: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  let auth: { isAdmin: ReturnType<typeof signal<boolean>> };

  function setup(getResult: unknown) {
    api = { get: vi.fn().mockReturnValue(getResult), delete: vi.fn() };
    auth = { isAdmin: signal(true) };

    TestBed.configureTestingModule({
      imports: [AdminMessagesComponent],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: auth },
      ],
    });

    const fixture = TestBed.createComponent(AdminMessagesComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance };
  }

  it('muestra carga mientras espera y el vacío solo tras una respuesta vacía correcta', () => {
    const response = new Subject<ContactMessage[]>();
    const { fixture, component } = setup(response.asObservable());
    const el: HTMLElement = fixture.nativeElement;

    expect(component.loading()).toBe(true);
    expect(el.textContent).toContain('Cargando mensajes…');
    expect(el.textContent).not.toContain('No hay mensajes');

    response.next([]);
    response.complete();
    fixture.detectChanges();

    expect(component.loading()).toBe(false);
    expect(el.textContent).toContain('No hay mensajes');
  });

  it('ordena primero los no respondidos y muestra el estado de respuesta', () => {
    const data = [
      makeMessage({ id: 1, name: 'Respondido antiguo', repliedAt: '2026-12-17T12:00:00.000Z', createdAt: '2026-12-17T09:00:00.000Z' }),
      makeMessage({ id: 2, name: 'Sin responder antiguo', repliedAt: null, createdAt: '2026-12-17T08:00:00.000Z' }),
      makeMessage({ id: 3, name: 'Sin responder nuevo', repliedAt: null, createdAt: '2026-12-17T11:00:00.000Z' }),
      makeMessage({ id: 4, name: 'Respondido nuevo', repliedAt: '2026-12-17T13:00:00.000Z', createdAt: '2026-12-17T12:00:00.000Z' }),
    ];
    const { fixture, component } = setup(of(data));
    fixture.detectChanges();

    expect(component.messages().map(m => m.id)).toEqual([3, 2, 4, 1]);
    expect(fixture.nativeElement.textContent).toContain('Sin responder');
    expect(fixture.nativeElement.textContent).toContain('Respondido');
    expect(fixture.nativeElement.textContent).not.toContain('No hay mensajes');
  });

  it('muestra error con reintento sin sobrescribir la lista existente', () => {
    const initial = [makeMessage({ id: 7, name: 'Mensaje existente' })];
    const { fixture, component } = setup(of(initial));
    fixture.detectChanges();
    expect(component.messages()).toHaveLength(1);

    api.get.mockReturnValue(throwError(() => new Error('fallo')));
    component.loadMessages();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(component.error()).toBe('No se pudieron cargar los mensajes');
    expect(el.textContent).toContain('No se pudieron cargar los mensajes');
    expect(el.textContent).toContain('Reintentar');
    expect(el.textContent).not.toContain('No hay mensajes');
    expect(component.messages().map(m => m.id)).toEqual([7]);

    api.get.mockReturnValue(of([makeMessage({ id: 8, name: 'Recuperado' })]));
    const retry = el.querySelector<HTMLButtonElement>('.btn--retry');
    expect(retry).not.toBeNull();
    retry!.click();
    fixture.detectChanges();

    expect(component.error()).toBeNull();
    expect(component.messages().map(m => m.id)).toEqual([8]);
    expect(el.textContent).toContain('Recuperado');
  });

  it('un error inicial no muestra el estado vacío y permite reintentar', () => {
    const { fixture } = setup(throwError(() => new Error('fallo')));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.textContent).toContain('No se pudieron cargar los mensajes');
    expect(el.textContent).not.toContain('No hay mensajes');

    api.get.mockReturnValue(of([makeMessage({ id: 9, name: 'Tras reintento' })]));
    el.querySelector<HTMLButtonElement>('.btn--retry')!.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Tras reintento');
    expect(el.textContent).not.toContain('No se pudieron cargar los mensajes');
  });
});
