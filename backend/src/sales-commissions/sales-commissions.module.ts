import { Module } from '@nestjs/common';
import { CommissionContextService } from './commission-context.service';
import { CommissionImportService } from './commission-import.service';
import { CommissionClosingService } from './commission-closing.service';
import { CommissionImportController } from './commission-import.controller';
import { CommissionClosingController } from './commission-closing.controller';

/** Comissionamento dos comerciais: importação do relatório mensal e fechamento (tarefas 84–91). */
@Module({
  controllers: [CommissionImportController, CommissionClosingController],
  providers: [CommissionContextService, CommissionImportService, CommissionClosingService],
  exports: [CommissionContextService],
})
export class SalesCommissionsModule {}
