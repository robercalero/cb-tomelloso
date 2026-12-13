import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-legal',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="legal-page">
      <section class="page-hero">
        <div class="container">
          <h1 class="page-hero-title">Aviso legal y privacidad</h1>
          <p class="page-hero-subtitle">Club Baloncesto Tomelloso</p>
        </div>
      </section>
      <section class="section">
        <div class="container legal-content">
          <h2>Aviso legal</h2>
          <p>
            Esta web es la página oficial del Club Baloncesto Tomelloso.
            Pabellón San José, Tomelloso (Ciudad Real, España).
            Contacto: <a routerLink="/contacto">formulario de contacto</a>.
          </p>
          <h2>Política de privacidad</h2>
          <p>
            Los datos enviados desde los formularios (contacto, solicitud de socio,
            tienda) se usan únicamente para gestionar tu solicitud o pedido.
            No se ceden a terceros. Puedes ejercer tus derechos de acceso,
            rectificación y supresión escribiendo desde el
            <a routerLink="/contacto">formulario de contacto</a>.
            La sesión de administración usa tokens JWT almacenados en tu navegador.
          </p>
          <h2>Política de cookies</h2>
          <p>
            Esta web usa únicamente cookies técnicas imprescindibles:
            tokens de sesión del panel privado, identificador anónimo de
            carrito y preferencia del aviso de instalación. No hay cookies
            de analítica ni publicidad de terceros.
          </p>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .legal-content { max-width: 800px; }
    .legal-content h2 { font-family: var(--font-heading); margin: 2rem 0 0.5rem; }
    .legal-content p { line-height: 1.7; color: var(--color-text); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LegalComponent {
  constructor() {
    inject(Title).setTitle(`Aviso legal — ${environment.titleSuffix}`);
    inject(Meta).updateTag({ name: 'description', content: 'Aviso legal, privacidad y cookies del CB Tomelloso.' });
  }
}
