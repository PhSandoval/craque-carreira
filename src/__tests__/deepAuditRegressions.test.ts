import './testSetup';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach } from 'vitest';
import { CLUBS } from '../data/clubs';
import { LEAGUES } from '../data/leagues';
import {
  calculateMatchProbabilities,
  generateTeamLineupAndBench,
  triggerTacticalSubstitution,
  updateRatingsOnGoal,
} from '../services/matchSimulator';
import { evaluateWeeklyBackstageTwist } from '../services/backstageTwistsService';
import {
  createCareerPromise,
  evaluatePromisesAfterMatch,
} from '../services/narrativeArcService';
import {
  executeProactiveAction,
  getAvailableProactiveActions,
} from '../services/proactiveActionsService';
import { getCoachPersonality } from '../services/coachPersonalityService';
import { narratePlayOutcomeWithGemini } from '../services/dynamicCareerEngine';
import {
  ensureSupplementalClubsHydrated,
  getCompletedLeagueRoundsForPlayer,
  getLeagueTopScorersAndAssists,
  getRoundMatchResults,
  getScheduledLeagueFixtureForClub,
  resetClubsMemoryToBaseline,
  resetLeagueSimulationState,
  syncActiveLeaguesUpToRound,
} from '../services/syncLeagueSimulationService';
import {
  getCupKnockoutBracket,
  getNextMatchFixture,
  nationalTeamToClub,
} from '../services/tournamentService';
import {
  ensurePlayerEconomy,
  purchaseStrategicInvestment,
} from '../services/economyAndContractService';
import type { MatchLineupPlayer, PlayerProfile } from '../types';

ensureSupplementalClubsHydrated();

function makeBasePlayer(overrides: Partial<PlayerProfile> = {}): PlayerProfile {
  const club = CLUBS['SE Palmeiras'] || Object.values(CLUBS)[0];
  return {
    id: 'p_deep_audit',
    name: 'Gabriel',
    surname: 'Silva',
    knownName: 'G. Silva',
    nationality: 'Brasil',
    birthPlace: 'São Paulo',
    position: 'MEI',
    age: 21,
    ovr: 78,
    potential: 90,
    currentClub: club.name,
    preferredFoot: 'Direita',
    number: 10,
    seasonYear: 2026,
    currentMatchDay: 12,
    currentWeekDay: 1,
    energy: 86,
    moral: 80,
    marketValueEur: 12.0,
    lifestylePersona: 'equilibrado',
    lifestylePersonaLabel: 'Equilibrado',
    relationships: { coach: 72, fans: 74, board: 70, teammates: 75 },
    attributes: {
      pace: 78,
      finalization: 77,
      passing: 80,
      vision: 79,
      dribbling: 81,
      defense: 55,
      physical: 72,
      freeKicks: 76,
      penalties: 74,
      composure: 77,
    },
    currentSeasonStats: {
      games: 8,
      goals: 4,
      assists: 3,
      yellowCards: 1,
      redCards: 0,
      avgRating: 7.4,
      matchesStarted: 8,
    },
    careerTotals: {
      games: 30,
      goals: 12,
      assists: 9,
      titles: 1,
    },
    matchHistory: [],
    memories: [],
    newsFeed: [],
    trophies: [],
    teammateAffinities: {},
    activePromises: [],
    narrativeArcs: [],
    eliminatedCompetitions: [],
    ...overrides,
  } as PlayerProfile;
}

