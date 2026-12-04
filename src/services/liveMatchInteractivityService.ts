import {
  CoachPersonality,
  LiveMatchPosture,
  MatchDecisionMoment,
  MatchDecisionOption,
  PlayerProfile,
} from '../types';

export interface LivePostureConfig {
  id: LiveMatchPosture;
  label: string;
  shortTag: string;
  effectHint: string;
  staminaDrainMult: number;
  cardRiskMod: number; // Modificador de chance de cartão (%)
  ratingBonusOnSuccess: number;
  getChanceDelta: (option: MatchDecisionOption) => number;
}

export const LIVE_POSTURE_CONFIGS: Record<LiveMatchPosture, LivePostureConfig> = {
  equilibrado: {
    id: 'equilibrado',
    label: 'Equilibrado',
    shortTag: 'Padrão',
    effectHint: 'Sem modificadores extremos; leitura natural do jogo.',
    staminaDrainMult: 1.0,
    cardRiskMod: 0,
    ratingBonusOnSuccess: 0,
    getChanceDelta: () => 0,
  },
  jogar_simples: {
    id: 'jogar_simples',
    label: 'Jogar Simples',
    shortTag: '+Passe / Segurar',
    effectHint: '+8% em passes e retenção; -6% em dribles e chutes arriscados; consome menos fôlego.',
    staminaDrainMult: 0.85,
    cardRiskMod: -4,
    ratingBonusOnSuccess: 0,
    getChanceDelta: opt => {
      if (opt.actionType === 'passe' || opt.actionType === 'retencao' || opt.actionType === 'posicionamento') {
        return 8;
      }
      if (opt.actionType === 'drible' || (opt.actionType === 'finalizacao' && opt.risk === 'alto')) {
        return -6;
      }
      return 0;
    },
  },
  chamar_responsa: {
    id: 'chamar_responsa',
    label: 'Chamar a Responsa',
    shortTag: '+Ousadia & Nota',
    effectHint: '+6% em chutes e dribles; +0.15 extra na nota ao acertar; consome +15% energia.',
    staminaDrainMult: 1.15,
    cardRiskMod: 2,
    ratingBonusOnSuccess: 0.15,
    getChanceDelta: opt => {
      if (opt.actionType === 'finalizacao' || opt.actionType === 'drible' || opt.actionType === 'cruzamento') {
        return 6;
      }
      return 0;
    },
  },
  provocar_marcador: {
    id: 'provocar_marcador',
    label: 'Provocar Marcador',
    shortTag: 'Pilhar Rival',
    effectHint: '+6% em dribles, faltas cavadas e divididas; aumenta calor com rival e risco de cartão.',
    staminaDrainMult: 1.08,
    cardRiskMod: 10,
    ratingBonusOnSuccess: 0.05,
    getChanceDelta: opt => {
      if (
        opt.actionType === 'drible' ||
        opt.actionType === 'malandragem' ||
        opt.actionType === 'catimba' ||
        opt.actionType === 'dividida_firme'
      ) {
        return 6;
      }
      return 0;
    },
  },
  poupar_folego: {
    id: 'poupar_folego',
    label: 'Poupar Fôlego',
    shortTag: '-Desgaste',
    effectHint: 'Reduz em 35% o desgaste físico em campo, porém -5% em ações de alta intensidade.',
    staminaDrainMult: 0.65,
    cardRiskMod: -3,
    ratingBonusOnSuccess: 0,
    getChanceDelta: opt => {
      if (opt.risk === 'alto' || opt.actionType === 'desarme' || opt.actionType === 'dividida_firme') {
        return -5;
      }
      return 2;
    },
  },
};

export interface HalftimeTalkOption {
  id: string;
  label: string;
  description: string;
  newPosture: LiveMatchPosture;
  energyDelta: number;
  secondHalfBonus: number;
  extraMomentMin?: number;
  coachDelta: number;
  fansDelta: number;
  reactionQuote: string;
}

export interface HalftimeTalkData {
  moodTag: string;
  coachSpeech: string;
  options: HalftimeTalkOption[];
}

/**
 * Gera conversa interativa de Intervalo (45') reagindo ao placar real, nota e personalidade do técnico.
 */
