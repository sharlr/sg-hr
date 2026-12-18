import type { Ctx } from '../common/context';

export type FieldType =
  | 'string' | 'text' | 'email' | 'int' | 'decimal' | 'percent' | 'money' | 'boolean' | 'date' | 'datetime' | 'time' | 'color'
  | 'enum' | 'ref' | 'strings' | 'ints' | 'json'
  /** value(s) picked from an editable drop-down list (ChoiceItem.list = choiceList); stored as text, several values joined by ', ' */
  | 'choice' | 'choices';

export interface FieldDef {
  name: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  choiceList?: string;
  /** referenced resource name (for type 'ref') */
  ref?: string;
  /** Prisma relation name used to include the label (defaults to name without trailing Id) */
  relation?: string;
  list?: boolean;
  filter?: boolean;
  readOnly?: boolean;
  createOnly?: boolean;
  /** permission required to see AND write this field */
  sensitive?: string;
  default?: unknown;
  min?: number;
  max?: number;
  /** form section grouping */
  section?: string;
}

export interface ResourceDef {
  name: string;
  model: string;
  module: string;
  /** fields composing the display label of a record */
  title: string[];
  fields: FieldDef[];
  search?: string[];
  sort?: { field: string; dir: 'asc' | 'desc' };
  create?: boolean;
  update?: boolean;
  /** 'active' = set active=false ; 'deletedAt' = set deletedAt ; 'hard' = real delete ; false = not allowed */
  remove?: 'active' | 'deletedAt' | 'hard' | false;
  /** resource rows belong to an employee (employeeId) → org data-scope applies */
  employeeScoped?: boolean;
  /** extra static where clause */
  baseWhere?: Record<string, unknown>;
  /** require tenant feature flag (product extensions) */
  feature?: string;
  hooks?: {
    beforeCreate?: (ctx: Ctx, data: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>;
    beforeUpdate?: (ctx: Ctx, old: Record<string, unknown>, data: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>;
    afterWrite?: (ctx: Ctx, row: Record<string, unknown>, old: Record<string, unknown> | null) => Promise<void> | void;
  };
}
