import {
  CareerNarrativeArc,
  CareerPromise,
  NewsArticle,
  PlayerProfile,
} from '../types';
import { findClub } from '../data/clubs';
import { hydrateFMAttributes } from './footballManagerAttributes';
import { createMemory } from './careerMemory';
import { getEffectiveClubCoachName } from './backstageTwistsService';
import { getCoachPersonality } from './coachPersonalityService';
import { createCareerPromise, createNarrativeArc } from './narrativeArcService';
import { ensurePlayerEconomy } from './economyAndContractService';
import { getOrInitTeammateAffinities } from './teammateAffinityService';
import { getNextMatchFixture } from './tournamentService';

export type ProactiveCategory = 'coach_room' | 'media_social';

export interface ProactiveActionItem {
  id: string;
  category: ProactiveCategory;
  title: string;
  description: string;
  risk: 'baixo' | 'medio' | 'alto';
  effectHint: string;
  disabledReason?: string;
}

export interface ProactiveActionOutcome {
  updatedPlayer: PlayerProfile;
  title: string;
  outcomeText: string;
  tone: 'emerald' | 'amber' | 'rose';
  createdPromise?: CareerPromise;
  createdArc?: CareerNarrativeArc;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getRecentAvgRating(player: PlayerProfile): number {
  const played = (player.matchHistory || [])
    .filter(m => !m.skippedReason && (m.minutesPlayed ?? 60) > 0)
    .slice(-5);
  if (played.length === 0) return 6.6;
  return played.reduce((acc, m) => acc + (m.rating || 6.5), 0) / played.length;
}

export function getProactiveCooldownStatus(player: PlayerProfile): {
  canUseCoachRoom: boolean;
  canUseMedia: boolean;
  coachWaitRounds: number;
  mediaWaitRounds: number;
} {
  const round = Math.max(1, player.currentMatchDay || 1);
  if (player.isOffseasonWindow || round > 38) {
    return {
      canUseCoachRoom: false,
      canUseMedia: false,
      coachWaitRounds: 0,
      mediaWaitRounds: 0,
    };
  }
  const lastCoach = player.proactiveCooldowns?.lastCoachRoomRound;
  const lastMedia = player.proactiveCooldowns?.lastMediaActionRound;
  const coachWaitRounds =
    typeof lastCoach === 'number' && round >= lastCoach && round - lastCoach < 2
      ? 2 - (round - lastCoach)
      : 0;
  const mediaWaitRounds =
    typeof lastMedia === 'number' && round >= lastMedia && round - lastMedia < 1
      ? 1 - (round - lastMedia)
      : 0;

  return {
    canUseCoachRoom: coachWaitRounds === 0,
    canUseMedia: mediaWaitRounds === 0,
    coachWaitRounds,
    mediaWaitRounds,
  };
}

export function getAvailableProactiveActions(player: PlayerProfile): {
  coachRoom: ProactiveActionItem[];
  mediaSocial: ProactiveActionItem[];
} {
  const club = findClub(player.currentClub);
  const coachName = getEffectiveClubCoachName(player, club);
  let nextOpp = 'o próximo adversário';
  try {
    nextOpp = getNextMatchFixture(player).opponent.shortName;
  } catch {
    nextOpp = 'o próximo adversário';
  }

  const coachRoom: ProactiveActionItem[] = [
    {
      id: 'ask_more_minutes',
      category: 'coach_room',
      title: `Pedir mais minutos e titularidade a ${coachName}`,
      description: 'Conversar olho no olho no CT exigindo espaço real e assumindo meta em campo.',
      risk: 'medio',
      effectHint: 'Pode abrir promessa de 3 jogos valendo moral + confiança do técnico',
    },
    {
      id: 'ask_set_pieces',
      category: 'coach_room',
      title: 'Pedir para ser o batedor oficial de faltas e bolas paradas',
      description: 'Provar no treino que seu pé calibrado merece a bola parada da equipe.',
      risk: 'baixo',
      effectHint: player.freeKickTakerPrivilege
        ? 'Já liberado nesta temporada'
        : 'Libera privilégio real na cobrança de faltas',
      disabledReason: player.freeKickTakerPrivilege ? 'Você já tem o aval da comissão para faltas.' : undefined,
    },
    {
      id: 'ask_tactical_freedom',
      category: 'coach_room',
      title: 'Pedir liberdade tática para flutuar no ataque',
      description: 'Sugerir ao treinador menos rigidez posicional para criar e finalizar mais.',
      risk: 'alto',
      effectHint: 'Reação depende da personalidade do técnico; pode gerar arco tático!',
    },
    {
      id: 'demand_contract_raise',
      category: 'coach_room',
      title: 'Procurar a diretoria e pedir valorização salarial',
      description: 'Cobrar aumento compatível com seu peso atual no elenco.',
      risk: 'alto',
      effectHint: 'Pode render aumento imediato de +15% ou ruído com a diretoria',
    },
    {
      id: 'request_loan_or_transfer',
      category: 'coach_room',
      title:
        player.age <= 21
          ? 'Pedir empréstimo imediato para ter sequência de jogos'
          : 'Pedir liberação / colocação na lista de transferências',
      description: 'Sinalizar nos bastidores que precisa de novos ares ou minutos garantidos.',
      risk: 'alto',
      effectHint: 'Altera seu status de mercado e movimenta propostas na janela',
    },
  ];

  const mediaSocial: ProactiveActionItem[] = [
    {
      id: 'hype_next_match',
      category: 'media_social',
      title: `Botar fogo antes do duelo contra o ${nextOpp}`,
      description: 'Dar entrevista confiante prometendo entrega total e atuação decisiva.',
      risk: 'medio',
      effectHint: '+Torcida imediata + Promessa de 1 jogo contra o rival!',
    },
    {
      id: 'clap_back_critics',
      category: 'media_social',
      title: 'Rebater críticas de comentaristas nas redes sociais',
      description: 'Responder à bancada ao vivo sem filtro para incendiar a torcida.',
      risk: 'alto',
      effectHint: '+Torcida, risco com técnico disciplinador e chance de arco midiático',
    },
    {
      id: 'defend_teammate',
      category: 'media_social',
      title: 'Blindar companheiro criticado em entrevista coletiva',
      description: 'Sair em defesa de um colega de vestiário diante da imprensa.',
      risk: 'baixo',
      effectHint: '+10 Química real em campo + Vestiário fechado com você',
    },
    {
      id: 'calm_fans_post',
      category: 'media_social',
      title: 'Publicar recado maduro acalmando a torcida',
      description: 'Assumir responsabilidade, pedir apoio da arquibancada e unir o clube.',
      risk: 'baixo',
      effectHint: '+Torcida, +Técnico e +Moral sem desgaste',
    },
  ];

  return { coachRoom, mediaSocial };
}

export function executeProactiveAction(
  rawPlayer: PlayerProfile,
  actionId: string
): ProactiveActionOutcome {
  let player = ensurePlayerEconomy(rawPlayer);
  const club = findClub(player.currentClub);
  const coachName = getEffectiveClubCoachName(player, club);
  const personality = getCoachPersonality(coachName, club.name);
  const round = Math.max(1, player.currentMatchDay || 1);
  if (player.isOffseasonWindow || round > 38) {
    return {
      updatedPlayer: player,
      title: 'Janela de Temporada Aberta',
      outcomeText: 'Inicie a nova temporada ou feche transferência antes de abrir cobranças internas e entrevistas da semana.',
      tone: 'amber',
    };
  }
  const coachTrust = player.relationships?.coach ?? 65;
  const recentAvg = getRecentAvgRating(player);

  let nextOppName = 'o rival';
  try {
    nextOppName = getNextMatchFixture(player).opponent.shortName;
  } catch {
    nextOppName = 'o rival';
  }

  const stampCooldown = (cat: ProactiveCategory, p: PlayerProfile): PlayerProfile => ({
    ...p,
    proactiveCooldowns: {
      ...(p.proactiveCooldowns || {}),
      ...(cat === 'coach_room' ? { lastCoachRoomRound: round } : { lastMediaActionRound: round }),
    },
  });

  const cooldownStatus = getProactiveCooldownStatus(player);
  const isCoachRoomAction =
    actionId === 'ask_more_minutes' ||
    actionId === 'ask_set_pieces' ||
    actionId === 'ask_tactical_freedom' ||
    actionId === 'demand_contract_raise' ||
    actionId === 'request_loan_or_transfer';

  if (isCoachRoomAction && !cooldownStatus.canUseCoachRoom) {
    return {
      updatedPlayer: player,
      title: 'Sala do Técnico em Recesso',
      outcomeText: `Aguarde ${cooldownStatus.coachWaitRounds} rodada(s) para uma nova cobrança formal com ${coachName} e a diretoria.`,
      tone: 'amber',
    };
  }
  if (!isCoachRoomAction && !cooldownStatus.canUseMedia) {
    return {
      updatedPlayer: player,
      title: 'Imprensa em Cooldown',
      outcomeText: 'Você já se pronunciou nesta rodada. Aguarde a próxima semana para nova declaração pública.',
      tone: 'amber',
    };
  }

  // ---------------- SALA DO TÉCNICO & DIRETORIA ----------------
  if (actionId === 'ask_more_minutes') {
    const coachOpen =
      coachTrust >= (personality.id === 'disciplinador_tatico' || personality.id === 'pragmatico_hierarquico' ? 66 : 54) ||
      recentAvg >= 7.0;

    if (coachOpen) {
      const remainingSeasonRounds = Math.max(1, 38 - round + 1);
      const deadline = Math.min(38, round + 2);
      const isDefPos = player.position === 'GOL' || player.position === 'ZAG';
      const goalTarget = Math.max(1, Math.min(2, remainingSeasonRounds));
      const promise = createCareerPromise(
        player,
        isDefPos
          ? {
              title: `Responder à Chance de ${coachName}`,
              description: `Manter nota média >= 7.2 até a rodada ${deadline} para travar vaga no time.`,
              issuer: 'coach',
              issuerName: coachName,
              metric: 'avg_rating',
              targetValue: 7.2,
              startRound: round,
              deadlineRound: deadline,
              rewardSummary: '+12% Técnico, +9% Torcida e status em alta',
              penaltySummary: '-12% Técnico por promessa não entregue',
            }
          : {
              title: `Responder à Chance de ${coachName}`,
              description: `Somar ${goalTarget} participação(ões) em gol até a rodada ${deadline} para travar vaga no time.`,
              issuer: 'coach',
              issuerName: coachName,
              metric: 'goal_contributions',
              targetValue: goalTarget,
              startRound: round,
              deadlineRound: deadline,
              rewardSummary: '+12% Técnico, +9% Torcida e status em alta',
              penaltySummary: '-12% Técnico por promessa não entregue',
            }
      );

      const news: NewsArticle = {
        id: `news_pro_min_${Date.now()}`,
        round,
        matchDay: round,
        dateStr: new Date().toLocaleDateString('pt-BR'),
        outlet: 'ge.globo',
        badgeColor: '#10B981',
        category: 'locker_room',
        categoryLabel: 'Sala do Técnico',
        headline: `${coachName} aceita desafio de ${player.surname} e promete mais minutos no ${club.shortName}`,
        snippet: `Em conversa franca no CT, o técnico (${personality.shortTag}) comprou a ambição do jogador e espera resposta imediata contra o ${nextOppName}.`,
      };

      const updatedPlayer = stampCooldown('coach_room', {
        ...player,
        moral: clamp((player.moral || 80) + 6, 0, 100),
        relationships: {
          ...player.relationships,
          coach: clamp(coachTrust + 5, 0, 100),
        },
        activePromises: [promise, ...(player.activePromises || [])],
        newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
      });

      return {
        updatedPlayer,
        title: `${coachName} Topou o Desafio!`,
        outcomeText: isDefPos
          ? `${coachName} (${personality.shortTag}) respeitou sua cobrança (+5% Técnico) e cobrou entrega: nota média >= 7.2 até a rodada ${promise.deadlineRound}!`
          : `${coachName} (${personality.shortTag}) respeitou sua cobrança por minutos e aumentou sua moral na fila (+5% Técnico), mas cobrou entrega: ${goalTarget} participação(ões) em gol até a rodada ${promise.deadlineRound}!`,
        tone: 'emerald',
        createdPromise: promise,
      };
    }

    const updatedPlayer = stampCooldown('coach_room', {
      ...player,
      moral: clamp((player.moral || 80) - 4, 0, 100),
      relationships: {
        ...player.relationships,
        coach: clamp(coachTrust - 5, 0, 100),
      },
    });

    return {
      updatedPlayer,
      title: `${coachName} Segurou o Freio`,
      outcomeText: `${coachName} (${personality.shortTag}) achou sua cobrança prematura diante da confiança atual (${coachTrust}%) e pediu resposta primeiro nos treinos (-5% Técnico).`,
      tone: 'rose',
    };
  }

  if (actionId === 'ask_set_pieces') {
    if (player.freeKickTakerPrivilege) {
      return {
        updatedPlayer: player,
        title: 'Batedor Oficial Confirmado',
        outcomeText: 'Você já possui prioridade oficial para cobrar as faltas da equipe nesta temporada.',
        tone: 'emerald',
      };
    }
    const hydrated = hydrateFMAttributes(player.attributes, player.position);
    const fkStat = hydrated.freeKicks ?? hydrated.passing ?? 65;
    const penStat = hydrated.penalties ?? hydrated.finalization ?? 65;
    const approved = fkStat >= 68 || penStat >= 70 || coachTrust >= 76;

    if (approved) {
      const news: NewsArticle = {
        id: `news_pro_fk_${Date.now()}`,
        round,
        matchDay: round,
        dateStr: new Date().toLocaleDateString('pt-BR'),
        outlet: 'Lance!',
        badgeColor: '#10B981',
        category: 'locker_room',
        categoryLabel: 'Bola Parada',
        headline: `${player.surname} assume prioridade nas faltas do ${club.shortName}`,
        snippet: `Após mostrar precisão nos treinos de bola parada, ${coachName} liberou o atleta para chamar a responsabilidade na meia-lua.`,
      };

      const updatedPlayer = stampCooldown('coach_room', {
        ...player,
        freeKickTakerPrivilege: true,
        moral: clamp((player.moral || 80) + 5, 0, 100),
        relationships: {
          ...player.relationships,
          coach: clamp(coachTrust + 3, 0, 100),
        },
        newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
      });

      return {
        updatedPlayer,
        title: 'Sinal Verde na Bola Parada!',
        outcomeText: `${coachName} aprovou sua precisão (Faltas ${fkStat})! A partir de agora você tem prioridade real sobre os veteranos para cobrar faltas na entrada da área.`,
        tone: 'emerald',
      };
    }

    const updatedPlayer = stampCooldown('coach_room', {
      ...player,
      relationships: {
        ...player.relationships,
        coach: clamp(coachTrust - 2, 0, 100),
      },
    });
    return {
      updatedPlayer,
      title: 'Treine Mais Bola Parada Primeiro',
      outcomeText: `${coachName} foi direto: com Faltas (${fkStat}) abaixo do ideal, os veteranos continuam com a prioridade. Evolua Bolas Paradas nos treinos semanais para ganhar a vaga.`,
      tone: 'amber',
    };
  }

  if (actionId === 'ask_tactical_freedom') {
    const welcomesFreedom =
      personality.id === 'relacional_paizao' || personality.id === 'desenvolvedor_base';

    if (welcomesFreedom && coachTrust >= 58) {
      const updatedPlayer = stampCooldown('coach_room', {
        ...player,
        moral: clamp((player.moral || 80) + 7, 0, 100),
        relationships: {
          ...player.relationships,
          coach: clamp(coachTrust + 4, 0, 100),
          fans: clamp((player.relationships?.fans ?? 70) + 3, 0, 100),
        },
      });
      return {
        updatedPlayer,
        title: `${coachName} Liberou Seu Talento!`,
        outcomeText: `Com perfil "${personality.shortTag}", ${coachName} adorou sua iniciativa e deu carta branca para você flutuar entre as linhas (+7 Moral, +4% Técnico).`,
        tone: 'emerald',
      };
    }

    const arc = createNarrativeArc(
      player,
      'tactical_rebellion',
      coachName,
      'Pedido de maior liberdade tática',
      1
    );
    const updatedPlayer = stampCooldown('coach_room', {
      ...player,
      moral: clamp((player.moral || 80) - 2, 0, 100),
      relationships: {
        ...player.relationships,
        coach: clamp(coachTrust - 7, 0, 100),
      },
      activeArcs: arc ? [arc, ...(player.activeArcs || [])] : player.activeArcs,
    });

    return {
      updatedPlayer,
      title: `Atrito de Prancheta com ${coachName}!`,
      outcomeText: `${coachName} (${personality.shortTag}) não aceitou quebrar o esquema tático (-7% Técnico). Essa discussão vai reverberar nos bastidores nas próximas semanas!`,
      tone: 'rose',
      createdArc: arc || undefined,
    };
  }

  if (actionId === 'demand_contract_raise') {
    const gamesPlayed = player.currentSeasonStats?.games || 0;
    const deservesRaise =
      (gamesPlayed >= 3 && recentAvg >= 7.1) || player.ovr >= 78;

    if (deservesRaise && player.contract) {
      const prevSalary = player.contract.monthlySalaryEur;
      const newSalary = Math.min(550_000, Math.round(prevSalary * 1.16));
      const news: NewsArticle = {
        id: `news_pro_raise_${Date.now()}`,
        round,
        matchDay: round,
        dateStr: new Date().toLocaleDateString('pt-BR'),
        outlet: 'UOL Esporte',
        badgeColor: '#10B981',
        category: 'transfer',
        categoryLabel: 'Valorização Salarial',
        headline: `${club.shortName} reajusta salário de ${player.surname} após cobrança de estafe`,
        snippet: `Em reconhecimento ao rendimento dentro de campo, a diretoria elevou os vencimentos para €${newSalary.toLocaleString('pt-BR')}/mês.`,
      };

      const updatedPlayer = stampCooldown('coach_room', {
        ...player,
        moral: clamp((player.moral || 80) + 8, 0, 100),
        contract: {
          ...player.contract,
          monthlySalaryEur: newSalary,
        },
        relationships: {
          ...player.relationships,
          board: clamp((player.relationships?.board ?? 70) - 3, 0, 100),
        },
        newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
      });

      return {
        updatedPlayer,
        title: 'Reajuste Salarial Aprovado!',
        outcomeText: `A diretoria reconheceu seu momento e aumentou seu salário mensal de €${prevSalary.toLocaleString('pt-BR')} para €${newSalary.toLocaleString('pt-BR')}/mês (+16%)!`,
        tone: 'emerald',
      };
    }

    const arc = createNarrativeArc(
      player,
      'secret_agent_talks',
      'Diretoria',
      'Pedido de aumento recusado',
      1
    );
    const updatedPlayer = stampCooldown('coach_room', {
      ...player,
      relationships: {
        ...player.relationships,
        board: clamp((player.relationships?.board ?? 70) - 8, 0, 100),
      },
      activeArcs: arc ? [arc, ...(player.activeArcs || [])] : player.activeArcs,
    });

    return {
      updatedPlayer,
      title: 'Diretoria Fechou a Porta ao Aumento',
      outcomeText: `Os dirigentes alegaram que seus números atuais (média ${recentAvg.toFixed(1)}) ainda não justificam aumento (-8% Diretoria). Rumores de insatisfação começam a vazar...`,
      tone: 'rose',
      createdArc: arc || undefined,
    };
  }

  if (actionId === 'request_loan_or_transfer') {
    const newStatus = player.age <= 21 ? 'emprestavel' : 'lista_transferencias';
    const mem = createMemory(player, {
      title:
        newStatus === 'emprestavel'
          ? `Solicitou Empréstimo no ${club.shortName}`
          : `Pediu Liberação no ${club.shortName}`,
      description: `Procurou a diretoria na rodada ${round} buscando mais minutagem e visibilidade no mercado.`,
      category: 'transfer',
      impactSummary: `Status alterado para ${newStatus === 'emprestavel' ? 'Disponível por Empréstimo' : 'Lista de Transferências'}`,
      tags: ['#mercado', '#bastidores'],
      importance: 'media',
    });
    const news: NewsArticle = {
      id: `news_pro_mkt_${Date.now()}`,
      round,
      matchDay: round,
      dateStr: new Date().toLocaleDateString('pt-BR'),
      outlet: 'Fabrizio Romano',
      badgeColor: '#F59E0B',
      category: 'transfer',
      categoryLabel: 'Mercado da Bola',
      headline: `${player.surname} pede para ser negociado pelo ${club.shortName}`,
      snippet: `Buscando mais protagonismo em campo, o atleta comunicou ao estafe e à diretoria o desejo de ouvir propostas na aba Mercado.`,
    };

    const updatedPlayer = stampCooldown('coach_room', {
      ...player,
      transferStatus: newStatus,
      lastMarketDecisionRound: undefined,
      relationships: {
        ...player.relationships,
        coach: clamp(coachTrust - 6, 0, 100),
        board: clamp((player.relationships?.board ?? 70) - 5, 0, 100),
      },
      memories: [mem, ...(player.memories || [])].slice(0, 60),
      newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
    });

    return {
      updatedPlayer,
      title: 'Pedido Protocolado no Mercado!',
      outcomeText: `Seu status agora é "${newStatus === 'emprestavel' ? 'Emprestável' : 'Lista de Transferências'}". A torcida e o técnico sentiram o pedido (-6% Técnico), mas o Mercado já está agitado!`,
      tone: 'amber',
    };
  }

  // ---------------- IMPRENSA & REDES SOCIAIS ----------------
  if (actionId === 'hype_next_match') {
    const isDefPos = player.position === 'GOL' || player.position === 'ZAG';
    const promise = createCareerPromise(
      player,
      isDefPos
        ? {
            title: `Fechar o Gol Contra o ${nextOppName}`,
            description:
              player.position === 'GOL'
                ? `Segurar o zero ou nota alta contra o ${nextOppName} na rodada ${round}.`
                : `Manter solidez defensiva (nota >= 7.2) contra o ${nextOppName} na rodada ${round}.`,
            issuer: 'self',
            issuerName: 'Declaração Pública',
            metric: player.position === 'GOL' ? 'clean_sheets' : 'avg_rating',
            targetValue: player.position === 'GOL' ? 1 : 7.2,
            startRound: round,
            deadlineRound: round,
            rewardSummary: '+12% Moral, +9% Torcida e respeito do grupo',
            penaltySummary: '-10% Moral e cobrança pesada por falar demais',
          }
        : {
            title: `Decidir Contra o ${nextOppName}`,
            description: `Entregar 1 participação em gol contra o ${nextOppName} na rodada ${round}.`,
            issuer: 'self',
            issuerName: 'Declaração Pública',
            metric: 'goal_contributions',
            targetValue: 1,
            startRound: round,
            deadlineRound: round,
            rewardSummary: '+12% Moral, +9% Torcida e respeito do grupo',
            penaltySummary: '-10% Moral e cobrança pesada por falar demais',
          }
    );

    const news: NewsArticle = {
      id: `news_pro_hype_${Date.now()}`,
      round,
      matchDay: round,
      dateStr: new Date().toLocaleDateString('pt-BR'),
      outlet: 'CazéTV',
      badgeColor: '#F59E0B',
      category: 'interview',
      categoryLabel: 'Clima de Jogo',
      headline: `${player.surname} coloca pimenta antes do duelo contra ${nextOppName}: "Vamos pra cima!"`,
      snippet: `Em declaração confiante, o jogador inflamou a arquibancada e prometeu participação decisiva na próxima partida.`,
      socialMediaPost: {
        author: player.knownName || player.surname,
        handle: `@${player.surname.toLowerCase().replace(/\s+/g, '')}`,
        text: `Respeito máximo ao ${nextOppName}, mas dentro de campo é guerra pelos 3 pontos! Torcida com a gente! 🔥`,
        likes: '18.4k',
      },
    };

    const updatedPlayer = stampCooldown('media_social', {
      ...player,
      moral: clamp((player.moral || 80) + 5, 0, 100),
      relationships: {
        ...player.relationships,
        fans: clamp((player.relationships?.fans ?? 70) + 7, 0, 100),
      },
      activePromises: [promise, ...(player.activePromises || [])],
      newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
    });

    return {
      updatedPlayer,
      title: `Estádio Inflamado Contra o ${nextOppName}!`,
      outcomeText: isDefPos
        ? player.position === 'GOL'
          ? `Sua declaração viralizou (+7% Torcida)! Agora você firmou promessa para o próximo jogo: feche o gol sem sofrer tentos contra o ${nextOppName} ou a cobrança vai pesar.`
          : `Sua declaração viralizou (+7% Torcida)! Agora você firmou promessa para o próximo jogo: garanta solidez defensiva (nota >= 7.2) contra o ${nextOppName} ou a cobrança vai pesar.`
        : `Sua declaração viralizou (+7% Torcida)! Agora você firmou promessa para o próximo jogo: entregue 1 gol ou assistência contra o ${nextOppName} ou a cobrança vai pesar.`,
      tone: 'amber',
      createdPromise: promise,
    };
  }

  if (actionId === 'clap_back_critics') {
    const arc = createNarrativeArc(player, 'media_feud', 'Bancada Esportiva', 'Resposta ácida na imprensa', 1);
    const coachPenalty = personality.id === 'disciplinador_tatico' ? -5 : -1;
    const news: NewsArticle = {
      id: `news_pro_clap_${Date.now()}`,
      round,
      matchDay: round,
      dateStr: new Date().toLocaleDateString('pt-BR'),
      outlet: 'TNT Sports',
      badgeColor: '#EC4899',
      category: 'interview',
      categoryLabel: 'Polêmica na Mídia',
      headline: `${player.surname} rebate comentaristas ao vivo: "Quem nunca pisou no vestiário adora palpitar"`,
      snippet: `A resposta direta dividiu programas esportivos e levou a torcida ao delírio nas redes sociais.`,
    };

    const updatedPlayer = stampCooldown('media_social', {
      ...player,
      moral: clamp((player.moral || 80) + 4, 0, 100),
      relationships: {
        ...player.relationships,
        fans: clamp((player.relationships?.fans ?? 70) + 7, 0, 100),
        coach: clamp(coachTrust + coachPenalty, 0, 100),
      },
      activeArcs: arc ? [arc, ...(player.activeArcs || [])] : player.activeArcs,
      newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
    });

    return {
      updatedPlayer,
      title: 'Resposta Viralizou nas Redes!',
      outcomeText: `A torcida abraçou sua personalidade (+7% Torcida)${coachPenalty <= -4 ? `, mas ${coachName} não gostou da exposição (${coachPenalty}% Técnico)` : ''}. Os comentaristas prometeram devolver a crítica em breve!`,
      tone: 'amber',
      createdArc: arc || undefined,
    };
  }

  if (actionId === 'defend_teammate') {
    const updatedAffinities = getOrInitTeammateAffinities(player, club);
    const keys = Object.keys(updatedAffinities);
    const pickedKey = keys[Math.abs(round * 3) % Math.max(1, keys.length)];
    const targetMate = pickedKey ? updatedAffinities[pickedKey] : undefined;
    const nextAffinities = { ...updatedAffinities };
    if (targetMate && pickedKey) {
      const boosted = Math.min(100, targetMate.affinity + 10);
      nextAffinities[pickedKey] = {
        ...targetMate,
        affinity: boosted,
        level: boosted >= 70 ? 'alta' : boosted >= 40 ? 'neutra' : 'baixa',
        chemistryBonus: Number(Math.min(18, targetMate.chemistryBonus + 2).toFixed(1)),
        lastInteraction: 'Você o blindou publicamente na entrevista coletiva!',
      };
    }

    const mateName = targetMate?.name || 'um companheiro';
    const news: NewsArticle = {
      id: `news_pro_def_${Date.now()}`,
      round,
      matchDay: round,
      dateStr: new Date().toLocaleDateString('pt-BR'),
      outlet: 'ge.globo',
      badgeColor: '#10B981',
      category: 'locker_room',
      categoryLabel: 'Liderança no Grupo',
      headline: `${player.surname} sai em defesa de ${mateName}: "Aqui ganha e perde todo mundo junto"`,
      snippet: `O gesto de proteção fortaleceu a química entre os atletas e blindou o vestiário antes da próxima rodada.`,
    };

    const updatedPlayer = stampCooldown('media_social', {
      ...player,
      teammateAffinities: nextAffinities,
      relationships: {
        ...player.relationships,
        teammates: clamp((player.relationships?.teammates ?? 70) + 6, 0, 100),
        coach: clamp(coachTrust + 3, 0, 100),
      },
      newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
    });

    return {
      updatedPlayer,
      title: `Vestiário Fechado com Você!`,
      outcomeText: `Você blindou ${mateName} diante dos microfones: +10 de química real com ele em campo, +6% Vestiário e +3% Técnico!`,
      tone: 'emerald',
    };
  }

  // calm_fans_post
  const news: NewsArticle = {
    id: `news_pro_calm_${Date.now()}`,
    round,
    matchDay: round,
    dateStr: new Date().toLocaleDateString('pt-BR'),
    outlet: 'Lance!',
    badgeColor: '#38BDF8',
    category: 'interview',
    categoryLabel: 'Recado à Torcida',
    headline: `${player.surname} pede voto de confiança da torcida do ${club.shortName}: "Seguimos juntos!"`,
    snippet: `Com tom maduro nas redes, o atleta chamou a arquibancada para o próximo jogo e recebeu elogios internos.`,
  };

  const updatedPlayer = stampCooldown('media_social', {
    ...player,
    moral: clamp((player.moral || 80) + 4, 0, 100),
    relationships: {
      ...player.relationships,
      fans: clamp((player.relationships?.fans ?? 70) + 6, 0, 100),
      coach: clamp(coachTrust + 4, 0, 100),
    },
    newsFeed: [news, ...(player.newsFeed || [])].slice(0, 25),
  });

  return {
    updatedPlayer,
    title: 'Postura Madura Acalmou o Ambiente!',
    outcomeText: 'Seu recado direto uniu torcida (+6%) e comissão técnica (+4%), devolvendo tranquilidade para trabalhar.',
    tone: 'emerald',
  };
}
