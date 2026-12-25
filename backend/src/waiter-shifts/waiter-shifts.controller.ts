import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { WaiterShiftsService } from './waiter-shifts.service';
import { StartWorkShiftDto } from './start-shift.dto';

@Controller('waiter/shifts')
@Roles(Role.WAITER)
export class WaiterShiftsController {
  constructor(private readonly shifts: WaiterShiftsService) {}

  @Get('current')
  current(@CurrentUser() user: AuthUser) {
    return this.shifts.currentWithStats(user.id);
  }

  @Post('start')
  start(@CurrentUser() user: AuthUser, @Query('awaitApproval') awaitApproval?: string, @Body() location: StartWorkShiftDto = {}) {
    return this.shifts.start(user.id, [Role.WAITER], { allowPending: awaitApproval === 'true', location });
  }

  @Get('start-request')
  startRequest(@CurrentUser() user: AuthUser) {
    return this.shifts.requestState(user.id);
  }

  @Post('end')
  end(@CurrentUser() user: AuthUser) {
    return this.shifts.end(user.id);
  }
}
