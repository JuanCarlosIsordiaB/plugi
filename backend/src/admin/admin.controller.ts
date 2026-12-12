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
import { searchInput, suspensionInput } from './admin-input.js';
import { Admin } from './admin.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('api/v1/admin')
export class AdminController {
  constructor(@Inject(Admin) private readonly admin: Admin) {}

  @Get('overview')
  @Header('Cache-Control', 'no-store')
  overview(@Headers('authorization') header?: string) {
    return this.admin.overview(header);
  }

  @Get('users')
  @Header('Cache-Control', 'no-store')
  users(@Query() query: unknown, @Headers('authorization') header?: string) {
    return this.admin.users(header, searchInput(query));
  }

  @Get('users/:id')
  @Header('Cache-Control', 'no-store')
  user(
    @Param('id', uuid) id: string,
    @Headers('authorization') header?: string,
  ) {
    return this.admin.user(header, id);
  }

  @Post('users/:id/suspensions')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  suspend(
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Headers('authorization') header?: string,
  ) {
    return this.admin.suspend(header, id, suspensionInput(body));
  }

  @Get('stations')
  @Header('Cache-Control', 'no-store')
  stations(@Query() query: unknown, @Headers('authorization') header?: string) {
    return this.admin.stations(header, searchInput(query));
  }
}
