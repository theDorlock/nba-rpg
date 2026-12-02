import Dexie, { type Table } from 'dexie';
import {
  getFranchiseSummary,
  type FranchiseState,
  type FranchiseSummaryMeta,
} from '@nba-rpg/sim-core';

interface StoredFranchiseRecord {
  id: string;
  updatedAt: number;
  summary: FranchiseSummaryMeta;
  state: FranchiseState;
}

class NbaRpgDexieDb extends Dexie {
  franchises!: Table<StoredFranchiseRecord, string>;

  constructor() {
    super('nba-rpg-fm-db-v1');
    this.version(1).stores({
      franchises: 'id, updatedAt',
    });
  }
}

const db = new NbaRpgDexieDb();

export async function listSavedFranchises(): Promise<FranchiseSummaryMeta[]> {
  try {
    const records = await db.franchises.orderBy('updatedAt').reverse().toArray();
    return records.map((r) => r.summary);
  } catch {
    return [];
  }
}

export async function loadFranchiseById(id: string): Promise<FranchiseState | null> {
  try {
    const rec = await db.franchises.get(id);
    return rec?.state ?? null;
  } catch {
    return null;
  }
}

export async function saveFranchise(state: FranchiseState): Promise<void> {
  const summary = getFranchiseSummary(state);
  await db.franchises.put({
    id: state.id,
    updatedAt: state.updatedAt || Date.now(),
    summary,
    state,
  });
}

export async function deleteFranchise(id: string): Promise<void> {
  await db.franchises.delete(id);
}

export function exportFranchiseJson(state: FranchiseState): string {
  return JSON.stringify(state);
}

export function parseFranchiseJson(raw: string): FranchiseState | null {
  try {
    const parsed = JSON.parse(raw) as FranchiseState;
    if (!parsed || typeof parsed.id !== 'string' || !Array.isArray(parsed.teams) || !Array.isArray(parsed.players)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
