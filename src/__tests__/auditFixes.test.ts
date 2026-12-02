import './testSetup';
import { describe, it, expect } from 'vitest';
import { CLUBS } from '../data/clubs';
import { ensureSupplementalClubsHydrated } from '../services/syncLeagueSimulationService';
import { resolveDecision } from '../services/matchSimulator';
import { computeMatchEnergyImpact } from '../services/liveMatchInteractivityService';
import { evaluateWeeklyBackstageTwist } from '../services/backstageTwistsService';
import { generateMatchNewsArticle } from '../services/newsService';
import { generatePostMatchInterview } from '../services/postMatchInterviewService';
import { executeWeeklyTrainingFocus } from '../services/trainingCalendarService';
import { trimPromptSafely } from '../services/dynamicCareerEngine';
import { getNextMatchFixture } from '../services/tournamentService';
import type { CareerPromise, MatchDecisionMoment, MatchDecisionOption, MatchOutcome, PlayerProfile } from '../types';

ensureSupplementalClubsHydrated();

const flamengo = CLUBS['CR Flamengo'] || CLUBS['flamengo'];
const palmeiras = CLUBS['SE Palmeiras'] || CLUBS['palmeiras'];

const samplePlayer = {
  id: 'p_audit',
  name: 'Lucas',
  surname: 'Silva',
  knownName: 'Silva',
  nationality: 'Brasil',
  birthPlace: 'Rio de Janeiro',
  position: 'MEI',
  age: 22,
  ovr: 77,
  potential: 88,
  currentClub: flamengo.name,
  preferredFoot: 'Direita',
  number: 10,
  seasonYear: 2026,
  currentMatchDay: 6,
  energy: 86,
  moral: 80,
  marketValueEur: 12.0,
  relationships: { coach: 72, fans: 78, board: 74, teammates: 76 },
  attributes: {
    pace: 78,
    finalization: 76,
    passing: 79,
    vision: 78,
    dribbling: 80,
    defense: 58,
    physical: 72,
    composure: 75,
  },
  careerTotals: { games: 10, goals: 4, assists: 3, trophies: 0 },
  currentSeasonStats: { games: 5, goals: 2, assists: 2, yellowCards: 0, redCards: 0, ratingSum: 36 },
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
} as unknown as PlayerProfile;

