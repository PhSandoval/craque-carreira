import {
  Club,
  MatchDecisionMoment,
  MatchDecisionOption,
  MatchLineupPlayer,
  PlayerProfile
} from '../types';
import { hydrateFMAttributes } from './footballManagerAttributes';
import { computePlayerReputations } from './playerFameService';
import { PitchZoneId } from './pitchZoneEngine';

export interface MatchPlayLogEntry {
  minute: number;
  zoneLabel: string;
  contextTitle: string;
  chosenLabel: string;
  outcomeTitle: string;
  outcomeText: string;
  success: boolean;
  impact: string;
  involvedTeammate?: string;
  involvedOpponent?: string;
}

export interface ActiveSeniorLeader {
  name: string;
  age: number;
  ovr: number;
  position: string;
  affinity?: number;
  clique?: string;
}

export interface PendingChainEvent {
  kind:
    | 'user_takes_free_kick'
    | 'veteran_claims_free_kick'
    | 'veteran_fk_rebound_or_clash'
    | 'teammate_missed_followup'
    | 'won_corner_setpiece'
    | 'dribble_breakthrough_finish'
    | 'on_pitch_rivalry_rematch';
  minute: number;
  sourceLabel: string;
  actorName?: string;
  actorAge?: number;
  actorOvr?: number;
  previousPlaySummary: string;
  geminiDirective: string;
  pitchZone: {
    zoneId: PitchZoneId;
    zoneLabel: string;
    x: number;
    y: number;
    possession: 'home' | 'away';
  };
}

/**
 * Calcula a autoridade real do jogador para assumir uma falta frontal recém-cavada
 * levando em conta Bolas Paradas, treinos no CT, famas e hierarquia dos veteranos.
 */
export function computeFreeKickAuthority(
  player: PlayerProfile,
  seniorLeader?: ActiveSeniorLeader
): {
  authorityScore: number;
  userTakeProbability: number;
  hasVeteranConflict: boolean;
} {
  const fm = hydrateFMAttributes(player.attributes, player.position);
  const fkStat = fm.freeKicks ?? 62;
  const famas = computePlayerReputations(player).map(f => f.id);
  const coachTrust = player.relationships?.coach ?? 65;

  let score = 45;

  // Qualidade técnica em Bolas Paradas
  score += Math.round((fkStat - 64) * 1.45);
  if (fkStat >= 80) score += 16;
  else if (fkStat < 60) score -= 18;

  // Famas & treino semanal da rodada atual
  if (famas.includes('fame_setpiece_specialist')) score += 16;
  const isCurrentRoundSetPieceTraining =
    player.lastTrainingResult?.round === (player.currentMatchDay || 1) &&
    player.lastTrainingResult?.focusId === 'focus_set_pieces' &&
    (player.lastTrainingResult.outcomeType === 'crit_success' || player.lastTrainingResult.outcomeType === 'success');
  if (isCurrentRoundSetPieceTraining) {
    score += 10;
  }
  if (famas.includes('fame_clutch_star')) score += 6;
  if (coachTrust >= 76) score += 8;
  if (player.freeKickTakerPrivilege) score += 32;

  let hasVeteranConflict = false;
  if (seniorLeader) {
    const ovrDiff = seniorLeader.ovr - player.ovr;
    const isOlderLeader = seniorLeader.age >= 27 || ovrDiff >= 4;
    if (isOlderLeader) {
      hasVeteranConflict = true;
      if (famas.includes('fame_academy_rookie')) score -= 18;
      if (ovrDiff > 0) score -= Math.min(20, Math.round(ovrDiff * 2.1));
      if (famas.includes('fame_party_king') && (seniorLeader.affinity ?? 50) < 55) {
        score -= 10;
      }
    } else if (player.ovr >= seniorLeader.ovr) {
      score += 8;
    }
  }

  const clampedScore = Math.max(10, Math.min(96, score));
  const userTakeProbability = Number(
    Math.min(player.freeKickTakerPrivilege ? 0.95 : 0.92, Math.max(0.15, clampedScore / 100)).toFixed(2)
  );

  return {
    authorityScore: clampedScore,
    userTakeProbability,
    hasVeteranConflict
  };
}

