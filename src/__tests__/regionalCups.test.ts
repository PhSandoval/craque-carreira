import './testSetup';
import { describe, it, expect } from 'vitest';
import { CLUBS } from '../data/clubs';
import {
  BRAZIL_STATE_CUPS,
  getBrazilStateCupConfig,
  getClubCompetitions,
  getNextMatchFixture,
  getCupKnockoutBracket,
} from '../services/tournamentService';
import {
  ensureSupplementalClubsHydrated,
  getStateCupStandings,
} from '../services/syncLeagueSimulationService';
import { resolveTrophyType } from '../components/TrophyVisual';
import type { PlayerProfile } from '../types';

ensureSupplementalClubsHydrated();

function makePlayer(clubName: string, round: number): PlayerProfile {
  return {
    id: `test_${clubName}`,
    name: 'SANDS',
    surname: 'SANDS',
    nationality: 'Brasil',
    birthPlace: 'São Paulo',
    position: 'MEI',
    age: 21,
    ovr: 76,
    potential: 88,
    currentClub: clubName,
    seasonYear: 2026,
    currentMatchDay: round,
    energy: 95,
    moral: 80,
    relationships: { coach: 70, fans: 70, board: 70, teammates: 75 },
    attributes: {
      pace: 75,
      shooting: 74,
      passing: 76,
      dribbling: 76,
      defending: 55,
      physical: 68,
    },
    careerTotals: { games: 0, goals: 0, assists: 0, trophies: 0 },
    currentSeasonStats: {
      games: 0,
      goals: 0,
      assists: 0,
      yellowCards: 0,
      redCards: 0,
      ratingSum: 0,
    },
    matchHistory: [],
    seasonTitlesWon: [],
    eliminatedCompetitions: [],
    activeSponsors: [],
    newsFeed: [],
    memories: [],
    history: [],
    personalityTags: [],
    rivals: [],
  } as unknown as PlayerProfile;
}

describe('Brazilian regional & state cups isolation', () => {
  const brClubsMap = new Map<string, (typeof CLUBS)[string]>();
  for (const club of Object.values(CLUBS)) {
    if (club && club.country === 'Brasil') {
      brClubsMap.set(club.id.toLowerCase(), club);
    }
  }
  const brClubs = Array.from(brClubsMap.values());

  it('hydrates all Brazilian clubs and maps key clubs to their exact state/regional cup', () => {
    expect(brClubs.length).toBeGreaterThanOrEqual(58);

    const expectedCupById: Record<string, string> = {
      remo: 'Copa Verde',
      paysandu: 'Copa Verde',
      amazonas: 'Copa Verde',
      goias: 'Copa Verde',
      cuiaba: 'Copa Verde',
      criciuma: 'Campeonato Catarinense',
      avai: 'Campeonato Catarinense',
      bragantino: 'Campeonato Paulista',
      sao_paulo: 'Campeonato Paulista',
      palmeiras: 'Campeonato Paulista',
      flamengo: 'Campeonato Carioca',
      atletico_mg: 'Campeonato Mineiro',
      athletico_pr: 'Campeonato Paranaense',
      gremio: 'Campeonato Gaúcho',
      bahia: 'Copa do Nordeste',
      fortaleza: 'Copa do Nordeste',
    };

    for (const [id, expectedCup] of Object.entries(expectedCupById)) {
      const club = brClubsMap.get(id);
      expect(club, `Missing club ${id}`).toBeDefined();
      const comps = getClubCompetitions(club!);
      expect(comps.stateCupName).toBe(expectedCup);
    }
  });

  it('never leaks cross-region clubs into fixtures, standings, or knockout brackets for all 60 clubs', () => {
    const allMappedIds = new Set(
      Object.values(BRAZIL_STATE_CUPS).flatMap(c => c.clubIds.map(id => id.toLowerCase()))
    );

    for (const club of brClubs) {
      const cid = club.id.toLowerCase();
      expect(allMappedIds.has(cid), `Club ${club.name} missing from BRAZIL_STATE_CUPS`).toBe(true);

      const cfg = getBrazilStateCupConfig(club);
      const allowedIds = new Set(cfg.clubIds.map(id => id.toLowerCase()));
      const allowedExtras = new Set(cfg.extraClubNames.map(n => n.toLowerCase()));

      for (let round = 1; round <= 8; round++) {
        const fixture = getNextMatchFixture(makePlayer(club.name, round));
        expect(fixture.competitionType).toBe('state_cup');
        expect(fixture.competitionName).toBe(cfg.cupName);
        const oppId = fixture.opponent.id.toLowerCase();
        expect(oppId).not.toBe(cid);
        expect(
          allowedIds.has(oppId) || allowedExtras.has(fixture.opponent.name.toLowerCase()),
          `${club.name} (${cfg.cupName}) matched cross-region opponent ${fixture.opponent.name}`
        ).toBe(true);
      }

      const standingsRes = getStateCupStandings(makePlayer(club.name, 4));
      expect(standingsRes.cupName).toBe(cfg.cupName);
      expect(standingsRes.standings).toHaveLength(8);
      const standingIds = standingsRes.standings.map(s => s.clubId.toLowerCase());
      expect(standingIds).toContain(cid);
      expect(new Set(standingIds).size).toBe(8);
      for (const row of standingsRes.standings) {
        expect(
          allowedIds.has(row.clubId.toLowerCase()) || allowedExtras.has(row.clubName.toLowerCase())
        ).toBe(true);
      }

      const bracket = getCupKnockoutBracket(
        makePlayer(club.name, 6),
        'state_cup',
        standingsRes.standings.map(s => s.clubName)
      );
      expect(bracket).not.toBeNull();
      expect(bracket!.cupName).toBe(cfg.cupName);
      const bracketClubs = bracket!.rounds
        .flatMap(r => r.matches)
        .flatMap(m => [m.home, m.away])
        .filter(Boolean);
      for (const bc of bracketClubs) {
        if (!bc || !bc.clubId || bc.clubId === 'tbd') continue;
        expect(
          allowedIds.has(bc.clubId.toLowerCase()) || allowedExtras.has(bc.name.toLowerCase())
        ).toBe(true);
      }
    }

    expect(resolveTrophyType('Copa Verde')).toBe('state_cup');
    expect(resolveTrophyType('Campeonato Catarinense')).toBe('state_cup');
    expect(resolveTrophyType('Copa do Nordeste')).toBe('state_cup');
  });
});