export function buildHalftimeTalk(params: {
  player: PlayerProfile;
  opponentShortName: string;
  coachName: string;
  coachPersonality: CoachPersonality;
  score: { home: number; away: number };
  liveRating: number;
  liveEnergy: number;
  weatherLabel: string;
}): HalftimeTalkData {
  const { player, opponentShortName, coachName, coachPersonality, score, liveRating, liveEnergy, weatherLabel } = params;
  const diff = score.home - score.away;
  const lowEnergy = liveEnergy < 62;
  const struggling = liveRating < 6.3;

  let moodTag = 'Intervalo Equilibrado';
  let coachSpeech = '';

  if (diff < 0) {
    moodTag = `Atrás no Placar (${score.home}×${score.away})`;
    coachSpeech =
      coachPersonality.id === 'disciplinador_tatico'
        ? `"${coachName}: 'Faltou intensidade contra o ${opponentShortName}! ${struggling ? `${player.surname}, precisa acordar na marcação e caprichar no toque!` : 'Quero resposta imediata nos primeiros 15 minutos!'}'"`
        : coachPersonality.id === 'relacional_paizao'
        ? `"${coachName}: 'Cabeça erguida, rapaziada! Dá pra virar fácil contra o ${opponentShortName}. ${player.surname}, pega a bola e vai pra cima sem medo!'"`
        : `"${coachName}: 'Estamos perdendo os duelos no meio. ${player.surname}, observe os espaços e mude sua postura para o 2º tempo.'"`;
  } else if (diff > 0) {
    moodTag = `Vencendo (${score.home}×${score.away})`;
    coachSpeech = `"${coachName}: 'Bom primeiro tempo em cima do ${opponentShortName}, mas nada ganho! ${lowEnergy ? `${player.surname}, controla seu gás (${liveEnergy}%).` : 'Quero inteligência pra matar o jogo!'}'"`;
  } else {
    moodTag = `Empate Aberto (${score.home}×${score.away})`;
    coachSpeech = `"${coachName}: 'Jogo amarrado com o ${opponentShortName} (${weatherLabel}). ${player.surname}, sua nota parcial é ${liveRating.toFixed(1)} — como você quer encarar os 45 minutos finais?'"`;
  }

  const options: HalftimeTalkOption[] = [
    {
      id: 'ht_rally_attack',
      label: 'Chamar a responsabilidade e pedir o time pra cima no 2º tempo',
      description: 'Assumir postura agressiva buscando lances decisivos nos minutos finais.',
      newPosture: 'chamar_responsa',
      energyDelta: -3,
      secondHalfBonus: 5,
      extraMomentMin: 76,
      coachDelta: coachPersonality.id === 'desenvolvedor_base' || coachPersonality.id === 'relacional_paizao' ? 4 : 2,
      fansDelta: 4,
      reactionQuote: `"É essa fome que eu quero ver em campo, ${player.surname}! Vai decidir pra gente!"`,
    },
    {
      id: 'ht_tactical_discipline',
      label: 'Garantir entrega tática e jogo simples conforme a prancheta',
      description: 'Ajustar posicionamento e priorizar passes seguros na volta do intervalo.',
      newPosture: 'jogar_simples',
      energyDelta: 4,
      secondHalfBonus: 4,
      coachDelta: coachPersonality.id === 'disciplinador_tatico' || coachPersonality.id === 'doutrinador_autoral' ? 5 : 3,
      fansDelta: 0,
      reactionQuote: `"Perfeito, ${player.surname}! Disciplina tática ganha campeonato!"`,
    },
    {
      id: 'ht_hunt_rival',
      label: 'Sugerir explorar as costas do marcador e provocar a zaga rival',
      description: 'Mudar a postura para cavar faltas/cartões e tirar o marcador do sério.',
      newPosture: 'provocar_marcador',
      energyDelta: -2,
      secondHalfBonus: 4,
      extraMomentMin: 68,
      coachDelta: coachPersonality.id === 'estrategista_competitivo' ? 4 : 1,
      fansDelta: 3,
      reactionQuote: `"Boa leitura, ${player.surname}! Vai pra cima do marcador que ele já está amarelado na mente!"`,
    },
    {
      id: 'ht_manage_stamina',
      label: lowEnergy
        ? `Dosar o fôlego no sacrifício (${liveEnergy}% energia) sem sair do jogo`
        : 'Controlar o ritmo e se guardar para a reta final',
      description: 'Recuperar fôlego no vestiário e atuar dosando sprints até os 90 minutos.',
      newPosture: 'poupar_folego',
      energyDelta: 9,
      secondHalfBonus: 2,
      coachDelta: 2,
      fansDelta: 0,
      reactionQuote: `"Inteligente, ${player.surname}. Precisamos de você inteiro até o apito final."`,
    },
  ];

  return {
    moodTag,
    coachSpeech,
    options,
  };
}

