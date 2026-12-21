import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser, type AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { CommissionImportService } from './commission-import.service';
import {
  CompetenceQueryDto, CreateImportDto, LinkMovementDto, SaveColumnMappingDto,
} from './dto/sales-commissions.dto';

const context = (req: Request) => ({
  ip: req.ip ?? null,
  userAgent: req.get('user-agent') ?? null,
});

/** Importação do relatório mensal de cargas averbadas. */
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('sales-commissions')
export class CommissionImportController {
  constructor(private imports: CommissionImportService) {}

  @RequirePermissions('commission_import:list')
  @Get('import-settings')
  settings() {
    return this.imports.settings();
  }

  @RequirePermissions('commission_import:manage')
  @Put('import-settings/column-mapping')
  saveColumnMapping(@Body() dto: SaveColumnMappingDto) {
    return this.imports.saveColumnMapping(dto.mapping);
  }

  @RequirePermissions('commission_import:list')
  @Get('imports/competences')
  importedCompetences() {
    return this.imports.importedCompetences();
  }

  @RequirePermissions('commission_import:list')
  @Get('imports')
  list() {
    return this.imports.list();
  }

  /** Linhas sem cliente e divergências de taxa da competência. */
  @RequirePermissions('commission_import:list')
  @Get('import-overview')
  overview(@Query() query: CompetenceQueryDto) {
    return this.imports.overview(query.competence);
  }

  @RequirePermissions('commission_import:list')
  @Get('client-options')
  clientOptions() {
    return this.imports.clientOptions();
  }

  @RequirePermissions('commission_import:manage')
  @Post('imports')
  create(@Body() dto: CreateImportDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.imports.create(dto, user, context(req));
  }

  @RequirePermissions('commission_import:manage')
  @Delete('imports/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.imports.remove(id, user, context(req));
  }

  @RequirePermissions('commission_import:manage')
  @Post('movements/:id/link')
  link(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkMovementDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.imports.link(id, dto.clientId, user, context(req));
  }
}