export function evaluateChainedFollowUp(params: {
  player: PlayerProfile;
  minute: number;
  activeMoment: MatchDecisionMoment;
  chosenOption: MatchDecisionOption;
  result: {
    success: boolean;
    impact: string;
    title: string;
    text: string;
    teammateMissed?: boolean;
    involvedTeammate?: string;
  };
  seniorLeader?: ActiveSeniorLeader;
  involvedTeammate?: string;
  opponent: Club;
  prevChainKind?: PendingChainEvent['kind'];
  hottestRival?: { opponentName: string; heat: number; lastReason: string } | null;
}): PendingChainEvent | null {
  const {
    player,
    minute,
    activeMoment,
    chosenOption,
    result,
    seniorLeader,
    involvedTeammate,
    opponent,
    prevChainKind,
    hottestRival
  } = params;

  if (minute >= 88) return null;

  const followMinute = Math.min(89, minute + 1);
  const optAndText = `${chosenOption.label} ${result.text}`;

  // Regra 1: Jogador cavou / ganhou uma falta perigosa perto da área (nunca se o lance já terminou em gol ou assistência)
  const wonFrontalFoul =
    player.position !== 'GOL' &&
    player.position !== 'ZAG' &&
    result.success &&
    result.impact !== 'goal' &&
    result.impact !== 'assist' &&
    prevChainKind !== 'user_takes_free_kick' &&
    prevChainKind !== 'veteran_claims_free_kick' &&
    /(falta frontal|falta perigosa|falta clara na entrada|sofreu a falta|cavar falta|ganhar falta)/i.test(optAndText);

  if (wonFrontalFoul) {
    const auth = computeFreeKickAuthority(player, seniorLeader);
    const takesYourself = !seniorLeader || Math.random() < auth.userTakeProbability;

    if (takesYourself) {
      return {
        kind: 'user_takes_free_kick',
        minute: followMinute,
        sourceLabel: `Falta cavada aos ${minute}'`,
        previousPlaySummary: `Aos ${minute}', ${player.surname} sofreu falta perigosa na entrada da área ("${chosenOption.label}").`,
        geminiDirective: `CONTINUAÇÃO DIRETA DO LANCE ANTERIOR: Aos ${minute}', o jogador acabou de cavar esta falta perigosa na entrada da área contra o ${opponent.shortName}. Por sua reputação/nível em Bolas Paradas (probabilidade ${Math.round(auth.userTakeProbability * 100)}%), a responsabilidade da cobrança está nos PÉS DELE agora! Gere 4 opções reais de cobrança de falta com primaryStat "bolas_paradas" nas batidas diretas/alçadas e rolagem curta.`,
        pitchZone: {
          zoneId: 'attacking_box',
          zoneLabel: 'Entrada da Área · Falta Frontal',
          x: 78,
          y: 48,
          possession: 'home'
        }
      };
    }

    const vetName = seniorLeader!.name;
    return {
      kind: 'veteran_claims_free_kick',
      minute: followMinute,
      sourceLabel: `Disputa de falta aos ${minute}'`,
      actorName: vetName,
      actorAge: seniorLeader!.age,
      actorOvr: seniorLeader!.ovr,
      previousPlaySummary: `Aos ${minute}', ${player.surname} cavou falta perigosa na meia-lua, mas o experiente ${vetName} (${seniorLeader!.age} anos, OVR ${seniorLeader!.ovr}) pegou a bola dizendo que quem bate ali é ele.`,
      geminiDirective: `CONFLITO DE HIERARQUIA NA FALTA CAVADA: No minuto ${minute}', ${player.surname} sofreu uma falta frontal perigosa na entrada da área contra o ${opponent.shortName}, mas o líder veterano ${vetName} (${seniorLeader!.age} anos, OVR ${seniorLeader!.ovr}) tomou a bola para cobrar pela hierarquia. Crie EXATAMENTE esse dilema com 4 opções: (1) impor autoridade e bater você mesmo (primaryStat "bolas_paradas"), (2) aceitar a hierarquia e propor jogada ensaiada abrindo o ângulo para ${vetName} bater com mais chance de gol (primaryStat "visao", successImpact "assist"), (3) aceitar e correr para a área esperando o rebote (primaryStat "posicionamento"), (4) contestar firme a decisão do veterano cobrando respeito (primaryStat "compostura").`,
      pitchZone: {
        zoneId: 'attacking_box',
        zoneLabel: 'Meia-Lua · Hierarquia na Bola Parada',
        x: 78,
        y: 50,
        possession: 'home'
      }
    };
  }

  // Regra 2: Após disputa da falta com o veterano, se ele desperdiçou a cobrança/jogada
  if (prevChainKind === 'veteran_claims_free_kick' && result.teammateMissed) {
    const actor = result.involvedTeammate || involvedTeammate || seniorLeader?.name || 'veterano do time';
    return {
      kind: 'veteran_fk_rebound_or_clash',
      minute: followMinute,
      sourceLabel: `Rebote & cobrança após falta aos ${minute}'`,
      actorName: actor,
      previousPlaySummary: `Aos ${minute}', ${actor} bateu a falta em vez de deixar com ${player.surname} e desperdiçou o lance (${result.text}).`,
      geminiDirective: `DESDOBRAMENTO DA FALTA DESPERDIÇADA POR ${actor.toUpperCase()}: No minuto ${minute}', ${actor} assumiu a falta frontal e errou/esbarrou na barreira. Crie o lance imediato dos segundos seguintes com 4 opções misturando campo e vestiário em campo: aproveitar sobra/rebote vivo na meia-lua para finalizar dali (primaryStat "finalizacao", successImpact "goal"), ajeitar rápido para outro companheiro livre (primaryStat "passe", successImpact "assist"), reclamar firme com ${actor} cobrando a chance desperdiçada (actionType "reclamacao"), ou incentivar ${actor} mantendo o grupo unido (actionType "lideranca").`,
      pitchZone: {
        zoneId: 'attacking_box',
        zoneLabel: 'Grande Área · Sobra após Falta',
        x: 82,
        y: 50,
        possession: 'home'
      }
    };
  }

  // Regra 3: Companheiro desperdiçou uma grande chance criada pelo jogador
  if (player.position !== 'GOL' && result.teammateMissed && prevChainKind !== 'teammate_missed_followup' && Math.random() < 0.42) {
    const mateName = result.involvedTeammate || involvedTeammate || 'seu companheiro';
    return {
      kind: 'teammate_missed_followup',
      minute: followMinute,
      sourceLabel: `Rebote / reação após passe aos ${minute}'`,
      actorName: mateName,
      previousPlaySummary: `Aos ${minute}', ${player.surname} serviu ${mateName} em ótimas condições, mas ele desperdiçou a chance (${result.text}).`,
      geminiDirective: `REAÇÃO E SEGUNDA BOLA APÓS ERRO DE ${mateName.toUpperCase()}: No minuto ${minute}', ${player.surname} deixou ${mateName} na boa e ele perdeu a oportunidade. A defesa do ${opponent.shortName} ainda está desorganizada na sobra/escanteio! Crie 4 opções coerentes: atacar a segunda bola para concluir (se não for ZAG/GOL), pedir a bola de volta na intermediária, cobrar mais capricho de ${mateName} (actionType "reclamacao") ou aplaudir e incentivar o colega (actionType "lideranca").`,
      pitchZone: {
        zoneId: activeMoment.zoneId && (activeMoment.zoneId as PitchZoneId) ? (activeMoment.zoneId as PitchZoneId) : 'attacking_box',
        zoneLabel: activeMoment.zoneLabel || 'Terço Final · Segunda Bola',
        x: Math.min(86, Math.max(40, activeMoment.ballCoords?.x || 78)),
        y: activeMoment.ballCoords?.y || 48,
        possession: 'home'
      }
    };
  }

  // Regra 4: Jogador conquistou escanteio no sufoco
  if (
    player.position !== 'GOL' &&
    result.success &&
    prevChainKind !== 'won_corner_setpiece' &&
    /(ganhou o escanteio|garantiu o escanteio|escanteio no limite|cortou para escanteio)/i.test(result.text) &&
    Math.random() < 0.55
  ) {
    return {
      kind: 'won_corner_setpiece',
      minute: followMinute,
      sourceLabel: `Escanteio conquistado aos ${minute}'`,
      previousPlaySummary: `Aos ${minute}', ${player.surname} forçou o lance e ganhou o escanteio contra o ${opponent.shortName}.`,
      geminiDirective: `ESCANTEIO GERADO PELO PRÓPRIO JOGADOR: Aos ${minute}', o time ganhou um escanteio após jogada sua contra o ${opponent.shortName}. Crie o lance da cobrança de escanteio na grande área, respeitando a posição ${player.position} (batedor se especialista em Bola Parada, cabeceador se ZAG/CA, rebote na meia-lua se VOL/MC).`,
      pitchZone: {
        zoneId: 'attacking_box',
        zoneLabel: 'Grande Área · Escanteio Gerado',
        x: 84,
        y: 44,
        possession: 'home'
      }
    };
  }

  // Regra 5: Lance em 2 tempos após drible desconcertante (decide agora se bate ou rola)
  if (
    player.position !== 'GOL' &&
    player.position !== 'ZAG' &&
    result.success &&
    result.impact === 'great_play' &&
    chosenOption.actionType === 'drible' &&
    prevChainKind !== 'dribble_breakthrough_finish' &&
    (activeMoment.zoneId === 'attacking_box' ||
      activeMoment.zoneId === 'attacking_flank' ||
      activeMoment.zoneId === 'midfield_center') &&
    Math.random() < 0.45
  ) {
    return {
      kind: 'dribble_breakthrough_finish',
      minute: followMinute,
      sourceLabel: `Continuação do drible aos ${minute}'`,
      previousPlaySummary: `Aos ${minute}', ${player.surname} entortou a marcação do ${opponent.shortName} e invadiu com campo livre!`,
      geminiDirective: `LANCE EM 2 TEMPOS APÓS DRIBLE LIMPO: No minuto ${minute}', ${player.surname} passou pelo marcador com "${chosenOption.label}" e está de frente para o gol/área do ${opponent.shortName}! Gere 4 opções de definição imediata: (1) bater colocado no canto (finalizacao), (2) rolar de lado para o centroavante livre empurrar (passe / assist), (3) dar mais um corte seco no último zagueiro (drible), (4) cavar pênalti se o goleiro sair desesperado (malandragem).`,
      pitchZone: {
        zoneId: 'attacking_box',
        zoneLabel: 'Grande Área · Cara a Cara',
        x: 84,
        y: 48,
        possession: 'home'
      }
    };
  }

  // Regra 6: Memória de Rivalidade em Campo (revanche pessoal no 2º tempo)
  if (
    player.position !== 'GOL' &&
    player.position !== 'ZAG' &&
    hottestRival &&
    hottestRival.heat >= 2 &&
    minute >= 48 &&
    minute <= 84 &&
    prevChainKind !== 'on_pitch_rivalry_rematch'
  ) {
    return {
      kind: 'on_pitch_rivalry_rematch',
      minute: followMinute,
      sourceLabel: `Acerto de contas vs ${hottestRival.opponentName}`,
      actorName: hottestRival.opponentName,
      previousPlaySummary: `Desde ${hottestRival.lastReason}, ${hottestRival.opponentName} (${opponent.shortName}) está te caçando e provocando em cada dividida!`,
      geminiDirective: `MEMÓRIA DE RIVALIDADE EM CAMPO: Aos ${minute}', ${hottestRival.opponentName} volta a colar em ${player.surname} depois de atritos anteriores na partida (${hottestRival.lastReason}). Crie 4 opções carregadas de tensão pessoal: humilhar no drible seco, cavar o cartão/expulsão dele, ignorar e dar passe mortal nas costas dele, ou encarar firme na dividida.`,
      pitchZone: {
        zoneId: 'attacking_box',
        zoneLabel: `Duelo Pessoal · Contra ${hottestRival.opponentName}`,
        x: 74,
        y: 46,
        possession: 'home'
      }
    };
  }

  return null;
}

