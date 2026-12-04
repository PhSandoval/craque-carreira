import {
  CareerOpportunity,
  Club,
  MatchFixture,
  MatchWeatherType,
  NewsArticle,
  PlayerProfile,
} from '../types';
import { CLUBS, findClub } from '../data/clubs';
import { LEAGUES } from '../data/leagues';
import { createMemory } from './careerMemory';
import { getCoachPersonality } from './coachPersonalityService';
import { createNarrativeArc } from './narrativeArcService';
import { getSquadHierarchy } from './squadHierarchyService';

const REPLACEMENT_COACH_POOLS: Record<string, string[]> = {
  Brasil: [
    'Renato Portaluppi',
    'Fernando Diniz',
    'Mano Menezes',
    'Rogério Ceni',
    'Luis Zubeldía',
    'Filipe Luís',
    'Dorival Júnior',
    'Artur Jorge',
  ],
  Argentina: [
    'Marcelo Gallardo',
    'Fernando Gago',
    'Gabriel Milito',
    'Ramón Díaz',
    'Diego Simeone',
  ],
  Europa: [
    'Thiago Motta',
    'Roberto De Zerbi',
    'Ruben Amorim',
    'Xabi Alonso',
    'Simone Inzaghi',
    'Carlo Ancelotti',
    'Antonio Conte',
  ],
};

