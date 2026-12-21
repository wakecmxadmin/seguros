import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Decimal do Prisma → number (nulo permanece nulo). */
export function num(value: Prisma.Decimal | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' ? value : value.toNumber();
}

/** Decimal obrigatório → number (nulo vira 0). */
export function num0(value: Prisma.Decimal | number | null | undefined): number {
  return num(value) ?? 0;
}

const COMPETENCE_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "2026-01" → 2026-01-01 (UTC), o formato gravado nas colunas `@db.Date`. */
export function competenceToDate(competence: string): Date {
  if (!COMPETENCE_RE.test(competence)) {
    throw new BadRequestException('Competência inválida. Use o formato aaaa-mm.');
  }
  return new Date(`${competence}-01T00:00:00.000Z`);
}

/** Date → "aaaa-mm". */
export function dateToCompetence(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** "01/2026" — como o legado mostra a competência. */
export function competenceLabel(competence: string): string {
  const [year, month] = competence.split('-');
  return `${month}/${year}`;
}

// ---------------------------------------------------------------------------
// Nomes de exibição dos comerciais (nomes.ts)
// ---------------------------------------------------------------------------

export function firstWord(fullName: string | null | undefined): string {
  return (fullName ?? '').trim().split(/\s+/).filter(Boolean)[0] ?? '';
}

function surnameInitial(fullName: string | null | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  const surname = parts.slice(1).find((p) => p.length > 2) ?? parts[1];
  return surname ? `${surname[0]!.toUpperCase()}.` : '';
}

/**
 * Rótulo de exibição de cada comercial: o primeiro nome, e quando dois têm o mesmo
 * primeiro nome acrescenta a inicial do sobrenome ("Edinelson M." e "Edinelson S.").
 */
export function displayNames(agents: readonly { id: string; fullName: string | null }[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const a of agents) {
    const key = firstWord(a.fullName).toLocaleLowerCase('pt-BR');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const names = new Map<string, string>();
  for (const a of agents) {
    const first = firstWord(a.fullName);
    const duplicated = (counts.get(first.toLocaleLowerCase('pt-BR')) ?? 0) > 1;
    const initial = surnameInitial(a.fullName);
    names.set(a.id, duplicated && initial ? `${first} ${initial}` : first);
  }
  return names;
}

// ---------------------------------------------------------------------------
// E-mails do comercial (vários separados por ";")
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@;]+@[^\s@;]+\.[^\s@;]+$/;

/** Divide, valida e remove duplicados. Vazio devolve lista vazia; endereço inválido lança. */
export function parseEmails(value: string | null | undefined): string[] {
  const raw = (value ?? '').trim();
  if (!raw) return [];
  const addresses = raw.split(';').map((e) => e.trim());
  if (addresses.some((e) => e.length > 255 || !EMAIL_RE.test(e))) {
    throw new BadRequestException('Informe endereços de e-mail válidos separados por ;.');
  }
  return [...new Set(addresses.map((e) => e.toLowerCase()))];
}

export function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatBrl(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}
