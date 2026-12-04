import { Body, Controller, Get, Post, UseGuards, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto, AcceptInvitationDto, RefreshDto, GoogleLoginDto, ForgotPasswordDto, ResetPasswordDto } from './dto';
import { CurrentUser } from '../security/authenticated-user';
import type { AuthenticatedUser } from '../security/authenticated-user';
import type { AuthenticatedRequest } from '../security/authenticated-user';
import { AccessTokenGuard } from '../security/access-token.guard';
import { RateLimit } from '../security/rate-limit.decorator';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login') @RateLimit(5) @ApiOperation({ summary: 'Sign in with invited email and password' })
  login(@Body() dto: LoginDto) { return this.auth.login(dto); }

  @Post('invitations/accept') @ApiOperation({ summary: 'Accept an invitation and set a password' })
  acceptInvitation(@Body() dto: AcceptInvitationDto) { return this.auth.acceptInvitation(dto); }

  @Post('google') @RateLimit(5) @ApiOperation({ summary: 'Sign in with an invited, verified Google account' })
  google(@Body() dto: GoogleLoginDto) { return this.auth.googleLogin(dto.idToken); }

  @Post('refresh') @ApiOperation({ summary: 'Rotate a single-use refresh token' })
  refresh(@Body() dto: RefreshDto) { return this.auth.refresh(dto.refreshToken); }

  @Post('password/forgot') @RateLimit(3)
  forgotPassword(@Body() dto: ForgotPasswordDto) { return this.auth.requestPasswordReset(dto.email); }

  @Post('password/reset') @RateLimit(5)
  resetPassword(@Body() dto: ResetPasswordDto) { return this.auth.resetPassword(dto.token, dto.password); }

  @Post('logout') @UseGuards(AccessTokenGuard) @ApiBearerAuth()
  logout(@Req() request: AuthenticatedRequest, @Body() dto: RefreshDto) { return this.auth.logout(request.tokenId!, request.sessionId!, dto.refreshToken); }

  @Get('me') @UseGuards(AccessTokenGuard) @ApiBearerAuth()
  me(@CurrentUser() user: AuthenticatedUser) { return this.auth.profile(user.id); }
}
