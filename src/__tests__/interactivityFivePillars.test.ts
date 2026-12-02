import './testSetup';
import { describe, it, expect } from 'vitest';
import { CLUBS } from '../data/clubs';
import { ensureSupplementalClubsHydrated } from '../services/syncLeagueSimulationService';
import {
  advanceOrResolveArc,
  buildArcChapterOpportunity,
  createCareerPromise,
  createNarrativeArc,
  evaluatePromisesAfterMatch,
  getDueNarrativeArc,
  maybeSpawnArcFromGenericOpportunity,
} from '../services/narrativeArcService';
import {
  evaluateWeeklyBackstageTwist,
  getEffectiveClubCoachName,
  rollMatchWeatherCondition,
} from '../services/backstageTwistsService';
import {
  executeProactiveAction,
  getProactiveCooldownStatus,
} from '../services/proactiveActionsService';
import {
  buildHalftimeTalk,
  getHottestMatchRival,
  recordRivalryHeat,
  resolveMicroDuel,
  shouldTriggerMicroDuel,
} from '../services/liveMatchInteractivityService';
import { evaluateOptionSuitability } from '../services/matchSimulator';
import {
  computeFreeKickAuthority,
  evaluateChainedFollowUp,
  buildChainedProceduralMoment,
} from '../services/matchChainEngine';
import { calculateDynamicPlayingTime } from '../services/playingTimeService';
import { COACH_PERSONALITIES, getCoachPersonality } from '../services/coachPersonalityService';
import { getSquadHierarchy } from '../services/squadHierarchyService';
import { getNextMatchFixture } from '../services/tournamentService';
import type { MatchDecisionMoment, MatchDecisionOption, PlayerProfile } from '../types';

ensureSupplementalClubsHydrated();

const palmeiras = CLUBS['SE Palmeiras'] || CLUBS['palmeiras'];
const corinthians = CLUBS['SC Corinthians Paulista'] || CLUBS['corinthians'];

const basePlayer = {
  id: 'p_verify_5',
  name: 'Pedro',
  surname: 'SANDS',
  knownName: 'SANDS',
  nationality: 'Brasil',
  birthPlace: 'São Paulo',
  position: 'MEI',
  age: 19,
  ovr: 76,
  potential: 90,
  currentClub: palmeiras.name,
  preferredFoot: 'Esquerda',
  number: 18,
  seasonYear: 2026,
  currentMatchDay: 12,
  energy: 88,
  moral: 78,
  marketValueEur: 8.0,
  lifestylePersona: 'festeiro_resenha',
  lifestylePersonaLabel: 'Festeiro',
  relationships: { coach: 68, fans: 72, board: 70, teammates: 74 },
  attributes: {
    pace: 76,
    finalization: 75,
    passing: 78,
    vision: 77,
    dribbling: 79,
    defense: 54,
    physical: 70,
    freeKicks: 80,
    penalties: 76,
    composure: 75,
  },
  careerTotals: { games: 15, goals: 5, assists: 4, trophies: 0 },
  currentSeasonStats: { games: 11, goals: 4, assists: 3, yellowCards: 1, redCards: 0, ratingSum: 77 },
  matchHistory: [
    { round: 8, seasonYear: 2026, playerTeamScore: 0, opponentTeamScore: 2, goals: 0, assists: 0, rating: 6.1, opponentShortName: 'Santos' },
    { round: 9, seasonYear: 2026, playerTeamScore: 1, opponentTeamScore: 3, goals: 0, assists: 0, rating: 6.0, opponentShortName: 'Bahia' },
    { round: 10, seasonYear: 2026, playerTeamScore: 0, opponentTeamScore: 1, goals: 0, assists: 0, rating: 6.2, opponentShortName: 'Inter' },
  ],
  seasonTitlesWon: [],
  eliminatedCompetitions: [],
  activeSponsors: [],
  newsFeed: [],
  memories: [],
  history: [],
  personalityTags: [],
  rivals: ['Corinthians'],
} as unknown as PlayerProfile;

