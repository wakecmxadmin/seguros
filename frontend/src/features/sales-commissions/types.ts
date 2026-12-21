/** Tipos da API de comissionamento (backend: `sales-commissions`). */

export type Tier = 'FINDER' | 'CONSULTANT' | 'MANAGER' | 'DIRECTOR';
export type ClosingStatus = 'CALCULATED' | 'APPROVED' | 'PAID';
export type ImportStatus = 'PROCESSING' | 'PENDING_LINK' | 'COMPLETED' | 'ERROR';

export const TIER_LABEL: Record<Tier, string> = {
  FINDER: 'Finder',
  CONSULTANT: 'Consultor',
  MANAGER: 'Gestor',
  DIRECTOR: 'Diretor',
};

export const CLOSING_STATUS_LABEL: Record<ClosingStatus, string> = {
  CALCULATED: 'Calculada',
  APPROVED: 'Aprovada',
  PAID: 'Paga',
};

export interface ImportRow {
  id: string;
  /** aaaa-mm */
  competence: string;
  fileName: string | null;
  totalRows: number;
  linkedRows: number;
  pendingRows: number;
  status: ImportStatus;
  createdAt: string;
}

export interface PendingMovement {
  id: string;
  process: string | null;
  clientNameInFile: string | null;
  profitBrl: number | null;
}

export interface RateDivergence {
  process: string | null;
  client: string;
  impliedRate: number;
  policyRate: number;
  differencePoints: number;
}

export interface ImportSettings {
  taxPercent: number;
  /** Mapeamento salvo: nome da coluna do arquivo → campo do sistema. */
  columnMapping: Record<string, string> | null;
}

export interface ImportResult {
  importId: string;
  totalRows: number;
  linkedRows: number;
  pendingRows: number;
  entriesCreated: number;
}

/** Uma comissão enriquecida com processo, cliente e comercial — a linha do Fechamento. */
export interface ClosingLine {
  id: string;
  movementId: string | null;
  competence: string;
  clientId: string | null;
  clientName: string;
  agentId: string | null;
  agentName: string;
  tier: Tier | null;
  process: string;
  reference: string;
  premiumBrl: number;
  premiumUsd: number;
  insuredValue: number;
  purchaseFx: number;
  saleFx: number;
  soldRate: number | null;
  clientCapExempt: boolean;
  insurerPaidBrl: number;
  profitBrl: number;
  taxPercent: number;
  taxValue: number;
  netBase: number;
  appliedPercent: number;
  percentValue: number;
  freeValue: number;
  total: number;
}

export interface ClosingAgent {
  id: string;
  fullName: string;
  tier: Tier;
  email: string | null;
  phone: string | null;
  cpf: string | null;
  invoiceLegalName: string | null;
  invoiceCnpj: string | null;
  bank: string | null;
  agency: string | null;
  account: string | null;
  accountType: string | null;
  pixKey: string | null;
  pixType: string | null;
}

export interface CompanyProfile {
  legalName: string | null;
  tradeName: string | null;
  cnpj: string | null;
  logoUrl: string | null;
}

export interface ClosingState {
  status: ClosingStatus;
  approvedByName: string | null;
  approvedAt: string | null;
  paidByName: string | null;
  paidAt: string | null;
  notes: string | null;
}

export interface ClosingData {
  closing: ClosingState | null;
  lines: ClosingLine[];
  agents: ClosingAgent[];
  company: CompanyProfile | null;
  dispatches: { agentId: string; sentAt: string }[];
}

export interface AnnualMonth {
  competence: string;
  total: number;
  processes: number;
  status: ClosingStatus | null;
}

export interface FinanceEmailResult {
  sent: boolean;
  to?: string;
  reason?: string;
}
