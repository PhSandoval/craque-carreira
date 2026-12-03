import './testSetup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { CLUBS } from '../data/clubs';
import { LEAGUES } from '../data/leagues';
import { ensureSupplementalClubsHydrated, getClubsForLeague } from '../services/syncLeagueSimulationService';
import { ensurePlayerEconomy } from '../services/economyAndContractService';
import { executeProactiveAction, getProactiveCooldownStatus } from '../services/proactiveActionsService';
import {
  buildFullSaveBundle,
  compactSaveBundleForCloud,
  importSaveFromJsonString,
} from '../services/cloudSaveService';
import { simulateWorldSeasonAdvance } from '../services/worldSimulationService';
import { createZoneAwareMoment, type LivePitchState } from '../services/pitchZoneEngine';
import { trimPromptSafely } from '../services/geminiClient';
import type { PlayerProfile } from '../types';

ensureSupplementalClubsHydrated();

const flamengo = CLUBS['CR Flamengo'] || CLUBS['flamengo'];
const palmeiras = CLUBS['SE Palmeiras'] || CLUBS['palmeiras'];

function makeTestPlayer(overrides: Partial<PlayerProfile> = {}): PlayerProfile {
  return {
    id: 'p_integrity',
    name: 'Lucas',
    surname: 'Silva',
    knownName: 'Silva',
    nationality: 'Brasil',
    birthPlace: 'Rio de Janeiro',
    position: 'MEI',
    age: 22,
    ovr: 79,
    potential: 89,
    currentClub: flamengo.name,
    preferredFoot: 'Direita',
    number: 10,
    seasonYear: 2026,
    currentMatchDay: 6,
    currentWeekDay: 1,
    energy: 88,
    moral: 82,
    marketValueEur: 14.0,
    relationships: { coach: 78, fans: 80, board: 76, teammates: 78 },
    attributes: {
      pace: 80,
      finalization: 78,
      passing: 81,
      vision: 80,
      dribbling: 82,
      defense: 58,
      physical: 74,
      composure: 77,
    },
    careerTotals: { games: 12, goals: 5, assists: 4, trophies: 0 },
    currentSeasonStats: { games: 5, goals: 3, assists: 2, yellowCards: 0, redCards: 0, ratingSum: 37.5 },
    matchHistory: [
      { round: 3, seasonYear: 2026, playerTeamScore: 2, opponentTeamScore: 0, goals: 1, assists: 0, rating: 7.5, opponentShortName: 'Vasco' },
      { round: 4, seasonYear: 2026, playerTeamScore: 1, opponentTeamScore: 1, goals: 0, assists: 1, rating: 7.3, opponentShortName: 'Bahia' },
    ],
    seasonTitlesWon: [],
    eliminatedCompetitions: [],
    activeSponsors: [],
    newsFeed: [],
    memories: [],
    history: [],
    personalityTags: [],
    rivals: [],
    ...overrides,
  } as unknown as PlayerProfile;
}

