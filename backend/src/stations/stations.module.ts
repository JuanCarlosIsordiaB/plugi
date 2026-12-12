import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { PhotosModule } from '../photos/photos.module.js';
import { MexicoStateBoundaries } from './mexico-state-boundaries.js';
import { MexicoStationStatistics } from './mexico-station-statistics.service.js';
import { StationProposals } from './station-proposals.service.js';
import { StationsController } from './stations.controller.js';
import { Stations } from './stations.service.js';

@Module({
  imports: [AuthModule, DatabaseModule, PhotosModule],
  providers: [
    Stations,
    StationProposals,
    MexicoStateBoundaries,
    MexicoStationStatistics,
  ],
  controllers: [StationsController],
})
export class StationsModule {}