export interface MicroDuelContext {
  kind: 'penalty_kick' | 'free_kick' | 'one_on_one' | 'gk_save';
  title: string;
  subtitle: string;
  isGoalkeeperDuel: boolean;
  option: MatchDecisionOption;
}

export function shouldTriggerMicroDuel(
  option: MatchDecisionOption,
  moment: MatchDecisionMoment,
  player: PlayerProfile
): MicroDuelContext | null {
  const combined = `${moment.contextTitle || ''} ${moment.situationText} ${option.label}`;

  if (player.position === 'GOL') {
    const blockedGkActions = ['passe', 'retencao', 'lideranca', 'catimba', 'briga', 'reclamacao'];
    const isGkBigSave =
      /p[eê]nalti|1x1|cara a cara|bomba.*ângulo|defesa/i.test(combined) &&
      !blockedGkActions.includes(option.actionType);
    if (!isGkBigSave) return null;
    return {
      kind: 'gk_save',
      title: /p[eê]nalti/i.test(combined) ? 'Duelo de Pênalti · Escolha o Canto!' : 'Mano a Mano na Meta · Salte Agora!',
      subtitle: 'Defina o canto da queda e o tipo de intervenção.',
      isGoalkeeperDuel: true,
      option,
    };
  }

  const isActualPenaltyKick =
    option.actionType === 'finalizacao' &&
    (/cobrar.*p[eê]nalti|bater.*p[eê]nalti|p[eê]nalti decisivo|bater na marca da cal/i.test(combined) ||
      (/p[eê]nalti/i.test(moment.contextTitle || '') && !/marca do p[eê]nalti|pediu p[eê]nalti/i.test(combined)));

  if (isActualPenaltyKick) {
    return {
      kind: 'penalty_kick',
      title: 'Cobrança de Pênalti · Decida o Canto e o Estilo!',
      subtitle: 'Escolha onde bater e como pegar na bola contra o goleiro.',
      isGoalkeeperDuel: false,
      option,
    };
  }

  if (
    option.actionType === 'finalizacao' &&
    (option.primaryStat === 'freeKicks' || /cobran[çc]a de falta|cobran[çc]a direta|bater .* falta/i.test(option.label))
  ) {
    return {
      kind: 'free_kick',
      title: 'Falta Frontal · Ajuste a Batida!',
      subtitle: 'Escolha o canto da barreira e a técnica da cobrança.',
      isGoalkeeperDuel: false,
      option,
    };
  }

  if (
    option.actionType === 'finalizacao' &&
    (moment.zoneId === 'attacking_box' || /cara a cara|mano a mano|sai livre|cavadinha|placed|bomba/i.test(combined))
  ) {
    return {
      kind: 'one_on_one',
      title: 'Cara a Cara Decisivo!',
      subtitle: 'Escolha rapidamente o canto e o estilo da finalização.',
      isGoalkeeperDuel: false,
      option,
    };
  }

  return null;
}

export type DuelCorner = 'left' | 'center' | 'right';
export type DuelStyle = 'placed' | 'power' | 'chip';

