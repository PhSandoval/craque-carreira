import { 
  Club, 
  MatchDecisionMoment, 
  MatchDecisionOption, 
  PlayerProfile, 
  PlayerAttributes, 
  MatchLineupPlayer, 
  MatchSubstitutionEvent, 
  MatchFixture, 
  PlayingTimeRole,
  Position,
  LiveMatchPosture,
  MatchWeatherType
} from '../types';
import { CLUBS } from '../data/clubs';
import { getSquadHierarchy } from './squadHierarchyService';
import { applySavedClubSigningsToClubs, getSavedClubSignings } from './clubTransferAIService';
import { createZoneAwareMoment, LivePitchState } from './pitchZoneEngine';
import { hydrateFMAttributes } from './footballManagerAttributes';
import { LIVE_POSTURE_CONFIGS } from './liveMatchInteractivityService';

export const ATTRIBUTE_LABELS: Record<keyof PlayerAttributes, string> = {
  // Principais legados
  finalization: 'Finalização',
  passing: 'Passe',
  dribbling: 'Drible',
  pace: 'Velocidade',
  defense: 'Defesa',
  physical: 'Físico',
  vision: 'Visão de Jogo',

  // FM Técnicos
  finishing: 'Finalização',
  firstTouch: 'Primeiro Toque',
  crossing: 'Cruzamentos',
  tackling: 'Desarme',
  marking: 'Marcação',
  longShots: 'Chutes de Longe',
  heading: 'Cabeceio',
  freeKicks: 'Bolas Paradas',
  penalties: 'Pênaltis',

  // FM Mentais
  composure: 'Compostura',
  decisions: 'Tomada de Decisão',
  offTheBall: 'Sem Bola / Desmarque',
  positioning: 'Posicionamento',
  determination: 'Determinação',
  bravery: 'Bravura',
  teamwork: 'Trabalho em Equipe',
  anticipation: 'Antecipação',
  concentration: 'Concentração',

  // FM Físicos
  acceleration: 'Aceleração',
  stamina: 'Resistência / Fôlego',
  strength: 'Força',
  agility: 'Agilidade',
  balance: 'Equilíbrio',
  jumping: 'Impulsão',

  // FM Goleiro
  reflexes: 'Reflexos',
  oneOnOne: 'Um Contra Um',
  handling: 'Segurança / Jogo de Mãos',
  aerialReach: 'Alcance Aéreo'
};

export interface DecisionEvaluation {
  effectiveStat: number;
  primaryStatName: string;
  secondaryStatName: string;
  primaryVal: number;
  secondaryVal: number;
  hasStyleSynergy: boolean;
  styleBonus: number;
  isContextOptimal: boolean;
  contextBonus: number;
  totalChance: number;
  suitabilityLabel: string;
  suitabilityType: 'ideal' | 'synergy' | 'read' | 'conservative' | 'balanced';
  actionCategory: 'finalizacao' | 'drible' | 'passe' | 'cruzamento' | 'tatica' | 'raca';
  actionCategoryLabel: string;
  styleSynergyTag?: string;
  chemistryBonus?: number;
  chemistryMateName?: string;
  chemistryTag?: string;
}

export interface ChemistryEvaluationContext {
  moment?: MatchDecisionMoment | null;
  lineup?: MatchLineupPlayer[];
  livePosture?: LiveMatchPosture;
  matchWeather?: MatchWeatherType;
  microDuelBonus?: number;
  halftimeBonus?: number;
}

