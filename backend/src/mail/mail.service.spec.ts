import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import * as fs from 'node:fs';
import * as path from 'node:path';
import Handlebars from 'handlebars';
import { MailModule } from './mail.module';
import { MailService } from './mail.service';

describe('MailModule & MailService (mailer 4 + nodemailer 10)', () => {
  let mailService: MailService;
  let mailerService: MailerService;
  let sendMailSpy: jest.SpyInstance;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        MailModule,
      ],
    }).compile();

    mailService = moduleRef.get(MailService);
    mailerService = moduleRef.get(MailerService);
    sendMailSpy = jest.spyOn(mailerService, 'sendMail').mockResolvedValue({} as any);
  });

  beforeEach(() => {
    sendMailSpy.mockClear();
  });

  it('compila MailModule con MailerModule 4 y HandlebarsAdapter', () => {
    expect(mailService).toBeDefined();
    expect(mailerService).toBeDefined();
  });

  it('envía emails y renderiza todas las plantillas Handlebars sin errores', async () => {
    const order = {
      orderNumber: 'CBT-2026-0001',
      shippingName: 'Ana López',
      shippingEmail: 'ana@test.local',
      shippingAddress: 'Calle Mayor 1',
      shippingCity: 'Tomelloso',
      totalAmount: '39.98',
      items: [{ productName: 'Camiseta', size: 'M', quantity: 2, subtotal: 39.98 }],
    };

    await mailService.sendOrderConfirmation(order);
    await mailService.sendOrderShipped(order, 'ES123456');
    await mailService.notifyAdminNewOrder(order, 'admin@test.local');
    await mailService.sendContactConfirmation('Juan', 'juan@test.local', 'socio');
    await mailService.notifyAdminNewContact(
      { name: 'Juan', email: 'juan@test.local', subject: 'socio', message: 'Hola' },
      'admin@test.local',
    );
    await mailService.sendMemberWelcome({
      name: 'Luis',
      email: 'luis@test.local',
      memberType: 'adulto',
      memberNumber: 'CBT-2026-0002',
    });

    expect(sendMailSpy).toHaveBeenCalledTimes(6);

    const templatesDir = path.join(__dirname, 'templates');
    for (const call of sendMailSpy.mock.calls) {
      const opts = call[0] as { template: string; context: Record<string, unknown> };
      const hbsPath = path.join(templatesDir, `${opts.template}.hbs`);
      const source = fs.readFileSync(hbsPath, 'utf8');
      const compiled = Handlebars.compile(source, { strict: true });
      const html = compiled(opts.context);
      expect(html).toContain('<!DOCTYPE html>');
    }
  });
});
