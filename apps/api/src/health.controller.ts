import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('system')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({ summary: 'Read API liveness status' })
  health() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }
}
