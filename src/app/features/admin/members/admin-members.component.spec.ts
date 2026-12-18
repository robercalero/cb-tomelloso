import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { AdminMembersComponent } from './admin-members.component';
import { ApiService } from '../../../core/services/api.service';

const member = {
  id: 1,
  name: 'Socio Uno',
  email: 'socio@test.local',
  phone: '600000000',
  memberType: 'adulto',
  memberNumber: '123',
  joinedAt: '2026-12-17T10:00:00.000Z',
  isActive: true,
};

describe('AdminMembersComponent', () => {
  let api: { get: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };

  function setup(getResult: unknown) {
    api = {
      get: vi.fn().mockReturnValue(getResult),
      patch: vi.fn(),
      delete: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [AdminMembersComponent],
      providers: [{ provide: ApiService, useValue: api }],
    });

    const fixture = TestBed.createComponent(AdminMembersComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance };
  }

  it('distingue carga, listado y vacío tras respuesta correcta', () => {
    const response = new Subject<Array<typeof member>>();
    const { fixture, component } = setup(response.asObservable());
    const el: HTMLElement = fixture.nativeElement;

    expect(component.loading()).toBe(true);
    expect(el.textContent).toContain('Cargando socios…');
    expect(el.textContent).not.toContain('No hay socios registrados');

    response.next([member]);
    response.complete();
    fixture.detectChanges();

    expect(component.loading()).toBe(false);
    expect(el.textContent).toContain('Socio Uno');
    expect(el.textContent).toContain('Activo');
    expect(el.textContent).not.toContain('No hay socios registrados');
  });

  it('muestra vacío solo cuando la carga termina sin socios', () => {
    const { fixture } = setup(of([]));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No hay socios registrados');
  });

  it('muestra error con reintento y conserva los socios si falla una recarga', () => {
    const { fixture, component } = setup(of([member]));
    fixture.detectChanges();
    expect(component.members()).toHaveLength(1);

    api.get.mockReturnValue(throwError(() => new Error('fallo')));
    component.loadMembers();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(component.error()).toBe('No se pudieron cargar los socios');
    expect(el.textContent).toContain('No se pudieron cargar los socios');
    expect(el.textContent).toContain('Reintentar');
    expect(el.textContent).not.toContain('No hay socios registrados');
    expect(component.members()).toHaveLength(1);
  });

  it('reintenta la carga tras un error inicial', () => {
    const { fixture } = setup(throwError(() => new Error('fallo')));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('No se pudieron cargar los socios');

    api.get.mockReturnValue(of([member]));
    el.querySelector<HTMLButtonElement>('.btn--retry')!.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Socio Uno');
    expect(el.textContent).not.toContain('No se pudieron cargar los socios');
  });
});
