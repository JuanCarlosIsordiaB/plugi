import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PublicReadLimit, PublicReads } from '../auth/public-read-limit.js';
import { MexicoStationStatistics } from './mexico-station-statistics.service.js';
import { StationProposals } from './station-proposals.service.js';
import {
  reportInput,
  reviewDecision,
  stateCode,
  stationCreateInput,
  stationFilter,
  stationInput,
} from './station-input.js';
import { Stations } from './stations.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('api/v1')
export class StationsController {
  constructor(
    @Inject(Stations) private readonly stations: Stations,
    @Inject(StationProposals) private readonly proposals: StationProposals,
    @Inject(MexicoStationStatistics)
    private readonly statistics: MexicoStationStatistics,
  ) {}

  @UseGuards(PublicReadLimit)
  @Get('connector-types')
  types() {
    return this.stations.connectorTypes();
  }

  @UseGuards(PublicReadLimit)
  @Get('stations')
  list(@Query() query: unknown) {
    return this.stations.list(stationFilter(query));
  }

  @UseGuards(PublicReadLimit)
  @PublicReads(30)
  @Get('stations/statistics/mexico')
  mexicoStatistics() {
    return this.statistics.get();
  }

  @UseGuards(PublicReadLimit)
  @PublicReads(60)
  @Get('stations/statistics/mexico/:code')
  mexicoState(@Param('code') code: string) {
    return this.statistics.getState(stateCode(code));
  }

  @Get('stations/favorites')
  @Header('Cache-Control', 'no-store')
  favorites(@Headers('authorization') header?: string) {
    return this.stations.listFavorites(header);
  }

  @UseGuards(PublicReadLimit)
  @Get('stations/:id')
  @Header('Cache-Control', 'no-store')
  detail(
    @Param('id', uuid) id: string,
    @Headers('authorization') header?: string,
  ) {
    return this.stations.detailForViewer(header, id);
  }

  @Post('stations/:id/favorite')
  @HttpCode(201)
  addFavorite(
    @Param('id', uuid) id: string,
    @Headers('authorization') header?: string,
  ) {
    return this.stations.addFavorite(header, id);
  }

  @Delete('stations/:id/favorite')
  @HttpCode(204)
  removeFavorite(
    @Param('id', uuid) id: string,
    @Headers('authorization') header?: string,
  ) {
    return this.stations.removeFavorite(header, id);
  }

  @Post('stations')
  create(@Body() body: unknown, @Headers('authorization') header?: string) {
    return this.stations.create(header, stationCreateInput(body));
  }

  @Post('stations/:id/chargers/:chargerId/reports')
  report(
    @Param('id', uuid) id: string,
    @Param('chargerId', uuid) chargerId: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.stations.report(header, id, chargerId, reportInput(body));
  }

  @Post('station-proposals')
  @Header('Cache-Control', 'no-store')
  propose(@Body() body: unknown, @Headers('authorization') header?: string) {
    return this.proposals.create(header, stationInput(body));
  }

  @Get('station-proposals')
  @Header('Cache-Control', 'no-store')
  mine(@Headers('authorization') header?: string) {
    return this.proposals.mine(header);
  }

  @Get('station-proposals/:id')
  @Header('Cache-Control', 'no-store')
  ownProposal(
    @Param('id', uuid) id: string,
    @Headers('authorization') header?: string,
  ) {
    return this.proposals.ownProposal(header, id);
  }

  @Get('admin/station-proposals')
  @Header('Cache-Control', 'no-store')
  pending(@Headers('authorization') header?: string) {
    return this.proposals.pending(header);
  }

  @Post('admin/station-proposals/:id/review')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  review(
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.proposals.review(header, id, reviewDecision(body));
  }
}
