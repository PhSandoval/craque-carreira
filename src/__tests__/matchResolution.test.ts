import './testSetup';
import { describe, it, expect } from 'vitest';
import { CLUBS } from '../data/clubs';
import { ensureSupplementalClubsHydrated } from '../services/syncLeagueSimulationService';
import { evaluateOptionSuitability, resolveDecision } from '../services/matchSimulator';
import {
  buildChainedProceduralMoment,
  evaluateChainedFollowUp,
} from '../services/matchChainEngine';
import { classifyBallZone, createZoneAwareMoment } from '../services/pitchZoneEngine';
import {
  buildImmersivePlayBreakdown,
  getMomentFieldContext,
} from '../services/matchImmersionService';
import type { MatchDecisionMoment, MatchDecisionOption, PlayerProfile } from '../types';

ensureSupplementalClubsHydrated();

const remo = CLUBS['remo'] || CLUBS['Clube do Remo'];
const saoPaulo = CLUBS['sao_paulo'] || CLUBS['São Paulo FC'];

const basePlayer = {
  id: 'p_sands',
  name: 'SANDS',
  surname: 'SANDS',
  nationality: 'Brasil',
  birthPlace: 'Belém',
  position: 'MEI',
  age: 21,
  ovr: 76,
  potential: 86,
  currentClub: remo.name,
  preferredFoot: 'Direita',
  number: 18,
  seasonYear: 2026,
  currentMatchDay: 3,
  energy: 95,
  moral: 85,
  relationships: { coach: 75, fans: 75, board: 70, teammates: 75 },
  playStyleName: 'Meia-Atacante Infiltrador',
  attributes: {
    pace: 74,
    finalization: 72,
    passing: 76,
    vision: 75,
    dribbling: 76,
    defense: 52,
    physical: 74,
    composure: 72,
    freeKicks: 78,
    positioning: 74,
  },
  careerTotals: { games: 10, goals: 3, assists: 2, trophies: 0 },
  currentSeasonStats: { games: 3, goals: 1, assists: 1, yellowCards: 0, redCards: 0, ratingSum: 21 },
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

const foulOption: MatchDecisionOption = {
  id: 'opt4',
  label: 'Proteger a bola na meia-lua e cavar falta frontal perigosa',
  description: 'Inteligência de jogo para ganhar falta de frente para o gol.',
  actionType: 'malandragem',
  primaryStat: 'physical',
  secondaryStat: 'dribbling',
  risk: 'baixo',
  contextFit: 'oportuna',
  successImpact: 'great_play',
  successNarrative: 'Falta frontal perfeitamente cavada na meia-lua!',
  failureNarrative: 'O árbitro entendeu simulação e mandou o jogo seguir!',
};

const sampleMoment: MatchDecisionMoment = {
  id: 'm_test_73',
  minute: 73,
  contextTitle: 'Entrelinhas do Meio · Abertura Decisiva',
  situationText: 'Você domina na meia-lua contra o São Paulo.',
  scoreBefore: { home: 1, away: 1 },
  options: [foulOption],
  zoneId: 'midfield_center',
  zoneLabel: 'Zona de Criação · Entrelinhas',
  ballCoords: { x: 60, y: 50 },
  possession: 'home',
};

describe('Match simulator resolution & immersion regressions', () => {
  it('resolves foul-drawing malandragem options into free-kick chains and never bogus assists', () => {
    let foulSuccessCount = 0;
    for (let i = 0; i < 20; i++) {
      const res = resolveDecision(basePlayer, foulOption, sampleMoment, saoPaulo);
      expect(res.impact).not.toBe('assist');
      expect(/bola parada r[áa]pido/i.test(res.text)).toBe(false);
      if (res.success) {
        foulSuccessCount++;
        expect(res.impact).toBe('great_play');
        const chain = evaluateChainedFollowUp({
          player: basePlayer,
          minute: 73,
          activeMoment: sampleMoment,
          chosenOption: foulOption,
          result: res,
          opponent: saoPaulo,
        });
        expect(
          chain && (chain.kind === 'user_takes_free_kick' || chain.kind === 'veteran_claims_free_kick')
        ).toBeTruthy();
      }
    }
    expect(foulSuccessCount).toBeGreaterThan(0);
  });

  it('syncs pitch zone labels and possession across 100 generated moments', () => {
    const usedKeys = new Set<string>();
    const awayFlankPitch = {
      x: 52,
      y: 12,
      possession: 'away' as const,
      ...classifyBallZone(52, 12, 'away'),
    };
    expect(awayFlankPitch.zoneLabel).toBe('Corredor Central · Fechar Linha Lateral');

    for (let i = 0; i < 100; i++) {
      const pitch = i % 3 === 0 ? awayFlankPitch : undefined;
      const m = createZoneAwareMoment(basePlayer, saoPaulo, 10 + (i % 75), { home: 1, away: 1 }, usedKeys, pitch);
      const titleAndOpts = `${m.contextTitle} ${m.options.map(o => o.label).join(' ')}`;
      if (/Entrelinhas|Abertura Decisiva|Chute colocado|Bomba de média distância|furar a linha/i.test(titleAndOpts)) {
        expect(/Fechar Linha Lateral|Perigo Iminente|Duelo na Marcação|Bloco Compacto/i.test(m.zoneLabel || '')).toBe(false);
        expect(m.possession).toBe('home');
      }
    }
  });

  it('generates varied assist titles/quotes and proper foul-won breakdown badges', () => {
    const assistTitles = new Set<string>();
    const assistQuotes = new Set<string>();
    const assistOpt: MatchDecisionOption = {
      id: 'opt1',
      label: 'Enfiar bola açucarada no facão para Poveda!',
      description: 'Assistência cirúrgica.',
      actionType: 'passe',
      primaryStat: 'vision',
      risk: 'medio',
      successImpact: 'assist',
    };
    for (const min of [12, 37, 55, 78]) {
      const m = { ...sampleMoment, minute: min };
      const fc = getMomentFieldContext(m, basePlayer, saoPaulo, remo, [], [], { home: 1, away: 1 });
      const bd = buildImmersivePlayBreakdown({
        moment: m,
        option: assistOpt,
        result: {
          success: true,
          impact: 'assist',
          title: '[ASSISTÊNCIA] ASSISTÊNCIA DE CRAQUE!',
          text: '',
          cardType: 'none',
          ratingDelta: 0.8,
          evaluation: evaluateOptionSuitability(basePlayer, assistOpt),
        },
        player: basePlayer,
        playerClub: remo,
        opponent: saoPaulo,
        fieldCtx: fc,
        scorerName: 'Gabriel Poveda',
        coachName: 'Técnico',
      });
      assistTitles.add(bd.cleanTitle);
      if (bd.sidelineReaction) assistQuotes.add(bd.sidelineReaction.quote);
    }
    expect(assistTitles.size).toBeGreaterThanOrEqual(3);
    expect(assistQuotes.size).toBeGreaterThanOrEqual(3);

    const foulFieldCtx = getMomentFieldContext(sampleMoment, basePlayer, saoPaulo, remo, [], [], { home: 1, away: 1 });
    const foulBreakdown = buildImmersivePlayBreakdown({
      moment: sampleMoment,
      option: foulOption,
      result: {
        success: true,
        impact: 'great_play',
        title: '[FALTA CAVADA!] INFRAÇÃO CONQUISTADA!',
        text: 'Falta frontal perfeitamente cavada na meia-lua!',
        cardType: 'none',
        ratingDelta: 0.35,
        evaluation: evaluateOptionSuitability(basePlayer, foulOption),
      },
      player: basePlayer,
      playerClub: remo,
      opponent: saoPaulo,
      fieldCtx: foulFieldCtx,
      coachName: 'Técnico',
    });
    expect(foulBreakdown.badge).toBe('FALTA CAVADA!');
  });

  it('keeps teammate free-kick rebound misses neutral with no goal->FK chaining', () => {
    const vetMoment = buildChainedProceduralMoment(
      {
        kind: 'veteran_claims_free_kick',
        minute: 74,
        sourceLabel: "Disputa de falta aos 73'",
        actorName: 'Gabriel Poveda',
        actorAge: 27,
        actorOvr: 74,
        previousPlaySummary: "Aos 73', SANDS cavou falta perigosa na meia-lua.",
        geminiDirective: '',
        pitchZone: {
          zoneId: 'attacking_box',
          zoneLabel: 'Meia-Lua · Hierarquia na Bola Parada',
          x: 78,
          y: 50,
          possession: 'home',
        },
      },
      basePlayer,
      saoPaulo
    );

    const reboundOpt = vetMoment.options.find(o => o.id === 'chain_vet_rebound');
    expect(reboundOpt).toBeDefined();
    expect(reboundOpt!.description.includes('${')).toBe(false);

    let seenReboundSuccess = false;
    let seenReboundFail = false;
    const vetCtx = getMomentFieldContext(vetMoment, basePlayer, saoPaulo, remo, [], [], { home: 1, away: 1 });
    for (let i = 0; i < 60 && (!seenReboundSuccess || !seenReboundFail); i++) {
      const r = resolveDecision(basePlayer, reboundOpt!, vetMoment, saoPaulo);
      if (r.success) {
        seenReboundSuccess = true;
        expect(r.impact).toBe('goal');
      } else {
        seenReboundFail = true;
        expect(r.ratingDelta).toBe(0);
        expect(r.impact).toBe('neutral');
        const bd = buildImmersivePlayBreakdown({
          moment: vetMoment,
          option: reboundOpt!,
          result: r,
          player: basePlayer,
          playerClub: remo,
          opponent: saoPaulo,
          fieldCtx: vetCtx,
          coachName: 'Thiago Carpini',
        });
        expect(bd.badge).toBe('SEM REBOTE');
        expect(/ISOLOU|FINALIZA[ÇC][ÃA]O DESPERDI[ÇC]ADA/i.test(`${bd.badge} ${bd.cleanTitle}`)).toBe(false);
        expect(/Calma na hora de bater/i.test(bd.sidelineReaction?.quote || '')).toBe(false);
        expect(bd.keyframes.every(k => k.trailStyle !== 'shot')).toBe(true);
      }
    }
    expect(seenReboundSuccess && seenReboundFail).toBe(true);

    for (const impactVal of ['goal', 'assist'] as const) {
      const noChain = evaluateChainedFollowUp({
        player: basePlayer,
        minute: 73,
        activeMoment: sampleMoment,
        chosenOption: foulOption,
        result: {
          success: true,
          impact: impactVal,
          title: 'GOL / ASSIST',
          text: 'Cavar falta frontal que virou gol direto',
        },
        opponent: saoPaulo,
      });
      expect(noChain).toBeNull();
    }
  });
});
