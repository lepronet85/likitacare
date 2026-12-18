import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Vitals Monitoring API')
    .setDescription(
      'REST API and Server-Sent Events stream for the monitored patients (vitals, alarms, thresholds and simulator commands).',
    )
    .setVersion('1.0')
    .addTag('health', 'Service liveness')
    .addTag('monitors', 'Monitors, measurements history and event journal')
    .addTag('alarms', 'Active and past alarms, acknowledgement')
    .addTag('commands', 'Send start/stop, thresholds, parameters and scenario commands to the simulator')
    .addTag('realtime', 'Server-Sent Events stream (vitals, alarm and monitor events)')
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, swaggerDocument, {
    useGlobalPrefix: true,
    swaggerOptions: { persistAuthorization: true },
  });

  const port = Number(process.env.API_PORT ?? 3000);
  await app.listen(port);
  Logger.log(`API listening on port ${port}`, 'Bootstrap');
  Logger.log(`Swagger UI available at http://localhost:${port}/api/docs`, 'Bootstrap');
}
await bootstrap();
