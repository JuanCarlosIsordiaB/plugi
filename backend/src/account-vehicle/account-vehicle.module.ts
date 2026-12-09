import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import {
  AccountVehicleController,
  VehicleCatalogController,
} from './account-vehicle.controller.js';
import { AccountVehicleService } from './account-vehicle.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AccountVehicleController, VehicleCatalogController],
  providers: [AccountVehicleService],
})
export class AccountVehicleModule {}
