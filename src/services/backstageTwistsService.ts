import {
  Club,
  MatchFixture,
  MatchWeatherType,
  NewsArticle,
  PlayerProfile,
} from '../types';
import { findClub } from '../data/clubs';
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
  popup: {
    badge: string;
    title: string;
    subtitle: string;
    description: string;
    category: 'coach_note' | 'injury' | 'transfer_window';
  };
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
  const sackChance = recentLosses >= 2 ? 0.14 : 0.05;

  if (!alreadySackedHere && round >= 10 && round <= 32 && roll < sackChance) {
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

  if (
    round >= 2 &&
    hierarchy.naturalRole !== 'start' &&
    hierarchy.topCompetitor &&
    !compAlreadyOut &&
    roll < sackChance + injChance
  ) {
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
