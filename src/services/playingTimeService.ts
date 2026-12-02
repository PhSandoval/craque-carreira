import {
  Club,
  CoachPersonality,
  MatchFixture,
  MatchLineupPlayer,
  PlayerProfile,
  PlayingTimeFactorSummary,
  PlayingTimeRole,
  Position,
} from '../types';
import { CLUBS, areClubsRivals, findClub } from '../data/clubs';
import { LEAGUES } from '../data/leagues';

export interface PlayingTimeDecision {
  role: PlayingTimeRole;
  roleLabel: string;
  entryMinute: number;
  coachQuote: string;
  explanation: string;
  factors: PlayingTimeFactorSummary;
}

export interface SquadMarketOffer {
  type: 'loan' | 'sale';
  targetClub: Club;
  reasonTitle: string;
  reasonText: string;
  expectedRoleLabel: string;
  feeOrBonusText: string;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getCompetitorRecentRating(
  player: PlayerProfile,
  competitor: { name: string; ovr: number },
  round = player.currentMatchDay || 1
): number {
  const recorded = player.competitorForm?.[competitor.name]?.recentRating;
  if (typeof recorded === 'number' && Number.isFinite(recorded)) {
    return Number(clamp(recorded, 5.2, 9.2).toFixed(1));
  }
  const ovrAnchor = 6.5 + (competitor.ovr - 74) * 0.04;
  const seedShift = (((competitor.name.length * 7 + round * 3) % 7) - 3) * 0.1;
  return Number(clamp(ovrAnchor + seedShift, 6.4, 7.5).toFixed(1));
}

export function getUserRecentRating(player: PlayerProfile): number {
  const entries = (player.matchHistory || [])
    .filter(e => !e.skippedReason && (e.minutesPlayed ?? 60) > 0)
    .slice(-5);
  if (entries.length === 0) return 6.6;
  const avg = entries.reduce((sum, e) => sum + (e.rating || 6.5), 0) / entries.length;
  return Number(clamp(avg, 4.5, 9.8).toFixed(1));
}

export function getUserRecentMinutesAvg(player: PlayerProfile): number {
  const entries = (player.matchHistory || [])
    .filter(e => !e.skippedReason)
    .slice(-5);
  if (entries.length === 0) return 0;
  const avg =
    entries.reduce((sum, e) => sum + (e.minutesPlayed !== undefined ? e.minutesPlayed : 60), 0) /
    entries.length;
  return Math.round(avg);
}

export function updateCompetitorFormFromLineup(
  player: PlayerProfile,
  homeLineup: MatchLineupPlayer[]
): Record<string, { recentRating: number; last5: number[] }> {
  const nextForm: Record<string, { recentRating: number; last5: number[] }> = {
    ...(player.competitorForm || {}),
  };

  for (const teammate of homeLineup) {
    if (teammate.isUserPlayer || !teammate.name) continue;
    const matchRating = Number(clamp(teammate.rating || 6.5, 4.8, 9.6).toFixed(1));
    const prevList = Array.isArray(nextForm[teammate.name]?.last5)
      ? nextForm[teammate.name].last5
      : [];
    const updatedLast5 = [...prevList, matchRating].slice(-5);
    const recentRating = Number(
      (updatedLast5.reduce((acc, r) => acc + r, 0) / updatedLast5.length).toFixed(1)
    );
    nextForm[teammate.name] = { recentRating, last5: updatedLast5 };
  }

  return nextForm;
}

export function calculateDynamicPlayingTime(params: {
  player: PlayerProfile;
  club: Club;
  topCompetitor: { id: string; name: string; position: Position; ovr: number; isStar?: boolean };
  competitors: Array<{ id: string; name: string; position: Position; ovr: number; isStar?: boolean }>;
  opponent?: Club;
  fixture?: MatchFixture;
  coachName: string;
  coachPersonality?: CoachPersonality;
}): PlayingTimeDecision {
  const { player, club, topCompetitor, competitors, opponent, fixture, coachName, coachPersonality } = params;
  const prestige = club.prestige || 3;
  const energy = player.energy ?? 100;
  const coachTrust = player.relationships?.coach ?? 60;
  const ovrGap = (topCompetitor?.ovr ?? 76) - player.ovr;

  const userRecentRating = getUserRecentRating(player);
  const userRecentMinutesAvg = getUserRecentMinutesAvg(player);
  const competitorRecentRating = getCompetitorRecentRating(
    player,
    topCompetitor,
    player.currentMatchDay || 1
  );

  // Dificuldade e peso do adversário/jogo
  const isDerby = Boolean(
    opponent &&
      club.rivalClubs?.some(r => opponent.name.includes(r) || opponent.shortName.includes(r))
  );
  const isHighStakes = Boolean(
    fixture?.isCupKnockout ||
      fixture?.trophyName ||
      isDerby ||
      (opponent && opponent.prestige >= 4 && opponent.prestige >= prestige)
  );
  const isEasyRotation = Boolean(
    opponent &&
      !isHighStakes &&
      (prestige - opponent.prestige >= 2 ||
        (fixture?.competitionType === 'state_cup' && opponent.prestige <= 2))
  );

  const opponentDifficultyLabel = isEasyRotation
    ? 'Jogo Acessível · Rodízio'
    : isHighStakes
    ? isDerby
      ? 'Clássico Pesado'
      : 'Confronto de Alto Risco'
    : 'Confronto Equilibrado';

  // Contagem de concorrentes acima do jogador além do #1
  const extraBetterCompetitors = competitors
    .slice(1)
    .filter(c => c.ovr >= player.ovr + 2).length;

  // Caso especial: DM veta por desgaste crítico
  if (energy < 52) {
    return {
      role: 'rest_full',
      roleLabel: 'Poupado pelo DM (Gestão Física)',
      entryMinute: 90,
      coachQuote: `"${coachName}: 'Com ${energy}% de fôlego o risco de lesão muscular é alto. Fica fora hoje para voltar 100% na próxima rodada.'"`,
      explanation: `Decisão preventiva da fisiologia por energia física baixa (${energy}%).`,
      factors: {
        competitorName: topCompetitor.name,
        competitorOvr: topCompetitor.ovr,
        competitorRecentRating,
        competitorsCount: competitors.length,
        userRecentRating,
        userRecentMinutesAvg,
        opponentName: opponent?.shortName || 'Adversário',
        opponentDifficultyLabel,
        score: 15,
        reasons: [`Fôlego crítico (${energy}%) vetado pelo DM`],
      },
    };
  }

  let score = 52;
  const reasons: string[] = [];

  // 1. Concorrência no setor
  const gapPenalty = ovrGap > 0 ? Math.min(26, Math.round(ovrGap * 1.35)) : Math.max(-14, Math.round(ovrGap * 1.5));
  score -= gapPenalty;
  if (ovrGap >= 8) {
    reasons.push(`${topCompetitor.name} (${topCompetitor.ovr} OVR) tem larga vantagem técnica`);
  } else if (ovrGap <= 1) {
    reasons.push(`Você briga de igual para igual com ${topCompetitor.name} (${topCompetitor.ovr} OVR)`);
  }

  if (extraBetterCompetitors > 0) {
    score -= Math.min(2, extraBetterCompetitors) * 3;
    if (extraBetterCompetitors >= 2) {
      reasons.push(`${extraBetterCompetitors + 1} concorrentes acima no setor fecham espaço`);
    }
  }

  // 2. Maturação de idade (jovens de 16-18 anos em clubes grandes/gigantes)
  let agePenalty = 0;
  if (player.age <= 16) {
    agePenalty = prestige >= 5 ? -12 : prestige === 4 ? -9 : -3;
  } else if (player.age === 17) {
    agePenalty = prestige >= 5 ? -7 : prestige === 4 ? -5 : -1;
  } else if (player.age === 18) {
    agePenalty = prestige >= 5 ? -3 : prestige === 4 ? -2 : 0;
  }
  score += agePenalty;
  if (agePenalty <= -9) {
    reasons.push(`Aos ${player.age} anos no ${club.shortName}, a comissão evita queimar etapas`);
  }

  // 3. Peso do adversário / confronto
  if (isEasyRotation) {
    score += 15;
    reasons.push(`Duelo acessível contra ${opponent?.shortName || 'o rival'} favorece rodízio e jovens`);
  } else if (isHighStakes) {
    score -= 13;
    reasons.push(`${opponentDifficultyLabel} contra ${opponent?.shortName || 'o rival'} prioriza titulares cascudos`);
  }

  // 4. Notas recentes do próprio jogador
  const hasPlayedMatches = (player.matchHistory || []).some(
    e => !e.skippedReason && (e.minutesPlayed ?? 60) > 0
  );
  if (hasPlayedMatches) {
    const userFormDelta = clamp(Math.round((userRecentRating - 6.7) * 14), -16, 18);
    score += userFormDelta;
    if (userRecentRating >= 7.3) {
      reasons.push(`Sua média recente (${userRecentRating.toFixed(1)}) pede passagem no time`);
    } else if (userRecentRating < 6.2) {
      reasons.push(`Suas notas recentes (${userRecentRating.toFixed(1)}) diminuíram sua confiança na fila`);
    }
  }

  // 5. Notas recentes do concorrente
  const compFormDelta = clamp(Math.round((6.9 - competitorRecentRating) * 12), -12, 12);
  score += compFormDelta;
  if (competitorRecentRating <= 6.5) {
    reasons.push(`Má fase de ${topCompetitor.name} (${competitorRecentRating.toFixed(1)}) abre brecha para você`);
  } else if (competitorRecentRating >= 7.4) {
    reasons.push(`${topCompetitor.name} vive grande fase (${competitorRecentRating.toFixed(1)})`);
  }

  // 6. Confiança do técnico, treino semanal e postura extracampo
  score += Math.round((coachTrust - 60) * 0.4);
  const currentRoundTraining =
    player.lastTrainingResult && player.lastTrainingResult.round === (player.currentMatchDay || 1)
      ? player.lastTrainingResult
      : undefined;
  if (currentRoundTraining?.outcomeType === 'crit_success') {
    score += 10;
    reasons.push('Treino de gala na semana subiu sua cotação');
  } else if (currentRoundTraining?.outcomeType === 'success') {
    score += 5;
  } else if (currentRoundTraining?.outcomeType === 'negative') {
    score -= 8;
  }

  if (player.lifestylePersona === 'disciplinado_extremo') score += 5;
  else if (player.lifestylePersona === 'festeiro_resenha') score -= 7;

  // 7. Personalidade real do treinador em vigor
  if (coachPersonality) {
    if (coachPersonality.id === 'disciplinador_tatico') {
      if (player.lifestylePersona === 'disciplinado_extremo') {
        score += 7;
        reasons.push(`${coachName} (General Tático) premia sua disciplina no CT`);
      } else if (player.lifestylePersona === 'festeiro_resenha') {
        score -= 10;
        reasons.push(`${coachName} reprova noitadas e exige rigor tático`);
      }
      if (currentRoundTraining?.outcomeType === 'crit_success') score += 4;
      if (coachTrust < 65) score -= 4;
    } else if (coachPersonality.id === 'desenvolvedor_base') {
      if (player.age <= 19) {
        score += 7;
        reasons.push(`${coachName} aposta sem medo em jovens da base`);
      }
    } else if (coachPersonality.id === 'pragmatico_hierarquico') {
      if (ovrGap >= 2 && player.age <= 20) {
        score -= 6;
        reasons.push(`${coachName} prioriza medalhões experientes no 11 inicial`);
      } else if (player.age >= 25 || coachTrust >= 80) {
        score += 5;
      }
    } else if (coachPersonality.id === 'doutrinador_autoral') {
      const passVisionAvg = ((player.attributes.passing || 65) + (player.attributes.vision || 65)) / 2;
      if (passVisionAvg >= 74) {
        score += 6;
        reasons.push(`${coachName} valoriza sua leitura conceitual e passe`);
      } else if (passVisionAvg < 62) {
        score -= 5;
        reasons.push(`${coachName} cobra maior refino associativo no modelo de jogo`);
      }
    } else if (coachPersonality.id === 'relacional_paizao') {
      if (player.lifestylePersona === 'festeiro_resenha') {
        score += 7; // Cancela penalidade de resenha
      }
      if (hasPlayedMatches && userRecentRating < 6.4) {
        score += 6;
        reasons.push(`${coachName} segura sua onda mesmo em sequência irregular`);
      } else if ((player.relationships?.teammates ?? 70) >= 75) {
        score += 5;
      }
    } else if (coachPersonality.id === 'estrategista_competitivo') {
      if ((player.attributes.physical || 65) >= 72) {
        score += 6;
        reasons.push(`${coachName} gosta do seu vigor para duelos físicos`);
      }
      if (energy < 70) score -= 4;
    }
  }

  const finalScore = clamp(Math.round(score), 0, 100);
  const topReasons = reasons.slice(0, 3);
  if (topReasons.length === 0) {
    topReasons.push(`Concorrência equilibrada com ${topCompetitor.name} (${topCompetitor.ovr} OVR)`);
  }

  let role: PlayingTimeRole = 'sub_60';
  let entryMinute = 62;
  let roleLabel = '';
  let coachQuote = '';

  const oppName = opponent?.shortName || 'o adversário';

  if (player.position === 'GOL') {
    const isCupOrRotation =
      isEasyRotation ||
      fixture?.competitionType === 'national_cup' ||
      fixture?.competitionType === 'state_cup';
    const startThreshold = isCupOrRotation ? 52 : 64;

    if (finalScore >= startThreshold && energy >= 60) {
      role = 'start';
      entryMinute = 0;
      roleLabel = 'Goleiro Titular (90 min)';
      coachQuote = isCupOrRotation
        ? `"${coachName}: 'Vou rodar a meta contra o ${oppName} e a camisa 1 é sua hoje! Segurança absoluta debaixo das traves desde o início.'"`
        : `"${coachName}: 'Você assumiu a titularidade no gol contra o ${oppName}. Comande a defesa pelos 90 minutos!'"`;
    } else {
      role = 'bench_unused';
      entryMinute = 90;
      roleLabel = 'Goleiro Reserva · Banco (0 min)';
      coachQuote = `"${coachName}: '${topCompetitor.name} (${topCompetitor.ovr} OVR) começa com a camisa 1 contra o ${oppName}. Goleiro só entra no meio do jogo em caso de emergência, então mantenha o foco no CT para ganhar a titularidade nas copas e jogos seguintes.'"`;
    }
  } else if (finalScore >= 66 && energy >= 62) {
    role = 'start';
    entryMinute = 0;
    roleLabel = 'Titular no 11 Inicial';
    coachQuote = isEasyRotation
      ? `"${coachName}: 'Vou rodar o elenco contra o ${oppName} e você começa entre os 11 hoje. Quero ritmo alto desde o apito inicial!'"`
      : hasPlayedMatches && userRecentRating >= 7.2
      ? `"${coachName}: 'Sua média ${userRecentRating.toFixed(1)} nos últimos jogos não deixa dúvida: a vaga de ${topCompetitor.name} é sua hoje!'"`
      : `"${coachName}: 'Confio na sua entrega no CT. Hoje você inicia jogando contra o ${oppName}. Honre essa camisa!'"`;
  } else if (finalScore >= 46) {
    role = 'sub_60';
    entryMinute = clamp(Math.round(70 - (finalScore - 46) * 0.65), 56, 70);
    roleLabel = `Banco · Entra por volta dos ${entryMinute}'`;
    coachQuote = `"${coachName}: '${topCompetitor.name} (${topCompetitor.ovr} OVR, média ${competitorRecentRating.toFixed(1)}) inicia contra o ${oppName}, mas te aciono por volta dos ${entryMinute} minutos para mudar o ritmo.'"`;
  } else if (finalScore >= 28) {
    role = 'sub_late';
    entryMinute = clamp(Math.round(84 - (finalScore - 28) * 0.45), 75, 84);
    roleLabel = `Minutos Finais · Entra aos ${entryMinute}'`;
    coachQuote = `"${coachName}: 'Jogo duro contra o ${oppName}. ${topCompetitor.name} segura o setor e você fica pronto no banco para entrar na reta final, por volta dos ${entryMinute} minutos.'"`;
  } else {
    role = 'bench_unused';
    entryMinute = 90;
    roleLabel = 'Relacionado no Banco · Sem previsão (0 min)';
    coachQuote = `"${coachName}: 'Contra o ${oppName}, o elenco pede rodagem de ${topCompetitor.name} (${topCompetitor.ovr} OVR). Você compõe o banco hoje e só entra se o placar permitir nos minutos finais.'"`;
  }

  return {
    role,
    roleLabel,
    entryMinute,
    coachQuote,
    explanation: topReasons.join(' • '),
    factors: {
      competitorName: topCompetitor.name,
      competitorOvr: topCompetitor.ovr,
      competitorRecentRating,
      competitorsCount: competitors.length,
      userRecentRating,
      userRecentMinutesAvg,
      opponentName: oppName,
      opponentDifficultyLabel,
      score: finalScore,
      reasons: topReasons,
    },
  };
}

export function evaluatePlayerTransferStatus(
  player: PlayerProfile
): 'indispensavel' | 'rotacao' | 'emprestavel' | 'lista_transferencias' {
  const seasonHistory = (player.matchHistory || []).filter(
    e => e.seasonYear === player.seasonYear && !e.skippedReason
  );
  const seasonGames = Math.max(seasonHistory.length, player.currentSeasonStats?.games || 0);

  if (seasonGames < 3) {
    return player.ovr >= 78 ? 'indispensavel' : 'rotacao';
  }

  const avgMin = getUserRecentMinutesAvg(player);
  const userRating = getUserRecentRating(player);
  const unusedCount = Math.max(
    player.currentSeasonStats?.unusedBenchGames || 0,
    seasonHistory.filter(e => e.minutesPlayed === 0).length
  );

  if (avgMin >= 65 && userRating >= 7.0) {
    return 'indispensavel';
  }

  if (player.age <= 21 && (avgMin < 32 || unusedCount >= 2) && !player.loanStatus) {
    return 'emprestavel';
  }

  if (
    (avgMin < 22 && seasonGames >= 5) ||
    (player.age >= 22 && avgMin < 30 && (player.relationships?.coach ?? 60) < 52)
  ) {
    return 'lista_transferencias';
  }

  return 'rotacao';
}

export function getAvailableLoanOrSaleOffers(player: PlayerProfile): SquadMarketOffer[] {
  const currentClub = CLUBS[player.currentClub] || findClub(player.currentClub);
  const parentClub = player.loanStatus?.parentClub
    ? CLUBS[player.loanStatus.parentClub] || findClub(player.loanStatus.parentClub)
    : undefined;
  const currentPrestige = currentClub?.prestige || 3;
  const currentCountry = currentClub?.country || 'BRASIL';
  const currentLeagueTier = LEAGUES[currentClub?.leagueId || '']?.tier || 1;
  const status = evaluatePlayerTransferStatus(player);
  const preferLoan = status === 'emprestavel' || (player.age <= 21 && !player.loanStatus);
  const offerType: 'loan' | 'sale' = preferLoan ? 'loan' : 'sale';

  const baseNonRivals = Array.from(
    new Map(Object.values(CLUBS).map(c => [c.id, c])).values()
  ).filter(
    c =>
      !c.isContinentalOnly &&
      Boolean(LEAGUES[c.leagueId]) &&
      c.id !== currentClub?.id &&
      c.name !== player.currentClub &&
      (!parentClub || (c.id !== parentClub.id && c.name !== parentClub.name)) &&
      !areClubsRivals(currentClub, c) &&
      (!parentClub || !areClubsRivals(parentClub, c)) &&
      (c.squad?.length || 0) >= 11
  );

  // Em empréstimos de clubes de ponta (prestígio >= 4), também não fortalece concorrentes diretos do G4/título da mesma 1ª divisão
  const withoutTitleContenders =
    offerType === 'loan' && currentPrestige >= 4 && currentLeagueTier === 1
      ? baseNonRivals.filter(
          c => !(c.leagueId === currentClub?.leagueId && (c.prestige || 3) >= 4)
        )
      : baseNonRivals;

  const uniqueClubs = withoutTitleContenders.length > 0 ? withoutTitleContenders : baseNonRivals;

  const scored = uniqueClubs.map(c => {
    let score = 0;
    const prestigeDiff = currentPrestige - (c.prestige || 3);

    if (offerType === 'loan') {
      // Empréstimo prioriza clubes 1-2 degraus abaixo onde o jovem terá titularidade
      if (prestigeDiff === 1 || prestigeDiff === 2) score += 30;
      else if (prestigeDiff === 0) score += 10;
      else if (prestigeDiff < 0) score -= 25;
      if (c.country === currentCountry) score += 18;
    } else {
      // Venda prioriza clubes compatíveis com o OVR atual do jogador
      const targetPrestige = clamp(Math.round((player.ovr - 54) / 7), 1, 5);
      score += 24 - Math.abs((c.prestige || 3) - targetPrestige) * 8;
      if (c.country === currentCountry) score += 10;
    }

    // Avalia se o concorrente no clube destino deixa mais espaço
    const bestDestComp = (c.squad || [])
      .filter(p => p.position === player.position)
      .sort((a, b) => b.ovr - a.ovr)[0];
    if (!bestDestComp || bestDestComp.ovr <= player.ovr + 4) {
      score += 14;
    }

    // Desempate determinístico leve
    score += ((c.name.length * 3 + (player.currentMatchDay || 1)) % 5);
    return { club: c, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const avgMin = getUserRecentMinutesAvg(player);

  return scored.slice(0, 3).map(({ club }) => {
    if (offerType === 'loan') {
      return {
        type: 'loan',
        targetClub: club,
        reasonTitle: `${club.shortName} pede seu empréstimo para te dar sequência`,
        reasonText: `Com média de ${avgMin} min/jogo no ${currentClub?.shortName || player.currentClub}, a diretoria e seu empresário negociam um empréstimo até o fim da temporada para você ganhar rodagem como titular no ${club.name} (${club.league}).`,
        expectedRoleLabel: 'Titular / Alta Minutagem no Empréstimo',
        feeOrBonusText: 'Empréstimo de 1 temporada · Retorno garantido',
      };
    }
    const feeM = Math.max(0.5, Number((player.marketValueEur * 0.9).toFixed(1)));
    return {
      type: 'sale',
      targetClub: club,
      reasonTitle: `${club.shortName} apresenta proposta de compra definitiva`,
      reasonText: `Sem espaço na rotação do ${currentClub?.shortName || player.currentClub} (${avgMin} min/jogo), o clube aceita te liberar em definitivo para o ${club.name} (${club.league}), onde você chega para brigar pela camisa titular.`,
      expectedRoleLabel: 'Titular / Recomeço de Carreira',
      feeOrBonusText: `Transferência estimada: €${feeM.toFixed(1)}M`,
    };
  });
}

export function evaluateLowMinutesMarketOffer(player: PlayerProfile): SquadMarketOffer | null {
  const round = Math.max(player.currentMatchDay || 1, (player.currentSeasonStats?.games || 0) + 1);
  if (round < 4) return null;
  if (player.lastMarketDecisionRound && round - player.lastMarketDecisionRound < 4) {
    return null;
  }

  const status = evaluatePlayerTransferStatus(player);
  if (status !== 'emprestavel' && status !== 'lista_transferencias') {
    return null;
  }

  const offers = getAvailableLoanOrSaleOffers(player);
  const firstOffer = offers[0] || null;
  if (!firstOffer) return null;
  if (player.loanStatus && firstOffer.type === 'loan') return null;

  return firstOffer;
}