/**
 * Fallback procedural rico para momentos encadeados caso a API do Gemini não responda a tempo.
 */
export function buildChainedProceduralMoment(
  chain: PendingChainEvent,
  player: PlayerProfile,
  opponent: Club,
  lineups?: { home?: MatchLineupPlayer[]; away?: MatchLineupPlayer[] },
  scoreBefore?: { home: number; away: number }
): MatchDecisionMoment {
  const activeHome = (lineups?.home || []).filter(p => !p.isSubstituted && !p.isUserPlayer && p.position !== 'GOL');
  const activeAway = (lineups?.away || []).filter(p => !p.isSubstituted);

  const oppGk =
    activeAway.find(p => p.position === 'GOL')?.name ||
    opponent.squad?.find(p => p.position === 'GOL')?.name ||
    `goleiro do ${opponent.shortName}`;
  const oppDef =
    activeAway.find(p => ['ZAG', 'VOL', 'LE', 'LD'].includes(p.position))?.name ||
    opponent.squad?.find(p => ['ZAG', 'VOL'].includes(p.position))?.name ||
    'marcador rival';
  const strikerName =
    activeHome.find(p => ['CA', 'PE', 'PD'].includes(p.position))?.name ||
    activeHome[0]?.name ||
    'seu centroavante';
  const actorName = chain.actorName || activeHome.find(p => p.position === 'MEI' || p.position === 'CA')?.name || 'o veterano do time';
  const footAdj = player.preferredFoot === 'Esquerda' ? 'esquerda' : 'direita';

  let contextTitle = 'Continuidade do Lance · Decisão Imediata';
  let situationText = chain.previousPlaySummary;
  let options: MatchDecisionOption[] = [];

  if (chain.kind === 'user_takes_free_kick') {
    contextTitle = 'Falta Frontal · A Bola Está nos Seus Pés!';
    situationText = `${chain.previousPlaySummary} A barreira do ${opponent.shortName} está armada sob orientação de ${oppGk}, e o elenco confiou no seu pé ${footAdj} para bater dali!`;
    options = [
      {
        id: 'chain_fk_curl',
        label: `Bater colocado com curva por cima da barreira no ângulo de ${oppGk}`,
        description: 'Cobrança direta de quem chamou a responsabilidade após sofrer a falta.',
        actionType: 'finalizacao',
        primaryStat: 'freeKicks',
        secondaryStat: 'finalization',
        risk: 'alto',
        contextFit: 'ideal',
        tacticalInsight: 'Sua moral em Bolas Paradas potencializa o efeito da batida.',
        successImpact: 'goal',
        successNarrative: `CAVOU E GUARDOU! Cobrança perfeita no ângulo sem chance para ${oppGk}!`,
        failureNarrative: `${oppGk} se esticou inteiro e espalmou a cobrança de falta por cima do travessão!`
      },
      {
        id: 'chain_fk_chip',
        label: `Cavadinha ensaiada por cima da barreira buscando ${strikerName}`,
        description: 'Mudar a expectativa da defesa servindo quem infiltra livre na área.',
        actionType: 'passe',
        primaryStat: 'freeKicks',
        secondaryStat: 'vision',
        risk: 'medio',
        contextFit: 'oportuna',
        successImpact: 'assist',
        successNarrative: `LEITURA GENIAL! A barreira congelou e ${strikerName} fuzilou de primeira para as redes!`,
        failureNarrative: 'A defesa acompanhou a movimentação e cortou de cabeça na pequena área!'
      },
      {
        id: 'chain_fk_low',
        label: 'Chute rasteiro forte por baixo do salto da barreira!',
        description: 'Arriscar que a barreira vai pular na hora exata da batida.',
        actionType: 'finalizacao',
        primaryStat: 'freeKicks',
        secondaryStat: 'composure',
        risk: 'alto',
        contextFit: 'oportuna',
        successImpact: 'goal',
        successNarrative: `FRIOTECNIA PURA! A barreira pulou e a bola morreu rasteira no cantinho de ${oppGk}!`,
        failureNarrative: 'Um marcador ficou plantado e travou o chute rasteiro na barreira!'
      },
      {
        id: 'chain_fk_short',
        label: `Rolagem curta para ${strikerName} encher o pé de primeira`,
        description: 'Tirar o ângulo da barreira abrindo para finalização limpa.',
        actionType: 'passe',
        primaryStat: 'passing',
        secondaryStat: 'vision',
        risk: 'baixo',
        contextFit: 'cautelosa',
        successImpact: 'assist',
        successNarrative: `Rolagem açucarada! ${strikerName} acertou um foguete no canto sem chance para ${oppGk}!`,
        failureNarrative: 'A cobertura fechou rápido e bloqueou a bomba antes da área!'
      }
    ];
  } else if (chain.kind === 'veteran_claims_free_kick') {
    contextTitle = `Hierarquia na Meia-Lua · ${actorName} Quer Bater a Falta`;
    situationText = `${chain.previousPlaySummary} Os olhares da torcida e da comissão se voltam para a meia-lua enquanto ${oppGk} orienta a barreira do ${opponent.shortName}. Como você reage?`;
    options = [
      {
        id: 'chain_vet_impose',
        label: `Impor sua qualidade na bola parada e assumir a cobrança de ${actorName}`,
        description: 'Puxar a bola com personalidade para bater colocado buscando o ângulo.',
        actionType: 'finalizacao',
        primaryStat: 'freeKicks',
        secondaryStat: 'composure',
        risk: 'alto',
        contextFit: 'oportuna',
        tacticalInsight: 'Exige personalidade e precisão alta em Bolas Paradas para não perder moral no vestiário.',
        successImpact: 'goal',
        coachBonus: 6,
        fansBonus: 12,
        teammatesBonus: -2,
        successNarrative: `PERSONALIDADE DE CRAQUE! Você assumiu a falta com categoria e mandou na gaveta de ${oppGk}!`,
        failureNarrative: `Pesou a responsa: você bateu na barreira e ${actorName} balançou a cabeça inconformado!`
      },
      {
        id: 'chain_vet_ensaiada',
        label: `Aceitar a hierarquia e propor jogada ensaiada abrindo o ângulo para ${actorName}`,
        description: 'Rolar no tempo certo ou fazer o corta-luz para aumentar muito a chance de gol dele.',
        actionType: 'passe',
        primaryStat: 'vision',
        secondaryStat: 'passing',
        risk: 'baixo',
        contextFit: 'ideal',
        tacticalInsight: 'Respeita o líder veterano e transforma a falta em assistência com bônus real de conversão.',
        successImpact: 'assist',
        coachBonus: 8,
        teammatesBonus: 10,
        fansBonus: 5,
        successNarrative: `JOGADA ENSAIADA DE MANUAL! Sua rolagem deixou ${actorName} limpo para guardar no ângulo de ${oppGk}!`,
        failureNarrative: `Você executou a jogada ensaiada perfeita para ${actorName}, mas a finalização dele explodiu na barreira!`
      },
      {
        id: 'chain_vet_rebound',
        label: `Ceder a batida para ${actorName} e infiltrar para pegar o rebote na pequena área`,
        description: `Sem discussão: ocupar o espaço certo caso ${oppGk} espalme ou a bola volte viva.`,
        actionType: 'finalizacao',
        primaryStat: 'positioning',
        secondaryStat: 'finishing',
        risk: 'medio',
        contextFit: 'oportuna',
        tacticalInsight: 'Antecipação na segunda bola pune goleiros que soltam cobranças fortes.',
        successImpact: 'goal',
        coachBonus: 5,
        teammatesBonus: 5,
        successNarrative: `FARO DE GOL! ${oppGk} deu rebote na bomba de ${actorName} e você completou para o fundo da rede!`,
        failureNarrative: `${actorName} isolou ou ${oppGk} encaixou firme, sem sobra na área!`
      },
      {
        id: 'chain_vet_contest',
        label: `Cobrar respeito de ${actorName}: "Fui eu quem cavou e treino falta todo dia!"`,
        description: 'Bater de frente pela hierarquia antes de definir quem cobra.',
        actionType: 'reclamacao',
        primaryStat: 'composure',
        secondaryStat: 'freeKicks',
        risk: 'medio',
        contextFit: 'cautelosa',
        tacticalInsight: 'Mostra sangue quente diante do vestiário, mas gera atrito se não houver respaldo.',
        successImpact: 'great_play',
        fansBonus: 6,
        teammatesBonus: -8
      }
    ];
  } else if (chain.kind === 'veteran_fk_rebound_or_clash') {
    contextTitle = `Sobra Viva & Tensão · Após a Batida de ${actorName}`;
    situationText = `${chain.previousPlaySummary} A bola sobra viva na entrada da grande área com a defesa do ${opponent.shortName} desarrumada enquanto o clima esquenta em campo!`;
    options = [
      {
        id: 'chain_reb_shoot',
        label: 'Aproveitar a sobra e emendar de primeira para o gol!',
        description: 'Sem deixar a bola cair, soltar a bomba antes que a zaga feche.',
        actionType: 'finalizacao',
        primaryStat: 'finishing',
        secondaryStat: 'composure',
        risk: 'alto',
        contextFit: 'ideal',
        successImpact: 'goal',
        successNarrative: `REDENÇÃO NO REBOTE! Você pegou a sobra na veia e fuzilou no canto de ${oppGk}!`,
        failureNarrative: `A finalização na sobra tirou tinta da trave de ${oppGk}!`
      },
      {
        id: 'chain_reb_pass',
        label: `Ajeitar rápido de cabeça para ${strikerName} concluir livre na área`,
        description: 'Transformar a segunda bola em passe limpo na pequena área.',
        actionType: 'passe',
        primaryStat: 'passing',
        secondaryStat: 'vision',
        risk: 'medio',
        contextFit: 'oportuna',
        successImpact: 'assist',
        successNarrative: `Toque cirúrgico na segunda bola deixando ${strikerName} sem goleiro para marcar!`,
        failureNarrative: 'A zaga tirou de qualquer jeito antes do domínio!'
      },
      {
        id: 'chain_reb_complain',
        label: `Reclamar firme com ${actorName}: "Deixava que eu colocava no ângulo!"`,
        description: 'Cobrar o veterano no calor do jogo pela falta desperdiçada.',
        actionType: 'reclamacao',
        primaryStat: 'composure',
        secondaryStat: 'vision',
        risk: 'medio',
        contextFit: 'cautelosa',
        successImpact: 'great_play'
      },
      {
        id: 'chain_reb_rally',
        label: `Bater palma e incentivar ${actorName}: "Bora, na próxima entra!"`,
        description: 'Blindar o vestiário e manter o time ligado na pressão.',
        actionType: 'lideranca',
        primaryStat: 'vision',
        secondaryStat: 'composure',
        risk: 'baixo',
        contextFit: 'cautelosa',
        successImpact: 'great_play'
      }
    ];
  } else if (chain.kind === 'won_corner_setpiece') {
    const isDefender = player.position === 'ZAG' || player.position === 'VOL';
    contextTitle = 'Escanteio Gerado · Hora de Decidir na Área';
    situationText = `${chain.previousPlaySummary} Todo o time sobe para a grande área do ${opponent.shortName}. A bola parada pode destravar o placar!`;
    options = [
      {
        id: 'chain_cor_1',
        label: isDefender
          ? 'Atacar o primeiro pau e testar firme para as redes!'
          : `Bater o escanteio fechado buscando a cabeça de ${strikerName}!`,
        description: isDefender
          ? 'Imposição aérea no ponto futuro para vencer o zagueiro.'
          : 'Alçar a bola com efeito venenoso entre a zaga e o goleiro.',
        actionType: isDefender ? 'finalizacao' : 'cruzamento',
        primaryStat: isDefender ? 'heading' : 'freeKicks',
        secondaryStat: isDefender ? 'physical' : 'crossing',
        risk: 'alto',
        contextFit: 'ideal',
        successImpact: isDefender ? 'goal' : 'assist',
        successNarrative: isDefender
          ? `TESTADA MORTAL NO ESCANTEIO! Gol de manual sem chance para ${oppGk}!`
          : `COBRANÇA PERFEITA! ${strikerName} subiu no terceiro andar e mandou para a rede!`,
        failureNarrative: `${oppGk} saiu de soco firme afastando o perigo da pequena área!`
      },
      {
        id: 'chain_cor_2',
        label: `Puxar jogada ensaiada curta abrindo espaço na quina da área`,
        description: 'Surpreender a marcação por zona do adversário.',
        actionType: 'passe',
        primaryStat: 'vision',
        secondaryStat: 'passing',
        risk: 'medio',
        contextFit: 'oportuna',
        successImpact: 'assist',
        successNarrative: `Jogada ensaiada desmontou a zaga e gerou gol limpo na entrada da área!`,
        failureNarrative: 'A marcação acompanhou a tabela curta e fechou o cruzamento!'
      },
      {
        id: 'chain_cor_3',
        label: 'Fazer o bloqueio inteligente abrindo corredor para os zagueiros',
        description: 'Trabalho tático sujo sem bola para liberar o cabeceador.',
        actionType: 'posicionamento',
        primaryStat: 'positioning',
        secondaryStat: 'physical',
        risk: 'baixo',
        contextFit: 'cautelosa',
        successImpact: 'great_play',
        successNarrative: 'Bloqueio limpo e inteligente mantendo a equipe no domínio da segunda bola!',
        failureNarrative: 'O árbitro marcou falta de ataque no empurrão na área!'
      },
      {
        id: 'chain_cor_4',
        label: 'Erguer os braços inflamando a torcida antes do levantamento!',
        description: 'Colocar pressão psicológica máxima no goleiro adversário.',
        actionType: 'torcida',
        primaryStat: 'physical',
        secondaryStat: 'vision',
        risk: 'baixo',
        contextFit: 'cautelosa',
        successImpact: 'great_play',
        successNarrative: 'Estádio ensurdecedor pressionando a defesa adversária!',
        failureNarrative: 'A defesa afastou pelo alto mantendo a frieza!'
      }
    ];
  } else if (chain.kind === 'dribble_breakthrough_finish') {
    contextTitle = `2º Tempo do Lance · Cara a Cara após o Drible!`;
    situationText = `${chain.previousPlaySummary} ${oppGk} sai desesperado tentando fechar o ângulo enquanto ${strikerName} acompanha livre ao seu lado na área!`;
    options = [
      {
        id: 'chain_dribble_placed',
        label: `Bater colocado no canto longe de ${oppGk}!`,
        description: 'Finalização cirúrgica aproveitando a janela que o drible abriu.',
        actionType: 'finalizacao',
        primaryStat: 'finishing',
        secondaryStat: 'composure',
        risk: 'medio',
        contextFit: 'ideal',
        successImpact: 'goal',
        successNarrative: `JOGADA DE GALA! Drible humilhante seguido de chapa no canto de ${oppGk}!`,
        failureNarrative: `${oppGk} se esticou todo e salvou na ponta dos dedos!`
      },
      {
        id: 'chain_dribble_layoff',
        label: `Rolar de lado para ${strikerName} empurrar pro gol vazio!`,
        description: 'Altruísmo máximo deixando o companheiro sem goleiro.',
        actionType: 'passe',
        primaryStat: 'vision',
        secondaryStat: 'passing',
        risk: 'baixo',
        contextFit: 'ideal',
        successImpact: 'assist',
        successNarrative: `Golaço coletivo! Você tirou ${oppGk} do lance e deu o gol de presente para ${strikerName}!`,
        failureNarrative: 'O zagueiro deu carrinho heroico cortando o passe de lado!'
      },
      {
        id: 'chain_dribble_chip',
        label: `Dar cavadinha fria por cima da saída de ${oppGk}!`,
        description: 'Ousadia pura aproveitando a saída precipitada do goleiro.',
        actionType: 'finalizacao',
        primaryStat: 'composure',
        secondaryStat: 'finishing',
        risk: 'alto',
        contextFit: 'oportuna',
        successImpact: 'goal',
        successNarrative: `OBRA-PRIMA! Cavadinha mortal encobrindo ${oppGk} com classe!`,
        failureNarrative: `${oppGk} não caiu na finta e segurou firme no alto!`
      },
      {
        id: 'chain_dribble_cutback',
        label: 'Cortar mais um marcador e esperar o contato na área',
        description: 'Mudar a trajetória em velocidade buscando brecha ou falta na área.',
        actionType: 'drible',
        primaryStat: 'dribbling',
        secondaryStat: 'agility',
        risk: 'alto',
        contextFit: 'oportuna',
        successImpact: 'great_play',
        successNarrative: 'Corte seco desmontando a última cobertura dentro da área!',
        failureNarrative: 'O último defensor fechou a porta na hora certa!'
      }
    ];
  } else if (chain.kind === 'on_pitch_rivalry_rematch') {
    const rivalOpp = chain.actorName || oppDef;
    contextTitle = `Acerto de Contas · Você × ${rivalOpp}`;
    situationText = `${chain.previousPlaySummary} No cara a cara com você agora, ${rivalOpp} deixa o corpo travado e solta provocação no seu ouvido!`;
    options = [
      {
        id: 'chain_rival_humiliate',
        label: `Dar caneta / corte seco em ${rivalOpp} e partir pro gol!`,
        description: 'Responder no futebol deixando o rival vendido na frente da torcida.',
        actionType: 'finalizacao',
        primaryStat: 'dribbling',
        secondaryStat: 'finishing',
        risk: 'alto',
        contextFit: 'ideal',
        successImpact: 'goal',
        coachBonus: 6,
        fansBonus: 14,
        successNarrative: `HUMILHAÇÃO HISTÓRICA! Você deixou ${rivalOpp} no chão e fuzilou no ângulo de ${oppGk}!`,
        failureNarrative: `${rivalOpp} apelou para o corpo e travou a passagem no limite!`
      },
      {
        id: 'chain_rival_foul_trap',
        label: `Adiantar a bola no corpo para cavar a expulsão / amarelo de ${rivalOpp}`,
        description: 'Usar a cabeça fria contra a raiva do marcador.',
        actionType: 'malandragem',
        primaryStat: 'composure',
        secondaryStat: 'pace',
        risk: 'baixo',
        contextFit: 'oportuna',
        successImpact: 'great_play',
        coachBonus: 5,
        fansBonus: 8,
        successNarrative: `Malandragem gigante! ${rivalOpp} caiu na armadilha, fez falta dura e levou cartão pesado!`,
        failureNarrative: `${rivalOpp} tirou o pé na hora H e evitou a falta!`
      },
      {
        id: 'chain_rival_cold_assist',
        label: `Ignorar a provocação e enfiar bola mortal nas costas de ${rivalOpp} para ${strikerName}`,
        description: 'Frieza letal punindo o marcador que saiu da posição para te caçar.',
        actionType: 'passe',
        primaryStat: 'vision',
        secondaryStat: 'passing',
        risk: 'medio',
        contextFit: 'ideal',
        successImpact: 'assist',
        coachBonus: 7,
        fansBonus: 9,
        successNarrative: `Castigo imediato! ${rivalOpp} saiu da linha pra te marcar e você serviu ${strikerName} na boa!`,
        failureNarrative: 'A cobertura dobrou rápido na entrada da área e cortou o passe!'
      },
      {
        id: 'chain_rival_confront',
        label: `Peitar ${rivalOpp} na dividida firme sem tirar o pé!`,
        description: 'Mostrar sangue nos olhos e não aceitar intimidação no mano a mano.',
        actionType: 'briga',
        primaryStat: 'bravery',
        secondaryStat: 'physical',
        risk: 'alto',
        contextFit: 'cautelosa',
        successImpact: 'great_play',
        fansBonus: 10,
        teammatesBonus: 10
      }
    ];
  } else {
    // teammate_missed_followup
    contextTitle = `Segunda Bola & Reação · Chance Perdida por ${actorName}`;
    situationText = `${chain.previousPlaySummary} O ${opponent.shortName} respira aliviado, mas a jogada ainda ecoa em campo com a defesa tentando recompor!`;
    options = [
      {
        id: 'chain_miss_rebound',
        label: 'Pressionar imediatamente a saída de bola e roubar no campo de ataque!',
        description: 'Usar a desorganização pós-lance para forçar o erro na saída.',
        actionType: 'desarme',
        primaryStat: 'pace',
        secondaryStat: 'defense',
        risk: 'alto',
        contextFit: 'ideal',
        successImpact: 'great_play',
        successNarrative: 'PÓS-PERDA AGRESSIVA! Você recuperou a posse ainda na intermediária rival!',
        failureNarrative: 'O zagueiro conseguiu sair tocando rápido pela lateral!'
      },
      {
        id: 'chain_miss_pass',
        label: `Se oferecer livre entrelinhas para reconstruir o ataque`,
        description: 'Pedir a bola com calma e reorganizar o último terço.',
        actionType: 'passe',
        primaryStat: 'passing',
        secondaryStat: 'vision',
        risk: 'baixo',
        contextFit: 'oportuna',
        successImpact: 'great_play',
        successNarrative: 'Boa recomposição ofensiva mantendo o time em cima do adversário!',
        failureNarrative: 'A linha rival encaixou e atrasou a transição!'
      },
      {
        id: 'chain_miss_complain',
        label: `Cobrar ${actorName} em campo: "Capricha nessa finalização, pô!"`,
        description: 'Exigir foco e frieza do companheiro após a chance clara perdida.',
        actionType: 'reclamacao',
        primaryStat: 'composure',
        secondaryStat: 'vision',
        risk: 'medio',
        contextFit: 'cautelosa',
        successImpact: 'great_play'
      },
      {
        id: 'chain_miss_encourage',
        label: `Incentivar ${actorName}: "Valeu a movimentação, a próxima entra!"`,
        description: 'Aumentar a confiança do companheiro no calor do jogo.',
        actionType: 'lideranca',
        primaryStat: 'vision',
        secondaryStat: 'composure',
        risk: 'baixo',
        contextFit: 'cautelosa',
        successImpact: 'great_play'
      }
    ];
  }

  return {
    id: `chain_moment_${chain.minute}_${Date.now()}`,
    minute: chain.minute,
    contextTitle,
    scoreBefore: scoreBefore || { home: 0, away: 0 },
    situationText,
    options,
    zoneId: chain.pitchZone.zoneId,
    zoneLabel: chain.pitchZone.zoneLabel,
    ballCoords: { x: chain.pitchZone.x, y: chain.pitchZone.y },
    possession: chain.pitchZone.possession,
    isChainedFollowUp: true,
    chainSourceLabel: chain.sourceLabel
  };
}