describe('5 Pillars of Career & Match Interactivity', () => {
  it('Pillar 1: supports 3-stage narrative arcs, auto-spawn, and promise fulfillment/instant-break', () => {
    const arc = createNarrativeArc(basePlayer, 'tactical_rebellion', 'Abel Ferreira', 'Pediu mais liberdade', 1);
    expect(arc).not.toBeNull();
    expect(arc!.stage).toBe(1);
    expect(arc!.nextTriggerRound).toBe(13);

    const pWithArc: PlayerProfile = { ...basePlayer, activeArcs: [arc!], currentMatchDay: 13 };
    const due = getDueNarrativeArc(pWithArc, 13);
    expect(due?.id).toBe(arc!.id);

    const ch1 = buildArcChapterOpportunity(pWithArc, due!);
    expect(ch1.arcStage).toBe(1);
    expect(ch1.options.length).toBeGreaterThanOrEqual(2);

    const advancedArcs = advanceOrResolveArc(pWithArc, arc!.id, false, 'Manteve posição');
    expect(advancedArcs[0].stage).toBe(2);
    expect(advancedArcs[0].status).toBe('active');
    const resolvedArcs = advanceOrResolveArc({ ...pWithArc, activeArcs: advancedArcs }, arc!.id, true, 'Resolvido');
    expect(resolvedArcs[0].status).toBe('resolved');

    const spawned = maybeSpawnArcFromGenericOpportunity(
      basePlayer,
      { id: 'gen_1', type: 'scout', title: 'Sondagem oculta', subtitle: '', description: '', source: '', badge: 'SCOUT', options: [] },
      { id: 'o1', label: 'Conversar escondido com empresário', description: '', risk: 'alto', consequenceText: 'Rumores na imprensa!', effects: { boardTrustDelta: -6 } }
    );
    expect(spawned?.arcKey).toBe('secret_agent_talks');

    const promiseFulfill = createCareerPromise(basePlayer, {
      title: 'Entregar 2 participações',
      description: '2 G+A até R14',
      issuer: 'coach',
      issuerName: 'Abel Ferreira',
      metric: 'goal_contributions',
      targetValue: 2,
      startRound: 12,
      deadlineRound: 14,
      rewardSummary: '+12% Técnico',
      penaltySummary: '-12% Técnico',
    });
    const promiseNoCards = createCareerPromise(basePlayer, {
      title: 'Zero cartões',
      description: 'Disciplina até R14',
      issuer: 'coach',
      issuerName: 'Abel Ferreira',
      metric: 'no_cards',
      targetValue: 1,
      startRound: 12,
      deadlineRound: 14,
      rewardSummary: '+10% Técnico',
      penaltySummary: '-10% Técnico',
    });

    const evalRes = evaluatePromisesAfterMatch(
      { ...basePlayer, activePromises: [promiseFulfill, promiseNoCards] },
      { round: 12, goals: 1, assists: 1, rating: 8.2, won: true, conceded: 0, yellowCard: true, redCard: false }
    );
    expect(evalRes.resolvedEvents).toHaveLength(2);
    expect(evalRes.resolvedEvents.find(e => e.promise.id === promiseFulfill.id)?.fulfilled).toBe(true);
    expect(evalRes.resolvedEvents.find(e => e.promise.id === promiseNoCards.id)?.fulfilled).toBe(false);
  });

  it('Pillar 2: handles Coach Room & Media proactive actions, cooldowns, FK privilege, and teammate chemistry', () => {
    const cd0 = getProactiveCooldownStatus(basePlayer);
    expect(cd0.canUseCoachRoom).toBe(true);
    expect(cd0.canUseMedia).toBe(true);

    const fkOut = executeProactiveAction(basePlayer, 'ask_set_pieces');
    expect(fkOut.updatedPlayer.freeKickTakerPrivilege).toBe(true);
    expect(getProactiveCooldownStatus(fkOut.updatedPlayer).canUseCoachRoom).toBe(false);

    const mateOut = executeProactiveAction(fkOut.updatedPlayer, 'defend_teammate');
    expect(getProactiveCooldownStatus(mateOut.updatedPlayer).canUseMedia).toBe(false);
    expect(Object.keys(mateOut.updatedPlayer.teammateAffinities || {}).length).toBeGreaterThan(0);
    expect(mateOut.updatedPlayer.relationships.teammates).toBeGreaterThan(basePlayer.relationships.teammates);

    const hypeOut = executeProactiveAction(basePlayer, 'hype_next_match');
    expect(hypeOut.createdPromise?.deadlineRound).toBe(12);
  });

  it('Pillar 3: wires live postures, weather mods, 45m halftime talk, micro-duels, and rivalry/dribble chains', () => {
    const passOpt: MatchDecisionOption = {
      id: 'opt_pass',
      label: 'Passe curto de segurança',
      description: 'Tocar de primeira.',
      actionType: 'passe',
      primaryStat: 'passing',
      risk: 'baixo',
    };
    const normalEval = evaluateOptionSuitability(basePlayer, passOpt, { livePosture: 'equilibrado', matchWeather: 'normal' });
    const simpleRainEval = evaluateOptionSuitability(basePlayer, passOpt, { livePosture: 'jogar_simples', matchWeather: 'chuva_pesada' });
    expect(simpleRainEval.totalChance - normalEval.totalChance).toBe(3);

    const htTalk = buildHalftimeTalk({
      player: basePlayer,
      opponentShortName: corinthians.shortName,
      coachName: 'Abel Ferreira',
      coachPersonality: COACH_PERSONALITIES.disciplinador_tatico,
      score: { home: 0, away: 2 },
      liveRating: 6.1,
      liveEnergy: 60,
      weatherLabel: 'Chuva Pesada',
    });
    expect(htTalk.options).toHaveLength(4);
    expect(htTalk.moodTag).toContain('Atrás no Placar');

    const shotOpt: MatchDecisionOption = {
      id: 'opt_fk_shot',
      label: 'Cobrança direta buscando o ângulo',
      description: 'Chute direto.',
      actionType: 'finalizacao',
      primaryStat: 'freeKicks',
      risk: 'alto',
      successImpact: 'goal',
    };
    const momentAttack: MatchDecisionMoment = {
      id: 'm_fk',
      minute: 62,
      contextTitle: 'Falta Frontal na Entrada da Área',
      situationText: 'Falta perigosa na meia-lua.',
      scoreBefore: { home: 1, away: 1 },
      options: [shotOpt],
      zoneId: 'attacking_box',
      zoneLabel: 'Entrada da Área',
      possession: 'home',
    };
    const duel = shouldTriggerMicroDuel(shotOpt, momentAttack, basePlayer);
    expect(duel?.kind).toBe('free_kick');
    const duelOutcome = resolveMicroDuel({ duel: duel!, corner: 'left', style: 'placed', player: basePlayer, gkOvr: 78, seed: 62 });
    expect(duelOutcome.narrativePrefix.length).toBeGreaterThan(10);

    const authBase = computeFreeKickAuthority(basePlayer, { name: 'Raphael Veiga', age: 29, ovr: 83, position: 'MEI' });
    const authPriv = computeFreeKickAuthority({ ...basePlayer, freeKickTakerPrivilege: true }, { name: 'Raphael Veiga', age: 29, ovr: 83, position: 'MEI' });
    expect(authPriv.userTakeProbability).toBeGreaterThan(authBase.userTakeProbability);

    const rivalsMap = recordRivalryHeat({}, 'Félix Torres', 2, "entrada dura aos 22'");
    const hottest = getHottestMatchRival(rivalsMap);
    expect(hottest?.opponentName).toBe('Félix Torres');
    const rivalChain = evaluateChainedFollowUp({
      player: basePlayer,
      minute: 64,
      activeMoment: momentAttack,
      chosenOption: passOpt,
      result: { success: true, impact: 'great_play', title: 'OK', text: 'Passe certo' },
      opponent: corinthians,
      hottestRival: hottest,
    });
    expect(rivalChain?.kind).toBe('on_pitch_rivalry_rematch');
    const rivalMoment = buildChainedProceduralMoment(rivalChain!, basePlayer, corinthians);
    expect(rivalMoment.contextTitle).toContain('Félix Torres');

    const dribMoment = buildChainedProceduralMoment(
      {
        kind: 'dribble_breakthrough_finish',
        minute: 58,
        sourceLabel: "Drible aos 57'",
        previousPlaySummary: 'Você entortou o zagueiro!',
        geminiDirective: '',
        pitchZone: { zoneId: 'attacking_box', zoneLabel: 'Grande Área', x: 84, y: 48, possession: 'home' },
      },
      basePlayer,
      corinthians
    );
    expect(dribMoment.options).toHaveLength(4);
  });

  it('Pillar 4: differentiates coach personalities on playing time and processes coach sackings + weather', () => {
    const topComp = { id: 'veiga', name: 'Raphael Veiga', position: 'MEI' as const, ovr: 83, isStar: true };
    const discPT = calculateDynamicPlayingTime({
      player: basePlayer,
      club: palmeiras,
      topCompetitor: topComp,
      competitors: [topComp],
      opponent: corinthians,
      coachName: 'Abel Ferreira',
      coachPersonality: COACH_PERSONALITIES.disciplinador_tatico,
    });
    const paizaoPT = calculateDynamicPlayingTime({
      player: basePlayer,
      club: palmeiras,
      topCompetitor: topComp,
      competitors: [topComp],
      opponent: corinthians,
      coachName: 'Renato Portaluppi',
      coachPersonality: COACH_PERSONALITIES.relacional_paizao,
    });
    expect(paizaoPT.factors.score).toBeGreaterThan(discPT.factors.score);

    const nextFix = getNextMatchFixture(basePlayer);
    const sackTwist = evaluateWeeklyBackstageTwist(basePlayer, nextFix, 0.01);
    expect(sackTwist?.updatedPlayer.clubBackstage?.overrideCoachName).toBeDefined();
    const effCoach = getEffectiveClubCoachName(sackTwist!.updatedPlayer, palmeiras);
    expect(effCoach).toBe(sackTwist!.updatedPlayer.clubBackstage?.overrideCoachName);
    expect(effCoach).not.toBe('Abel Ferreira');
    expect(getCoachPersonality(effCoach, palmeiras.name).id).not.toBe(getCoachPersonality('Abel Ferreira', palmeiras.name).id);

    const hier = getSquadHierarchy(sackTwist!.updatedPlayer, corinthians, nextFix);
    expect(hier.coachName).toBe(effCoach);

    const weather = rollMatchWeatherCondition(basePlayer, corinthians, 12);
    expect(['normal', 'chuva_pesada', 'calor_extremo', 'caldeirao_noturno']).toContain(weather.type);
  });
});
