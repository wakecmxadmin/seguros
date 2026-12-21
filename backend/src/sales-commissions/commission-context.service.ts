import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_TAX_PERCENT, type ClientContext } from './commission-calc';
import { num, num0 } from './commission-utils';

type Db = PrismaService | Prisma.TransactionClient;

export const SETTING_TAX = 'tax_percent';
export const SETTING_MINIMUM_RATE = 'minimum_rate';
export const SETTING_COLUMN_MAPPING = 'import_column_mapping';
export const SETTING_FINANCE_EMAIL = 'finance_email';

/** Parâmetros e dados de apoio que o cálculo precisa. */
@Injectable()
export class CommissionContextService {
  constructor(private prisma: PrismaService) {}

  async getSetting(key: string, db: Db = this.prisma): Promise<string | null> {
    const row = await db.salesCommissionSetting.findUnique({ where: { key } });
    return row?.value ?? null;
  }

  async setSetting(key: string, value: string, db: Db = this.prisma) {
    await db.salesCommissionSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }

  /** Imposto configurado (fração); 19,9 % quando ausente ou inválido. */
  async taxPercent(db: Db = this.prisma): Promise<number> {
    return Number(await this.getSetting(SETTING_TAX, db)) || DEFAULT_TAX_PERCENT;
  }

  /**
   * Contexto de cálculo de todos os clientes: regra vigente (a de `validFrom` mais
   * recente), taxa vendida e taxa mínima global.
   */
  async loadCalcContext(db: Db = this.prisma): Promise<Map<string, ClientContext>> {
    const [clients, rules, minimumRate] = await Promise.all([
      db.salesClient.findMany(),
      db.salesCommissionRule.findMany({ orderBy: { validFrom: 'desc' } }),
      this.getSetting(SETTING_MINIMUM_RATE, db),
    ]);
    const minimum = Number(minimumRate ?? 0) || 0;

    const ruleByClient = new Map<string, (typeof rules)[number]>();
    for (const r of rules) if (!ruleByClient.has(r.clientId)) ruleByClient.set(r.clientId, r);

    const contexts = new Map<string, ClientContext>();
    for (const c of clients) {
      const r = ruleByClient.get(c.id);
      contexts.set(c.id, {
        client: {
          id: c.id,
          registeredAt: c.registeredAt,
          soldRate: num(c.soldRate),
          finderId: c.finderId,
          consultantId: c.consultantId,
          managerId: c.managerId,
          directorId: c.directorId,
          capExempt: c.capExempt,
        },
        rule: r
          ? {
              pctFinder: num0(r.pctFinder),
              pctConsultant: num0(r.pctConsultant),
              pctManager: num0(r.pctManager),
              pctDirector: num0(r.pctDirector),
              freePctFinder: num0(r.freePctFinder),
              freePctConsultant: num0(r.freePctConsultant),
              freePctManager: num0(r.freePctManager),
              freePctDirector: num0(r.freePctDirector),
              referenceRate: num(r.referenceRate),
            }
          : null,
        minimumRate: minimum,
      });
    }
    return contexts;
  }
}