describe('Priority 1 audit bug fixes', () => {
  it('wires cardRiskMod so provocar_marcador draws significantly more cards than jogar_simples', () => {
    const tackleOpt: MatchDecisionOption = {
      id: 'opt_tackle',
      label: 'Dar carrinho firme para matar o contra-ataque',
      description: 'Combate direto na intermediária.',
      actionType: 'dividida_firme',
      primaryStat: 'defense',
      secondaryStat: 'physical',
      risk: 'alto',
    };
    const moment: MatchDecisionMoment = {
      id: 'm_card_test',
      minute: 60,
      contextTitle: 'Contra-Ataque Rival',
      situationText: 'O adversário dispara em velocidade.',
      scoreBefore: { home: 1, away: 1 },
      options: [tackleOpt],
      zoneId: 'midfield_center',
      zoneLabel: 'Meio-Campo',
      possession: 'away',
    };

    let cardsSimple = 0;
    let cardsProvoke = 0;
    const trials = 400;
    for (let i = 0; i < trials; i++) {
      const resSimple = resolveDecision(samplePlayer, tackleOpt, moment, palmeiras, undefined, {
        livePosture: 'jogar_simples',
      });
      if (resSimple.cardType !== 'none') cardsSimple++;

      const resProvoke = resolveDecision(samplePlayer, tackleOpt, moment, palmeiras, undefined, {
        livePosture: 'provocar_marcador',
      });
      if (resProvoke.cardType !== 'none') cardsProvoke++;
    }

    expect(cardsProvoke).toBeGreaterThan(cardsSimple + 25);
  });

  it('computes real energyUsed based on minutesPlayed, weather, and halftime recovery', () => {
    const rested = computeMatchEnergyImpact({
      startEnergy: 60,
      endStamina: 60,
      minutesPlayed: 0,
      userRestMode: 'rest_full',
      weatherStaminaMult: 1.25,
      halftimeEnergyDelta: 0,
    });
    expect(rested.energyUsed).toBe(0);
    expect(rested.finalEnergy).toBe(95);

    const normal90 = computeMatchEnergyImpact({
      startEnergy: 85,
      endStamina: 68,
      minutesPlayed: 90,
      userRestMode: 'start',
      weatherStaminaMult: 1.0,
      halftimeEnergyDelta: 0,
    });
    const hot90 = computeMatchEnergyImpact({
      startEnergy: 85,
      endStamina: 56,
      minutesPlayed: 90,
      userRestMode: 'start',
      weatherStaminaMult: 1.25,
      halftimeEnergyDelta: 0,
    });
    const recoveredHot90 = computeMatchEnergyImpact({
      startEnergy: 85,
      endStamina: 65,
      minutesPlayed: 90,
      userRestMode: 'start',
      weatherStaminaMult: 1.25,
      halftimeEnergyDelta: 12,
    });

    expect(normal90.energyUsed).toBeGreaterThan(0);
    expect(hot90.energyUsed).toBeGreaterThan(normal90.energyUsed);
    expect(recoveredHot90.energyUsed).toBeLessThan(hot90.energyUsed);
    expect(hot90.finalEnergy).toBe(85 - hot90.energyUsed);
  });

  it('propagates sacked overrideCoachName across news, interviews, and coach prep events', () => {
    const newCoach = 'Renato Portaluppi';
    const sackedPlayer: PlayerProfile = {
      ...samplePlayer,
      clubBackstage: {
        clubName: flamengo.name,
        overrideCoachName: newCoach,
        coachSackedAtRound: 5,
        previousCoachName: flamengo.coachName,
      },
    };
    const outcome: MatchOutcome = {
      opponent: palmeiras,
      isHome: true,
      score: { playerTeam: 2, opponentTeam: 1 },
      playerStats: {
        goals: 2,
        assists: 0,
        rating: 8.6,
        energyUsed: 16,
        yellowCard: false,
        redCard: false,
      },
      highlightMoments: [],
    };

    const news = generateMatchNewsArticle(sackedPlayer, palmeiras, outcome);
    expect(news.coachQuote || '').toContain(newCoach);

    const interview = generatePostMatchInterview(sackedPlayer, outcome);
    const serializedInterview = `${interview.question} ${interview.options.map(o => `${o.text} ${o.impactSummary}`).join(' ')}`;
    expect(serializedInterview.includes(flamengo.coachName)).toBe(false);

    const trainOut = executeWeeklyTrainingFocus(sackedPlayer, 'vision_playmaking');
    expect(trainOut.result.coachFeedback).toContain(newCoach);
  });

  it('triggers Mid-Week Flash Offer twist on eligible rounds and enforces 8-round cooldown', () => {
    const starterPlayer: PlayerProfile = {
      ...samplePlayer,
      ovr: 94,
      relationships: { ...samplePlayer.relationships, coach: 95 },
      currentMatchDay: 6,
    };
    const fixture = getNextMatchFixture(starterPlayer);
    const twist = evaluateWeeklyBackstageTwist(starterPlayer, fixture, 0.05);

    expect(twist).not.toBeNull();
    expect(twist?.opportunity).toBeDefined();
    expect(twist?.opportunity?.badge).toBe('PROPOSTA-RELÂMPAGO');
    expect(twist?.opportunity?.options).toHaveLength(3);
    expect(twist?.updatedPlayer.clubBackstage?.lastFlashOfferRound).toBe(6);

    // Within 8 rounds (< 14), the same roll must NOT trigger another flash offer
    const onCooldown = evaluateWeeklyBackstageTwist(
      { ...twist!.updatedPlayer, currentMatchDay: 8 },
      fixture,
      0.05
    );
    expect(onCooldown).toBeNull();
  });

  it('supports CareerPromise status "expired" cleanly', () => {
    const expiredPromise: CareerPromise = {
      id: 'prom_exp_1',
      title: 'Meta Antiga',
      description: 'Expirada por mudança de clube',
      issuer: 'coach',
      issuerName: 'Técnico',
      metric: 'wins',
      targetValue: 2,
      currentValue: 1,
      matchesTracked: 1,
      startRound: 4,
      deadlineRound: 7,
      status: 'expired',
      rewardSummary: '+10% Técnico',
      penaltySummary: '-10% Técnico',
    };
    expect(expiredPromise.status).toBe('expired');
  });

  it('compacts oversized Gemini prompts while preserving required prefix and JSON tail', () => {
    const prefix = 'Você é o Diretor Criativo de Eventos de Carreira\n';
    const tail = '\nResponda ESTRITAMENTE em JSON: {"title":"..."}';
    const hugePrompt = prefix + 'X'.repeat(15000) + tail;
    const trimmed = trimPromptSafely(hugePrompt, 11200);

    expect(trimmed.length).toBeLessThanOrEqual(11200);
    expect(trimmed.startsWith(prefix)).toBe(true);
    expect(trimmed.endsWith(tail)).toBe(true);
  });
});