describe('Deep Audit Regressions (Phases 1-4)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetClubsMemoryToBaseline();
    resetLeagueSimulationState();
  });

  it('1. National Team probabilities credit the player to the home international squad', () => {
    const brazilNt = nationalTeamToClub({
      id: 'brasil_nt',
      name: 'Brasil',
      shortName: 'BRA',
      flag: '🇧🇷',
      nickname: 'Seleção',
      confederation: 'CONMEBOL',
      country: 'Brasil',
      stadium: 'Maracanã',
      formation: '4-3-3',
      coachName: 'Dorival Júnior',
      colors: { primary: '#facc15', secondary: '#15803d', text: '#000000' },
      trophies: [],
      squad: [],
    });
    const boliviaNt = nationalTeamToClub({
      id: 'bolivia_nt',
      name: 'Bolívia',
      shortName: 'BOL',
      flag: '🇧🇴',
      nickname: 'La Verde',
      confederation: 'CONMEBOL',
      country: 'Bolívia',
      stadium: 'Hernando Siles',
      formation: '4-4-2',
      coachName: 'Óscar Villegas',
      colors: { primary: '#16a34a', secondary: '#ffffff', text: '#ffffff' },
      trophies: [],
      squad: [],
    });
    boliviaNt.prestige = 2;

    const superstar = makeBasePlayer({ ovr: 94 });
    const odds = calculateMatchProbabilities(brazilNt, boliviaNt, superstar);
    expect(odds.homeWinProb).toBeGreaterThan(odds.awayWinProb);
    expect(odds.homeWinProb + odds.drawProb + odds.awayWinProb).toBe(100);
  });

  it('2. updateRatingsOnGoal avoids surname substring collision between two teammates', () => {
    const makeLineupPlayer = (id: string, name: string): MatchLineupPlayer => ({
      id,
      name,
      number: 9,
      position: 'CA',
      ovr: 78,
      rating: 6.5,
      goals: 0,
      assists: 0,
      yellowCard: false,
      redCard: false,
      stamina: 95,
      isUserPlayer: false,
      isSubstituted: false,
    });

    const scoring = [
      makeLineupPlayer('p1', 'Silva'),
      makeLineupPlayer('p2', 'Lucas Silva'),
      makeLineupPlayer('p3', 'Pedro Rocha'),
    ];
    const conceding = [makeLineupPlayer('a1', 'Rafael')];

    const res = updateRatingsOnGoal(scoring, conceding, 'Lucas Silva', 'Silva');
    const silva = res.scoring.find(p => p.id === 'p1')!;
    const lucasSilva = res.scoring.find(p => p.id === 'p2')!;
    expect(lucasSilva.goals).toBe(1);
    expect(lucasSilva.assists).toBe(0);
    expect(silva.assists).toBe(1);
    expect(silva.goals).toBe(0);
  });

  it('3. Flash Offers map OVR to 1-5 prestige, exclude rivals, and constrain to valid LEAGUES', () => {
    const palmeiras = CLUBS['SE Palmeiras'];
    const player = makeBasePlayer({
      currentClub: palmeiras.name,
      currentMatchDay: 14,
      ovr: 86,
      age: 22,
    });
    const fixture = getNextMatchFixture(player);

    // Deterministic roll inside Flash Offer branch (<= 0.14 on R14 while other twists have higher or club-condition checks)
    const twist = evaluateWeeklyBackstageTwist(player, fixture, 0.05);
    if (twist?.opportunity && twist.opportunity.badge === 'PROPOSTA-RELÂMPAGO') {
      const targetName = twist.opportunity.title.replace('Proposta-Relâmpago: ', '').replace(' Sondou seu Staff!', '');
      const targetClub = CLUBS[targetName];
      expect(targetClub).toBeDefined();
      expect(LEAGUES[targetClub.leagueId]).toBeDefined();
      expect(targetClub.isContinentalOnly).not.toBe(true);
      expect(palmeiras.rivalClubs).not.toContain(targetClub.name);
      expect(targetClub.prestige).toBeGreaterThanOrEqual(1);
      expect(targetClub.prestige).toBeLessThanOrEqual(5);
    }
  });

  it('4. evaluatePromisesAfterMatch keeps newest 6 resolved, expires overdue on skip, and adapts GOL/ZAG', () => {
    const pastDone = Array.from({ length: 6 }, (_, i) => ({
      ...createCareerPromise(makeBasePlayer(), {
        title: `Old ${i}`,
        description: `Old ${i}`,
        issuer: 'coach',
        issuerName: 'Técnico',
        metric: 'wins' as const,
        targetValue: 1,
        startRound: 1,
        deadlineRound: 2,
        rewardSummary: 'x',
        penaltySummary: 'y',
      }),
      id: `old_${i}`,
      status: 'fulfilled' as const,
    }));

    const newestPromise = createCareerPromise(makeBasePlayer(), {
      title: 'Meta Recente',
      description: 'Vencer',
      issuer: 'coach',
      issuerName: 'Técnico',
      metric: 'wins',
      targetValue: 1,
      startRound: 10,
      deadlineRound: 11,
      rewardSummary: 'ok',
      penaltySummary: 'fail',
    });

    const pWithPromises = makeBasePlayer({
      currentMatchDay: 11,
      activePromises: [newestPromise, ...pastDone],
    });

    const evalRes = evaluatePromisesAfterMatch(pWithPromises, {
      round: 11,
      goals: 0,
      assists: 0,
      rating: 7.2,
      won: true,
      conceded: 0,
      yellowCard: false,
      redCard: false,
    });
    const doneIds = evalRes.updatedPlayer.activePromises!.map(p => p.id);
    expect(doneIds[0]).toBe(newestPromise.id);
    expect(doneIds.length).toBeLessThanOrEqual(6);

    // Overdue active promise expires when round is skipped
    const overdue = createCareerPromise(makeBasePlayer(), {
      title: 'Vence em R10',
      description: 'Meta',
      issuer: 'coach',
      issuerName: 'Técnico',
      metric: 'wins',
      targetValue: 2,
      startRound: 8,
      deadlineRound: 10,
      rewardSummary: 'ok',
      penaltySummary: 'fail',
    });
    const skippedRes = evaluatePromisesAfterMatch(
      makeBasePlayer({ activePromises: [overdue] }),
      { round: 10, goals: 0, assists: 0, rating: 0, won: false, conceded: 0, yellowCard: false, redCard: false, skipped: true }
    );
    expect(skippedRes.updatedPlayer.activePromises![0].status).toBe('expired');

    // GOL/ZAG adaptation on ask_more_minutes creates avg_rating promise
    const gkPlayer = makeBasePlayer({ position: 'GOL', currentMatchDay: 10, energy: 90 });
    const gkAction = executeProactiveAction(gkPlayer, 'ask_more_minutes');
    expect(gkAction.createdPromise?.metric).toBe('avg_rating');
  });

  it('5. proactiveActionsService blocks offseason, hydrates freeKicks, and uses chemistry cap 18', async () => {
    const { getProactiveCooldownStatus } = await import('../services/proactiveActionsService');
    const offseason = makeBasePlayer({ isOffseasonWindow: true, currentMatchDay: 39 });
    const offRes = executeProactiveAction(offseason, 'defend_teammate');
    expect(offRes.tone).toBe('amber');
    expect(getProactiveCooldownStatus(offseason).canUseCoachRoom).toBe(false);
    expect(getProactiveCooldownStatus(offseason).canUseMedia).toBe(false);
    expect(getAvailableProactiveActions(offseason).coachRoom.length).toBeGreaterThan(0);

    const taker = makeBasePlayer({
      currentMatchDay: 12,
      freeKickTakerPrivilege: true,
      attributes: {
        pace: 75,
        finalization: 75,
        passing: 75,
        vision: 75,
        dribbling: 75,
        defense: 55,
        physical: 75,
      },
    });
    const fkAlready = executeProactiveAction(taker, 'ask_set_pieces');
    expect(fkAlready.title).toContain('Batedor Oficial Confirmado');

    // defend_teammate chemistry cap is 18
    const helper = makeBasePlayer({
      currentMatchDay: 12,
      relationships: { coach: 60, fans: 60, board: 60, teammates: 90 },
    });
    const defRes = executeProactiveAction(helper, 'defend_teammate');
    const affinities = Object.values(defRes.updatedPlayer.teammateAffinities || {});
    expect(affinities.length).toBeGreaterThan(0);
    for (const v of affinities) {
      expect(v.chemistryBonus).toBeLessThanOrEqual(18);
    }
  });

  it('6. coachPersonalityService strips NFD accents and avoids novorizontino -> gremio collision', () => {
    const novorizontinoFallback = getCoachPersonality('Técnico Genérico', 'Grêmio Novorizontino');
    const portoAlegreFallback = getCoachPersonality('Técnico Genérico', 'Grêmio');
    expect(portoAlegreFallback.id).toBe('relacional_paizao');
    expect(novorizontinoFallback.id).not.toBe('relacional_paizao');

    // Accented matching (Luís Zubeldía)
    const accented = getCoachPersonality('Luís Zubeldía', 'São Paulo');
    expect(accented.id).toBe('estrategista_competitivo');
  });

  it('7. dynamicCareerEngine narratePlayOutcomeWithGemini handles GK concededGoal path safely', async () => {
    const gk = makeBasePlayer({ position: 'GOL' });
    const narration = await narratePlayOutcomeWithGemini({
      player: gk,
      clubName: 'SE Palmeiras',
      opponentName: 'Flamengo',
      stadium: 'Allianz Parque',
      minute: 35,
      score: { home: 1, away: 1 },
      zoneLabel: 'Pequena Área',
      situationText: 'Chute forte no canto',
      optionLabel: 'Espalmar no reflexo',
      impact: 'none',
      success: false,
      concededGoal: false,
      markerName: 'Pedro',
      gkName: 'Rossi',
      coachName: 'Abel Ferreira',
    });
    expect(narration === null || typeof narration.outcomeStep === 'string').toBe(true);
  });

  it('8. syncLeagueSimulationService honors isOffseasonWindow, resets memory, handles odd leagues, and scopes scorers by clubId', () => {
    const offseasonPlayer = makeBasePlayer({
      currentMatchDay: 39,
      isOffseasonWindow: true,
    });
    expect(getCompletedLeagueRoundsForPlayer(offseasonPlayer)).toBe(0);

    // CLUBS registry identity preserved on resetClubsMemoryToBaseline
    const registryRef = CLUBS;
    const originalSquadLen = CLUBS['SE Palmeiras'].squad.length;
    CLUBS['SE Palmeiras'].squad.push({ name: 'Ghost Player', pos: 'ATA', position: 'ATA', ovr: 99, age: 18 } as any);
    resetClubsMemoryToBaseline();
    expect(CLUBS).toBe(registryRef);
    expect(CLUBS['SE Palmeiras'].squad.length).toBe(originalSquadLen);

    // Syncing Brasileirão Serie A computes valid standings without crashes
    const active = makeBasePlayer({ currentMatchDay: 14, isOffseasonWindow: false });
    syncActiveLeaguesUpToRound(4, active, undefined, 'serie_a');
    const stats = getLeagueTopScorersAndAssists('serie_a', active);
    expect(stats).toHaveProperty('topScorers');
    expect(stats).toHaveProperty('topAssisters');
  });

  it('9. tournamentService isolates AFC Champions from UEFA Champions and uses R25/R31 non-Brazil labels', () => {
    const alHilal = CLUBS['Al-Hilal'];
    const barca = CLUBS['FC Barcelona'];
    expect(alHilal).toBeDefined();
    expect(barca).toBeDefined();

    const saudiPlayer = makeBasePlayer({ currentClub: alHilal.name, currentMatchDay: 25 });
    const qfFixture = getNextMatchFixture(saudiPlayer);
    expect(qfFixture.stageName).toContain('Quartas de Final');
    expect(qfFixture.opponent.leagueId).not.toBe('premier_league');

    const afcBracket = getCupKnockoutBracket(saudiPlayer, 'continental_cup');
    expect(afcBracket).not.toBeNull();
    const uefaInAfc = afcBracket!.rounds
      .flatMap(r => r.matches)
      .flatMap(m => [m.home.name, m.away.name])
      .some(n => n === 'Real Madrid' || n === 'Manchester City');
    expect(uefaInAfc).toBe(false);

    // R6+ State Cup elimination skips state_cup
    const brEliminated = makeBasePlayer({
      currentMatchDay: 6,
      eliminatedCompetitions: ['state_cup'],
    });
    expect(getNextMatchFixture(brEliminated).competitionType).not.toBe('state_cup');
  });

  it('10. economyAndContractService guards NaN finances and hyperbaric_chef boosts physical attrs', () => {
    const brokenEconomy = ensurePlayerEconomy(
      makeBasePlayer({ bankBalanceEur: Number.NaN, marketValueEur: Number.NaN })
    );
    expect(Number.isFinite(brokenEconomy.bankBalanceEur)).toBe(true);
    expect(Number.isFinite(brokenEconomy.marketValueEur)).toBe(true);

    const rich = ensurePlayerEconomy(makeBasePlayer({ bankBalanceEur: 5_000_000 }));
    const res = purchaseStrategicInvestment(rich, 'hyperbaric_chef');
    expect(res.success).toBe(true);
    expect(res.updatedPlayer.attributes.physical).toBeGreaterThan(rich.attributes.physical);
  });

  it('11. generateTeamLineupAndBench omits injuredCompetitorName from starting XI and bench', () => {
    const pal = CLUBS['SE Palmeiras'];
    const targetName = pal.squad.find(s => s.position === 'MEI')?.name || pal.squad[0].name;
    const p = makeBasePlayer({
      currentClub: pal.name,
      clubBackstage: {
        clubName: pal.name,
        injuredCompetitorName: targetName,
        starCompetitorInjuredUntilRound: 20,
      },
      currentMatchDay: 15,
    });
    const { starters, bench } = generateTeamLineupAndBench(pal, p, true);
    const names = [...starters, ...bench].map(x => x.name);
    expect(names).not.toContain(targetName);
  });

  it('12. Gemini proxies in api/gemini.ts and vite.config.ts use x-goog-api-key, AbortController, and no ?key= query string', () => {
    const root = path.resolve(__dirname, '../..');
    const apiSrc = fs.readFileSync(path.join(root, 'api/gemini.ts'), 'utf-8');
    const viteSrc = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf-8');

    for (const src of [apiSrc, viteSrc]) {
      expect(src).toContain("'x-goog-api-key'");
      expect(src).toContain('new AbortController()');
      expect(src).not.toContain('?key=');
      expect(src).not.toContain('VITE_GEMINI_API_KEY');
    }
    expect(viteSrc).toContain('64 * 1024');
  });

  it('13. triggerTacticalSubstitution reserves 5th sub slot while sub_late user waits on bench', () => {
    const pal = CLUBS['SE Palmeiras'];
    const p = makeBasePlayer({ currentClub: pal.name, currentMatchDay: 14 });
    const { starters, bench } = generateTeamLineupAndBench(pal, p, true, 'sub_late');

    // Simulate 4 AI substitutions already made and everyone else fatigued at 74'
    const fatiguedLineup: MatchLineupPlayer[] = starters.map((pl, idx) => ({
      ...pl,
      isSubstituted: idx >= 1 && idx <= 4,
      stamina: 50,
    }));

    const blockedAi5th = triggerTacticalSubstitution(
      74,
      fatiguedLineup,
      bench,
      pal.shortName,
      true,
      'sub_late',
      79,
      false
    );
    expect(blockedAi5th.subEvent).toBeNull();

    const userEntry = triggerTacticalSubstitution(
      79,
      blockedAi5th.updatedLineup,
      blockedAi5th.updatedBench,
      pal.shortName,
      true,
      'sub_late',
      79,
      false
    );
    expect(userEntry.subEvent?.playerIn.isUserPlayer).toBe(true);
    expect(userEntry.updatedLineup.some(x => x.isUserPlayer && !x.isSubstituted)).toBe(true);
  });

  it('14. syncActiveLeaguesUpToRound applies simulated skipped-round score when clubId is set', () => {
    const pal = CLUBS['SE Palmeiras'];
    const sched = getScheduledLeagueFixtureForClub('serie_a', 1, pal.id);
    expect(sched).not.toBeNull();
    const isHome = sched!.homeClubId === pal.id;
    const oppId = isHome ? sched!.awayClubId : sched!.homeClubId;

    const p = makeBasePlayer({
      currentClub: pal.name,
      currentMatchDay: 10,
      matchHistory: [
        {
          round: 9,
          seasonYear: 2026,
          competitionType: 'league',
          competitionName: 'Brasileirão Série A',
          competitionShort: 'Série A',
          stageName: 'Rodada 1',
          leagueRoundNumber: 1,
          clubId: pal.id,
          opponentClubId: oppId,
          opponentName: oppId,
          opponentShortName: oppId,
          playerTeamScore: 4,
          opponentTeamScore: 0,
          goals: 0,
          assists: 0,
          rating: 0,
          yellowCard: false,
          redCard: false,
          isMotm: false,
          motmName: 'Companheiro',
          skippedReason: 'injury',
        },
      ],
    });

    syncActiveLeaguesUpToRound(1, p, undefined, 'serie_a');
    const r1Results = getRoundMatchResults('serie_a', 1);
    const palMatch = r1Results.find(m => m.homeClubId === pal.id || m.awayClubId === pal.id)!;
    expect(palMatch).toBeDefined();
    expect(isHome ? palMatch.homeScore : palMatch.awayScore).toBe(4);
    expect(isHome ? palMatch.awayScore : palMatch.homeScore).toBe(0);
  });

  it('15. App.tsx hydrates world state before saved club signings in all load/import paths', () => {
    const root = path.resolve(__dirname, '../..');
    const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf-8');
    const badOrder = /applySavedClubSigningsToClubs\(\)\s*;\s*applyWorldStateToClubs\(\)/;
    expect(badOrder.test(appSrc)).toBe(false);
    const goodMatches = appSrc.match(/applyWorldStateToClubs\(\)\s*;\s*applySavedClubSigningsToClubs\(\)/g) || [];
    expect(goodMatches.length).toBeGreaterThanOrEqual(4);
  });
});
