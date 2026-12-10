import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DatabaseModule } from './database/database.module.js';
import { AuthModule } from './auth/auth.module.js';
import { StationsModule } from './stations/stations.module.js';
import { VehicleContactModule } from './vehicle-contact/vehicle-contact.module.js';
import { AccountVehicleModule } from './account-vehicle/account-vehicle.module.js';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    StationsModule,
    VehicleContactModule,
    AccountVehicleModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