export function resolveMicroDuel(params: {
  duel: MicroDuelContext;
  corner: DuelCorner;
  style: DuelStyle;
  player: PlayerProfile;
  gkOvr: number;
  seed: number;
}): {
  chanceDelta: number;
  gkCorner: DuelCorner;
  outsmarted: boolean;
  narrativePrefix: string;
} {
  const { duel, corner, style, player, gkOvr, seed } = params;
  const corners: DuelCorner[] = ['left', 'center', 'right'];
  const gkCorner = corners[Math.abs(seed * 17 + (gkOvr || 72)) % 3];

  const cornerLabels: Record<DuelCorner, string> = {
    left: 'canto esquerdo',
    center: 'meio do gol',
    right: 'canto direito',
  };
  const styleLabels: Record<DuelStyle, string> = {
    placed: duel.isGoalkeeperDuel ? 'encaixe firme' : 'chute colocado',
    power: duel.isGoalkeeperDuel ? 'espalmada explosiva' : 'bomba no alto',
    chip: duel.isGoalkeeperDuel ? 'leitura fria esperando o toque' : 'cavadinha sutil',
  };

  if (duel.isGoalkeeperDuel) {
    const guessedRight = corner === gkCorner;
    const bonus = guessedRight ? 13 : -7;
    return {
      chanceDelta: bonus,
      gkCorner,
      outsmarted: guessedRight,
      narrativePrefix: guessedRight
        ? `Leitura perfeita no ${cornerLabels[corner]} com ${styleLabels[style]}!`
        : `O batedor mandou no ${cornerLabels[gkCorner]} enquanto você fechava o ${cornerLabels[corner]} — exigiu recuperação no reflexo.`,
    };
  }

  const outsmarted = corner !== gkCorner;
  let chanceDelta = outsmarted ? 11 : -8;
  const composure = player.attributes.composure ?? 68;
  const finalization = player.attributes.finalization ?? 70;

  if (style === 'chip') {
    chanceDelta += composure >= 72 ? 4 : -4;
  } else if (style === 'power') {
    chanceDelta += finalization >= 75 ? 3 : -2;
  } else {
    chanceDelta += 2; // colocado é mais consistente
  }

  chanceDelta = Math.max(-12, Math.min(14, chanceDelta));

  return {
    chanceDelta,
    gkCorner,
    outsmarted,
    narrativePrefix: outsmarted
      ? `Você deslocou o goleiro (que caiu pro ${cornerLabels[gkCorner]}) mandando ${styleLabels[style]} no ${cornerLabels[corner]}!`
      : `O goleiro adivinhou o ${cornerLabels[corner]} na tentativa de ${styleLabels[style]}!`,
  };
}

export interface MatchRivalryHeat {
  opponentName: string;
  heat: number;
  lastReason: string;
  alreadyRematched: boolean;
}

export function recordRivalryHeat(
  map: Record<string, MatchRivalryHeat>,
  opponentName: string,
  delta: number,
  reason: string
): Record<string, MatchRivalryHeat> {
  if (!opponentName || opponentName === 'Marcador') return map;
  const prev = map[opponentName];
  return {
    ...map,
    [opponentName]: {
      opponentName,
      heat: (prev?.heat || 0) + delta,
      lastReason: reason,
      alreadyRematched: prev?.alreadyRematched || false,
    },
  };
}

export function getHottestMatchRival(
  map: Record<string, MatchRivalryHeat>
): MatchRivalryHeat | null {
  const candidates = Object.values(map)
    .filter(r => !r.alreadyRematched && r.heat >= 2)
    .sort((a, b) => b.heat - a.heat);
  return candidates[0] || null;
}

/**
 * Calcula desgaste real e energia final pós-jogo considerando minutagem, clima, estamina ao vivo e intervalo.
 */
export function computeMatchEnergyImpact(params: {
  startEnergy: number;
  endStamina: number;
  minutesPlayed: number;
  userRestMode: 'start' | 'sub_60' | 'sub_late' | 'bench_unused' | 'rest_full' | 'bench_second_half';
  weatherStaminaMult: number;
  halftimeEnergyDelta: number;
}): { energyUsed: number; energyDelta: number; finalEnergy: number } {
  const start = Math.max(20, Math.min(100, Math.round(params.startEnergy ?? 80)));

  if (params.userRestMode === 'rest_full') {
    const energyDelta = 35;
    return {
      energyUsed: 0,
      energyDelta,
      finalEnergy: Math.min(100, Math.max(20, start + energyDelta)),
    };
  }

  if (params.minutesPlayed <= 0) {
    const energyDelta = 25;
    return {
      energyUsed: 0,
      energyDelta,
      finalEnergy: Math.min(100, Math.max(20, start + energyDelta)),
    };
  }

  const rawDrop = Math.max(0, start - (params.endStamina ?? start));
  const baseMinutesCost = (Math.min(90, params.minutesPlayed) / 90) * 14 * (params.weatherStaminaMult || 1.0);
  const blended = Math.round(rawDrop * 0.45 + baseMinutesCost * 0.65 - (params.halftimeEnergyDelta || 0) * 0.35);
  const energyUsed = Math.max(4, Math.min(34, blended));
  const energyDelta = -energyUsed;
  const finalEnergy = Math.min(100, Math.max(20, start + energyDelta));

  return { energyUsed, energyDelta, finalEnergy };
}
