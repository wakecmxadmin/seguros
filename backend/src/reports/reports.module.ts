import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportSheetsService } from './sheets/report-sheets.service';
import { FxModule } from '../fx/fx.module';

@Module({
  imports: [FxModule],
  controllers: [ReportsController],
  providers: [ReportsService, ReportSheetsService],
})
export class ReportsModule {}
