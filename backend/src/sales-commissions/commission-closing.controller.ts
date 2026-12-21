import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser, type AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { CommissionClosingService } from './commission-closing.service';
import { AnnualQueryDto, CompetenceQueryDto, SendReportDto } from './dto/sales-commissions.dto';

const context = (req: Request) => ({
  ip: req.ip ?? null,
  userAgent: req.get('user-agent') ?? null,
});

/**
 * Fechamento mensal. Quem tem só `commission_closing:list` enxerga apenas as comissões
 * do comercial ligado ao próprio usuário; `commission_closing:manage` vê e opera tudo.
 */
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('sales-commissions/closing')
export class CommissionClosingController {
  constructor(private closing: CommissionClosingService) {}

  @RequirePermissions('commission_closing:list')
  @Get('competences')
  competences(@CurrentUser() user: AuthenticatedUser) {
    return this.closing.competences(user);
  }

  @RequirePermissions('commission_closing:list')
  @Get('annual')
  annual(@Query() query: AnnualQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.closing.annual(query.year, query.agentId, user);
  }

  @RequirePermissions('commission_closing:list')
  @Get(':competence')
  get(@Param() params: CompetenceQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.closing.get(params.competence, user);
  }

  @RequirePermissions('commission_closing:manage')
  @Post(':competence/approve')
  approve(@Param() params: CompetenceQueryDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.closing.approve(params.competence, user, context(req));
  }

  @RequirePermissions('commission_closing:manage')
  @Post(':competence/pay')
  pay(@Param() params: CompetenceQueryDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.closing.markPaid(params.competence, user, context(req));
  }

  @RequirePermissions('commission_closing:manage')
  @Post(':competence/undo')
  undo(@Param() params: CompetenceQueryDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.closing.undo(params.competence, user, context(req));
  }

  @RequirePermissions('commission_closing:manage')
  @Post(':competence/send-report')
  sendReport(
    @Param() params: CompetenceQueryDto,
    @Body() dto: SendReportDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.closing.sendReport(params.competence, dto, user, context(req));
  }
}
