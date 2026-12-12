import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  complaintFilter,
  complaintInput,
  resolutionInput,
} from './complaint-input.js';
import { Complaints } from './complaints.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('api/v1')
export class ComplaintsController {
  constructor(@Inject(Complaints) private readonly complaints: Complaints) {}

  @Post('complaints')
  @Header('Cache-Control', 'no-store')
  create(@Body() body: unknown, @Headers('authorization') header?: string) {
    return this.complaints.create(header, complaintInput(body));
  }

  @Get('admin/complaints')
  @Header('Cache-Control', 'no-store')
  list(@Query() query: unknown, @Headers('authorization') header?: string) {
    return this.complaints.list(header, complaintFilter(query));
  }

  @Post('admin/complaints/:id/resolve')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  resolve(
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.complaints.resolve(header, id, resolutionInput(body));
  }
}
