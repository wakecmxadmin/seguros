import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayNotEmpty, IsArray, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional,
  IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';

const COMPETENCE = /^\d{4}-(0[1-9]|1[0-2])$/;
const COMPETENCE_MSG = 'Competência inválida. Use o formato aaaa-mm.';

export class CompetenceQueryDto {
  @Matches(COMPETENCE, { message: COMPETENCE_MSG })
  competence: string;
}

export class OptionalCompetenceQueryDto {
  @IsOptional() @Matches(COMPETENCE, { message: COMPETENCE_MSG })
  competence?: string;
}

/** Uma linha já lida e mapeada no navegador. Campos numéricos nulos = coluna ausente/vazia. */
export class MovementRowDto {
  @IsOptional() @IsString() @MaxLength(200) process: string | null;
  @IsOptional() @IsString() @MaxLength(200) partner: string | null;
  @IsOptional() @IsString() @MaxLength(200) definitive: string | null;
  @IsOptional() @IsString() @MaxLength(200) reference: string | null;
  @IsOptional() @IsString() @MaxLength(300) clientNameInFile: string | null;
  @IsOptional() @IsString() @MaxLength(40) cnpj: string | null;

  @IsOptional() @IsNumber() negotiatedRate: number | null;
  @IsOptional() @IsNumber() insurerFxRate: number | null;
  @IsOptional() @IsNumber() receiptFxRate: number | null;
  @IsOptional() @IsNumber() clientPremiumUsd: number | null;
  @IsOptional() @IsNumber() clientPremiumBrl: number | null;
  @IsOptional() @IsNumber() insurerPayableUsd: number | null;
  @IsOptional() @IsNumber() insurerPayableUsdLoaded: number | null;
  @IsOptional() @IsNumber() payableBrl: number | null;
  @IsOptional() @IsNumber() diffUsd: number | null;
  @IsOptional() @IsNumber() businessIntermediation: number | null;
  @IsOptional() @IsNumber() profitBrl: number | null;
  @IsOptional() @IsNumber() insuredValue: number | null;
  @IsOptional() @IsNumber() profitabilityPct: number | null;
}

export class CreateImportDto {
  @Matches(COMPETENCE, { message: COMPETENCE_MSG })
  competence: string;

  @IsString() @IsNotEmpty() @MaxLength(260)
  fileName: string;

  @IsArray() @ArrayNotEmpty({ message: 'Nenhuma linha válida encontrada no arquivo.' })
  @ArrayMaxSize(20000)
  @ValidateNested({ each: true }) @Type(() => MovementRowDto)
  movements: MovementRowDto[];
}

export class LinkMovementDto {
  @IsUUID('4', { message: 'Escolha o cliente para vincular esta linha.' })
  clientId: string;
}

/** Mapeamento salvo por NOME de coluna do arquivo → campo do sistema. */
export class SaveColumnMappingDto {
  @IsObject()
  mapping: Record<string, string>;
}

export class SendReportDto {
  @IsUUID('4') agentId: string;
  /** Nome-base do arquivo (sem extensão). */
  @IsString() @Matches(/^[a-z0-9_-]+$/) @MaxLength(120)
  fileName: string;
  /** PDF e Excel em base64, gerados no navegador. */
  @IsString() @IsNotEmpty() @MaxLength(12_000_000) pdf: string;
  @IsString() @IsNotEmpty() @MaxLength(12_000_000) excel: string;
}

export class AnnualQueryDto {
  @Type(() => Number) @IsInt() @Min(2000) @Max(2100)
  year: number;

  /** Só gestores: ver o ano de outro comercial. */
  @IsOptional() @IsUUID('4')
  agentId?: string;
}
