import {
  MiddlewareConsumer,
  Module,
  NestModule,
  OnApplicationBootstrap,
} from "@nestjs/common";
import { LoggerMiddleware } from "./common/middleware/log.middleware";

import { InitialConfigServiceModule } from "./common/environment/config-service.module";
import { InformationServerLogService } from "./service/information-server/information-server.service";
import { InitialPostgresModule } from "./common/config/postgres.database.module";
import { AuthModule } from "./module/auth/auth.module";
import { InitialJwtModule } from "./common/config/jwt.module";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { AuthGuard } from "./module/auth/jwt.guard";
import { AccountModule } from "./module/account/account.module";
import { ProfileModule } from "./module/profile/profile.module";
import { InitialCacheManagerModule } from "./common/config/cache-manager.module";
import { StaticFileModule } from "./module/static-file/static-file.module";
import { InitialServeStaticModule } from "./common/config/serve-static.module";
import { InitialScheduleModule } from "./common/config/schedule.module";
import { FinancialModule } from "./module/financial/financial.module";
import { Connect4Module } from "./module/game-connect4/connect4.module";
import { HealthCheckModule } from "./module/health-check/health-check.module";
import { AppGateway } from "./gateway/app.gateway";
import { OpenTelemetryInterceptor } from "./common/interceptor/open-telementry.interceptor";
import { TelemetryModule } from "./telemetry/telemetry.module";
import { SystemInformationModule } from "./module/system-information/system-information.module";
import { FeedbackModule } from "./module/feedback/feedback.module";
import { SourceInspectorModule } from "./module/source-inspector/source-inspector.module";
// Version: 0.1
@Module({
  imports: [
    InitialConfigServiceModule,
    InitialPostgresModule,
    InitialJwtModule,
    InitialCacheManagerModule,
    InitialServeStaticModule,
    InitialScheduleModule,

    StaticFileModule,

    AuthModule,
    AccountModule,
    ProfileModule,
    SystemInformationModule,
    FeedbackModule,

    FinancialModule,
    Connect4Module,

    HealthCheckModule,
    TelemetryModule,
    SourceInspectorModule,
  ],
  controllers: [],
  providers: [
    InformationServerLogService,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: OpenTelemetryInterceptor,
    },
    AppGateway,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggerMiddleware)
      .exclude("__otel", "__otel/{*path}")
      .forRoutes("*path");
  }
}
