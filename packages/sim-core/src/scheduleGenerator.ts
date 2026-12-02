import { SeededRng } from './rng';
import type { ScheduledGame } from './franchiseTypes';
import type { Team } from './types';

const TR_MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

/** Converts seasonYear (e.g. 2026) + day offset (1-indexed from Oct 20) into Turkish NBA date string */
export function formatSeasonDate(seasonYear: number, day: number): string {
  const startUtc = Date.UTC(seasonYear, 9, 20); // October 20 of seasonYear
  const d = new Date(startUtc + (Math.max(1, day) - 1) * 86_400_000);
  return `${d.getUTCDate()} ${TR_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

interface RawMatchup {
  homeTeamId: string;
  awayTeamId: string;
}

/**
 * Generates an exact 82-game NBA regular season schedule (1,230 total games;
 * every team plays exactly 41 Home and 41 Away games with authentic NBA
 * division / conference / inter-conference balance and zero same-day conflicts).
 */
export function generateRegularSeasonSchedule(
  teams: Team[],
  seasonYear: number,
  seed: number,
): { games: ScheduledGame[]; totalDays: number } {
  const rng = new SeededRng(seed);
  const matchups: RawMatchup[] = [];

  const eastTeams = teams.filter((t) => t.conference === 'East');
  const westTeams = teams.filter((t) => t.conference === 'West');

  const addPair = (homeId: string, awayId: string, times = 1) => {
    for (let k = 0; k < times; k++) {
      matchups.push({ homeTeamId: homeId, awayTeamId: awayId });
    }
  };

  // 1. Inter-conference: 15 opponents x 2 games (1 Home, 1 Away) = 30 games/team
  for (const e of eastTeams) {
    for (const w of westTeams) {
      addPair(e.id, w.id, 1);
      addPair(w.id, e.id, 1);
    }
  }

  // 2. Intra-conference (16 intra-division + 36 same-conf non-division = 52 games/team)
  for (const confTeams of [eastTeams, westTeams]) {
    const divMap = new Map<string, Team[]>();
    for (const t of confTeams) {
      const list = divMap.get(t.division) ?? [];
      list.push(t);
      divMap.set(t.division, list);
    }
    const divs = [...divMap.values()].map((list) => rng.shuffle(list));

    // 2a. Intra-division: 4 games vs each division rival (2 Home, 2 Away) = 16 games
    for (const div of divs) {
      for (let i = 0; i < div.length; i++) {
        for (let j = i + 1; j < div.length; j++) {
          addPair(div[i].id, div[j].id, 2);
          addPair(div[j].id, div[i].id, 2);
        }
      }
    }

    // 2b. Cross-division within same conference:
    // Start with 2H + 2A between every pair, minus 2 Home games from div[d][i] -> div[(d+1)%3][(i + shift) % 5]
    // Guarantees exact 18H / 18A (36 games) for every team!
    if (divs.length === 3 && divs.every((d) => d.length === 5)) {
      const shift = rng.int(0, 4);
      for (let d = 0; d < 3; d++) {
        const nextD = (d + 1) % 3;
        for (let i = 0; i < 5; i++) {
          const skipA = (i + shift) % 5;
          const skipB = (i + shift + 1) % 5;
          for (let j = 0; j < 5; j++) {
            const teamA = divs[d][i];
            const teamB = divs[nextD][j];
            // A hosts B: 1 time if skipped, else 2 times
            const aHosts = j === skipA || j === skipB ? 1 : 2;
            addPair(teamA.id, teamB.id, aHosts);
            // B hosts A: always 2 times (B loses its 2 home games vs next-next div)
            addPair(teamB.id, teamA.id, 2);
          }
        }
      }
    } else {
      // Fallback for non-standard conference structures
      for (let d = 0; d < divs.length; d++) {
        for (let d2 = d + 1; d2 < divs.length; d2++) {
          for (const a of divs[d]) {
            for (const b of divs[d2]) {
              addPair(a.id, b.id, 2);
              addPair(b.id, a.id, 2);
            }
          }
        }
      }
    }
  }

  // 3. Assign each matchup to a calendar day (1..172+) with zero same-day conflicts
  const shuffled = rng.shuffle(matchups);
  const TARGET_DAYS = 172;
  const MAX_DAYS = 186;
  const dayBusy: Array<Set<string>> = Array.from({ length: MAX_DAYS + 2 }, () => new Set());
  const dayCount: number[] = new Array(MAX_DAYS + 2).fill(0);
  const placed: Array<{ day: number; homeTeamId: string; awayTeamId: string }> = [];

  for (let idx = 0; idx < shuffled.length; idx++) {
    const m = shuffled[idx];
    const startOffset = ((idx * 17) % TARGET_DAYS) + 1;

    let chosenDay = -1;

    // Pass 1: Preferred day in [1..TARGET_DAYS], no back-to-back, balanced load (<= 10 games/day)
    for (let step = 0; step < TARGET_DAYS; step++) {
      const d = ((startOffset - 1 + step) % TARGET_DAYS) + 1;
      if (dayCount[d] >= 10) continue;
      if (dayBusy[d].has(m.homeTeamId) || dayBusy[d].has(m.awayTeamId)) continue;
      const b2bHome = dayBusy[d - 1].has(m.homeTeamId) || dayBusy[d + 1].has(m.homeTeamId);
      const b2bAway = dayBusy[d - 1].has(m.awayTeamId) || dayBusy[d + 1].has(m.awayTeamId);
      if (!b2bHome && !b2bAway) {
        chosenDay = d;
        break;
      }
    }

    // Pass 2: Allow back-to-back (but never 3 games in 3 nights), up to 13 games/day
    if (chosenDay === -1) {
      for (let step = 0; step < TARGET_DAYS; step++) {
        const d = ((startOffset - 1 + step) % TARGET_DAYS) + 1;
        if (dayCount[d] >= 13) continue;
        if (dayBusy[d].has(m.homeTeamId) || dayBusy[d].has(m.awayTeamId)) continue;
        const threeInRowHome =
          (dayBusy[d - 1].has(m.homeTeamId) && dayBusy[d - 2]?.has(m.homeTeamId)) ||
          (dayBusy[d - 1].has(m.homeTeamId) && dayBusy[d + 1].has(m.homeTeamId)) ||
          (dayBusy[d + 1].has(m.homeTeamId) && dayBusy[d + 2]?.has(m.homeTeamId));
        const threeInRowAway =
          (dayBusy[d - 1].has(m.awayTeamId) && dayBusy[d - 2]?.has(m.awayTeamId)) ||
          (dayBusy[d - 1].has(m.awayTeamId) && dayBusy[d + 1].has(m.awayTeamId)) ||
          (dayBusy[d + 1].has(m.awayTeamId) && dayBusy[d + 2]?.has(m.awayTeamId));
        if (!threeInRowHome && !threeInRowAway) {
          chosenDay = d;
          break;
        }
      }
    }

    // Pass 3: Any conflict-free day up to MAX_DAYS
    if (chosenDay === -1) {
      for (let d = 1; d <= MAX_DAYS; d++) {
        if (dayBusy[d].has(m.homeTeamId) || dayBusy[d].has(m.awayTeamId)) continue;
        chosenDay = d;
        break;
      }
    }

    if (chosenDay === -1) {
      chosenDay = MAX_DAYS;
    }

    dayBusy[chosenDay].add(m.homeTeamId);
    dayBusy[chosenDay].add(m.awayTeamId);
    dayCount[chosenDay]++;
    placed.push({ day: chosenDay, homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId });
  }

  placed.sort((a, b) => a.day - b.day || a.homeTeamId.localeCompare(b.homeTeamId));

  let totalDays = 1;
  const games: ScheduledGame[] = placed.map((p, idx) => {
    if (p.day > totalDays) totalDays = p.day;
    return {
      id: `reg-${seasonYear}-${idx + 1}`,
      day: p.day,
      dateStr: formatSeasonDate(seasonYear, p.day),
      homeTeamId: p.homeTeamId,
      awayTeamId: p.awayTeamId,
      stage: 'regular',
      played: false,
    };
  });

  return { games, totalDays };
}
