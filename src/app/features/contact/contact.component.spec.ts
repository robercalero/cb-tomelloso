import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { ContactComponent } from './contact.component';
import { ContactService } from '../../core/services/contact.service';
import { ApiService } from '../../core/services/api.service';

describe('ContactComponent (formularios)', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<ContactComponent>>;
  let component: ContactComponent;
  let contact: { sendMessage: ReturnType<typeof vi.fn> };
  let api: { post: ReturnType<typeof vi.fn> };
  const originalIO = globalThis.IntersectionObserver;

  beforeAll(() => {
    if (!globalThis.IntersectionObserver) {
      globalThis.IntersectionObserver = class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
        takeRecords = vi.fn().mockReturnValue([]);
        root = null;
        rootMargin = '';
        thresholds = [];
      } as unknown as typeof IntersectionObserver;
    }
  });

  afterAll(() => {
    globalThis.IntersectionObserver = originalIO;
  });

  beforeEach(async () => {
    contact = { sendMessage: vi.fn().mockReturnValue(of({ id: 1 })) };
    api = { post: vi.fn().mockReturnValue(of({ id: 2 })) };

    await TestBed.configureTestingModule({
      imports: [ContactComponent],
      providers: [
        provideNoopAnimations(),
        { provide: ContactService, useValue: contact },
        { provide: ApiService, useValue: api },
        { provide: Title, useValue: { setTitle: vi.fn() } },
        { provide: Meta, useValue: { updateTag: vi.fn() } },
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ContactComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('valida nombre, email y longitud del mensaje', () => {
    expect(component.contactForm.valid).toBe(false);

    component.contactForm.setValue({
      name: 'A',
      email: 'no-es-email',
      subject: 'general',
      message: 'corto',
    });
    expect(component.contactForm.get('name')?.hasError('minlength')).toBe(true);
    expect(component.contactForm.get('email')?.hasError('email')).toBe(true);
    expect(component.contactForm.get('message')?.hasError('minlength')).toBe(true);
    expect(component.contactForm.valid).toBe(false);

    component.contactForm.setValue({
      name: 'Ana López',
      email: 'ana@test.local',
      subject: 'general',
      message: 'Mensaje suficientemente largo para pasar la validación.',
    });
    expect(component.contactForm.valid).toBe(true);
  });

  it('no envía un formulario inválido y marca los campos como tocados', () => {
    component.contactForm.reset({ name: '', email: '', subject: 'general', message: '' });

    component.onSubmitContact();

    expect(component.contactForm.touched).toBe(true);
    expect(component.contactForm.get('name')?.touched).toBe(true);
    expect(contact.sendMessage).not.toHaveBeenCalled();
  });

  it('envía el formulario válido y muestra confirmación', () => {
    component.contactForm.setValue({
      name: 'Ana López',
      email: 'ana@test.local',
      subject: 'socio',
      message: 'Quiero información para hacerme socia del club.',
    });

    component.onSubmitContact();

    expect(contact.sendMessage).toHaveBeenCalledWith({
      name: 'Ana López',
      email: 'ana@test.local',
      subject: 'socio',
      message: 'Quiero información para hacerme socia del club.',
    });
    expect(component.isSubmitted()).toBe(true);
    expect(component.contactError()).toBe('');
  });

  it('muestra error si el envío falla', () => {
    contact.sendMessage.mockReturnValue(throwError(() => new Error('red')));
    component.contactForm.setValue({
      name: 'Ana López',
      email: 'ana@test.local',
      subject: 'general',
      message: 'Mensaje suficientemente largo para pasar la validación.',
    });

    component.onSubmitContact();

    expect(component.isSubmitted()).toBe(false);
    expect(component.contactError()).toContain('Error al enviar');
  });

  it('la solicitud de socio se envía al endpoint members', () => {
    component.memberForm.setValue({
      name: 'Luis Pérez',
      email: 'luis@test.local',
      phone: '600000000',
      category: 'adulto',
    });

    component.onSubmitMember();

    expect(api.post).toHaveBeenCalledWith('members', {
      name: 'Luis Pérez',
      email: 'luis@test.local',
      phone: '600000000',
      memberType: 'adulto',
    });
    expect(component.isMemberSubmitted()).toBe(true);
  });
});
