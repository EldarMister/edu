import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { TerminalDeviceDto, TerminalPinDto, TerminalRegisterLoginDto } from './dto/terminal.dto';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  /** Locks the register: the device keeps a token of its cafe and offers the PIN screen. */
  @Post('terminal/lock')
  @HttpCode(200)
  lockTerminal(@CurrentUser() user: AuthUser) {
    return this.auth.lockTerminal(user);
  }

  @Public()
  @Post('terminal/staff')
  @HttpCode(200)
  terminalStaff(@Body() dto: TerminalDeviceDto) {
    return this.auth.terminalStaff(dto.deviceToken);
  }

  /** A device signs in as a till («Персонал → Кассы»): the PIN screen of its cafe opens. */
  @Public()
  @Post('terminal/register')
  @HttpCode(200)
  registerLogin(@Body() dto: TerminalRegisterLoginDto) {
    return this.auth.registerLogin(dto);
  }

  @Public()
  @Post('terminal/pin')
  @HttpCode(200)
  pinLogin(@Body() dto: TerminalPinDto) {
    return this.auth.pinLogin(dto);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}