describe('System integrity after audit remediation', () => {
  it('keeps dev Vite proxy and Vercel API proxy in parity with safe limits', () => {
    const viteConfig = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    const apiGemini = readFileSync(resolve(process.cwd(), 'api/gemini.ts'), 'utf8');

    const requiredPrefixes = [
      'Você é o gerador de lances',
      'Você é o narrador de campo',
      'Você é o Diretor Criativo',
      'Você é o gerador de notícias',
      'Você é um repórter de campo',
    ];

    for (const prefix of requiredPrefixes) {
      expect(viteConfig).toContain(prefix);
      expect(apiGemini).toContain(prefix);
    }

    for (const source of [viteConfig, apiGemini]) {
      expect(source).toContain('12000');
      expect(source).toContain('maxOutputTokens: 1600');
      expect(source).toContain('thinkingBudget: 0');
      expect(source).not.toContain('VITE_GEMINI_API_KEY');
    }

    const hugePrompt = `Você é o Diretor Criativo ${'x'.repeat(15000)}`;
    const trimmed = trimPromptSafely(hugePrompt);
    expect(trimmed.length).toBeLessThanOrEqual(11200);
  });

  it('preserves yearsRemaining: 0 in ensurePlayerEconomy for expired contracts', () => {
    const base = makeTestPlayer({
      contract: {
        monthlySalaryEur: 25_000,
        yearsRemaining: 0,
        releaseClauseEur: 12,
        signingBonusEur: 0,
        roleLabel: 'Titular Absoluto',
      },
    });

    const normalized = ensurePlayerEconomy(base);
    expect(normalized.contract?.yearsRemaining).toBe(0);
  });

  it('resets proactive cooldowns cleanly across season rollover, blocks repeat spam, and caps salary raises at 550k', () => {
    const postRollover = makeTestPlayer({
      currentMatchDay: 1,
      proactiveCooldowns: {
        lastCoachRoomRound: 38,
        lastMediaActionRound: 37,
      },
    });
    const status = getProactiveCooldownStatus(postRollover);
    expect(status.canUseCoachRoom).toBe(true);
    expect(status.canUseMedia).toBe(true);

    const highEarner = makeTestPlayer({
      currentMatchDay: 8,
      ovr: 92,
      relationships: { coach: 92, fans: 90, board: 95, teammates: 88 },
      currentSeasonStats: { games: 7, goals: 7, assists: 4, yellowCards: 0, redCards: 0, ratingSum: 58 },
      contract: {
        monthlySalaryEur: 520_000,
        yearsRemaining: 2,
        releaseClauseEur: 80,
        signingBonusEur: 0,
        roleLabel: 'Estrela do Elenco',
      },
    });

    const firstRaise = executeProactiveAction(highEarner, 'demand_contract_raise');
    expect(firstRaise.updatedPlayer.contract?.monthlySalaryEur ?? 0).toBeLessThanOrEqual(550_000);
    expect(getProactiveCooldownStatus(firstRaise.updatedPlayer).canUseCoachRoom).toBe(false);

    const salaryAfterFirst = firstRaise.updatedPlayer.contract?.monthlySalaryEur;
    const secondRaise = executeProactiveAction(firstRaise.updatedPlayer, 'demand_contract_raise');
    expect(secondRaise.updatedPlayer.contract?.monthlySalaryEur).toBe(salaryAfterFirst);
  });

  it('validates save imports strictly, omits v2 world blob from save bundle, and compacts oversized cloud payloads', () => {
    expect(() =>
      importSaveFromJsonString(JSON.stringify({ name: 'X', currentClub: 'Y' }))
    ).toThrow();

    localStorage.setItem('craque_world_state_v2', JSON.stringify({ huge: 'x'.repeat(1000) }));

    const bloated = makeTestPlayer({
      newsFeed: Array.from({ length: 120 }, (_, i) => ({
        id: `n_${i}`,
        round: i + 1,
        seasonYear: 2026,
        title: `Notícia ${i}`,
        summary: 'Detalhes '.repeat(350),
        category: 'club',
        impact: 'neutral',
      })) as unknown as PlayerProfile['newsFeed'],
      memories: Array.from({ length: 120 }, (_, i) => ({
        id: `m_${i}`,
        seasonYear: 2026,
        round: i + 1,
        title: `Memória ${i}`,
        description: 'Narrativa longa '.repeat(350),
        category: 'career',
        sentiment: 'positive',
      })) as unknown as PlayerProfile['memories'],
      matchHistory: Array.from({ length: 160 }, (_, i) => ({
        round: (i % 38) + 1,
        seasonYear: 2026,
        playerTeamScore: 2,
        opponentTeamScore: 1,
        goals: 1,
        assists: 0,
        rating: 7.4,
        opponentShortName: 'Rival '.repeat(120),
      })) as unknown as PlayerProfile['matchHistory'],
    });

    const bundle = buildFullSaveBundle(bloated);
    expect(bundle.worldStorage['craque_world_state_v2']).toBeUndefined();

    const compacted = compactSaveBundleForCloud(bundle, 880_000);
    const bytes = new TextEncoder().encode(compacted.json).length;
    expect(bytes).toBeLessThanOrEqual(880_000);
  });

  it('guarantees every active league club keeps >= 11 players and >= 1 goalkeeper after season advance', () => {
    const player = makeTestPlayer();
    const report = simulateWorldSeasonAdvance(2026, flamengo.name, player);
    expect(Array.isArray(report.newsArticles)).toBe(true);

    for (const league of Object.values(LEAGUES)) {
      const clubs = getClubsForLeague(league.id);
      for (const club of clubs) {
        const squad = club.squad || [];
        expect(squad.length).toBeGreaterThanOrEqual(11);
        expect(squad.some((member) => member.position === 'GOL')).toBe(true);
      }
    }
  });

  it('keeps league totalRounds aligned with club counts for Serie B Italy, Liga Argentina, and Scottish Premiership', () => {
    const checkedLeagues = [
      { id: 'serie_b_ita', expectedRounds: 30 },
      { id: 'liga_argentina', expectedRounds: 38 },
      { id: 'scottish_premiership', expectedRounds: 22 },
    ];

    for (const { id, expectedRounds } of checkedLeagues) {
      const league = LEAGUES[id];
      expect(league).toBeDefined();
      expect(league?.totalRounds).toBe(expectedRounds);
      const clubs = getClubsForLeague(id);
      expect((clubs.length - 1) * 2).toBe(league?.totalRounds);
    }
  });

  it('preserves attacking_box possession for ZAG offensive corner scenarios instead of resetting to defense', () => {
    const zagPlayer = makeTestPlayer({ position: 'ZAG' });
    const attackingCornerState = {
      zoneId: 'attacking_box',
      possession: 'home',
      ballX: 90,
      ballY: 50,
    } as unknown as LivePitchState;

    const moment = createZoneAwareMoment(
      zagPlayer,
      palmeiras,
      74,
      { home: 0, away: 0 },
      new Set<string>(),
      attackingCornerState
    );

    expect(moment.zoneId).toBe('attacking_box');
    expect(moment.possession).toBe('home');
  });
});
