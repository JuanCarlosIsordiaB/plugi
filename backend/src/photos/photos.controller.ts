import {
  BadRequestException,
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
import { bodyFields } from '../auth/input.js';
import {
  adminPhotoFilter,
  photoReportInput,
  resolveInput,
  reviewInput,
  termsInput,
  uploadInput,
} from './photo-input.js';
import { PublicReadLimit } from '../auth/public-read-limit.js';
import { PhotoModeration } from './photo-moderation.service.js';
import { Photos } from './photos.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });
const uuidPattern =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

function beforeCursor(query: unknown): string | undefined {
  const { before } = bodyFields(query, ['before']);
  if (
    before !== undefined &&
    (typeof before !== 'string' || !uuidPattern.test(before))
  )
    throw new BadRequestException('Invalid before cursor.');
  return before?.toLowerCase();
}

@Controller('api/v1')
export class PhotosController {
  constructor(
    @Inject(Photos) private readonly photos: Photos,
    @Inject(PhotoModeration) private readonly moderation: PhotoModeration,
  ) {}

  @UseGuards(PublicReadLimit)
  @Get('stations/:id/chargers/:chargerId/photos')
  @Header('Cache-Control', 'no-store')
  list(
    @Param('id', uuid) stationId: string,
    @Param('chargerId', uuid) chargerId: string,
    @Query() query: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.list(
      header,
      { stationId, chargerId },
      beforeCursor(query),
    );
  }

  @Post('stations/:id/chargers/:chargerId/photos/uploads')
  @Header('Cache-Control', 'no-store')
  upload(
    @Param('id', uuid) stationId: string,
    @Param('chargerId', uuid) chargerId: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.createUpload(
      header,
      { stationId, chargerId },
      uploadInput(body),
    );
  }

  @Post('stations/:id/chargers/:chargerId/photos/:photoId/complete')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  complete(
    @Param('id', uuid) stationId: string,
    @Param('chargerId', uuid) chargerId: string,
    @Param('photoId', uuid) photoId: string,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.complete(header, { stationId, chargerId }, photoId);
  }

  @Delete('stations/:id/chargers/:chargerId/photos/:photoId')
  @HttpCode(204)
  remove(
    @Param('id', uuid) stationId: string,
    @Param('chargerId', uuid) chargerId: string,
    @Param('photoId', uuid) photoId: string,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.remove(header, { stationId, chargerId }, photoId);
  }

  // Station photos show the site as a whole; they follow the charger photo rules.
  @UseGuards(PublicReadLimit)
  @Get('stations/:id/photos')
  @Header('Cache-Control', 'no-store')
  listForStation(
    @Param('id', uuid) stationId: string,
    @Query() query: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.list(
      header,
      { stationId, chargerId: null },
      beforeCursor(query),
    );
  }

  @Post('stations/:id/photos/uploads')
  @Header('Cache-Control', 'no-store')
  uploadForStation(
    @Param('id', uuid) stationId: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.createUpload(
      header,
      { stationId, chargerId: null },
      uploadInput(body),
    );
  }

  @Post('stations/:id/photos/:photoId/complete')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  completeForStation(
    @Param('id', uuid) stationId: string,
    @Param('photoId', uuid) photoId: string,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.complete(
      header,
      { stationId, chargerId: null },
      photoId,
    );
  }

  @Delete('stations/:id/photos/:photoId')
  @HttpCode(204)
  removeForStation(
    @Param('id', uuid) stationId: string,
    @Param('photoId', uuid) photoId: string,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.remove(header, { stationId, chargerId: null }, photoId);
  }

  @Post('photos/:photoId/reports')
  @HttpCode(204)
  report(
    @Param('photoId', uuid) photoId: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.report(header, photoId, photoReportInput(body));
  }

  @Post('photos/:photoId/block-author')
  @HttpCode(204)
  block(
    @Param('photoId', uuid) photoId: string,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.blockAuthor(header, photoId);
  }

  @Get('account/blocked-users')
  @Header('Cache-Control', 'no-store')
  blocked(@Headers('authorization') header?: string) {
    return this.photos.blocked(header);
  }

  @Delete('account/blocked-users/:blockId')
  @HttpCode(204)
  unblock(
    @Param('blockId', uuid) blockId: string,
    @Headers('authorization') header?: string,
  ) {
    return this.photos.unblock(header, blockId);
  }

  @Post('account/terms')
  @HttpCode(204)
  terms(@Body() body: unknown, @Headers('authorization') header?: string) {
    return this.photos.acceptTerms(header, termsInput(body));
  }

  @Get('admin/photos')
  @Header('Cache-Control', 'no-store')
  adminList(
    @Query() query: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.moderation.list(header, adminPhotoFilter(query));
  }

  @Post('admin/photos/:photoId/review')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  review(
    @Param('photoId', uuid) photoId: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    const { action, note } = reviewInput(body);
    return this.moderation.review(header, photoId, action, note);
  }

  @Get('admin/photo-reports')
  @Header('Cache-Control', 'no-store')
  adminReports(@Headers('authorization') header?: string) {
    return this.moderation.reports(header);
  }

  @Post('admin/photo-reports/:reportId/resolve')
  @HttpCode(204)
  resolve(
    @Param('reportId', uuid) reportId: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.moderation.resolve(header, reportId, resolveInput(body));
  }
}
