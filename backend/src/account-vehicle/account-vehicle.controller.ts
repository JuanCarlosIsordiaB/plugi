import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Put,
  UseGuards,
} from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { PublicReadLimit } from '../auth/public-read-limit.js';
import { AccountVehicleService } from './account-vehicle.service.js';

interface VehicleCatalog {
  makes: { name: string; models: string[] }[];
}

function loadCatalog(): VehicleCatalog {
  const bundled = new URL('../data/vehicle-catalog.json', import.meta.url);
  const source = new URL('../../data/vehicle-catalog.json', import.meta.url);
  return JSON.parse(
    readFileSync(existsSync(bundled) ? bundled : source, 'utf8'),
  ) as VehicleCatalog;
}

@Controller('api/v1/vehicle-catalog')
export class VehicleCatalogController {
  private readonly catalog = loadCatalog();

  @UseGuards(PublicReadLimit)
  @Get()
  get() {
    return this.catalog;
  }
}

@Controller('api/v1/account/vehicle')
export class AccountVehicleController {
  constructor(
    @Inject(AccountVehicleService)
    private readonly vehicles: AccountVehicleService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(@Headers('authorization') header?: string) {
    return this.vehicles.get(header);
  }

  @Put()
  @Header('Cache-Control', 'no-store')
  replace(@Body() input: unknown, @Headers('authorization') header?: string) {
    return this.vehicles.replace(header, input);
  }

  @Delete()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  remove(@Headers('authorization') header?: string) {
    return this.vehicles.remove(header);
  }
}