function normalizeNameForChemistry(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/**
 * Química real em campo: a afinidade com o companheiro envolvido no lance altera a chance de sucesso.
 * - Companheiro citado no lance (nome no texto): efeito cheio.
 * - Passes/cruzamentos/tabelas sem nome: efeito pela média de afinidade com os companheiros em campo (metade do peso).
 */
export function getOptionChemistryBonus(
  player: PlayerProfile,
  option: MatchDecisionOption,
  ctx?: ChemistryEvaluationContext
): { bonus: number; mateName?: string; tag?: string } {
  // Compatibilidade com tags explícitas geradas por IA
  if (option.label.includes('[Alta Afinidade]')) return { bonus: 8, tag: 'Alta afinidade' };
  if (option.label.includes('[Atrito]')) return { bonus: -7, tag: 'Atrito no vestiário' };

  const affinities = Object.values(player.teammateAffinities || {});
  if (affinities.length === 0) return { bonus: 0 };

  const findAffinity = (name: string) => {
    const norm = normalizeNameForChemistry(name);
    return affinities.find(a => normalizeNameForChemistry(a.name) === norm);
  };

  const scoreToBonus = (aff: number): number => {
    if (aff >= 80) return 8;
    if (aff >= 65) return 4;
    if (aff < 30) return -7;
    if (aff < 45) return -3;
    return 0;
  };

  const texts = [option.label, option.description, option.successNarrative, ctx?.moment?.situationText];
  const lineup = ctx?.lineup || [];

  let namedMate: string | undefined;
  if (lineup.length > 0) {
    namedMate = findNamedTeammateInTexts(texts, lineup)?.name;
  }
  if (!namedMate) {
    const joined = normalizeNameForChemistry(texts.filter(Boolean).join(' '));
    const hit = [...affinities]
      .sort((a, b) => b.name.length - a.name.length)
      .find(a => {
        const n = normalizeNameForChemistry(a.name);
        return n.length >= 4 && new RegExp(`(^|[^a-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(joined);
      });
    namedMate = hit?.name;
  }

  if (namedMate) {
    const aff = findAffinity(namedMate);
    if (aff) {
      const bonus = scoreToBonus(aff.affinity);
      return {
        bonus,
        mateName: namedMate,
        tag: bonus > 0 ? `Entrosamento com ${namedMate}` : bonus < 0 ? `Atrito com ${namedMate}` : undefined
      };
    }
  }

  const isCollectivePlay =
    option.actionType === 'passe' ||
    option.actionType === 'cruzamento' ||
    /tabela|tabelinha|triangula|companheiro|parede|um-dois|jogada ensaiada/i.test(option.label);

  if (isCollectivePlay) {
    const onPitchNames = lineup.length > 0
      ? lineup.filter(p => !p.isUserPlayer && !p.isSubstituted).map(p => p.name)
      : [];
    const relevant = onPitchNames.length > 0
      ? onPitchNames.map(findAffinity).filter((a): a is NonNullable<typeof a> => Boolean(a))
      : affinities;
    if (relevant.length === 0) return { bonus: 0 };
    const avg = relevant.reduce((acc, a) => acc + a.affinity, 0) / relevant.length;
    const bonus = Math.round(scoreToBonus(avg) / 2);
    return {
      bonus,
      tag: bonus > 0 ? 'Elenco entrosado' : bonus < 0 ? 'Elenco desentrosado' : undefined
    };
  }

  return { bonus: 0 };
}

/**
 * Avalia cientificamente a adequação de uma opção tática considerando:
 * 1. Estilo de Jogo (arquétipo)
 * 2. Atributos reais do atleta (ponderados)
 * 3. Descrição contextual do lance narrado
 * Sem rótulo 'escolha ideal' para manter a liberdade autêntica do RPG.
 */
export function evaluateOptionSuitability(
  player: PlayerProfile,
  option: MatchDecisionOption,
  chemistryCtx?: ChemistryEvaluationContext
): DecisionEvaluation {
  const pStatKey = option.primaryStat || option.requiredStat || 'passing';
  const sStatKey = option.secondaryStat || pStatKey;

  const hydratedAttrs = hydrateFMAttributes(player.attributes, player.position);
  let primaryVal = hydratedAttrs[pStatKey] ?? 60;
  let secondaryVal = hydratedAttrs[sStatKey] ?? primaryVal;

  // Penalidade biomecânica real de lesão ativa em campo (atuando no sacrifício ou machucado na partida)
  let injuryChancePenalty = 0;
  if (player.activeInjury) {
    const debuff = player.activeInjury.statDebuff;
    if (debuff) {
      const debuffAliases: Record<string, string[]> = {
        physical: ['physical', 'strength', 'stamina', 'balance'],
        finalization: ['finalization', 'finishing', 'longShots'],
        pace: ['pace', 'acceleration'],
        dribbling: ['dribbling', 'agility', 'firstTouch'],
        passing: ['passing', 'crossing', 'vision'],
        defense: ['defense', 'tackling', 'marking', 'positioning'],
      };
      const matchesDebuff = (key: string) =>
        key === debuff.stat || (debuffAliases[debuff.stat]?.includes(key) ?? false);
      if (matchesDebuff(pStatKey)) primaryVal = Math.max(25, primaryVal - debuff.penalty);
      if (matchesDebuff(sStatKey)) secondaryVal = Math.max(25, secondaryVal - debuff.penalty);
    }
    // Dor e limitação articular geral ao atuar lesionado
    primaryVal = Math.max(25, primaryVal - 4);
    secondaryVal = Math.max(25, secondaryVal - 4);
    injuryChancePenalty = player.activeInjury.level === 'grave' ? -16 : player.activeInjury.level === 'moderada' ? -11 : -7;
  }

  // Média ponderada técnica (80/20 em especialistas de bola parada; 70/30 no jogo aberto)
  const isSpecialistSetPiece = pStatKey === 'freeKicks' || pStatKey === 'penalties';
  const primaryWeight = isSpecialistSetPiece ? 0.8 : 0.7;
  const effectiveStat = Math.round(primaryVal * primaryWeight + secondaryVal * (1 - primaryWeight));

  // 1. Sinergia com o Estilo de Jogo (Arquétipo)
  const hasStyleSynergy = (option.synergyArchetypes || []).includes(player.playStyleId) ||
                          (option.synergyArchetypes || []).includes('all');
  const styleBonus = hasStyleSynergy ? 10 : 0;

  // 2. Leitura do Contexto da Jogada (Narrativa)
  const isContextOptimal = option.contextFit === 'ideal';
  let contextBonus = 6;
  if (option.contextFit === 'ideal') {
    contextBonus = 10;
  } else if (option.contextFit === 'oportuna') {
    contextBonus = 8;
  } else if (option.contextFit === 'cautelosa') {
    contextBonus = 12; // Ações seguras têm alta taxa de retenção/segurança
  }

  // 3. Modificador de Fôlego e Energia
  const energyMod = player.energy >= 80 ? 4 : player.energy < 50 ? -8 : 0;

  // 4. Bônus de Química & Afinidade com o Companheiro de Lance (afinidade real do vestiário)
  const chemistry = getOptionChemistryBonus(player, option, chemistryCtx);
  const chemistryBonus = chemistry.bonus;

  // 5. Postura Tática ao Vivo, Clima/Gramado, Bônus do Intervalo e Micro-Duelo Decisivo
  let postureBonus = 0;
  if (chemistryCtx?.livePosture) {
    postureBonus = LIVE_POSTURE_CONFIGS[chemistryCtx.livePosture]?.getChanceDelta(option) || 0;
  }

  let weatherBonus = 0;
  if (chemistryCtx?.matchWeather === 'chuva_pesada') {
    if (option.actionType === 'passe' || option.actionType === 'cruzamento') weatherBonus -= 5;
    if (option.actionType === 'dividida_firme' || option.actionType === 'desarme' || pStatKey === 'longShots' || pStatKey === 'physical') {
      weatherBonus += 5;
    }
  } else if (chemistryCtx?.matchWeather === 'caldeirao_noturno') {
    if (option.actionType === 'finalizacao' || option.actionType === 'drible') weatherBonus += 4;
  }

  const microDuelBonus = chemistryCtx?.microDuelBonus || 0;
  const halftimeBonus = chemistryCtx?.halftimeBonus || 0;

  // Chance de sucesso calculada dinamicamente (20% a 94%), descontando limitação por lesão se houver
  const totalChance = Math.min(
    94,
    Math.max(
      20,
      Math.round(
        effectiveStat * 0.70 +
          contextBonus +
          styleBonus +
          energyMod +
          chemistryBonus +
          injuryChancePenalty +
          postureBonus +
          weatherBonus +
          microDuelBonus +
          halftimeBonus
      )
    )
  );

  // Categoria de ação tática para identificação visual clara (nunca cair por padrão em Finalização!)
  let actionCategory: DecisionEvaluation['actionCategory'] = 'tatica';
  let actionCategoryLabel = 'Ação em Campo';

  if (option.actionType === 'finalizacao') {
    actionCategory = 'finalizacao';
    actionCategoryLabel = 'Finalização';
  } else if (option.actionType === 'drible') {
    actionCategory = 'drible';
    actionCategoryLabel = 'Drible & Ousadia';
  } else if (option.actionType === 'passe') {
    actionCategory = 'passe';
    actionCategoryLabel = 'Passe & Visão';
  } else if (option.actionType === 'cruzamento') {
    actionCategory = 'cruzamento';
    actionCategoryLabel = 'Cruzamento';
  } else if (option.actionType === 'posicionamento' || option.actionType === 'retencao') {
    actionCategory = 'tatica';
    actionCategoryLabel = 'Controle Tático';
  } else if (option.actionType === 'lideranca') {
    actionCategory = 'tatica';
    actionCategoryLabel = 'Liderança';
  } else if (option.actionType === 'malandragem' || option.actionType === 'catimba') {
    actionCategory = 'tatica';
    actionCategoryLabel = 'Malandragem';
  } else if (option.actionType === 'reclamacao') {
    actionCategory = 'tatica';
    actionCategoryLabel = 'Arbitragem';
  } else if (option.actionType === 'torcida') {
    actionCategory = 'raca';
    actionCategoryLabel = 'Arquibancada';
  } else if (
    option.actionType === 'desarme' ||
    option.actionType === 'briga' ||
    option.actionType === 'dividida_firme'
  ) {
    actionCategory = 'raca';
    actionCategoryLabel = 'Raça & Combate';
  }

  if (player.position === 'GOL') {
    if (pStatKey === 'reflexes' || pStatKey === 'handling' || pStatKey === 'agility') {
      actionCategory = 'tatica';
      actionCategoryLabel = 'Defesa de Gol';
    } else if (pStatKey === 'oneOnOne' || pStatKey === 'aerialReach' || pStatKey === 'bravery') {
      actionCategory = 'raca';
      actionCategoryLabel = 'Saída do Gol';
    } else if (option.actionType === 'passe' || option.actionType === 'retencao') {
      actionCategory = 'passe';
      actionCategoryLabel = 'Reposição / Pés';
    } else if (option.actionType === 'posicionamento') {
      actionCategory = 'tatica';
      actionCategoryLabel = 'Posicionamento';
    }
  }

  let styleSynergyTag: string | undefined = undefined;
  if (hasStyleSynergy) {
    styleSynergyTag = `Alinhado ao seu estilo`;
  }

  return {
    effectiveStat,
    primaryStatName: ATTRIBUTE_LABELS[pStatKey] || pStatKey,
    secondaryStatName: ATTRIBUTE_LABELS[sStatKey] || sStatKey,
    primaryVal,
    secondaryVal,
    hasStyleSynergy,
    styleBonus,
    isContextOptimal,
    contextBonus,
    totalChance,
    suitabilityLabel: actionCategoryLabel,
    suitabilityType: 'balanced',
    actionCategory,
    actionCategoryLabel,
    styleSynergyTag,
    chemistryBonus,
    chemistryMateName: chemistry.mateName,
    chemistryTag: chemistry.tag
  };
}

export interface MatchOdds {
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  unpredictabilityRate: number;
  chaosDescription: string;
  favoriteName: string;
  expectedGoalsHome: number;
  expectedGoalsAway: number;
  tacticalAnalysis: string;
}

export interface AmbientMatchEvent {
  minute: number;
  team: 'playerTeam' | 'opponentTeam';
  type: 'goal' | 'danger_attack' | 'post' | 'foul' | 'card';
  text: string;
  scorerName?: string;
}

/**
 * Calcula probabilidades de vitória com base no nível dos clubes,
 * mando de campo, estilo de jogo e taxa de imprevisibilidade (fator zebra/clássico)
 */
export function calculateMatchProbabilities(
  homeClub: Club,
  awayClub: Club,
  player: PlayerProfile
): MatchOdds {
  const homeSquadOvr = homeClub.squad?.length 
    ? homeClub.squad.reduce((acc, p) => acc + p.ovr, 0) / homeClub.squad.length 
    : homeClub.prestige * 14 + 10;
  
  const awaySquadOvr = awayClub.squad?.length 
    ? awayClub.squad.reduce((acc, p) => acc + p.ovr, 0) / awayClub.squad.length 
    : awayClub.prestige * 14 + 10;

  const isPlayerHome =
    player.currentClub === homeClub.name ||
    (homeClub.leagueId === 'international' && player.currentClub !== awayClub.name);
  let homeStrength = homeSquadOvr + (homeClub.prestige * 4) + (isPlayerHome ? (player.ovr - 65) * 0.35 : 0);
  let awayStrength = awaySquadOvr + (awayClub.prestige * 4) + (!isPlayerHome ? (player.ovr - 65) * 0.35 : 0);

  // Mando de campo tradicional (+4 pontos de força)
  homeStrength += 4;

  // Impacto do estilo de jogo do atleta no ritmo do jogo
  if (player.playStyleId === 'lateral_ofensivo') {
    if (isPlayerHome) homeStrength += 2.5;
    else awayStrength += 2.5;
  } else if (player.playStyleId === 'lateral_defensivo' || player.playStyleId === 'cao_de_guarda') {
    if (isPlayerHome) awayStrength -= 2.5;
    else homeStrength -= 2.5;
  } else if (player.playStyleId === 'camisa_10_maestro' || player.playStyleId === 'meia_infiltrador') {
    if (isPlayerHome) homeStrength += 2.0;
    else awayStrength += 2.0;
  }

  // Fator de rivalidade e imprevisibilidade (Derbi regional ou clássico)
  const isRivalry = homeClub.rivalClubs.some(r => r.toLowerCase().includes(awayClub.shortName.toLowerCase())) ||
                    awayClub.rivalClubs.some(r => r.toLowerCase().includes(homeClub.shortName.toLowerCase()));

  // Imprevisibilidade base: 10 a 16%, se for clássico salta para 24%
  const unpredictabilityRate = isRivalry ? 24 : Math.floor(Math.random() * 7) + 10;

  const diff = homeStrength - awayStrength;
  let rawHome = 42 + diff * 1.8;
  let rawAway = 32 - diff * 1.8;
  const rawDraw = 26;

  // Modificador de imprevisibilidade (simula o fator zebra e a variação do futebol real)
  const varianceSeed = (Math.random() - 0.48) * (unpredictabilityRate * 0.75);
  rawHome -= varianceSeed;
  rawAway += varianceSeed;

  const clampedHome = Math.max(12, Math.min(76, rawHome));
  const clampedAway = Math.max(12, Math.min(76, rawAway));
  const total = clampedHome + clampedAway + rawDraw;

  const homeWinProb = Math.round((clampedHome / total) * 100);
  const awayWinProb = Math.round((clampedAway / total) * 100);
  const drawProb = 100 - homeWinProb - awayWinProb;

  let chaosDescription = 'Equilíbrio Competitivo Normal';
  if (isRivalry) {
    chaosDescription = 'Clássico Regional (Alta Volatilidade & Tensão Máxima)';
  } else if (unpredictabilityRate >= 16) {
    chaosDescription = 'Fator Zebra Elevado (Jogo Aberto & Imprevisível)';
  } else if (Math.abs(diff) > 12) {
    chaosDescription = 'Favoritismo Técnico Definido';
  }

  const isHomeAttacking = homeClub.playStyle.toLowerCase().includes('ofensiv') || 
                          homeClub.playStyle.toLowerCase().includes('transição') ||
                          homeClub.playStyle.toLowerCase().includes('pressão');
  const isAwayAttacking = awayClub.playStyle.toLowerCase().includes('ofensiv') || 
                          awayClub.playStyle.toLowerCase().includes('transição') ||
                          awayClub.playStyle.toLowerCase().includes('pressão');

  let tacticalAnalysis = `Duelo tático: "${homeClub.playStyle}" vs "${awayClub.playStyle}".`;
  if (player.playStyleId === 'lateral_ofensivo') {
    tacticalAnalysis += ` Suas subidas de lateral ofensivo geram perigo no ataque, mas exigem atenção na recomposição.`;
  } else if (player.playStyleId === 'lateral_defensivo') {
    tacticalAnalysis += ` Sua postura de lateral defensivo garante solidez para fechar as descidas do adversário.`;
  }

  return {
    homeWinProb,
    drawProb,
    awayWinProb,
    unpredictabilityRate,
    chaosDescription,
    favoriteName: homeWinProb > awayWinProb + 7 ? homeClub.shortName : awayWinProb > homeWinProb + 7 ? awayClub.shortName : 'Equilíbrio Total',
    expectedGoalsHome: Math.max(0.6, Number(((homeStrength / 38) * (isHomeAttacking ? 1.15 : 0.95)).toFixed(1))),
    expectedGoalsAway: Math.max(0.5, Number(((awayStrength / 40) * (isAwayAttacking ? 1.15 : 0.9)).toFixed(1))),
    tacticalAnalysis
  };
}

/**
 * Cria a linha do tempo de acontecimentos dinâmicos ao longo dos 90 minutos
 * (gols, defesas, bolas na trave) que ocorrem com narração ao vivo
 */
export function generateMatchTimeline(
  player: PlayerProfile,
  playerClub: Club,
  opponent: Club,
  moments: MatchDecisionMoment[],
  odds: MatchOdds
): AmbientMatchEvent[] {
  const events: AmbientMatchEvent[] = [];
  const decisionMinutes = moments.map(m => m.minute);

  const oppGk = opponent.squad?.find(p => p.position === 'GOL')?.name || 'goleiro rival';
  const oppStar = opponent.squad?.find(p => p.isStar)?.name || opponent.squad?.[0]?.name || 'camisa 10 rival';
  const oppStriker = opponent.squad?.find(p => p.position === 'CA')?.name || oppStar;
  const oppMid = opponent.squad?.find(p => p.position === 'MC' || p.position === 'MEI')?.name || 'meia rival';

  const myGk = playerClub.squad?.find(p => p.position === 'GOL')?.name || 'nosso goleiro';
  const myStriker =
    playerClub.squad?.find(p => p.position === 'CA' && p.name !== player.name)?.name ||
    playerClub.squad?.find(p => p.name !== player.name && p.position !== 'GOL')?.name ||
    'centroavante da equipe';

  // 1. Gols do adversário simulados ao longo dos 90 minutos
  let oppGoalsToScore = 0;
  const oppRoll = Math.random();
  if (oppRoll < (odds.awayWinProb / 100) * 0.7) {
    oppGoalsToScore = 1;
    if (Math.random() < (odds.awayWinProb > 40 ? 0.35 : 0.15)) {
      oppGoalsToScore = 2;
    }
  } else if (Math.random() < 0.22) {
    oppGoalsToScore = 1;
  }

  // 2. Gols de companheiros do time (excluindo os do próprio jogador)
  let teammateGoalsToScore = 0;
  if (Math.random() < (odds.homeWinProb / 100) * 0.55) {
    teammateGoalsToScore = 1;
  }

  // Distribui os gols do adversário em minutos aleatórios (longe dos minutos do jogador)
  for (let g = 0; g < oppGoalsToScore; g++) {
    let targetMin = Math.floor(Math.random() * 68) + 14;
    let attempts = 0;
    while (
      attempts < 10 && 
      (decisionMinutes.some(dm => Math.abs(dm - targetMin) < 4) || events.some(e => Math.abs(e.minute - targetMin) < 5))
    ) {
      targetMin = Math.floor(Math.random() * 68) + 14;
      attempts++;
    }

    const oppScorer = Math.random() < 0.65 ? oppStriker : oppMid;
    const goalPhrases = [
      `GOL DO ${opponent.shortName}! ${oppScorer} aproveita cruzamento rasteiro na área e chuta sem chances para ${myGk}!`,
      `GOL DO ${opponent.shortName}! Transição rápida de contra-ataque puxada por ${oppStar}, e ${oppScorer} desvia no cantinho!`,
      `GOL DO ${opponent.shortName}! Falha na cobertura defensiva e ${oppScorer} manda uma bomba no ângulo!`
    ];

    events.push({
      minute: targetMin,
      team: 'opponentTeam',
      type: 'goal',
      text: goalPhrases[g % goalPhrases.length],
      scorerName: oppScorer
    });
  }

  // Distribui gols de companheiros de equipe
  for (let tg = 0; tg < teammateGoalsToScore; tg++) {
    let targetMin = Math.floor(Math.random() * 65) + 16;
    let attempts = 0;
    while (
      attempts < 10 && 
      (decisionMinutes.some(dm => Math.abs(dm - targetMin) < 4) || events.some(e => Math.abs(e.minute - targetMin) < 5))
    ) {
      targetMin = Math.floor(Math.random() * 65) + 16;
      attempts++;
    }

    events.push({
      minute: targetMin,
      team: 'playerTeam',
      type: 'goal',
      text: `GOL DO ${playerClub.name}! ${myStriker} se antecipa à zaga adversária e cabeceia para o fundo das redes!`,
      scorerName: myStriker
    });
  }

  // Lances de perigo ao longo do jogo (defesas, bola na trave)
  const dangerMinutes = [18, 35, 52, 73, 83];
  dangerMinutes.forEach(dm => {
    if (!decisionMinutes.some(m => Math.abs(m - dm) < 3) && !events.some(e => Math.abs(e.minute - dm) < 3)) {
      if (Math.random() < 0.55) {
        const isOpponent = Math.random() < (odds.awayWinProb / (odds.homeWinProb + odds.awayWinProb));
        if (isOpponent) {
          const isPost = Math.random() < 0.25;
          events.push({
            minute: dm,
            team: 'opponentTeam',
            type: isPost ? 'post' : 'danger_attack',
            text: isPost
              ? `NA TRAVE! ${oppStar} chuta colocado e a bola carimba a trave de ${myGk}! Susto para a nossa zaga!`
              : `DEFESAAÇA DE ${myGk}! O goleiro do ${playerClub.shortName} espalma para escanteio a finalização de ${oppStriker}!`
          });
        } else {
          events.push({
            minute: dm,
            team: 'playerTeam',
            type: 'danger_attack',
            text: `MILAGRE DE ${oppGk}! O ataque do ${playerClub.shortName} solta a bomba da entrada da área e o goleiro adversário salva no cantinho!`
          });
        }
      }
    }
  });

  return events.sort((a, b) => a.minute - b.minute);
}

import { getNextMatchFixture } from './tournamentService';
export { getNextMatchFixture };

/**
 * Retorna o adversário da rodada, respeitando o calendário oficial (Liga ou Copas/Taças)
 */
export function pickOpponentForMatchDay(player: PlayerProfile): Club {
  return getNextMatchFixture(player).opponent;
}

/**
 * Avaliação médica pré-jogo: analisa se o atleta deve ser poupado
 * devido a desgaste físico ou proximidade de decisão de mata-mata.
 */
export interface PreMatchRestAdvice {
  shouldOfferRest: boolean;
  reason: 'fatigue' | 'cup_decider' | 'tactical';
  title: string;
  message: string;
  coachQuote: string;
  recommendedAction: PlayingTimeRole;
}

export function evaluatePreMatchRest(
  player: PlayerProfile,
  fixture?: MatchFixture
): PreMatchRestAdvice {
  const isLowEnergy = player.energy < 55;
  const isCupDeciderSoon = !!fixture?.isCupKnockout || fixture?.competitionType === 'state_cup' || fixture?.competitionType === 'continental_cup';
  const hierarchy = getSquadHierarchy(player, undefined, fixture);

  if (isLowEnergy && isCupDeciderSoon) {
    return {
      shouldOfferRest: true,
      reason: 'fatigue',
      title: 'ALERTA DA FISIOLOGIA: DESGASTE & MATA-MATA',
      message: `Com apenas ${player.energy}% de energia e uma decisão da ${fixture?.competitionName || 'Copa'} em jogo, a comissão técnica quer poupar você para evitar estiramento muscular.`,
      coachQuote: `"${hierarchy.coachName}: 'Você é nosso diferencial técnico, mas o calendário não perdoa. Vamos dosar seu esforço para chegar inteiro na hora da taça.'"`,
      recommendedAction: 'sub_60'
    };
  }

  if (isLowEnergy) {
    return {
      shouldOfferRest: true,
      reason: 'fatigue',
      title: 'CONTROLE DE CARGA FÍSICA',
      message: `Sua energia está em ${player.energy}%. Jogar 90 minutos em alta rotação pode comprometer seu fôlego na reta final.`,
      coachQuote: `"${hierarchy.coachName}: 'Seu corpo está dando sinais de cansaço. Podemos te dar descanso ou te colocar no segundo tempo para pegar a zaga rival exausta.'"`,
      recommendedAction: 'sub_60'
    };
  }

  if (isCupDeciderSoon && fixture?.stageName?.toLowerCase().includes('final')) {
    return {
      shouldOfferRest: true,
      reason: 'cup_decider',
      title: 'PRESERVAÇÃO PARA A GRANDE FINAL',
      message: `A grande final está no radar. O treinador quer evitar choques e cansaço excessivo para os titulares.`,
      coachQuote: `"${hierarchy.coachName}: 'Se você concordar em ser poupado, o elenco reserva assume hoje e você chega 100% focado na taça!'"`,
      recommendedAction: 'rest_full'
    };
  }

  // Avaliação tática baseada na hierarquia do clube e forma recente
  if (hierarchy.naturalRole === 'sub_60' || hierarchy.naturalRole === 'sub_late' || hierarchy.naturalRole === 'bench_unused') {
    return {
      shouldOfferRest: true,
      reason: 'tactical',
      title: `PAPEL NO DUELO: ${hierarchy.naturalRoleLabel.toUpperCase()}`,
      message: hierarchy.statusExplanation,
      coachQuote: hierarchy.coachVerdictQuote,
      recommendedAction: hierarchy.naturalRole
    };
  }

  if (hierarchy.naturalRole === 'rest_full') {
    return {
      shouldOfferRest: true,
      reason: 'tactical',
      title: 'PRESERVAÇÃO / FORA DOS RELACIONADOS',
      message: hierarchy.statusExplanation,
      coachQuote: hierarchy.coachVerdictQuote,
      recommendedAction: 'rest_full'
    };
  }

  return {
    shouldOfferRest: false,
    reason: 'tactical',
    title: 'TITULAR ABSOLUTO CONFIRMADO',
    message: hierarchy.statusExplanation || 'Você está escalado como titular absoluto na posição.',
    coachQuote: hierarchy.coachVerdictQuote || `"${hierarchy.coachName}: 'Conto com sua intensidade desde o primeiro minuto!'"`,
    recommendedAction: 'start'
  };
}

/**
 * Determina dinamicamente a frequência e os minutos de decisão na partida.
 */
export function generateMatchMomentMinutes(
  odds: MatchOdds, 
  player: PlayerProfile,
  fixture?: MatchFixture,
  userRestMode?: PlayingTimeRole,
  plannedEntryMinute: number = 60
): number[] {
  // Se o jogador foi poupado ou está no banco sem previsão inicial, não recebe momentos programados de saída
  if (userRestMode === 'rest_full' || userRestMode === 'bench_unused') {
    return [];
  }

  // Entra nos minutos finais (entre 75' e 84'): 1 ou 2 lances na reta final
  if (userRestMode === 'sub_late') {
    const startMin = Math.min(86, Math.max(74, plannedEntryMinute));
    const m1 = Math.min(88, startMin + 3);
    const m2 = Math.min(90, startMin + 7);
    return m2 > m1 ? [m1, m2] : [m1];
  }

  // Entra no 2º tempo por volta dos 56'-70': 2 ou 3 lances após a entrada
  if (userRestMode === 'sub_60') {
    const startMin = Math.min(72, Math.max(54, plannedEntryMinute));
    const m1 = Math.min(82, startMin + 4);
    const m2 = Math.min(86, startMin + 13);
    const m3 = Math.min(90, Math.max(m2 + 3, 88));
    return Array.from(new Set([m1, m2, m3].filter(m => m <= 90))).sort((a, b) => a - b);
  }

  const isRivalry = odds.chaosDescription?.includes('Clássico') || false;
  const isCup = !!fixture?.isCupKnockout || fixture?.competitionType === 'state_cup' || fixture?.competitionType === 'national_cup' || fixture?.competitionType === 'continental_cup';
  const isAttackingGame = odds.expectedGoalsHome + odds.expectedGoalsAway >= 2.4;

  let momentCount = 3;
  if (isCup || isRivalry) {
    momentCount = Math.random() < 0.75 ? 5 : 4; // Ritmo alucinante em decisões e clássicos
  } else if (isAttackingGame || odds.unpredictabilityRate >= 16) {
    momentCount = Math.random() < 0.6 ? 4 : 3;
  } else if (odds.expectedGoalsHome + odds.expectedGoalsAway < 1.4) {
    momentCount = 2; // Partida truncada de muita marcação
  }

  const minutes: number[] = [];

  if (momentCount === 5) {
    minutes.push(Math.floor(Math.random() * 10) + 12); // 12' a 21'
    minutes.push(Math.floor(Math.random() * 10) + 32); // 32' a 41'
    minutes.push(Math.floor(Math.random() * 10) + 54); // 54' a 63'
    minutes.push(Math.floor(Math.random() * 8) + 72);  // 72' a 79'
    minutes.push(Math.floor(Math.random() * 6) + 85);  // 85' a 90'
  } else if (momentCount === 4) {
    minutes.push(Math.floor(Math.random() * 14) + 16); // 16' a 29'
    minutes.push(Math.floor(Math.random() * 10) + 38); // 38' a 47'
    minutes.push(Math.floor(Math.random() * 12) + 60); // 60' a 71'
    minutes.push(Math.floor(Math.random() * 10) + 80); // 80' a 89'
  } else if (momentCount === 3) {
    minutes.push(Math.floor(Math.random() * 16) + 18); // 18' a 33'
    minutes.push(Math.floor(Math.random() * 14) + 53); // 53' a 66'
    minutes.push(Math.floor(Math.random() * 12) + 76); // 76' a 87'
  } else {
    minutes.push(Math.floor(Math.random() * 18) + 26);
    minutes.push(Math.floor(Math.random() * 18) + 72);
  }

  return minutes.sort((a, b) => a - b);
}

/**
 * Retorna as posições de campo para cada formação tática
 */
export function getPositionsForFormation(formation: string = '4-3-3'): Position[] {
  switch (formation) {
    case '3-5-2':
      return ['GOL', 'ZAG', 'ZAG', 'ZAG', 'LE', 'LD', 'VOL', 'MC', 'MEI', 'CA', 'CA'];
    case '4-2-3-1':
      return ['GOL', 'ZAG', 'ZAG', 'LE', 'LD', 'VOL', 'VOL', 'PE', 'MEI', 'PD', 'CA'];
    case '4-4-2':
      return ['GOL', 'ZAG', 'ZAG', 'LE', 'LD', 'ME', 'MC', 'MC', 'MD', 'CA', 'CA'];
    case '3-4-3':
      return ['GOL', 'ZAG', 'ZAG', 'ZAG', 'LE', 'LD', 'MC', 'MC', 'PE', 'PD', 'CA'];
    case '5-3-2':
      return ['GOL', 'ZAG', 'ZAG', 'ZAG', 'LE', 'LD', 'VOL', 'MC', 'MEI', 'CA', 'CA'];
    case '4-3-3':
    default:
      return ['GOL', 'ZAG', 'ZAG', 'LE', 'LD', 'VOL', 'MC', 'MEI', 'PE', 'PD', 'CA'];
  }
}

export function isCompatiblePosition(candidate: Position, target: Position): boolean {
  if (candidate === target) return true;
  if ((candidate === 'LE' || candidate === 'LD') && target === 'ZAG') return true;
  if (candidate === 'VOL' && target === 'MC') return true;
  if (candidate === 'MC' && (target === 'VOL' || target === 'MEI')) return true;
  if (candidate === 'MEI' && (target === 'MC' || target === 'PE' || target === 'PD')) return true;
  if ((candidate === 'PE' || candidate === 'PD') && target === 'CA') return true;
  if (candidate === 'CA' && (target === 'PE' || target === 'PD')) return true;
  return false;
}

function getJerseyNumberForPosition(pos: Position, usedNumbers: number[]): number {
  const defaults: Record<Position, number[]> = {
    'GOL': [1, 12, 22, 23],
    'LD': [2, 13, 23, 24],
    'ZAG': [3, 4, 14, 15, 25, 33],
    'LE': [6, 16, 26, 36],
    'VOL': [5, 8, 15, 17, 28],
    'MC': [8, 7, 18, 20],
    'ME': [11, 16, 21],
    'MD': [7, 17, 22],
    'MEI': [10, 20, 30, 80],
    'PE': [11, 17, 27, 77],
    'PD': [7, 19, 29, 99],
    'CA': [9, 18, 19, 21, 99]
  };

  const pool = defaults[pos] || [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (const num of pool) {
    if (!usedNumbers.includes(num)) return num;
  }
  let fallback = 2;
  while (usedNumbers.includes(fallback)) fallback++;
  return fallback;
}

interface NamePool {
  first: string[];
  last: string[];
}

const NAME_POOLS: Record<string, NamePool> = {
  Brasil: {
    first: ['Gabriel', 'Lucas', 'Matheus', 'Felipe', 'Bruno', 'Rafael', 'Diego', 'Thiago', 'Renan', 'Vitor', 'Caio', 'Igor', 'Eduardo', 'Guilherme', 'Arthur', 'Leo', 'Danilo', 'Murilo', 'Vinicius', 'Yuri', 'Fabricio', 'Otavio', 'Samuel', 'Kauã', 'Luan'],
    last: ['Silva', 'Santos', 'Oliveira', 'Souza', 'Rodrigues', 'Ferreira', 'Alves', 'Pereira', 'Lima', 'Gomes', 'Costa', 'Ribeiro', 'Martins', 'Carvalho', 'Rocha', 'Barbosa', 'Nascimento', 'Menezes', 'Teixeira', 'Cardoso']
  },
  Inglaterra: {
    first: ['Oliver', 'Harry', 'Jack', 'George', 'Charlie', 'James', 'Callum', 'Archie', 'Mason', 'Ethan', 'Liam', 'Thomas', 'Jacob', 'Declan', 'Harvey', 'Finlay', 'Jude', 'Cole'],
    last: ['Smith', 'Jones', 'Taylor', 'Brown', 'Wilson', 'Evans', 'Walker', 'Davies', 'Wright', 'Robinson', 'Thompson', 'White', 'Edwards', 'Green', 'Hall', 'Wood', 'Clarke']
  },
  Espanha: {
    first: ['Alejandro', 'Daniel', 'Pablo', 'Álvaro', 'Adrián', 'David', 'Diego', 'Javier', 'Mario', 'Marcos', 'Sergio', 'Carlos', 'Manuel', 'Iker', 'Hugo', 'Pau', 'Ferran', 'Gavi'],
    last: ['García', 'Rodríguez', 'González', 'Fernández', 'López', 'Martínez', 'Sánchez', 'Pérez', 'Gómez', 'Martín', 'Jiménez', 'Ruiz', 'Hernández', 'Díaz', 'Moreno', 'Navarro']
  },
  Itália: {
    first: ['Lorenzo', 'Leonardo', 'Francesco', 'Alessandro', 'Andrea', 'Mattia', 'Gabriele', 'Riccardo', 'Tommaso', 'Edoardo', 'Federico', 'Matteo', 'Nicolo', 'Giacomo', 'Davide', 'Gianluigi'],
    last: ['Rossi', 'Russo', 'Ferrari', 'Esposito', 'Bianchi', 'Romano', 'Colombo', 'Ricci', 'Marino', 'Greco', 'Bruno', 'Gallo', 'Conti', 'De Luca', 'Costa', 'Mancini', 'Rizzo']
  },
  Alemanha: {
    first: ['Lukas', 'Jonas', 'Leon', 'Maximilian', 'Finn', 'Felix', 'Elias', 'Paul', 'Ben', 'Noah', 'Florian', 'Julian', 'Niklas', 'Moritz', 'Jan', 'Timo', 'Kai', 'Joshua'],
    last: ['Müller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker', 'Schulz', 'Hoffmann', 'Schäfer', 'Koch', 'Bauer', 'Richter', 'Klein', 'Wolf', 'Schröder']
  },
  Portugal: {
    first: ['Afonso', 'Rodrigo', 'Martim', 'Lourenço', 'Tomás', 'Duarte', 'Diogo', 'Tiago', 'João', 'Gonçalo', 'Bernardo', 'Ruben', 'Francisco', 'Rafael', 'Nuno', 'Vasco', 'Pedro'],
    last: ['Silva', 'Santos', 'Ferreira', 'Pereira', 'Oliveira', 'Costa', 'Rodrigues', 'Martins', 'Sousa', 'Fernandes', 'Gonçalves', 'Gomes', 'Lopes', 'Marques', 'Alves', 'Ribeiro']
  },
  França: {
    first: ['Lucas', 'Hugo', 'Louis', 'Arthur', 'Jules', 'Gabriel', 'Léo', 'Adam', 'Raphaël', 'Nathan', 'Kylian', 'Enzo', 'Mathéo', 'Clément', 'Théo', 'Maxime', 'Aurélien', 'Bradley'],
    last: ['Martin', 'Bernard', 'Thomas', 'Petit', 'Robert', 'Richard', 'Durand', 'Dubois', 'Moreau', 'Laurent', 'Simon', 'Michel', 'Lefebvre', 'Leroy', 'Roux', 'David', 'Bertrand']
  },
  Holanda: {
    first: ['Sem', 'Lucas', 'Milan', 'Daan', 'Levi', 'Finn', 'Jesse', 'Bram', 'Luuk', 'Liam', 'Cody', 'Teun', 'Marten', 'Quinten', 'Tijjani', 'Bart', 'Wout', 'Stefan'],
    last: ['De Jong', 'Van Dijk', 'Jansen', 'Van den Berg', 'Bakker', 'Visser', 'Smit', 'Meijer', 'De Boer', 'Mulder', 'De Groot', 'Bos', 'Vos', 'Peters', 'Hendriks', 'Van Leeuwen']
  },
  Turquia: {
    first: ['Yusuf', 'Arda', 'Berat', 'Emir', 'Kerem', 'Barış', 'Can', 'Emre', 'Kaan', 'Eren', 'Hakan', 'Cenk', 'Ferdi', 'Kenan', 'Semih', 'Merih', 'Uğurcan', 'İsmail'],
    last: ['Yılmaz', 'Kaya', 'Demir', 'Çelik', 'Şahin', 'Yıldız', 'Yıldırım', 'Öztürk', 'Aydın', 'Özdemir', 'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Çetin', 'Kara', 'Koç', 'Kurt']
  },
  Escócia: {
    first: ['Callum', 'Lewis', 'Findlay', 'Cameron', 'Euan', 'Fraser', 'Rory', 'Brodie', 'Angus', 'Jamie', 'Scott', 'Kieran', 'John', 'Billy', 'Che', 'Ryan', 'Grant'],
    last: ['Campbell', 'Stewart', 'Robertson', 'Murray', 'McIntyre', 'MacDonald', 'Hamilton', 'Graham', 'McGregor', 'Tierney', 'Christie', 'Ferguson', 'Armstrong', 'Hendry', 'McTominay']
  },
  'Arábia Saudita': {
    first: ['Mohammed', 'Ali', 'Fahad', 'Salem', 'Abdullah', 'Sultan', 'Saud', 'Abdulrahman', 'Nawaf', 'Hassan', 'Firas', 'Saleh', 'Yasser', 'Abdulelah', 'Ayman'],
    last: ['Al-Dawsari', 'Al-Shahrani', 'Al-Faraj', 'Al-Buraikan', 'Al-Ghannam', 'Al-Malki', 'Al-Bulaihi', 'Al-Tambakti', 'Al-Khaibari', 'Al-Najei', 'Al-Shehri']
  },
  Argentina: {
    first: ['Mateo', 'Bautista', 'Santiago', 'Benjamín', 'Lucas', 'Thiago', 'Joaquín', 'Nicolás', 'Julián', 'Enzo', 'Alexis', 'Rodrigo', 'Lautaro', 'Nahuel', 'Cristian', 'Emiliano'],
    last: ['González', 'Rodríguez', 'López', 'Fernández', 'Gómez', 'Díaz', 'Martínez', 'Pérez', 'García', 'Sánchez', 'Romero', 'Sosa', 'Álvarez', 'Torres', 'Ruiz', 'Ramírez']
  }
};

function generateRealisticPlayerName(country: string, pos: Position, clubId: string, idx: number, matchDay: number): string {
  const pool = NAME_POOLS[country] || NAME_POOLS['Brasil'];
  let hash = 0;
  const key = `${clubId}_${pos}_${idx}_${matchDay}`;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash + key.charCodeAt(i)) >>> 0;
  }
  const first = pool.first[hash % pool.first.length];
  const last = pool.last[(hash * 7 + idx + 3) % pool.last.length];
  return `${first} ${last}`;
}

/**
 * Cria a escalação titular completa (11 jogadores) e banco de reservas,
 * integrando notas ao vivo, overall, stamina, estilo do técnico,
 * rodízio de elenco e reforços contratados pelo clube.
 */
export function generateTeamLineupAndBench(
  club: Club,
  userPlayer: PlayerProfile | null,
  isUserTeam: boolean,
  userRestMode?: PlayingTimeRole,
  matchContext?: { matchDay?: number; isDerby?: boolean; opponentName?: string }
): { starters: MatchLineupPlayer[]; bench: MatchLineupPlayer[] } {
  // 1. Aplica contratações salvas para manter o elenco atualizado
  applySavedClubSigningsToClubs();
  const savedSignings = getSavedClubSignings();
  const signingPlayerIds = new Set(savedSignings.map(s => s.player.id));

  const matchDay = matchContext?.matchDay ?? (userPlayer?.currentMatchDay || 1);
  const injuredCompName =
    isUserTeam &&
    userPlayer?.clubBackstage?.clubName === club.name &&
    (userPlayer.clubBackstage.starCompetitorInjuredUntilRound || 0) >= matchDay
      ? userPlayer.clubBackstage.injuredCompetitorName?.trim().toLowerCase()
      : undefined;

  const formation = club.formation || '4-3-3';
  const positionsNeeded = getPositionsForFormation(formation);
  const squad = [...(club.squad || [])].filter(
    p => !injuredCompName || p.name.trim().toLowerCase() !== injuredCompName
  );
  const starters: MatchLineupPlayer[] = [];
  const usedSquadIds = new Set<string>();
  const isDerby = matchContext?.isDerby || club.rivalClubs?.some(r => matchContext?.opponentName?.includes(r));
  const coachStyle = (club.playStyle + ' ' + club.coachName).toLowerCase();

  // 1. Se for o time do usuário e ele começa jogando:
  let userInserted = false;
  if (isUserTeam && userPlayer && (userRestMode === undefined || userRestMode === 'start')) {
    starters.push({
      id: userPlayer.id,
      name: `${userPlayer.name} "${userPlayer.surname}"`,
      number: userPlayer.number,
      position: userPlayer.position,
      ovr: userPlayer.ovr,
      stamina: Math.max(30, userPlayer.energy),
      rating: 6.5,
      goals: 0,
      assists: 0,
      yellowCard: false,
      redCard: false,
      isSubstituted: false,
      isUserPlayer: true
    });
    userInserted = true;
  }

  // 2. Preenche as posições restantes em DUAS PASSADAS para NUNCA improvisar lateral na zaga ou meia no ataque se houver jogador da posição exata!
  const remainingPositions = [...positionsNeeded];
  if (userInserted && userPlayer) {
    const exactIdx = remainingPositions.indexOf(userPlayer.position);
    if (exactIdx !== -1) {
      remainingPositions.splice(exactIdx, 1);
    } else {
      const compatIdx = remainingPositions.findIndex(rp => isCompatiblePosition(userPlayer.position, rp));
      if (compatIdx !== -1) remainingPositions.splice(compatIdx, 1);
      else remainingPositions.pop();
    }
  }

  const unfilledPositions: Position[] = [];

  // PASSADA 1: Somente especialistas da posição exata (ex: ZAG para ZAG, CA para CA, LE para LE)
  for (let pIdx = 0; pIdx < remainingPositions.length; pIdx++) {
    const pos = remainingPositions[pIdx];
    const exactCandidates = squad
      .filter(p => !usedSquadIds.has(p.id) && p.position === pos)
      .sort((a, b) => b.ovr - a.ovr);

    if (exactCandidates.length > 0) {
      let match = exactCandidates[0];
      let isRotated = false;

      if (!isDerby && exactCandidates.length >= 2) {
        const ovrGap = exactCandidates[0].ovr - exactCandidates[1].ovr;
        const shouldRotate = ovrGap <= 3 && (matchDay + pIdx) % 4 === 0;
        if (shouldRotate) {
          match = exactCandidates[1];
          isRotated = true;
        }
      }

      usedSquadIds.add(match.id);
      const isNewSigning = signingPlayerIds.has(match.id);
      const usedNumbers = starters.map(s => s.number);
      const starterNum =
        match.number && match.number > 0 && !usedNumbers.includes(match.number)
          ? match.number
          : getJerseyNumberForPosition(pos, usedNumbers);

      starters.push({
        id: match.id,
        name: match.name,
        number: starterNum,
        position: pos,
        ovr: match.ovr,
        stamina: Math.floor(Math.random() * 8) + 92,
        rating: 6.5,
        goals: 0,
        assists: 0,
        yellowCard: false,
        redCard: false,
        isSubstituted: false,
        isNewSigning,
        isRotated
      });
    } else {
      unfilledPositions.push(pos);
    }
  }

  // PASSADA 2: Apenas para vagas sem especialista no elenco, busca compatível tático ou atleta da base/elenco complementar
  for (let uIdx = 0; uIdx < unfilledPositions.length; uIdx++) {
    const pos = unfilledPositions[uIdx];
    const compatCandidates = squad
      .filter(p => !usedSquadIds.has(p.id) && isCompatiblePosition(p.position, pos))
      .sort((a, b) => b.ovr - a.ovr);

    const match = compatCandidates[0];
    if (match) {
      usedSquadIds.add(match.id);
      const isNewSigning = signingPlayerIds.has(match.id);
      const usedNumbers = starters.map(s => s.number);
      const compatNum =
        match.number && match.number > 0 && !usedNumbers.includes(match.number)
          ? match.number
          : getJerseyNumberForPosition(pos, usedNumbers);

      starters.push({
        id: match.id,
        name: match.name,
        number: compatNum,
        position: pos,
        ovr: Math.max(58, match.ovr - 2),
        stamina: Math.floor(Math.random() * 8) + 92,
        rating: 6.5,
        goals: 0,
        assists: 0,
        yellowCard: false,
        redCard: false,
        isSubstituted: false,
        isNewSigning,
        isRotated: false
      });
    } else {
      const compName = generateRealisticPlayerName(club.country, pos, club.id, starters.length, matchDay);
      const baseOvr = Math.min(84, Math.max(62, club.prestige * 14 + 10 + (Math.floor(Math.random() * 5) - 2)));
      starters.push({
        id: `comp_${club.id}_${pos}_${starters.length}`,
        name: compName,
        number: getJerseyNumberForPosition(pos, starters.map(s => s.number)),
        position: pos,
        ovr: baseOvr,
        stamina: Math.floor(Math.random() * 8) + 92,
        rating: 6.5,
        goals: 0,
        assists: 0,
        yellowCard: false,
        redCard: false,
        isSubstituted: false
      });
    }
  }

  // 3. Monta o Banco de Reservas
  const bench: MatchLineupPlayer[] = [];

  // Se o usuário inicia no banco (super-sub, minutos finais, sem previsão ou poupado):
  if (isUserTeam && userPlayer && userRestMode && userRestMode !== 'start') {
    bench.push({
      id: userPlayer.id,
      name: `${userPlayer.name} "${userPlayer.surname}"`,
      number: userPlayer.number,
      position: userPlayer.position,
      ovr: userPlayer.ovr,
      stamina: userRestMode === 'sub_60' || userRestMode === 'sub_late' ? 100 : Math.min(100, userPlayer.energy + 35),
      rating: 6.0,
      goals: 0,
      assists: 0,
      yellowCard: false,
      redCard: false,
      isSubstituted: false,
      isUserPlayer: true,
      isRested: true,
      isBench: true
    });
  }

  // Jogadores restantes do elenco real (até 9 reservas reais no banco)
  for (const p of squad) {
    if (bench.length >= 9) break;
    if (!usedSquadIds.has(p.id)) {
      const usedNumbers = [...starters, ...bench].map(s => s.number);
      const benchNum =
        p.number && p.number > 0 && !usedNumbers.includes(p.number)
          ? p.number
          : getJerseyNumberForPosition(p.position, usedNumbers);
      bench.push({
        id: p.id,
        name: p.name,
        number: benchNum,
        position: p.position,
        ovr: p.ovr,
        stamina: 100,
        rating: 6.0,
        goals: 0,
        assists: 0,
        yellowCard: false,
        redCard: false,
        isSubstituted: false,
        isBench: true
      });
      usedSquadIds.add(p.id);
    }
  }

  // Complementa banco até 6 jogadores
  while (bench.length < 6) {
    const posChoice: Position = bench.length === 0 ? 'GOL' : bench.length === 1 ? 'ZAG' : bench.length === 2 ? 'VOL' : bench.length === 3 ? 'MEI' : 'CA';
    const compName = generateRealisticPlayerName(club.country, posChoice, club.id, 100 + bench.length, matchDay);
    bench.push({
      id: `bench_${club.id}_${posChoice}_${bench.length}`,
      name: compName,
      number: getJerseyNumberForPosition(posChoice, [...starters, ...bench].map(s => s.number)),
      position: posChoice,
      ovr: Math.max(60, club.prestige * 14 + 6),
      stamina: 100,
      rating: 6.0,
      goals: 0,
      assists: 0,
      yellowCard: false,
      redCard: false,
      isSubstituted: false,
      isBench: true
    });
  }

  const posOrder: Record<Position, number> = {
    'GOL': 1, 'LE': 2, 'ZAG': 3, 'LD': 4,
    'VOL': 5, 'MC': 6, 'ME': 7, 'MD': 8, 'MEI': 9,
    'PE': 10, 'PD': 11, 'CA': 12
  };
  starters.sort((a, b) => (posOrder[a.position] || 99) - (posOrder[b.position] || 99));

  return { starters, bench };
}

/**
 * Atualiza o nível de cansaço / fôlego dos atletas minuto a minuto
 */
export function tickLineupStamina(
  lineup: MatchLineupPlayer[],
  playStyle: string = '',
  userExtraMult: number = 1.0
): MatchLineupPlayer[] {
  const isHighPress = playStyle.toLowerCase().includes('pressão') || playStyle.toLowerCase().includes('transição');
  const pressMultiplier = isHighPress ? 1.15 : 1.0;

  return lineup.map(player => {
    if (player.isSubstituted) return player;

    let decayRate = 0.65;
    if (player.position === 'GOL') decayRate = 0.12;
    else if (player.position === 'ZAG') decayRate = 0.50;
    else if (player.position === 'LE' || player.position === 'LD') decayRate = 0.80;
    else if (player.position === 'VOL' || player.position === 'MC') decayRate = 0.85;
    else if (player.position === 'MEI') decayRate = 0.78;
    else if (player.position === 'CA' || player.position === 'PE' || player.position === 'PD') decayRate = 0.68;

    const mult = pressMultiplier * (player.isUserPlayer ? userExtraMult : 1.0);
    const newStamina = Math.max(15, Number((player.stamina - decayRate * mult).toFixed(1)));
    return {
      ...player,
      stamina: newStamina
    };
  });
}

export const MAX_SUBS_PER_MATCH = 5;

/**
 * Processa substituição tática ao vivo respeitando a regra oficial de até 5 trocas por equipe
 */
export function triggerTacticalSubstitution(
  minute: number,
  lineup: MatchLineupPlayer[],
  bench: MatchLineupPlayer[],
  teamName: string,
  isPlayerTeam: boolean,
  userRestMode?: PlayingTimeRole,
  plannedEntryMinute: number = 60,
  allowGarbageTimeEntry: boolean = false
): {
  updatedLineup: MatchLineupPlayer[];
  updatedBench: MatchLineupPlayer[];
  subEvent: MatchSubstitutionEvent | null;
} {
  const currentSubsCount = lineup.filter(p => p.isSubstituted).length;
  if (currentSubsCount >= MAX_SUBS_PER_MATCH || bench.length === 0) {
    return { updatedLineup: lineup, updatedBench: bench, subEvent: null };
  }

  // Entrada programada ou oportunidade surpresa aos 80' para quem começou sem previsão
  const shouldEnterPlanned =
    isPlayerTeam &&
    (userRestMode === 'sub_60' || userRestMode === 'sub_late') &&
    minute === plannedEntryMinute;
  const shouldEnterGarbageTime =
    isPlayerTeam &&
    userRestMode === 'bench_unused' &&
    allowGarbageTimeEntry &&
    (minute === 80 ||
      minute === plannedEntryMinute ||
      (minute === 65 && bench.some(b => b.isUserPlayer && b.position === 'GOL')));

  if (shouldEnterPlanned || shouldEnterGarbageTime) {
    const userInBench = bench.find(b => b.isUserPlayer);
    if (userInBench) {
      // Prefere substituir primeiro o titular da mesma posição; senão, o jogador de linha mais cansado
      const activePlayers = lineup.filter(p => !p.isSubstituted && !p.isUserPlayer);
      const exactPosActive = activePlayers
        .filter(p => p.position === userInBench.position)
        .sort((a, b) => a.stamina - b.stamina);
      const playerOutCandidates = activePlayers
        .filter(p => p.position !== 'GOL')
        .sort((a, b) => a.stamina - b.stamina);
      const playerOut = exactPosActive[0] || playerOutCandidates[0] || lineup[lineup.length - 1];

      const updatedLineup = lineup.map(p => {
        if (p.id === playerOut.id) {
          return {
            ...p,
            isSubstituted: true,
            substitutedMinute: minute,
            substituteInName: userInBench.name
          };
        }
        return p;
      });

      const activeUser: MatchLineupPlayer = {
        ...userInBench,
        isBench: false,
        isSubstituted: false,
        stamina: 100,
        rating: 6.5
      };

      updatedLineup.push(activeUser);
      const updatedBench = bench.filter(b => b.id !== userInBench.id);

      return {
        updatedLineup,
        updatedBench,
        subEvent: {
          minute,
          team: 'playerTeam',
          teamName,
          playerOut,
          playerIn: activeUser,
          reason: 'tatica'
        }
      };
    }
  }

  // Reserva 1 vaga de substituição enquanto o usuário aguarda no banco para entrar
  const userWaitingOnBench =
    isPlayerTeam &&
    bench.some(b => b.isUserPlayer) &&
    (((userRestMode === 'sub_60' || userRestMode === 'sub_late') && minute <= plannedEntryMinute) ||
      (userRestMode === 'bench_unused' && minute < 80));
  if (userWaitingOnBench && currentSubsCount >= MAX_SUBS_PER_MATCH - 1) {
    return { updatedLineup: lineup, updatedBench: bench, subEvent: null };
  }

  // Substituições normais da IA (até 5 por equipe, jamais puxando o usuário nem goleiro para linha)
  const fatigueThreshold = minute >= 74 ? 72 : 64;
  const fatiguedStarters = lineup.filter(
    p => !p.isSubstituted && !p.isUserPlayer && p.position !== 'GOL' && p.stamina <= fatigueThreshold
  );
  if (fatiguedStarters.length === 0) {
    return { updatedLineup: lineup, updatedBench: bench, subEvent: null };
  }

  fatiguedStarters.sort((a, b) => a.stamina - b.stamina);
  const playerOut = fatiguedStarters[0];

  // Busca no banco um reserva elegível (exclui usuário e exclui GOL para vagas de linha)
  const eligibleBenchIndices = bench
    .map((b, idx) => ({ b, idx }))
    .filter(({ b }) => !b.isUserPlayer && (playerOut.position === 'GOL' || b.position !== 'GOL'));

  if (eligibleBenchIndices.length === 0) {
    return { updatedLineup: lineup, updatedBench: bench, subEvent: null };
  }

  const compatibleMatch = eligibleBenchIndices.find(({ b }) => isCompatiblePosition(b.position, playerOut.position));
  const subInIndex = compatibleMatch ? compatibleMatch.idx : eligibleBenchIndices[0].idx;
  const playerIn = bench[subInIndex];

  const updatedLineup = lineup.map(p => {
    if (p.id === playerOut.id) {
      return {
        ...p,
        isSubstituted: true,
        substitutedMinute: minute,
        substituteInName: playerIn.name
      };
    }
    return p;
  });

  const activeSub: MatchLineupPlayer = {
    ...playerIn,
    isBench: false,
    isSubstituted: false,
    stamina: 100,
    rating: 6.2
  };

  updatedLineup.push(activeSub);
  const updatedBench = bench.filter((_, idx) => idx !== subInIndex);

  return {
    updatedLineup,
    updatedBench,
    subEvent: {
      minute,
      team: isPlayerTeam ? 'playerTeam' : 'opponentTeam',
      teamName,
      playerOut,
      playerIn: activeSub,
      reason: playerOut.stamina < 45 ? 'cansaco' : 'tatica'
    }
  };
}

/**
 * Atualiza notas ao vivo quando um gol é marcado
 */
export function updateRatingsOnGoal(
  scoringLineup: MatchLineupPlayer[],
  concedingLineup: MatchLineupPlayer[],
  scorerName: string,
  assisterName?: string
): { scoring: MatchLineupPlayer[]; conceding: MatchLineupPlayer[] } {
  const norm = (s: string) => s.replace(/"/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const findSingleId = (target?: string, excludeId?: string): string | undefined => {
    if (!target) return undefined;
    const needle = norm(target);
    if (!needle) return undefined;
    const eligible = scoringLineup.filter(p => !p.isSubstituted && p.id !== excludeId);
    const exact = eligible.find(p => norm(p.name) === needle);
    if (exact) return exact.id;
    return eligible.find(p => norm(p.name).includes(needle) || needle.includes(norm(p.name)))?.id;
  };

  const scorerId = findSingleId(scorerName);
  const assisterId = findSingleId(assisterName, scorerId);

  const scoring = scoringLineup.map(p => {
    if (p.isSubstituted) return p;
    let delta = 0.1;
    let goals = p.goals;
    let assists = p.assists;

    if (p.id === scorerId) {
      delta = 1.3;
      goals += 1;
    } else if (p.id === assisterId) {
      delta = 0.8;
      assists += 1;
    }

    return {
      ...p,
      goals,
      assists,
      rating: Math.min(10.0, Number((p.rating + delta).toFixed(1)))
    };
  });

  const conceding = concedingLineup.map(p => {
    if (p.isSubstituted) return p;
    let delta = -0.1;
    if (p.position === 'GOL' || p.position === 'ZAG') {
      delta = -0.3;
    }
    return {
      ...p,
      rating: Math.max(4.0, Number((p.rating + delta).toFixed(1)))
    };
  });

  return { scoring, conceding };
}

function clampRating(val: number): number {
  return Math.min(10.0, Math.max(4.0, Number(val.toFixed(1))));
}

function getAverageActiveOvr(lineup: MatchLineupPlayer[]): number {
  const active = lineup.filter(p => !p.isSubstituted);
  if (active.length === 0) return 68;
  return active.reduce((acc, p) => acc + p.ovr, 0) / active.length;
}

/**
 * Evolui gradualmente as notas dos atletas em campo com base em desempenho técnico,
 * desgaste físico, território/posse e solidez defensiva mesmo sem gols.
 */
export function tickLineupLiveRatings(
  homeLineup: MatchLineupPlayer[],
  awayLineup: MatchLineupPlayer[],
  context: {
    minute: number;
    homeScore: number;
    awayScore: number;
    pitchX: number;
    possession: 'home' | 'away';
  }
): { home: MatchLineupPlayer[]; away: MatchLineupPlayer[] } {
  const homeAvgOvr = getAverageActiveOvr(homeLineup);
  const awayAvgOvr = getAverageActiveOvr(awayLineup);

  const updateTeam = (
    lineup: MatchLineupPlayer[],
    oppAvgOvr: number,
    conceded: number,
    isHomeTeam: boolean
  ): MatchLineupPlayer[] => {
    const teamHasPossession =
      (isHomeTeam && context.possession === 'home') ||
      (!isHomeTeam && context.possession === 'away');
    const inAttackingHalf = isHomeTeam ? context.pitchX >= 55 : context.pitchX <= 45;
    const pinnedDeep = isHomeTeam ? context.pitchX <= 28 : context.pitchX >= 72;

    return lineup.map(p => {
      if (p.isSubstituted || p.isUserPlayer) return p;

      // ~45% dos titulares em campo oscilam em cada janela de 6 minutos
      if (Math.random() > 0.45) return p;

      const ovrEdge = Math.max(-0.18, Math.min(0.18, (p.ovr - oppAvgOvr) * 0.015));
      const fatigueDrag = p.stamina < 40 ? -0.18 : p.stamina < 55 ? -0.1 : 0;

      const isAttOrMid = ['CA', 'PE', 'PD', 'MEI', 'MC', 'VOL'].includes(p.position);
      const isDefOrGk = ['GOL', 'ZAG', 'LE', 'LD'].includes(p.position);

      let territoryBias = 0;
      if (isAttOrMid) {
        if (teamHasPossession && inAttackingHalf) territoryBias += 0.08;
        else if (pinnedDeep) territoryBias -= 0.05;
      }
      if (isDefOrGk) {
        if (conceded === 0 && context.minute >= 18) territoryBias += 0.08;
        else if (pinnedDeep && !teamHasPossession) territoryBias -= 0.04;
      }

      const meanReversion = p.rating > 7.6 ? -0.12 : p.rating < 5.8 ? 0.1 : 0;
      const totalBias = ovrEdge + fatigueDrag + territoryBias + meanReversion;

      const stepMagnitude = Math.random() < 0.28 ? 0.2 : 0.1;
      const positiveThreshold = Math.min(0.82, Math.max(0.18, 0.5 + totalBias));
      const delta = Math.random() < positiveThreshold ? stepMagnitude : -stepMagnitude;

      return {
        ...p,
        rating: clampRating(p.rating + delta)
      };
    });
  };

  return {
    home: updateTeam(homeLineup, awayAvgOvr, context.awayScore, true),
    away: updateTeam(awayLineup, homeAvgOvr, context.homeScore, false)
  };
}

function applyDeltaToFirstMatchingPlayer(
  lineup: MatchLineupPlayer[],
  delta: number,
  predicate: (p: MatchLineupPlayer) => boolean
): MatchLineupPlayer[] {
  const candidates = lineup.filter(p => !p.isSubstituted && !p.isUserPlayer && predicate(p));
  if (candidates.length === 0) return lineup;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  return lineup.map(p =>
    p.id === chosen.id ? { ...p, rating: clampRating(p.rating + delta) } : p
  );
}

/**
 * Atualiza notas em lances ambientais sem gol (defesaça de goleiro, bola na trave, desarme, controle no meio).
 */
export function updateRatingsOnAmbientEvent(
  homeLineup: MatchLineupPlayer[],
  awayLineup: MatchLineupPlayer[],
  eventText: string,
  team: 'playerTeam' | 'opponentTeam'
): { home: MatchLineupPlayer[]; away: MatchLineupPlayer[] } {
  let home = homeLineup;
  let away = awayLineup;

  const attackingIsHome = team === 'playerTeam';
  const attacking = attackingIsHome ? home : away;
  const defending = attackingIsHome ? away : home;

  let nextAttacking = attacking;
  let nextDefending = defending;
  const eventLower = eventText.toLowerCase();

  if (/(defesa|espalma|milagre|ponta dos dedos|salva)/i.test(eventText)) {
    const saveBoost = /(milagre|defesa[cç]a)/i.test(eventText) ? 0.4 : 0.3;
    nextDefending = applyDeltaToFirstMatchingPlayer(nextDefending, saveBoost, p => p.position === 'GOL');
    nextAttacking = nextAttacking.map(p => {
      if (p.isSubstituted || p.isUserPlayer) return p;
      return eventLower.includes(p.name.toLowerCase())
        ? { ...p, rating: clampRating(p.rating + 0.1) }
        : p;
    });
  } else if (/(trave|travess[aã]o|raspando|perigo|bomba)/i.test(eventText)) {
    const hasNamed = nextAttacking.some(
      p => !p.isSubstituted && !p.isUserPlayer && eventLower.includes(p.name.toLowerCase())
    );
    nextAttacking = applyDeltaToFirstMatchingPlayer(
      nextAttacking,
      0.2,
      p =>
        hasNamed
          ? eventLower.includes(p.name.toLowerCase())
          : ['CA', 'PE', 'PD', 'MEI', 'MC'].includes(p.position)
    );
    nextDefending = applyDeltaToFirstMatchingPlayer(nextDefending, -0.1, p => p.position === 'ZAG');
  } else if (/(rebate firme|interceptada|corta|desarma|bloqueia)/i.test(eventText)) {
    const defenderTeamIsHome = !attackingIsHome;
    if (defenderTeamIsHome) {
      home = applyDeltaToFirstMatchingPlayer(home, 0.2, p =>
        ['ZAG', 'VOL', 'LE', 'LD'].includes(p.position)
      );
      return { home, away };
    }
    away = applyDeltaToFirstMatchingPlayer(away, 0.2, p =>
      ['ZAG', 'VOL', 'LE', 'LD'].includes(p.position)
    );
    return { home, away };
  } else if (/(troca de passes|posse|meio-campo|invers[aã]o)/i.test(eventText)) {
    nextAttacking = applyDeltaToFirstMatchingPlayer(nextAttacking, 0.1, p =>
      ['VOL', 'MC', 'MEI'].includes(p.position)
    );
  }

  return attackingIsHome
    ? { home: nextAttacking, away: nextDefending }
    : { home: nextDefending, away: nextAttacking };
}

/**
 * Atualiza notas de goleiro, marcador e companheiro diretamente envolvidos em duelos de decisão do jogador.
 */
export function updateRatingsOnDecisionDuel(
  homeLineup: MatchLineupPlayer[],
  awayLineup: MatchLineupPlayer[],
  params: {
    impact: DecisionResolutionResult['impact'];
    success: boolean;
    ratingDelta?: number;
    oppDefName?: string;
    oppGkName?: string;
    allyName?: string;
  }
): { home: MatchLineupPlayer[]; away: MatchLineupPlayer[] } {
  if (params.impact === 'goal' || params.impact === 'assist') {
    return { home: homeLineup, away: awayLineup };
  }

  let nextHome = homeLineup;
  let nextAway = awayLineup;

  const defNeedle = params.oppDefName?.trim().toLowerCase() || '';
  const gkNeedle = params.oppGkName?.trim().toLowerCase() || '';
  const allyNeedle = params.allyName?.trim().toLowerCase() || '';
  const isUserGoalkeeper = nextHome.some(p => p.isUserPlayer && p.position === 'GOL');

  if (!params.success && params.impact === 'neutral' && !isUserGoalkeeper) {
    // Quase gol / defesa difícil valoriza o goleiro adversário ativo
    const matchedGk = nextAway.some(
      p => !p.isSubstituted && !p.isUserPlayer && p.position === 'GOL' && (!gkNeedle || p.name.toLowerCase().includes(gkNeedle) || gkNeedle.includes(p.name.toLowerCase()))
    );
    nextAway = applyDeltaToFirstMatchingPlayer(nextAway, 0.3, p =>
      matchedGk
        ? p.position === 'GOL' && (!gkNeedle || p.name.toLowerCase().includes(gkNeedle) || gkNeedle.includes(p.name.toLowerCase()))
        : p.position === 'GOL'
    );
  } else if (params.success && params.impact === 'great_play') {
    if (defNeedle) {
      nextAway = applyDeltaToFirstMatchingPlayer(
        nextAway,
        -0.2,
        p => p.name.toLowerCase().includes(defNeedle) || defNeedle.includes(p.name.toLowerCase())
      );
    }
    if (allyNeedle) {
      nextHome = applyDeltaToFirstMatchingPlayer(
        nextHome,
        0.1,
        p => p.name.toLowerCase().includes(allyNeedle) || allyNeedle.includes(p.name.toLowerCase())
      );
    }
  } else if (!params.success && params.impact === 'turnover' && defNeedle) {
    nextAway = applyDeltaToFirstMatchingPlayer(
      nextAway,
      0.2,
      p => p.name.toLowerCase().includes(defNeedle) || defNeedle.includes(p.name.toLowerCase())
    );
  }

  return { home: nextHome, away: nextAway };
}

/**
 * Cria dinamicamente um momento contextual ÚNICO, 100% influenciado pelo
 * placar atual da partida, minuto de jogo e elenco real do adversário.
 */
export function createContextualMoment(
  player: PlayerProfile,
  opponent: Club,
  minute: number,
  currentScore: { home: number; away: number },
  usedScenarioKeys: Set<string>,
  pitchState?: LivePitchState,
  lineups?: { home?: MatchLineupPlayer[]; away?: MatchLineupPlayer[] }
): MatchDecisionMoment {
  return createZoneAwareMoment(
    player,
    opponent,
    minute,
    currentScore,
    usedScenarioKeys,
    pitchState,
    lineups
  );
}

/**
 * Função mantida para compatibilidade geral caso chamada externamente
 */
export function generateMatchMoments(player: PlayerProfile, opponent: Club): MatchDecisionMoment[] {
  const used = new Set<string>();
  const dummyOdds: MatchOdds = {
    homeWinProb: 44,
    drawProb: 28,
    awayWinProb: 28,
    unpredictabilityRate: 15,
    chaosDescription: 'Normal',
    favoriteName: 'Equilíbrio',
    expectedGoalsHome: 1.2,
    expectedGoalsAway: 1.0,
    tacticalAnalysis: ''
  };
  const minutes = generateMatchMomentMinutes(dummyOdds, player);
  return minutes.map(min => createContextualMoment(player, opponent, min, { home: 0, away: 0 }, used));
}

export interface DecisionResolutionResult {
  success: boolean;
  impact: 'goal' | 'assist' | 'great_play' | 'neutral' | 'turnover' | 'yellow_card' | 'red_card' | 'clima_quente' | 'malandragem' | 'lideranca' | 'catimba' | 'reclamacao';
  title: string;
  text: string;
  cardType: 'none' | 'yellow' | 'red';
  isSentOff?: boolean;
  lockerRoomBonus?: number;
  fansBonus?: number;
  coachBonus?: number;
  boardBonus?: number;
  ratingDelta?: number;
  tagSummary?: string[];
  teammateMissed?: boolean;
  involvedTeammate?: string;
  evaluation: DecisionEvaluation;
}

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Localiza nos textos do lance o companheiro explicitamente citado (por nome completo
 * ou sobrenome/apelido único no elenco), priorizando atletas atualmente em campo.
 */
export function findNamedTeammateInTexts(
  texts: Array<string | undefined | null>,
  lineup: MatchLineupPlayer[] = []
): MatchLineupPlayer | undefined {
  const candidatesAll = lineup.filter(p => !p.isUserPlayer && p.position !== 'GOL');
  if (candidatesAll.length === 0) return undefined;

  const activePool = candidatesAll.filter(p => !p.isSubstituted);

  const findInPool = (rawText: string, pool: MatchLineupPlayer[]): MatchLineupPlayer | undefined => {
    const normText = normalizeSearchText(rawText);
    if (!normText) return undefined;

    const sortedByLen = [...pool].sort((a, b) => b.name.length - a.name.length);

    // 1. Correspondência por nome completo (mais longo primeiro para evitar colisões parciais)
    for (const p of sortedByLen) {
      const normName = normalizeSearchText(p.name.trim());
      if (!normName) continue;
      const boundaryRegex = new RegExp(`(^|[^a-z0-9])${escapeRegex(normName)}([^a-z0-9]|$)`);
      if (boundaryRegex.test(normText)) {
        return p;
      }
    }

    // 2. Correspondência por token/sobrenome único no elenco (ex.: "Roque" para "Vitor Roque")
    const tokenOwners = new Map<string, MatchLineupPlayer[]>();
    for (const p of pool) {
      const tokens = Array.from(
        new Set(
          normalizeSearchText(p.name)
            .split(/\s+/)
            .filter(t => t.length >= 4)
        )
      );
      for (const tok of tokens) {
        const owners = tokenOwners.get(tok) || [];
        owners.push(p);
        tokenOwners.set(tok, owners);
      }
    }

    const uniqueTokenEntries: Array<{ token: string; player: MatchLineupPlayer }> = [];
    for (const [token, owners] of tokenOwners.entries()) {
      if (owners.length === 1) {
        uniqueTokenEntries.push({ token, player: owners[0] });
      }
    }
    uniqueTokenEntries.sort((a, b) => b.token.length - a.token.length);

    for (const { token, player } of uniqueTokenEntries) {
      const boundaryRegex = new RegExp(`(^|[^a-z0-9])${escapeRegex(token)}([^a-z0-9]|$)`);
      if (boundaryRegex.test(normText)) {
        return player;
      }
    }

    return undefined;
  };

  for (const t of texts) {
    if (!t) continue;
    const hitActive = findInPool(t, activePool);
    if (hitActive) return hitActive;
  }

  for (const t of texts) {
    if (!t) continue;
    const hitAny = findInPool(t, candidatesAll);
    if (hitAny) return hitAny;
  }

  return undefined;
}

export function isDefensiveMatchOption(
  option: MatchDecisionOption,
  moment?: MatchDecisionMoment | null
): boolean {
  if (
    option.actionType === 'finalizacao' ||
    option.actionType === 'drible' ||
    option.actionType === 'cruzamento'
  ) {
    return false;
  }
  if (option.actionType === 'desarme' || option.actionType === 'posicionamento') {
    return true;
  }
  if (
    option.primaryStat &&
    ['marking', 'tackling', 'positioning', 'defense'].includes(option.primaryStat)
  ) {
    return true;
  }
  if (
    /(travar o chute|bloquear o chute|bloquear a finaliza|bloquear o avan[çc]o|fechar o [âa]ngulo|fechar espa[çc]o|fechar a linha de passe|fechar linha de passe|manter o bloco|proteger o funil|armadilha de press[ãa]o|compactar|bloquear a linha|conter o avan[çc]o|temporizar|pressionar a sa[íi]da|marca[çc][ãa]o cerrada|marcar |fazer a cobertura|cobertura defensiva|acompanhar o atacante|cortar o passe|interceptar|desarme|bote no ch[ãa]o)/i.test(
      option.label
    )
  ) {
    return true;
  }
  if (
    moment?.possession === 'away' &&
    option.actionType !== 'passe' &&
    option.actionType !== 'retencao' &&
    option.actionType !== 'torcida' &&
    option.actionType !== 'lideranca'
  ) {
    return true;
  }
  return false;
}

/**
 * Resolve o resultado de uma escolha do atleta considerando estilo, atributos e leitura contextual
 * Retorna título expressivo e texto de narração gerado especificamente de acordo com a decisão tomada!
 * SISTEMA NÃO-BINÁRIO REALISTA: Futebol não é apenas gol ou erro; ações como briga, malandragem,
 * catimba e reclamação trazem trade-offs de moral no vestiário, apoio da torcida e riscos de cartão!
 */
export function resolveDecision(
  player: PlayerProfile,
  option: MatchDecisionOption,
  moment?: MatchDecisionMoment | null,
  opponent?: Club | null,
  activeLineups?: { home?: MatchLineupPlayer[]; away?: MatchLineupPlayer[] },
  extraContext?: {
    livePosture?: LiveMatchPosture;
    matchWeather?: MatchWeatherType;
    microDuelBonus?: number;
    halftimeBonus?: number;
    narrativePrefix?: string;
  }
): DecisionResolutionResult {
  const res = resolveDecisionCore(player, option, moment, opponent, activeLineups, extraContext);
  const postureCfg = extraContext?.livePosture ? LIVE_POSTURE_CONFIGS[extraContext.livePosture] : undefined;
  if (postureCfg && res.success && postureCfg.ratingBonusOnSuccess > 0 && res.ratingDelta !== undefined) {
    res.ratingDelta = Number((res.ratingDelta + postureCfg.ratingBonusOnSuccess).toFixed(2));
  }
  if (extraContext?.narrativePrefix && !res.text.startsWith(extraContext.narrativePrefix)) {
    res.text = `${extraContext.narrativePrefix} ${res.text}`.trim();
  }
  return res;
}

function resolveDecisionCore(
  player: PlayerProfile,
  option: MatchDecisionOption,
  moment?: MatchDecisionMoment | null,
  opponent?: Club | null,
  activeLineups?: { home?: MatchLineupPlayer[]; away?: MatchLineupPlayer[] },
  extraContext?: {
    livePosture?: LiveMatchPosture;
    matchWeather?: MatchWeatherType;
    microDuelBonus?: number;
    halftimeBonus?: number;
  }
): DecisionResolutionResult {
  const evaluation = evaluateOptionSuitability(player, option, {
    moment,
    lineup: activeLineups?.home,
    livePosture: extraContext?.livePosture,
    matchWeather: extraContext?.matchWeather,
    microDuelBonus: extraContext?.microDuelBonus,
    halftimeBonus: extraContext?.halftimeBonus,
  });
  const roll = Math.random() * 100;
  const isSuccess = roll < evaluation.totalChance;

  const activeAway = activeLineups?.away?.filter(p => !p.isSubstituted) || [];
  const keyOppNeedle = moment?.keyOpponentPlayer?.name?.trim().toLowerCase() || '';
  const oppDefObj =
    (keyOppNeedle
      ? activeAway.find(p => p.position !== 'GOL' && p.name.toLowerCase() === keyOppNeedle) ||
        activeAway.find(p => p.position !== 'GOL' && p.name.toLowerCase().includes(keyOppNeedle)) ||
        opponent?.squad?.find(p => p.position !== 'GOL' && p.name.toLowerCase() === keyOppNeedle)
      : undefined) ||
    activeAway.find(p => p.position === 'ZAG' || p.position === 'VOL' || p.position === 'LE' || p.position === 'LD') ||
    opponent?.squad?.find(p => p.position === 'ZAG' || p.position === 'VOL' || p.position === 'LE' || p.position === 'LD');
  const oppDef = oppDefObj?.name || moment?.keyOpponentPlayer?.name || 'marcador adversário';

  const oppGkObj =
    activeAway.find(p => p.position === 'GOL') ||
    opponent?.squad?.find(p => p.position === 'GOL');
  const oppGk = oppGkObj?.name || 'goleiro rival';

  const footStr = player.preferredFoot === 'Esquerda' ? 'esquerdo' : 'direito';
  const oppName = opponent?.shortName || 'adversário';

  const postureCfg = extraContext?.livePosture ? LIVE_POSTURE_CONFIGS[extraContext.livePosture] : undefined;
  const cardRiskMod = postureCfg?.cardRiskMod || 0;

  const statText = evaluation.secondaryStatName !== evaluation.primaryStatName
    ? `${evaluation.primaryStatName} & ${evaluation.secondaryStatName}`
    : evaluation.primaryStatName;

  // ----------------------------------------------------
  // TRATAMENTO NÃO-BINÁRIO ESPECIAL 1: BRIGA / DEFESA DO COMPANHEIRO
  // ----------------------------------------------------
  if (option.actionType === 'briga') {
    const brawlRoll = Math.random() * 100;
    const redThreshold = Math.max(5, Math.min(32, 15 + cardRiskMod));
    const respectBand = Math.max(5, Math.min(32, 20 - cardRiskMod));
    const yellowCut = 100 - redThreshold - respectBand;

    if (brawlRoll < yellowCut) {
      // Confusão com cartão amarelo mútuo & respeito no vestiário
      return {
        success: true,
        impact: 'clima_quente',
        title: '[CLIMA QUENTE!] CONFUSÃO & DEFESA DO COMPANHEIRO',
        text: `Você peitou ${oppDef} sem recuar um milímetro, defendeu seu companheiro e comprou a bronca pelo grupo! O árbitro interveio na confusão e aplicou cartão amarelo para você e para ${oppDef}. O vestiário inteiro viu que você veste o manto com sangue nos olhos!`,
        cardType: 'yellow',
        lockerRoomBonus: 16,
        fansBonus: 15,
        coachBonus: 0,
        ratingDelta: +0.2,
        tagSummary: ['Moral com o Vestiário (+16%)', 'Torcida Inflamada (+15%)', 'Cartão Amarelo'],
        evaluation
      };
    } else if (brawlRoll < yellowCut + respectBand) {
      // Impôs respeito sem tomar cartão!
      return {
        success: true,
        impact: 'clima_quente',
        title: '[RESPEITO IMPOSTO!] VOCÊ IMPÔS RESPEITO SEM TOMAR CARTÃO',
        text: `Você entrou firme na confusão, protegeu seu companheiro de ${oppDef} e desarticulou a provocação com autoridade moral de verdadeiro líder! O árbitro interveio e apenas advertiu verbalmente sem punição com cartão!`,
        cardType: 'none',
        lockerRoomBonus: 18,
        fansBonus: 18,
        coachBonus: 6,
        ratingDelta: +0.4,
        tagSummary: ['Respeito Total no Vestiário (+18%)', 'Apoio da Torcida (+18%)', 'Moral com Treinador (+6%)'],
        evaluation
      };
    } else {
      // Perda de cabeça & Cartão Vermelho Direto (Expulsão!)
      return {
        success: false,
        impact: 'red_card',
        title: '[EXPULSÃO DIRETA!] CLIMA ESQUENTOU E O ÁRBITRO MOSTROU VERMELHO!',
        text: `Na confusão acalorada, ${oppDef} falou no seu ouvido e você perdeu a cabeça, desferindo um empurrão ríspido! O árbitro não teve dúvidas e puxou o CARTÃO VERMELHO direto! Você foi expulso da partida, mas a torcida na arquibancada cantou seu nome pela raça com que honrou a camisa!`,
        cardType: 'red',
        isSentOff: true,
        lockerRoomBonus: 20,
        fansBonus: 12,
        coachBonus: -10,
        ratingDelta: -0.6,
        tagSummary: ['Expulsão Direta (Vermelho)', 'Defendeu o Companheiro (+20% Vestiário)', 'Puxão de Orelha do Treinador (-10%)'],
        evaluation
      };
    }
  }

  // ----------------------------------------------------
  // TRATAMENTO NÃO-BINÁRIO ESPECIAL 2: MALANDRAGEM & COBRANÇA RÁPIDA
  // (Apenas quando a opção é de cobrança rápida/reinício surpresa;
  //  opções de cavar falta/pênalti seguem o fluxo normal por atributo)
  // ----------------------------------------------------
  const isQuickFreeKickTrick =
    option.actionType === 'malandragem' &&
    /(cobrar r[áa]pido|bola parada r[áa]pida|bater r[áa]pido|reiniciar r[áa]pido|surpreender na cobran[çc]a)/i.test(
      `${option.label} ${option.description || ''}`
    );
  if (isQuickFreeKickTrick) {
    const trickRoll = Math.random() * 100;
    const fkYellowBand = Math.max(12, Math.min(55, 30 + cardRiskMod));
    const fkSuccessCut = Math.max(35, 85 - fkYellowBand);

    if (trickRoll < fkSuccessCut) {
      // Pegou a zaga dormindo -> Criou chance de ouro
      return {
        success: true,
        impact: 'assist',
        title: '[MALANDRAGEM TÁTICA!] COBRANÇA RÁPIDA & BRECHA ENCONTRADA!',
        text: `Malandragem e inteligência pura! Você bateu a bola parada rápido antes de ${oppDef} e do ${oppName} se posicionarem, achando o atacante em velocidade na cara de ${oppGk}!`,
        cardType: 'none',
        fansBonus: 14,
        coachBonus: 8,
        ratingDelta: +0.8,
        tagSummary: ['Malandragem Tática (+14% Torcida)', 'Elogio do Treinador (+8%)'],
        evaluation
      };
    } else if (trickRoll < 85) {
      // Árbitro mandou aguardar o apito e deu cartão amarelo
      return {
        success: false,
        impact: 'yellow_card',
        title: '[CARTÃO AMARELO] ÁRBITRO EXIGIU APITO!',
        text: `Você tentou cobrar rápido para surpreender o ${oppName}, mas o árbitro já havia ordenado aguardar o apito! Ele interrompeu a jogada e aplicou cartão amarelo por reiniciar o jogo sem autorização. A torcida aplaudiu a esperteza, mas o professor cobrou disciplina.`,
        cardType: 'yellow',
        fansBonus: 6,
        coachBonus: -2,
        ratingDelta: -0.1,
        tagSummary: ['Cobrou sem Autorização (Cartão Amarelo)', 'Apoio da Torcida (+6%)'],
        evaluation
      };
    } else {
      // Árbitro apenas mandou voltar o lance
      return {
        success: true,
        impact: 'neutral',
        title: '[ARBITRAGEM] APITO PARA VOLTAR O LANCE',
        text: `O árbitro apitou no mesmo instante em que você tocou na bola, mandando voltar a cobrança para a marca exata da falta sem aplicar cartão.`,
        cardType: 'none',
        coachBonus: 2,
        ratingDelta: 0.0,
        evaluation
      };
    }
  }

  // ----------------------------------------------------
  // TRATAMENTO NÃO-BINÁRIO ESPECIAL 3: CATIMBA & RELÓGIO
  // ----------------------------------------------------
  if (option.actionType === 'catimba') {
    const clockRoll = Math.random() * 100;
    const cleanCatimbaCut = Math.max(35, Math.min(85, 65 - cardRiskMod));
    const isCornerHold =
      !option.successNarrative &&
      moment?.possession !== 'away' &&
      !/(falta t[áa]tica|matar o contra|cavar falta|retraso)/i.test(option.label);

    if (clockRoll < cleanCatimbaCut) {
      return {
        success: true,
        impact: 'catimba',
        title: isCornerHold ? '[CATIMBA DE COPERO] PRENDEU A BOLA NA BANDEIRINHA!' : '[MALANDRAGEM] JOGO ESFRIADO COM INTELIGÊNCIA!',
        text:
          option.successNarrative ||
          `Aula de futebol copeiro! Você administrou o tempo diante de ${oppDef}, quebrou o ritmo do ${oppName} e fez o relógio jogar a favor do time!`,
        cardType: 'none',
        coachBonus: 10,
        fansBonus: 8,
        lockerRoomBonus: 8,
        ratingDelta: +0.4,
        tagSummary: ['Futebol Copeiro (+10% Treinador)', 'Tempo Conquistado (+8% Torcida)'],
        evaluation
      };
    } else {
      return {
        success: false,
        impact: 'yellow_card',
        title: '[CARTÃO AMARELO] CARTÃO POR RETARDAR O JOGO',
        text:
          option.failureNarrative ||
          `Você forçou o anti-jogo para ganhar segundos contra o ${oppName}, mas o árbitro aplicou cartão amarelo.`,
        cardType: 'yellow',
        coachBonus: 6,
        fansBonus: 5,
        ratingDelta: 0.0,
        tagSummary: ['Cera Tática (+6% Treinador)', 'Cartão Amarelo'],
        evaluation
      };
    }
  }

  // ----------------------------------------------------
  // TRATAMENTO NÃO-BINÁRIO ESPECIAL 4: RECLAMAÇÃO COM O ÁRBITRO OU COLEGAS
  // ----------------------------------------------------
  if (option.actionType === 'reclamacao') {
    const isTeammateComplaint =
      !/(árbitro|arbitro|juiz|bandeirinha|cart[ãa]o)/i.test(`${option.label} ${option.description}`) &&
      /(companheiro|veterano|capricha|respeito|fui eu|deixava|cobrar|finaliza)/i.test(
        `${option.label} ${option.description}`
      );

    if (isTeammateComplaint) {
      return {
        success: true,
        impact: 'reclamacao',
        title: '[CLIMA QUENTE] COBRANÇA FORTE ENTRE COMPANHEIROS',
        text: `Você não guardou pra si e cobrou firme em campo (${option.label}). Parte da torcida gostou da sua personalidade e sangue nos olhos, mas o clima ficou carregado entre alguns colegas.`,
        cardType: 'none',
        fansBonus: 4,
        lockerRoomBonus: -6,
        coachBonus: -1,
        ratingDelta: 0.0,
        tagSummary: ['Personalidade em Campo (+4% Torcida)', 'Atrito no Vestiário (-6%)'],
        evaluation
      };
    }

    const refRoll = Math.random() * 100;
    const refSuccessCut = Math.max(35, Math.min(80, 60 - cardRiskMod));

    if (refRoll < refSuccessCut) {
      // Pressão psicológica funcionou
      return {
        success: true,
        impact: 'reclamacao',
        title: '[PRESSÃO] VOCÊ PRESSIONOU A ARBITRAGEM!',
        text: `Você chamou a responsabilidade, contestou a decisão do juiz com autoridade e incendiou o estádio! A arbitragem sentiu a pressão e amarelou o rival no lance seguinte.`,
        cardType: 'none',
        fansBonus: 12,
        lockerRoomBonus: 8,
        ratingDelta: +0.2,
        tagSummary: ['Pressão na Arbitragem (+12% Torcida)', 'Moral com o Elenco (+8%)'],
        evaluation
      };
    } else {
      // Cartão amarelo por reclamação
      return {
        success: false,
        impact: 'yellow_card',
        title: '[CARTÃO AMARELO] CARTÃO POR RECLAMAÇÃO',
        text: `O árbitro foi intransigente com a sua reclamação acalorada e sacou o cartão amarelo por desrespeito às decisões da arbitragem.`,
        cardType: 'yellow',
        fansBonus: 6,
        coachBonus: -2,
        ratingDelta: -0.1,
        tagSummary: ['Reclamação Forte (Cartão Amarelo)', 'Apoio da Torcida (+6%)'],
        evaluation
      };
    }
  }

  // ----------------------------------------------------
  // TRATAMENTO NÃO-BINÁRIO ESPECIAL 5: DIVIDIDA FIRME / RAÇA
  // ----------------------------------------------------
  if (option.actionType === 'dividida_firme' && option.successImpact !== 'goal' && option.successImpact !== 'assist') {
    const tackleRoll = Math.random() * 100;
    const cleanTackleCut = Math.max(35, Math.min(80, 60 - cardRiskMod));

    if (tackleRoll < cleanTackleCut) {
      return {
        success: true,
        impact: 'great_play',
        title: '[RAÇA PURA!] CARRINHO LIMPO NA BOLA!',
        text:
          option.successNarrative ||
          `Entrada duríssima, mas 100% na bola! Você travou o contragolpe perigoso de ${oppDef} e o estádio inteiro veio abaixo cantando seu nome!`,
        cardType: 'none',
        fansBonus: 15,
        lockerRoomBonus: 10,
        coachBonus: 8,
        ratingDelta: +0.5,
        tagSummary: ['Carrinho Perfeito (+15% Torcida)', 'Raça e Vestiário (+10%)'],
        evaluation
      };
    } else {
      return {
        success: false,
        impact: 'yellow_card',
        title: '[CARTÃO AMARELO] FALTA TÁTICA & CARTÃO',
        text:
          option.failureNarrative ||
          `Você chegou firme demais para matar o contragolpe e cometeu falta dura em ${oppDef}. O árbitro aplicou o cartão amarelo tático necessário para estancar o perigo.`,
        cardType: 'yellow',
        fansBonus: 8,
        lockerRoomBonus: 6,
        coachBonus: 5,
        ratingDelta: +0.1,
        tagSummary: ['Falta Tática Necessária (Cartão Amarelo)', 'Apoio da Torcida (+8%)'],
        evaluation
      };
    }
  }

  // ----------------------------------------------------
  // TRATAMENTO EXCLUSIVO DO GOLEIRO (DEFESAS, PÊNALTIS, SAÍDAS E GOLS SOFRIDOS)
  // ----------------------------------------------------
  const isGkDefensiveStat = ['reflexes', 'oneOnOne', 'handling', 'aerialReach', 'positioning', 'anticipation', 'agility', 'bravery', 'concentration'].includes(
    option.primaryStat || ''
  );
  const isGkDefensivePlay =
    player.position === 'GOL' &&
    (isGkDefensiveStat || (moment?.possession === 'away' && option.actionType !== 'passe' && option.actionType !== 'retencao'));

  if (isGkDefensivePlay) {
    const isPenaltyMoment = /p[eê]nalti|marca da cal/i.test(`${moment?.contextTitle || ''} ${moment?.situationText || ''}`);
    if (isSuccess) {
      return {
        success: true,
        impact: 'great_play',
        title: isPenaltyMoment ? '[MILAGRE!] PÊNALTI DEFENDIDO!' : '[DEFESAÇA!] MILAGRE DEBAIXO DAS TRAVES!',
        text:
          option.successNarrative ||
          (isPenaltyMoment
            ? `MILAGRE HISTÓRICO! Você acertou o canto da cobrança e segurou o pênalti pelo ${player.currentClub}!`
            : `DEFESA MONUMENTAL! Com ${statText} (${evaluation.effectiveStat}), você evitou o gol certo do ${oppName}!`),
        cardType: 'none',
        fansBonus: isPenaltyMoment ? 16 : 8,
        coachBonus: isPenaltyMoment ? 10 : 6,
        lockerRoomBonus: isPenaltyMoment ? 8 : 3,
        ratingDelta: isPenaltyMoment ? 1.0 : 0.55,
        evaluation
      };
    }

    const gkMissMargin = roll - evaluation.totalChance;
    if (gkMissMargin < 12) {
      return {
        success: false,
        impact: 'neutral',
        title: '[NA TRAVE!] SALVO PELO TRAVESSÃO!',
        text: `Por centímetros! Você fechou o ângulo do ataque do ${oppName} e a finalização explodiu no travessão saindo pela linha de fundo!`,
        cardType: 'none',
        fansBonus: 1,
        coachBonus: 0,
        lockerRoomBonus: 0,
        ratingDelta: 0.0,
        evaluation
      };
    }

    return {
      success: false,
      impact: 'turnover',
      title: '[GOL SOFRIDO] BOLA NO FUNDO DA REDE!',
      text:
        option.failureNarrative ||
        `Apesar da tentativa de defesa, o ataque do ${oppName} finalizou no canto sem alcance e ampliou no placar.`,
      cardType: 'none',
      fansBonus: -2,
      coachBonus: -2,
      lockerRoomBonus: 0,
      ratingDelta: -0.4,
      evaluation
    };
  }

  // ----------------------------------------------------
  // TRATAMENTO NÃO-BINÁRIO ESPECIAL 6: LIDERANÇA
  // ----------------------------------------------------
  if (option.actionType === 'lideranca') {
    return {
      success: true,
      impact: 'lideranca',
      title: '[LIDERANÇA] POSTURA DE CAPITÃO & COMANDO',
      text:
        option.successNarrative ||
        `Com frieza e discernimento de líder, você organizou a equipe, acalmou os companheiros mais exaltados e orientou a postura tática da equipe em campo.`,
      cardType: 'none',
      coachBonus: 9,
      lockerRoomBonus: 12,
      boardBonus: 5,
      fansBonus: 4,
      ratingDelta: +0.4,
      tagSummary: ['Espírito de Liderança (+9% Treinador)', 'Respeito do Vestiário (+12%)'],
      evaluation
    };
  }

  // ----------------------------------------------------
  // AÇÕES TÉCNICAS (FINALIZAÇÃO, PASSE, DRIBLE, CRUZAMENTO)
  // ----------------------------------------------------
  if (isSuccess) {
    let impact: 'goal' | 'assist' | 'great_play' = 'great_play';
    let title = '[PASSE] JOGADA CONCLUÍDA COM SUCESSO!';
    let text = option.successNarrative || '';
    let ratingDelta = 0.4;
    let teammateMissed = false;
    let involvedTeammate: string | undefined;

    const isDefensiveAction = isDefensiveMatchOption(option, moment);

    const labelLower = option.label.toLowerCase();
    const narrativeLower = (option.successNarrative || '').toLowerCase();

    const isGoalOutcome =
      (!isDefensiveAction || option.successImpact === 'goal') &&
      (option.successImpact === 'goal' ||
        (option.successImpact === undefined &&
          (option.actionType === 'finalizacao' ||
            narrativeLower.includes('[gol!]') ||
            option.id.includes('shoot') ||
            option.id.includes('volley') ||
            option.id.includes('first_time') ||
            option.id.includes('curl'))));

    const isAssistOutcome =
      (!isDefensiveAction || (option.actionType === 'desarme' && option.successImpact === 'assist')) &&
      (option.successImpact === 'assist' ||
        (option.successImpact === undefined &&
          !isGoalOutcome &&
          (narrativeLower.includes('[assistência]') ||
            ((option.actionType === 'passe' || option.actionType === 'cruzamento') &&
              !narrativeLower.includes('[desarme]') &&
              !narrativeLower.includes('[passe]') &&
              !option.id.includes('safe') &&
              !option.id.includes('clear') &&
              !option.id.includes('back') &&
              !option.id.includes('throw') &&
              !labelLower.includes('linha de passe')))));

    if (isGoalOutcome) {
      impact = 'goal';
      title = '[GOL!] GOLAÇO INDEFENSÁVEL!';
      ratingDelta = 1.2;
      const looksLikeGoal =
        narrativeLower.includes('[gol!]') ||
        narrativeLower.includes('gol') ||
        narrativeLower.includes('rede') ||
        narrativeLower.includes('gaveta') ||
        narrativeLower.includes('ângulo');
      if (!text || !looksLikeGoal) {
        text = `[GOL!] Execução perfeita de ${option.label}! Você bateu com extrema categoria no pé ${footStr}, tirando completamente do alcance de ${oppGk} e estufando as redes! (${statText}: ${evaluation.effectiveStat})`;
      }
    } else if (isAssistOutcome) {
      const isQuickRestart = /r[áa]pid[ao]|cobran[cç]a r[áa]pida|bater .* r[áa]pido/i.test(labelLower);
      const isEnsaiadaBoost = /(jogada ensaiada|abrir o [âa]ngulo|deixar.*bater|rolar.*para|preparar.*para)/i.test(
        `${option.label} ${option.description}`
      );
      const activeHomePool = (activeLineups?.home || []).filter(
        p => !p.isSubstituted && !p.isUserPlayer && p.position !== 'GOL'
      );
      const namedMate = findNamedTeammateInTexts(
        [option.label, option.successNarrative, option.description, moment?.situationText],
        activeLineups?.home || []
      );
      const finisherMate =
        namedMate ||
        activeHomePool.find(p => p.position === 'CA') ||
        activeHomePool.find(p => p.position === 'PE' || p.position === 'PD') ||
        activeHomePool.find(p => p.position === 'MEI') ||
        activeHomePool[0];
      const teammateName = finisherMate?.name || 'seu companheiro';

      const baseConv = isQuickRestart ? 0.35 : isEnsaiadaBoost ? 0.72 : 0.64;
      const ovrMod = finisherMate ? Math.max(-0.10, Math.min(0.10, (finisherMate.ovr - 73) * 0.012)) : 0;
      const ratingMod = finisherMate
        ? finisherMate.rating >= 7.2
          ? 0.04
          : finisherMate.rating <= 6.1
          ? -0.06
          : 0
        : 0;
      const fatigueMod = finisherMate && finisherMate.stamina < 48 ? -0.06 : 0;
      const goalConversionProb = Math.min(0.84, Math.max(0.22, baseConv + ovrMod + ratingMod + fatigueMod));

      if (Math.random() < goalConversionProb) {
        impact = 'assist';
        title = '[ASSISTÊNCIA] ASSISTÊNCIA DE CRAQUE!';
        ratingDelta = 0.8;
        involvedTeammate = teammateName;
        if (!text) {
          text = `[ASSISTÊNCIA] Visão periférica de alto nível! Ao optar por ${option.label}, você achou a brecha perfeita e serviu ${teammateName} limpo na cara do gol! (${statText}: ${evaluation.effectiveStat})`;
        }
      } else {
        impact = 'great_play';
        teammateMissed = true;
        involvedTeammate = teammateName;
        title = isEnsaiadaBoost
          ? '[COBRANÇA NA BARREIRA / PARA FORA!] CHANCE DESPERDIÇADA'
          : isQuickRestart
          ? 'JOGADA SURPRESA PERIGOSA!'
          : '[CHANCE CRIADA!] COMPANHEIRO DESPERDIÇOU!';
        ratingDelta = 0.35;
        const missedBadly = Math.random() < 0.48;
        text = isQuickRestart
          ? `A cobrança rápida pegou a defesa do ${oppName} desprevenida, mas ${teammateName} parou na defesa no reflexo de ${oppGk}!`
          : missedBadly
          ? isEnsaiadaBoost
            ? `Você executou a jogada ensaiada perfeita abrindo o ângulo, mas ${teammateName} pegou embaixo demais e isolou por cima da meta de ${oppGk}!`
            : `${teammateName} recebeu sua bola açucarada na cara do gol, mas pegou torto na finalização e isolou por cima da meta de ${oppGk}!`
          : isEnsaiadaBoost
          ? `Você executou a jogada ensaiada no tempo certo, ${teammateName} soltou a bomba na falta, mas ${oppGk} salvou e deu rebote na área!`
          : `Passe milimétrico deixando ${teammateName} em ótima condição, mas ${oppGk} salvou no reflexo e a bola voltou viva perto da área!`;
      }
    } else if (isDefensiveAction) {
      impact = 'great_play';
      const isTackleMove =
        option.actionType === 'desarme' ||
        labelLower.includes('desarme') ||
        labelLower.includes('carrinho');
      title = isTackleMove
        ? '[DESARME] DESARME MONUMENTAL!'
        : '[DEFESA] MARCAÇÃO & BLOQUEIO IMPECÁVEL!';
      ratingDelta = 0.45;
      if (!text) {
        text = isTackleMove
          ? `[DESARME] Tempo de bola impecável! Você aplicou ${option.label} no segundo exato, tomou a bola limpa de ${oppDef} e frustrou o ataque rival sob aplausos!`
          : `[DEFESA] Leitura defensiva de alto nível! Você executou ${option.label} no tempo exato, travou o avanço do ${oppName} e neutralizou o perigo sob aplausos!`;
      }
    } else if (
      option.actionType === 'drible' ||
      option.id.includes('dribble') ||
      labelLower.includes('drible') ||
      labelLower.includes('finta') ||
      labelLower.includes('corte') ||
      labelLower.includes('arrancada')
    ) {
      impact = 'great_play';
      title = '[PRESSÃO] DRIBLE DESCONCERTANTE!';
      ratingDelta = 0.5;
      if (!text) {
        text = `[PRESSÃO] Habilidade pura em campo! Você executou ${option.label}, deixou ${oppDef} rodando no chão e incendiou o estádio com seu estilo ${player.playStyleName}!`;
      }
    } else if (option.actionType === 'torcida') {
      impact = 'great_play';
      title = '[PRESSÃO] ARQUIBANCADA EM FESTA!';
      ratingDelta = 0.3;
      if (!text) {
        text = `[PRESSÃO] A torcida atendeu ao seu chamado! As arquibancadas explodiram em festa e empurraram o time com uma energia contagiante!`;
      }
    } else if (
      option.actionType === 'malandragem' ||
      /(cavar.*falta|forçar falta|falta frontal|cavar p[eê]nalti|esperar o carrinho)/i.test(labelLower)
    ) {
      impact = 'great_play';
      const isPenaltyDraw = /p[eê]nalti/i.test(labelLower);
      title = isPenaltyDraw ? '[PÊNALTI SOFRIDO!] FALTA NA ÁREA!' : '[FALTA CAVADA!] INFRAÇÃO CONQUISTADA!';
      ratingDelta = isPenaltyDraw ? 0.5 : 0.35;
      if (!text) {
        text = `Malandragem e leitura de corpo! Você protegeu diante de ${oppDef}, forçou o contato e o árbitro marcou a infração para o ${player.currentClub}!`;
      }
    } else {
      impact = 'great_play';
      title = '[PASSE] INTELIGÊNCIA TÁTICA!';
      ratingDelta = 0.3;
      if (!text) {
        text = `[PASSE] Decisão madura e eficiente! Ao escolher ${option.label}, você superou a pressão de ${oppDef} e manteve a equipe no comando da jogada (${statText}: ${evaluation.effectiveStat}).`;
      }
    }

    return {
      success: true,
      impact,
      title,
      text,
      cardType: 'none',
      fansBonus: option.fansBonus || 4,
      coachBonus: option.coachBonus || 4,
      lockerRoomBonus: option.teammatesBonus || 0,
      boardBonus: option.boardBonus || 0,
      ratingDelta,
      teammateMissed,
      involvedTeammate,
      evaluation
    };
  } else {
    // FALHA TÉCNICA ESPECÍFICA (NUNCA TÍTULO GENÉRICO EM BRIGAS OU CATIMBAS)
    let impact: 'turnover' | 'yellow_card' | 'neutral' = 'turnover';
    let title = '[BLOQUEADO] LANCE TRAVADO!';
    let text = option.failureNarrative || '';
    let cardType: 'none' | 'yellow' | 'red' = 'none';
    let ratingDelta = -0.3;

    const missMargin = roll - evaluation.totalChance;
    const labelLower = option.label.toLowerCase();
    const isDefensiveAction = isDefensiveMatchOption(option, moment);

    const isDrawingFoul =
      option.actionType !== 'finalizacao' &&
      (labelLower.includes('cavar') ||
        labelLower.includes('cava') ||
        labelLower.includes('sofrer falta') ||
        labelLower.includes('ganhar falta'));

    const isTeammateFreeKickReboundFail =
      option.id === 'chain_vet_rebound' ||
      /(ceder a batida|pegar o rebote|sem sobra na [áa]rea)/i.test(`${option.label} ${text}`);

    const isTeammateFreeKickWallFail =
      option.id === 'chain_vet_ensaiada' ||
      /finaliza[çc][ãa]o dele explodiu na barreira/i.test(`${option.label} ${text}`);

    if (isTeammateFreeKickReboundFail) {
      impact = 'neutral';
      cardType = 'none';
      ratingDelta = 0.0;
      title = '[SEM REBOTE] COBRANÇA SEM SOBRA NA ÁREA';
      if (!text) {
        text = `Você se infiltrou bem na área esperando o rebote de ${oppGk}, mas a batida não deu sobra.`;
      }
    } else if (isTeammateFreeKickWallFail) {
      impact = 'neutral';
      cardType = 'none';
      ratingDelta = 0.0;
      title = '[NA BARREIRA] COBRANÇA BLOQUEADA';
      if (!text) {
        text = `Você abriu bem o ângulo na jogada ensaiada, mas a cobrança parou na barreira do ${oppName}.`;
      }
    } else if (isDrawingFoul) {
      impact = 'turnover';
      cardType = 'none';
      ratingDelta = -0.1;
      title = '[ARBITRAGEM] ÁRBITRO MANDOU SEGUIR!';
      if (!text) {
        text = `[ARBITRAGEM] Você tentou ${option.label}, mas o marcador ${oppDef} foi frio, tocou apenas na bola e o juiz mandou o jogo seguir sem marcar infração!`;
      }
    } else if (
      option.actionType === 'desarme' ||
      option.id.includes('tackle') ||
      labelLower.includes('carrinho') ||
      labelLower.includes('falta tática') ||
      labelLower.includes('matar o contra-ataque')
    ) {
      const avoidCardWithDiscipline = cardRiskMod < 0 && Math.random() * 100 < Math.abs(cardRiskMod) * 8;
      if (avoidCardWithDiscipline) {
        impact = 'turnover';
        cardType = 'none';
        title = '[FALTA] FALTA PARADA SEM CARTÃO';
        if (!text) {
          text = `[FALTA] Você chegou firme na cobertura ao tentar ${option.label}, parou a jogada do ${oppName}, mas o jogo simples evitou o cartão e o juiz deu apenas advertência verbal.`;
        }
      } else {
        impact = 'yellow_card';
        cardType = 'yellow';
        title = '[CARTÃO AMARELO] FALTA & CARTÃO AMARELO!';
        if (!text) {
          text = `[FALTA] Na tentativa de ${option.label}, você chegou uma fração de segundo atrasado no combate e atingiu o marcador rival por baixo. O árbitro parou a jogada e aplicou cartão amarelo.`;
        }
      }
    } else if (
      cardRiskMod > 0 &&
      (option.actionType === 'drible' || option.actionType === 'retencao' || isDefensiveAction) &&
      missMargin >= 12 &&
      Math.random() * 100 < cardRiskMod * 1.8
    ) {
      impact = 'yellow_card';
      cardType = 'yellow';
      ratingDelta = -0.3;
      title = '[CARTÃO AMARELO] PROVOCAÇÃO EXCESSIVA PUNIDA!';
      text = `Na tentativa de ${option.label} sob postura provocativa, você deixou o braço no contato com ${oppDef} e o árbitro não hesitou em mostrar o cartão amarelo.`;
    } else if (isDefensiveAction) {
      impact = 'turnover';
      cardType = 'none';
      ratingDelta = -0.3;
      title = '[MARCAÇÃO SUPERADA] ATACANTE RIVAL LEVA A MELHOR!';
      if (!text) {
        text = `Na tentativa de ${option.label}, o ataque do ${oppName} deu um corte seco, escapou da sua marcação e encontrou espaço perigoso perto da área!`;
      }
    } else if (
      option.actionType === 'finalizacao' ||
      /(chutar|finalizar|voleio|bomba|bicicleta|cavadinha|por cobertura|chute colocado|chute cruzado|chute forte|cobran[çc]a de falta|cobran[çc]a direta|bater .* falta)/i.test(
        labelLower
      )
    ) {
      const isBadMissNarrative = /(isolou|arquibancada|muito longe|por cima longe|pegou mal|furou|mascou|travou na barreira|explodiu na barreira|na barreira|errou feio|fraco nas m[ãa]os|sem dire[çc][ãa]o|desperdi[çc]ou)/i.test(text);
      const isBadMiss = isBadMissNarrative || missMargin >= 24;

      if (isBadMiss) {
        impact = 'turnover';
        ratingDelta = -0.3;
        title = '[PRA FORA] FINALIZAÇÃO DESPERDIÇADA!';
        if (!isBadMissNarrative) {
          text = option.primaryStat === 'freeKicks'
            ? `Você pegou embaixo demais na bola parada e isolou a cobrança por cima da meta de ${oppGk}!`
            : `Você pegou torto na bola ao tentar ${option.label} e isolou a finalização longe do gol de ${oppGk}!`;
        }
      } else {
        impact = 'neutral';
        ratingDelta = 0.1;
        title = '[DEFESA] QUASE O GOL!';
        if (!text) {
          text = `[DEFESA] Você arriscou ${option.label}, obrigando ${oppGk} a se esticar todo enquanto a bola raspou a trave por centímetros!`;
        }
      }
    } else if (
      option.actionType === 'passe' ||
      option.actionType === 'cruzamento' ||
      (labelLower.includes('passe') && !labelLower.includes('linha de passe')) ||
      labelLower.includes('enfiada') ||
      labelLower.includes('cruzamento')
    ) {
      ratingDelta = -0.2;
      title = '[INTERCEPTADO] PASSE CORTADO PELA ZAGA!';
      if (!text) {
        text = `[INTERCEPTADO] A intenção de ${option.label} foi excelente, mas a zaga do ${oppName} leu o movimento de corpo e cortou a trajetória da bola antes do seu companheiro dominar.`;
      }
    } else if (
      option.actionType === 'drible' ||
      labelLower.includes('drible') ||
      labelLower.includes('vaca') ||
      labelLower.includes('finta')
    ) {
      title = '[DESARME] COMBATIDO NO DUELO!';
      if (!text) {
        text = `[DESARME] Você tentou ${option.label}, mas ${oppDef} usou o porte físico, fechou o ângulo de passagem e conseguiu recuperar a posse de bola.`;
      }
    } else {
      title = '[BLOQUEADO] JOGADA NEUTRALIZADA!';
      if (!text) {
        text = `[BLOQUEADO] Ao tentar ${option.label}, a marcação do ${oppName} dobrou com velocidade e conseguiu travar o lance na risca da grande área.`;
      }
    }

    return {
      success: false,
      impact,
      title,
      text,
      cardType,
      fansBonus: ratingDelta >= 0 ? 2 : 0,
      coachBonus: ratingDelta >= 0 ? 1 : 0,
      lockerRoomBonus: 0,
      boardBonus: 0,
      ratingDelta,
      evaluation
    };
  }
}

