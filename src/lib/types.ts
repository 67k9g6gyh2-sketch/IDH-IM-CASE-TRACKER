// Shapes returned by the database functions the screens use.

export interface DiagnosisTerm {
  term_id: string;
  label: string;
  context: string | null;
  mapped_items?: number;
}

export interface CatalogItem {
  item_id: string;
  item_code: string;
  item_name: string;
  group_code: string;
  group_text: string;
  category: string | null;
  domain: string;
  table_kind: string;
  channel: 'encounter' | 'interpretation' | 'procedure';
  target_kind: string;
  recommended_minimum: number | null;
  matched_alias: string | null;
}

export interface Suggestion {
  item_id: string;
  item_code: string;
  item_name: string;
  group_code: string;
  group_text: string;
  domain: string;
  table_kind: string;
  recommended_minimum: number | null;
  approved: boolean;
  from_term: string;
}

export interface GroupProgress {
  group_id: string;
  group_code: string;
  domain: string;
  section_code: string;
  category: string | null;
  source_text: string;
  target_kind: string;
  recommended_minimum: number | null;
  verified_count: number;
  pending_count: number;
  remaining: number | null;
  completion: number | null;
  status_band: 'green' | 'blue' | 'yellow' | 'orange' | 'red' | 'gray';
  last_verified: string | null;
  yl1: number;
  yl2: number;
  yl3: number;
}

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