export function getEffectiveClubCoachName(player: PlayerProfile, club?: Club): string {
  const targetClub = club || findClub(player.currentClub);
  if (
    player.clubBackstage?.clubName === targetClub.name &&
    player.clubBackstage.overrideCoachName
  ) {
    return player.clubBackstage.overrideCoachName;
  }
  return targetClub.coachName || 'Comissão Técnica';
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface WeeklyTwistResult {
  updatedPlayer: PlayerProfile;
  popup?: {
    badge: string;
    title: string;
    subtitle: string;
    description: string;
    category: 'coach_note' | 'injury' | 'transfer_window';
  };
  opportunity?: CareerOpportunity;
}

/**
 * Avalia reviravoltas imprevisíveis de bastidores no Dia 3:
 * 1) Demissão e troca de técnico (altera personalidade exigida + abre arco 'new_coach_era')
 * 2) Lesão repentina do concorrente titular na véspera (empurra jogador para a titularidade)
 */
export function evaluateWeeklyBackstageTwist(
  player: PlayerProfile,
  nextFixture: MatchFixture,
  rollOverride?: number
): WeeklyTwistResult | null {
  const club = findClub(player.currentClub);
  const round = Math.max(1, player.currentMatchDay || 1);
  const currentCoach = getEffectiveClubCoachName(player, club);
  const currentPersonality = getCoachPersonality(currentCoach, club.name);
  const roll = rollOverride ?? Math.random();

  // 1. Demissão de técnico (Rodadas 10 a 32, máx 1x por clube/passagem)
  const alreadySackedHere =
    player.clubBackstage?.clubName === club.name &&
    Boolean(player.clubBackstage?.coachSackedAtRound);

  const recentMatches = (player.matchHistory || [])
    .filter(m => !m.skippedReason && m.seasonYear === player.seasonYear)
    .slice(-4);
  const recentLosses = recentMatches.filter(m => m.playerTeamScore < m.opponentTeamScore).length;
  const recentAvgRating =
    recentMatches.length > 0
      ? recentMatches.reduce((acc, m) => acc + (m.rating || 6.5), 0) / recentMatches.length
      : 6.5;

  const canSack = !alreadySackedHere && round >= 10 && round <= 32;
  const sackChance = recentLosses >= 2 ? 0.14 : 0.05;
  const sackEnd = canSack ? sackChance : 0;

  if (canSack && roll < sackEnd) {
    const pool =
      club.country === 'Brasil'
        ? REPLACEMENT_COACH_POOLS.Brasil
        : club.country === 'Argentina'
        ? REPLACEMENT_COACH_POOLS.Argentina
        : REPLACEMENT_COACH_POOLS.Europa;

    const candidates = pool.filter(c => {
      if (c.toLowerCase() === currentCoach.toLowerCase()) return false;
      return getCoachPersonality(c, club.name).id !== currentPersonality.id;
    });
    const newCoach =
      candidates[Math.abs(round * 13 + player.seasonYear) % Math.max(1, candidates.length)] ||
      pool.find(c => c.toLowerCase() !== currentCoach.toLowerCase()) ||
      'Novo Comandante';
    const newPersonality = getCoachPersonality(newCoach, club.name);

    const nextCoachTrust = Math.round(((player.relationships?.coach ?? 65) + 62) / 2);
    const arc = createNarrativeArc(player, 'new_coach_era', newCoach, `Chegada de ${newCoach}`, 1);

    const news: NewsArticle = {
      id: `news_sack_${round}_${Date.now()}`,
      round,
      matchDay: round,
      dateStr: new Date().toLocaleDateString('pt-BR'),
      outlet: club.country === 'Brasil' ? 'ge.globo' : 'Fabrizio Romano',
      badgeColor: '#EF4444',
      category: 'locker_room',
      categoryLabel: 'Troca de Comando',
      headline: `BOMBA NO ${club.shortName.toUpperCase()}: ${currentCoach} é demitido e ${newCoach} assume!`,
      snippet: `A diretoria mudou o rumo da temporada e trouxe ${newCoach} (${newPersonality.shortTag}). A hierarquia do elenco recomeça do zero.`,
    };

    const memory = createMemory(player, {
      title: `Troca de Técnico no ${club.shortName}`,
      description: `${currentCoach} deixou o cargo na rodada ${round}; ${newCoach} assumiu com filosofia "${newPersonality.title}".`,
      category: 'milestone',
      impactSummary: `Nova filosofia: ${newPersonality.shortTag}`,
      tags: ['#troca_tecnico', `#rodada${round}`],
      importance: 'alta',
    });

    const updatedPlayer: PlayerProfile = {
      ...player,
      relationships: {
        ...player.relationships,
        coach: nextCoachTrust,
      },
      clubBackstage: {
        ...(player.clubBackstage?.clubName === club.name ? player.clubBackstage : { clubName: club.name }),
        clubName: club.name,
        overrideCoachName: newCoach,
        previousCoachName: currentCoach,
        coachSackedAtRound: round,
      },
      activeArcs: arc ? [arc, ...(player.activeArcs || [])] : player.activeArcs,
      newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
      memories: [memory, ...(player.memories || [])].slice(0, 60),
    };

    return {
      updatedPlayer,
      popup: {
        badge: 'Reviravolta nos Bastidores',
        title: `Demissão no ${club.shortName}: Chega ${newCoach}!`,
        subtitle: `Perfil: ${newPersonality.shortTag}`,
        description: `Após desgaste recente, ${currentCoach} foi desligado do comando. ${newCoach} assume o vestiário trazendo o estilo "${newPersonality.title}" — sua titularidade e confiança entram em nova disputa!`,
        category: 'coach_note',
      },
    };
  }

  // 2. Lesão repentina de véspera do concorrente titular (quando usuário não é titular ainda)
  const hierarchy = getSquadHierarchy(player, nextFixture.opponent, nextFixture);
  const compAlreadyOut =
    player.clubBackstage?.clubName === club.name &&
    (player.clubBackstage?.starCompetitorInjuredUntilRound || 0) >= round;
  const injChance = nextFixture.isCupKnockout ? 0.28 : 0.16;
  const canInjureComp =
    round >= 2 &&
    hierarchy.naturalRole !== 'start' &&
    Boolean(hierarchy.topCompetitor) &&
    !compAlreadyOut;
  const injEnd = sackEnd + (canInjureComp ? injChance : 0);

  if (canInjureComp && roll < injEnd) {
    const injuredName = hierarchy.topCompetitor.name;
    const untilRound = Math.min(38, round + 2);

    const news: NewsArticle = {
      id: `news_compinj_${round}_${Date.now()}`,
      round,
      matchDay: round,
      dateStr: new Date().toLocaleDateString('pt-BR'),
      outlet: 'UOL Esporte',
      badgeColor: '#F59E0B',
      category: 'locker_room',
      categoryLabel: 'Baixa de Última Hora',
      headline: `DESFALQUE NO ${club.shortName.toUpperCase()}: ${injuredName} se lesiona no treino e abre vaga!`,
      snippet: `Titular absoluto da posição, ${injuredName} sentiu lesão muscular às vésperas de enfrentar o ${nextFixture.opponent.shortName}. ${player.surname} ganha chance de ouro no time titular.`,
    };

    const updatedPlayer: PlayerProfile = {
      ...player,
      moral: Math.min(100, (player.moral || 80) + 6),
      clubBackstage: {
        ...(player.clubBackstage?.clubName === club.name ? player.clubBackstage : { clubName: club.name }),
        clubName: club.name,
        injuredCompetitorName: injuredName,
        starCompetitorInjuredUntilRound: untilRound,
      },
      newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
    };

    return {
      updatedPlayer,
      popup: {
        badge: 'Oportunidade Relâmpago',
        title: `${injuredName} se Lesionou no Coletivo!`,
        subtitle: `Chance de Ouro contra o ${nextFixture.opponent.shortName}`,
        description: `Seu concorrente direto sentiu a coxa no treino fechado e ficará fora por 2 rodadas. ${currentCoach} conta com você para assumir a responsabilidade no time titular agora!`,
        category: 'injury',
      },
    };
  }

  // 3. Proposta-relâmpago no meio da semana (abordagem externa fora da janela)
  const lastFlashRound =
    player.clubBackstage?.clubName === club.name
      ? player.clubBackstage?.lastFlashOfferRound ?? -99
      : -99;
  const canFlashOffer = round >= 4 && round <= 34 && round - lastFlashRound >= 8;
  const flashChance =
    recentAvgRating >= 7.2 || (player.relationships?.coach ?? 65) < 55 ? 0.16 : 0.10;
  const flashEnd = injEnd + (canFlashOffer ? flashChance : 0);

  if (canFlashOffer && roll < flashEnd) {
    const ovr = player.ovr || 70;
    const targetPrestige = ovr >= 85 ? 5 : ovr >= 78 ? 4 : ovr >= 71 ? 3 : ovr >= 64 ? 2 : 1;
    const minPrestige = Math.max(1, targetPrestige - 1);
    const maxPrestige = Math.min(5, targetPrestige + 1);
    const isRivalClub = (a: Club, b: Club): boolean => {
      const bName = b.name.toLowerCase();
      const bShort = b.shortName.toLowerCase();
      const aName = a.name.toLowerCase();
      const aShort = a.shortName.toLowerCase();
      return (
        (a.rivalClubs || []).some(r => {
          const rn = r.toLowerCase();
          return rn === bName || rn === bShort;
        }) ||
        (b.rivalClubs || []).some(r => {
          const rn = r.toLowerCase();
          return rn === aName || rn === aShort;
        })
      );
    };
    const uniqueClubs = Array.from(
      new Map(Object.values(CLUBS).map(c => [c.id, c])).values()
    );
    const pool = uniqueClubs.filter(
      c =>
        !c.isContinentalOnly &&
        Boolean(LEAGUES[c.leagueId || '']) &&
        c.id !== club.id &&
        c.name !== club.name &&
        !isRivalClub(club, c) &&
        c.prestige >= minPrestige &&
        c.prestige <= maxPrestige
    );
    const foreignFirst = pool.filter(c => c.country !== club.country);
    const targetPool = foreignFirst.length > 0 ? foreignFirst : pool;
    const targetClub =
      targetPool[Math.abs(round * 17 + Math.round(ovr)) % Math.max(1, targetPool.length)] ||
      uniqueClubs.find(
        c =>
          c.id !== club.id &&
          c.name !== club.name &&
          !c.isContinentalOnly &&
          Boolean(LEAGUES[c.leagueId || '']) &&
          !isRivalClub(club, c)
      );

    if (targetClub) {
      const oppId = `opp_flash_offer_${round}_${Date.now()}`;
      const goalTarget = ['GOL', 'ZAG', 'LD', 'LE'].includes(player.position) ? 7.2 : 2;
      const promiseSpec = ['GOL', 'ZAG', 'LD', 'LE'].includes(player.position)
        ? {
            title: `Responder em Campo no ${club.shortName}`,
            description: `Manter nota média >= 7.2 nos próximos 3 jogos após rejeitar o ${targetClub.shortName}.`,
            issuer: 'board' as const,
            issuerName: `Diretoria (${club.shortName})`,
            metric: 'avg_rating' as const,
            targetValue: goalTarget,
            startRound: round,
            deadlineRound: Math.min(38, round + 2),
            rewardSummary: '+12% Diretoria, +10% Técnico e +€0.6M de passe',
            penaltySummary: '-12% Diretoria e desgaste com o presidente',
          }
        : {
            title: `Provar Valor no ${club.shortName}`,
            description: `Entregar 2 participações em gol (gols/assistências) nos próximos 3 jogos.`,
            issuer: 'board' as const,
            issuerName: `Diretoria (${club.shortName})`,
            metric: 'goal_contributions' as const,
            targetValue: 2,
            startRound: round,
            deadlineRound: Math.min(38, round + 2),
            rewardSummary: '+12% Diretoria, +10% Torcida e +€0.6M de passe',
            penaltySummary: '-12% Diretoria e queda de prestígio',
          };

      const flashOpportunity: CareerOpportunity = {
        id: oppId,
        type: 'scout',
        title: `Proposta-Relâmpago: ${targetClub.name} Sondou seu Staff!`,
        subtitle: `Bastidores de Mercado • Rodada ${round}`,
        description: `Fora da janela oficial, um intermediário ligado ao ${targetClub.name} (${targetClub.league}) procurou seu empresário com uma oferta de pré-projeto. Como você responde no meio da semana?`,
        source: `Diretor de Mercado (${targetClub.shortName})`,
        badge: 'PROPOSTA-RELÂMPAGO',
        badgeColor: '#F59E0B',
        options: [
          {
            id: `${oppId}_listen`,
            label: `Escutar o projeto do ${targetClub.shortName} em sigilo`,
            description: 'Abrir canal reservado com o intermediário, correndo risco de vazamento no vestiário.',
            risk: 'alto',
            consequenceText: `Você autorizou seu empresário a ouvir os números do ${targetClub.name}. A notícia pode explodir nos bastidores a qualquer momento!`,
            effects: {
              coachTrustDelta: -6,
              fansTrustDelta: -4,
              boardTrustDelta: -4,
              marketValueDeltaEur: 0.4,
              startsArcKey: 'secret_agent_talks',
              memoryTitle: `Sondagem Relâmpago do ${targetClub.shortName}`,
              memoryDesc: `Ouviu proposta informal do ${targetClub.name} durante a rodada ${round}.`,
            },
          },
          {
            id: `${oppId}_leverage`,
            label: 'Levar a sondagem à diretoria e prometer resposta em campo',
            description: 'Usar o interesse para cobrar valorização firmando meta nos próximos 3 jogos.',
            risk: 'medio',
            consequenceText: `A diretoria do ${club.shortName} aceitou o desafio: se cumprir a meta, seu status dispara!`,
            effects: {
              boardTrustDelta: -2,
              coachTrustDelta: 3,
              moralDelta: 5,
              createsPromise: promiseSpec,
            },
          },
          {
            id: `${oppId}_loyal`,
            label: 'Recusar na hora e reafirmar foco no clube',
            description: 'Cortar o contato pela raiz para ganhar Moral Máxima com técnico, torcida e diretoria.',
            risk: 'baixo',
            consequenceText: `Sua postura firme caiu como música no vestiário do ${club.shortName} e inflamou a torcida!`,
            effects: {
              fansTrustDelta: 8,
              coachTrustDelta: 6,
              boardTrustDelta: 6,
              moralDelta: 4,
              memoryTitle: `Lealdade ao ${club.shortName}`,
              memoryDesc: `Recusou sondagem relâmpago do ${targetClub.name} na rodada ${round}.`,
            },
          },
        ],
      };

      const news: NewsArticle = {
        id: `news_flash_${round}_${Date.now()}`,
        round,
        matchDay: round,
        dateStr: new Date().toLocaleDateString('pt-BR'),
        outlet: club.country === 'Brasil' ? 'Lance!' : 'Fabrizio Romano',
        badgeColor: '#F59E0B',
        category: 'transfer',
        categoryLabel: 'Bastidores do Mercado',
        headline: `URGENTE: ${targetClub.shortName} faz sondagem-relâmpago por ${player.surname} no meio da semana!`,
        snippet: `Com aval do técnico ${currentCoach}, o ${club.shortName} acompanha de perto os contatos do ${targetClub.name} pelo atleta.`,
      };

      const updatedPlayer: PlayerProfile = {
        ...player,
        activeOpportunity: flashOpportunity,
        clubBackstage: {
          ...(player.clubBackstage?.clubName === club.name ? player.clubBackstage : { clubName: club.name }),
          clubName: club.name,
          lastFlashOfferRound: round,
        },
        newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
      };

      return {
        updatedPlayer,
        opportunity: flashOpportunity,
      };
    }
  }

  return null;
}

export interface MatchWeatherCondition {
  type: MatchWeatherType;
  label: string;
  icon: string;
  summary: string;
  passMod: number;
  physicalMod: number;
  shotMod: number;
  staminaDrainMult: number;
}

/**
 * Condição climática e de gramado determinística para cada partida.
 */
export function rollMatchWeatherCondition(
  player: PlayerProfile,
  opponent: Club,
  round: number
): MatchWeatherCondition {
  const h = deterministicHash(`${player.seasonYear}_${round}_${opponent.id}_${player.currentClub}`) % 100;

  if (h < 18) {
    return {
      type: 'chuva_pesada',
      label: 'Chuva Pesada · Campo Encharcado',
      icon: '🌧️',
      summary: 'Passes curtos exigem precisão (-5%); divididas físicas e chutes de longe ficam mais traiçoeiros (+5%).',
      passMod: -5,
      physicalMod: 5,
      shotMod: 4,
      staminaDrainMult: 1.08,
    };
  }

  if (h < 30) {
    return {
      type: 'calor_extremo',
      label: 'Calor Forte · Desgaste Alto',
      icon: '☀️',
      summary: 'Temperatura elevada acelera o desgaste físico (+25% consumo de energia) no 2º tempo.',
      passMod: 0,
      physicalMod: -2,
      shotMod: 0,
      staminaDrainMult: 1.25,
    };
  }

  if (h < 45) {
    return {
      type: 'caldeirao_noturno',
      label: 'Noite de Caldeirão · Tapete Rápido',
      icon: '🔥',
      summary: 'Gramado molhado na medida certa e estádio em ebulição favorecem ousadia e finalizações (+4%).',
      passMod: 2,
      physicalMod: 2,
      shotMod: 4,
      staminaDrainMult: 1.0,
    };
  }

  return {
    type: 'normal',
    label: 'Tempo Firme · Gramado Perfeito',
    icon: '⛅',
    summary: 'Condições ideais para jogo técnico equilibrado.',
    passMod: 0,
    physicalMod: 0,
    shotMod: 0,
    staminaDrainMult: 1.0,
  };
}
