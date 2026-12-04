import {
  CareerNarrativeArc,
  CareerOpportunity,
  CareerOpportunityOption,
  CareerPromise,
  NewsArticle,
  PlayerProfile,
} from '../types';
import { findClub } from '../data/clubs';
import { createMemory } from './careerMemory';
import { getNextMatchFixture } from './tournamentService';

const ARC_TEMPLATES: Record<
  CareerNarrativeArc['arcKey'],
  { title: string; summary: string; maxStages: number; tone: CareerNarrativeArc['tone'] }
> = {
  tactical_rebellion: {
    title: 'Atrito Tático no Vestíário',
    summary: 'Divergência pública ou interna sobre sua função tática está dividindo opiniões no CT.',
    maxStages: 3,
    tone: 'tension',
  },
  secret_agent_talks: {
    title: 'Sondagens & Reunião Oculta',
    summary: 'Contatos de empresário e olheiros externos geraram ruído na imprensa e na diretoria.',
    maxStages: 3,
    tone: 'opportunity',
  },
  dressing_room_rift: {
    title: 'Racha de Vestiário',
    summary: 'O grupo está dividido entre cobrança dos medalhões e espaço para a nova geração.',
    maxStages: 3,
    tone: 'tension',
  },
  media_feud: {
    title: 'Guerra Fria com a Bancada',
    summary: 'Declarações fortes colocaram você sob holofote permanente da mídia esportiva.',
    maxStages: 3,
    tone: 'redemption',
  },
  new_coach_era: {
    title: 'Era do Novo Treinador',
    summary: 'A troca de comando zerou a hierarquia e abriu uma disputa direta por espaço.',
    maxStages: 3,
    tone: 'opportunity',
  },
};

function resolveClubCoach(player: PlayerProfile): string {
  const club = findClub(player.currentClub);
  if (player.clubBackstage?.clubName === club.name && player.clubBackstage?.overrideCoachName) {
    return player.clubBackstage.overrideCoachName;
  }
  return club.coachName || 'Comissão Técnica';
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Cria um novo arco narrativo de múltiplas semanas (retorna null se já houver arco ativo igual ou limite atingido).
 */
export function createNarrativeArc(
  player: PlayerProfile,
  arcKey: CareerNarrativeArc['arcKey'],
  keyActorName?: string,
  lastChoiceSummary?: string,
  delayRounds = 1
): CareerNarrativeArc | null {
  const existing = player.activeArcs || [];
  if (existing.some(a => a.status === 'active' && a.arcKey === arcKey)) {
    return null;
  }
  const activeCount = existing.filter(a => a.status === 'active').length;
  if (activeCount >= 2) {
    return null;
  }

  const meta = ARC_TEMPLATES[arcKey];
  const club = findClub(player.currentClub);
  const round = Math.max(1, player.currentMatchDay || 1);
  const fallbackActor =
    arcKey === 'tactical_rebellion' || arcKey === 'new_coach_era'
      ? resolveClubCoach(player)
      : (club.squad || []).find(s => s.age >= 27)?.name || 'Capitão do Elenco';

  return {
    id: `arc_${arcKey}_${round}_${Math.random().toString(36).slice(2, 6)}`,
    arcKey,
    title: meta.title,
    summary: meta.summary,
    stage: 1,
    maxStages: meta.maxStages,
    nextTriggerRound: round + Math.max(1, delayRounds),
    status: 'active',
    tone: meta.tone,
    keyActorName: keyActorName || fallbackActor,
    lastChoiceSummary,
    startedAtRound: round,
  };
}

export function getDueNarrativeArc(player: PlayerProfile, currentRound: number): CareerNarrativeArc | null {
  const active = (player.activeArcs || []).filter(a => a.status === 'active');
  return active.find(a => a.nextTriggerRound <= currentRound) || null;
}

export function advanceOrResolveArc(
  player: PlayerProfile,
  arcId: string,
  resolveNow: boolean,
  choiceSummary: string
): CareerNarrativeArc[] {
  const round = Math.max(1, player.currentMatchDay || 1);
  return (player.activeArcs || []).map(arc => {
    if (arc.id !== arcId) return arc;
    const nextStage = arc.stage + 1;
    const finished = resolveNow || nextStage > arc.maxStages;
    if (finished) {
      return {
        ...arc,
        stage: arc.maxStages,
        status: 'resolved',
        lastChoiceSummary: choiceSummary,
      };
    }
    return {
      ...arc,
      stage: nextStage,
      nextTriggerRound: round + 2,
      lastChoiceSummary: choiceSummary,
    };
  });
}

export function createCareerPromise(
  player: PlayerProfile,
  input: Omit<CareerPromise, 'id' | 'currentValue' | 'matchesTracked' | 'status'>
): CareerPromise {
  return {
    ...input,
    id: `promise_${player.currentMatchDay || 1}_${Math.random().toString(36).slice(2, 6)}`,
    currentValue: 0,
    matchesTracked: 0,
    status: 'active',
  };
}

/**
 * Gera automaticamente a continuação interativa (Cap. 1, 2 ou 3) de um arco narrativo aberto.
 */
export function buildArcChapterOpportunity(
  player: PlayerProfile,
  arc: CareerNarrativeArc
): CareerOpportunity {
  const club = findClub(player.currentClub);
  const coachName = resolveClubCoach(player);
  const veteran = (club.squad || []).find(s => s.age >= 28)?.name || 'Líder do Elenco';
  const round = Math.max(1, player.currentMatchDay || 1);
  let nextOppName = 'o próximo adversário';
  try {
    nextOppName = getNextMatchFixture(player).opponent.shortName;
  } catch {
    nextOppName = 'o adversário';
  }
  const stage = Math.min(arc.maxStages, Math.max(1, arc.stage));
  const isFinalStage = stage >= arc.maxStages;

  if (arc.arcKey === 'tactical_rebellion') {
    if (stage === 1) {
      return {
        id: `opp_${arc.id}_s1`,
        type: 'locker_room',
        title: `Vazamento no CT: Atrito Tático com ${coachName}`,
        subtitle: `Capítulo ${stage}/${arc.maxStages} • Bastidores do ${club.shortName}`,
        description: `Um setorista publicou que você questionou o papel tático pedido por ${coachName}${arc.lastChoiceSummary ? ` ("${arc.lastChoiceSummary}")` : ''}. A comissão convocou uma conversa rápida antes do treino de hoje.`,
        source: 'Bastidores do CT',
        badge: `ARCO ${stage}/${arc.maxStages} • TENSÃO`,
        badgeColor: '#F59E0B',
        arcId: arc.id,
        arcStage: stage,
        arcMaxStages: arc.maxStages,
        options: [
          {
            id: `${arc.id}_s1_calm`,
            label: 'Engolir o orgulho e alinhar a função na prancheta',
            description: 'Mostrar maturidade coletiva para esfriar a crise ainda no começo.',
            risk: 'baixo',
            consequenceText: `${coachName} valorizou seu recuo profissional, mas exige entrega no próximo duelo contra o ${nextOppName}.`,
            effects: {
              coachTrustDelta: 7,
              teammatesTrustDelta: 4,
              moralDelta: -2,
              advancesArcId: arc.id,
            },
          },
          {
            id: `${arc.id}_s1_double`,
            label: 'Manter posição: render bem melhor com mais liberdade',
            description: 'Sustentar seu argumento técnico frente a frente com o treinador.',
            risk: 'alto',
            consequenceText: `O clima esquentou de vez no CT: ${coachName} prometeu cobrar sua resposta dentro das quatro linhas.`,
            effects: {
              coachTrustDelta: -6,
              fansTrustDelta: 5,
              moralDelta: 4,
              tagEarned: '#PersonalidadeForte',
              advancesArcId: arc.id,
            },
          },
          {
            id: `${arc.id}_s1_promise`,
            label: 'Selar acordo de campo: provar em 3 jogos com nota 7.3+',
            description: 'Transformar a discussão em meta real dentro do gramado.',
            risk: 'medio',
            consequenceText: `Acordo fechado: entregue média 7.3+ até a rodada ${Math.min(38, round + 2)} para ganhar liberdade tática.`,
            effects: {
              coachTrustDelta: 3,
              moralDelta: 5,
              resolvesArcId: arc.id,
              createsPromise: {
                title: 'Provar Valor Tático no Gramado',
                description: `Manter média >= 7.3 nos próximos jogos para convencer ${coachName}.`,
                issuer: 'coach',
                issuerName: coachName,
                metric: 'avg_rating',
                targetValue: 7.3,
                startRound: round,
                deadlineRound: Math.min(38, round + 2),
                rewardSummary: '+12% Técnico, +8 Moral e +€0.6M de passe',
                penaltySummary: '-12% Técnico e banco imediato',
              },
            },
          },
        ],
      };
    }

    if (stage === 2) {
      return {
        id: `opp_${arc.id}_s2`,
        type: 'locker_room',
        title: `Vestiário Dividido Antes do ${nextOppName}`,
        subtitle: `Capítulo ${stage}/${arc.maxStages} • Clima no ${club.shortName}`,
        description: `O grupo sentiu o ruído da semana anterior. ${veteran} chamou você de canto para alertar que parte do elenco acha que o foco precisa voltar 100% ao ${club.shortName}.`,
        source: 'Vestiário Oficial',
        badge: `ARCO ${stage}/${arc.maxStages} • VESTIÁRIO`,
        badgeColor: '#EF4444',
        arcId: arc.id,
        arcStage: stage,
        arcMaxStages: arc.maxStages,
        options: [
          {
            id: `${arc.id}_s2_speech`,
            label: 'Chamar o elenco na roda e pedir união total pelo clube',
            description: 'Assumir a responsabilidade diante dos companheiros e zerar o atrito.',
            risk: 'baixo',
            consequenceText: 'O discurso direto limpou boa parte do ruído no vestiário antes do confronto.',
            effects: {
              teammatesTrustDelta: 8,
              coachTrustDelta: 5,
              advancesArcId: arc.id,
            },
          },
          {
            id: `${arc.id}_s2_silence`,
            label: 'Treinar dobrado em silêncio e deixar o campo responder',
            description: 'Evitar falatório e focar na disputa por espaço no coletivo.',
            risk: 'medio',
            consequenceText: 'Postura fechada dividiu impressões, deixando tudo em aberto para a decisão final.',
            effects: {
              moralDelta: 3,
              coachTrustDelta: 2,
              teammatesTrustDelta: -3,
              advancesArcId: arc.id,
            },
          },
        ],
      };
    }

    return {
      id: `opp_${arc.id}_s3`,
      type: 'locker_room',
      title: `Ultimato no Gramado: Tudo ou Nada com ${coachName}`,
      subtitle: `Capítulo Final ${stage}/${arc.maxStages} • ${club.shortName}`,
      description: `Chegou o ponto de virada da novela tática. ${coachName} colocou as cartas na mesa antes do duelo contra o ${nextOppName}: ou você firma um compromisso concreto agora, ou encerra o ciclo no banco.`,
      source: coachName,
      badge: `FINAL DO ARCO ${stage}/${arc.maxStages}`,
      badgeColor: '#10B981',
      arcId: arc.id,
      arcStage: stage,
      arcMaxStages: arc.maxStages,
      options: [
        {
          id: `${arc.id}_s3_commit`,
          ...(player.position === 'GOL' || player.position === 'ZAG'
            ? {
                label: 'Assinar meta: manter média >= 7.2 nos próximos jogos',
                description: 'Apostar na sua segurança defensiva para selar as pazes por cima.',
                risk: 'medio' as const,
                consequenceText: 'O técnico aceitou o desafio! Entregue regularidade defensiva nas próximas rodadas.',
                effects: {
                  coachTrustDelta: 4,
                  fansTrustDelta: 5,
                  resolvesArcId: arc.id,
                  createsPromise: {
                    title: 'Redenção Defensiva em Campo',
                    description: `Manter nota média >= 7.2 até a rodada ${Math.min(38, round + 2)}.`,
                    issuer: 'coach' as const,
                    issuerName: coachName,
                    metric: 'avg_rating' as const,
                    targetValue: 7.2,
                    startRound: round,
                    deadlineRound: Math.min(38, round + 2),
                    rewardSummary: '+14% Técnico, +10% Torcida e titularidade blindada',
                    penaltySummary: '-14% Técnico e desgaste pesado',
                  },
                  memoryTitle: `Pacto de Redenção com ${coachName}`,
                  memoryDesc: `Após semanas de tensão tática, assumiu meta de nota defensiva pelo ${club.shortName}.`,
                },
              }
            : (() => {
                const remaining = Math.max(1, 38 - round + 1);
                const target = Math.max(1, Math.min(2, remaining));
                const deadline = Math.min(38, round + 2);
                return {
                  label: `Assinar meta: ${target} participação(ões) em gol até a rodada ${deadline}`,
                  description: 'Apostar no seu futebol decisivo para selar as pazes por cima.',
                  risk: 'medio' as const,
                  consequenceText: `O técnico aceitou o desafio! Cumpra ${target} gol(s)/assistência(s) até a rodada ${deadline}.`,
                  effects: {
                    coachTrustDelta: 4,
                    fansTrustDelta: 5,
                    resolvesArcId: arc.id,
                    createsPromise: {
                      title: 'Redenção em Campo (Gols/Assistências)',
                      description: `Somar ${target} participação(ões) direta(s) em gol até a rodada ${deadline}.`,
                      issuer: 'coach' as const,
                      issuerName: coachName,
                      metric: 'goal_contributions' as const,
                      targetValue: target,
                      startRound: round,
                      deadlineRound: deadline,
                      rewardSummary: '+14% Técnico, +10% Torcida e titularidade blindada',
                      penaltySummary: '-14% Técnico e desgaste pesado',
                    },
                    memoryTitle: `Pacto de Redenção com ${coachName}`,
                    memoryDesc: `Após semanas de tensão tática, assumiu meta pública de entrega em campo pelo ${club.shortName}.`,
                  },
                };
              })()),
        },
        {
          id: `${arc.id}_s3_disciplined`,
          label: 'Cumprir 100% do plano tático e jogar sem ego',
          description: 'Aceitar o papel disciplinado para encerrar de vez qualquer atrito.',
          risk: 'baixo',
          consequenceText: 'Conflito encerrado com elegância: você voltou ao plano tático do comandante.',
          effects: {
            coachTrustDelta: 9,
            teammatesTrustDelta: 6,
            resolvesArcId: arc.id,
            memoryTitle: `Maturidade Tática no ${club.shortName}`,
            memoryDesc: `Superou divergência com ${coachName} e reconstruiu confiança no elenco.`,
          },
        },
      ],
    };
  }

  if (arc.arcKey === 'secret_agent_talks') {
    if (stage === 1) {
      return {
        id: `opp_${arc.id}_s1`,
        type: 'scout',
        title: 'Boato Explode na Imprensa: Reunião com Empresário',
        subtitle: `Capítulo ${stage}/${arc.maxStages} • Pressão no ${club.shortName}`,
        description: `Jornalistas cravaram que seu estafe ouviu sondagens fora do ${club.shortName}. A torcida está dividida nas redes e a diretoria cobrou esclarecimentos ainda hoje.`,
        source: 'Plantão de Mercado',
        badge: `ARCO ${stage}/${arc.maxStages} • BOATO`,
        badgeColor: '#F59E0B',
        arcId: arc.id,
        arcStage: stage,
        arcMaxStages: arc.maxStages,
        options: [
          {
            id: `${arc.id}_agent_deny`,
            label: 'Gravar nota oficial jurando foco total no clube',
            description: 'Esfriar a cobrança da arquibancada e mostrar comprometimento.',
            risk: 'baixo',
            consequenceText: 'A torcida aliviou a pressão, mas a diretoria segue monitorando os bastidores.',
            effects: {
              fansTrustDelta: 7,
              boardTrustDelta: 5,
              advancesArcId: arc.id,
            },
          },
          {
            id: `${arc.id}_agent_leverage`,
            label: 'Deixar o boato correr para forçar valorização contratual',
            description: 'Usar o interesse externo como moeda de pressão na mesa.',
            risk: 'alto',
            consequenceText: 'A diretoria não gostou da exposição e marcou reunião dura para os próximos dias.',
            effects: {
              boardTrustDelta: -8,
              fansTrustDelta: -5,
              marketValueDeltaEur: 0.7,
              advancesArcId: arc.id,
            },
          },
        ],
      };
    }

    if (stage === 2) {
      return {
        id: `opp_${arc.id}_s2`,
        type: 'contract_renewal',
        title: `Diretoria Convoca Reunião Secreta sobre seu Futuro`,
        subtitle: `Capítulo ${stage}/${arc.maxStages} • Sala da Presidência`,
        description: `Diante do barulho de mercado, o diretor de futebol do ${club.shortName} pediu posicionamento claro: quer saber se você quer projeto aqui ou prepara saída.`,
        source: `Diretoria (${club.shortName})`,
        badge: `ARCO ${stage}/${arc.maxStages} • DIRETORIA`,
        badgeColor: '#38BDF8',
        arcId: arc.id,
        arcStage: stage,
        arcMaxStages: arc.maxStages,
        options: [
          {
            id: `${arc.id}_board_promise`,
            ...(() => {
              const remaining = Math.max(1, 38 - round + 1);
              const winTarget = Math.max(1, Math.min(2, remaining));
              const deadline = Math.min(38, round + 2);
              return {
                label: 'Propor meta de desempenho valendo respaldo e moral máxima',
                description: `Prometer ${winTarget} vitória(s) até a rodada ${deadline} para selar pazes.`,
                risk: 'medio' as const,
                consequenceText: 'Diretoria e torcida compraram a ideia — agora é entregar resultado!',
                effects: {
                  boardTrustDelta: 6,
                  fansTrustDelta: 4,
                  resolvesArcId: arc.id,
                  createsPromise: {
                    title: 'Resposta à Torcida & Diretoria',
                    description: `Conquistar ${winTarget} vitória(s) com o ${club.shortName} até a rodada ${deadline}.`,
                    issuer: 'board' as const,
                    issuerName: `Diretoria (${club.shortName})`,
                    metric: 'wins' as const,
                    targetValue: winTarget,
                    startRound: round,
                    deadlineRound: deadline,
                    rewardSummary: '+12% Diretoria, +10% Torcida e +€0.8M no passe',
                    penaltySummary: '-10% Diretoria e perda de prestígio',
                  },
                },
              };
            })(),
          },
          {
            id: `${arc.id}_board_keep_open`,
            label: 'Pedir calma e adiar qualquer decisão até o fim do mês',
            description: 'Ganhar tempo observando a evolução do time.',
            risk: 'medio',
            consequenceText: 'Ficou tudo em compasso de espera para o capítulo final da novela.',
            effects: {
              boardTrustDelta: -3,
              moralDelta: 2,
              advancesArcId: arc.id,
            },
          },
        ],
      };
    }

    return {
      id: `opp_${arc.id}_s3`,
      type: 'scout',
      title: `Desfecho da Novela de Mercado no ${club.shortName}`,
      subtitle: `Capítulo Final ${stage}/${arc.maxStages}`,
      description: `Após semanas de especulações, a cúpula do ${club.shortName} e o mercado aguardam sua palavra final sobre esta janela.`,
      source: 'Bastidores do Mercado',
      badge: `FINAL DO ARCO ${stage}/${arc.maxStages}`,
      badgeColor: '#10B981',
      arcId: arc.id,
      arcStage: stage,
      arcMaxStages: arc.maxStages,
      options: [
        {
          id: `${arc.id}_s3_stay`,
          label: 'Fechar portas a especulações e assumir papel de referência',
          description: 'Reconciliar de vez com a arquibancada.',
          risk: 'baixo',
          consequenceText: 'Fim dos boatos! A torcida celebrou sua permanência focada no clube.',
          effects: {
            fansTrustDelta: 10,
            boardTrustDelta: 8,
            moralDelta: 6,
            resolvesArcId: arc.id,
            memoryTitle: `Compromisso Reafirmado no ${club.shortName}`,
            memoryDesc: 'Encerrou novela de bastidores priorizando o projeto esportivo do clube.',
          },
        },
        {
          id: `${arc.id}_s3_showcase`,
          label: 'Manter vitrine aberta e se valorizar nos próximos jogos',
          description: 'Assumir ambição de crescer para mercados maiores.',
          risk: 'medio',
          consequenceText: 'Olheiros anotaram seu nome na lista prioritária, com pequena pressão da torcida.',
          effects: {
            marketValueDeltaEur: 1.0,
            fansTrustDelta: -4,
            boardTrustDelta: -3,
            resolvesArcId: arc.id,
            tagEarned: '#VitrineAberta',
          },
        },
      ],
    };
  }

  if (arc.arcKey === 'dressing_room_rift') {
    const isFinal = isFinalStage;
    return {
      id: `opp_${arc.id}_s${stage}`,
      type: 'locker_room',
      title: isFinal
        ? `Pacto de Vestiário Antes do Jogo contra ${nextOppName}`
        : `Clima Pesado Entre Veteranos e Jovens do ${club.shortName}`,
      subtitle: `Capítulo ${stage}/${arc.maxStages} • Vestiário`,
      description: isFinal
        ? `${veteran} e os mais jovens aguardam sua liderança para virar a página de vez antes de entrar em campo.`
        : `O racha interno ganhou força nesta semana no CT, com grupinhos isolados durante os treinos ao lado de ${veteran}.`,
      source: 'Vestiário do Elenco',
      badge: isFinal ? `FINAL DO ARCO ${stage}/${arc.maxStages}` : `ARCO ${stage}/${arc.maxStages} • ELENCO`,
      badgeColor: isFinal ? '#10B981' : '#F59E0B',
      arcId: arc.id,
      arcStage: stage,
      arcMaxStages: arc.maxStages,
      options: [
        {
          id: `${arc.id}_rift_unite`,
          label: 'Promover churrasco/resenha fechada para aparar arestas',
          description: 'Colocar todo mundo na mesma mesa sem câmeras.',
          risk: 'baixo',
          consequenceText: 'A iniciativa baixou a guarda do grupo e recuperou o ambiente antes da partida.',
          effects: {
            teammatesTrustDelta: 10,
            moralDelta: 6,
            ...(isFinal ? { resolvesArcId: arc.id } : { advancesArcId: arc.id }),
            ...(isFinal
              ? {
                  memoryTitle: `Unificador do Vestiário (${club.shortName})`,
                  memoryDesc: 'Ajudou a encerrar crise interna do elenco em momento decisivo da temporada.',
                }
              : {}),
          },
        },
        {
          id: `${arc.id}_rift_discipline`,
          label: 'Firmar pacto de disciplina: zero cartões e entrega máxima',
          description: 'Exigir cabeça fria coletiva nas próximas rodadas.',
          risk: 'medio',
          consequenceText: 'Pacto selado pelo foco total sem indisciplina em campo!',
          effects: {
            coachTrustDelta: 6,
            teammatesTrustDelta: 4,
            resolvesArcId: arc.id,
            createsPromise: {
              title: 'Cabeça Fria & Disciplina em Campo',
              description: `Passar os próximos jogos sem receber nenhum cartão até a rodada ${Math.min(38, round + 2)}.`,
              issuer: 'coach',
              issuerName: coachName,
              metric: 'no_cards',
              targetValue: 1,
              startRound: round,
              deadlineRound: Math.min(38, round + 2),
              rewardSummary: '+10% Técnico e +10% Vestiário',
              penaltySummary: '-10% Técnico e multa de moral',
            },
          },
        },
      ],
    };
  }

  if (arc.arcKey === 'new_coach_era') {
    const isFinal = isFinalStage;
    return {
      id: `opp_${arc.id}_s${stage}`,
      type: 'locker_room',
      title: isFinal
        ? `Veredito de ${coachName} sobre seu Espaço no Elenco`
        : `Avaliação Aberta no Novo Comando de ${coachName}`,
      subtitle: `Capítulo ${stage}/${arc.maxStages} • Nova Comissão`,
      description: isFinal
        ? `${coachName} observou suas últimas atuações e vai definir sua hierarquia definitiva contra o ${nextOppName}.`
        : `${coachName} ainda está mapeando em quem pode confiar no ${club.shortName}. Os treinos desta semana pesam dobrado.`,
      source: coachName,
      badge: isFinal ? `FINAL DO ARCO ${stage}/${arc.maxStages}` : `ARCO ${stage}/${arc.maxStages} • NOVO TÉCNICO`,
      badgeColor: '#06B6D4',
      arcId: arc.id,
      arcStage: stage,
      arcMaxStages: arc.maxStages,
      options: [
        {
          id: `${arc.id}_newcoach_prove`,
          label: 'Assumir meta de nota 7.4+ nos próximos jogos para virar homem de confiança',
          description: 'Pedir voto de confiança apostando na sua regularidade.',
          risk: 'medio',
          consequenceText: `${coachName} gostou da postura ambiciosa e vai medir cada atuação sua!`,
          effects: {
            coachTrustDelta: 5,
            moralDelta: 6,
            resolvesArcId: arc.id,
            createsPromise: {
              title: `Convencer ${coachName}`,
              description: `Entregar média >= 7.4 até a rodada ${Math.min(38, round + 2)}.`,
              issuer: 'coach',
              issuerName: coachName,
              metric: 'avg_rating',
              targetValue: 7.4,
              startRound: round,
              deadlineRound: Math.min(38, round + 2),
              rewardSummary: '+15% Confiança do Novo Técnico e moral alta',
              penaltySummary: '-12% Confiança e perda de minutos',
            },
          },
        },
        {
          id: `${arc.id}_newcoach_humble`,
          label: 'Colocar-se à disposição para qualquer função que o professor pedir',
          description: 'Ganhar moral pela disciplina e adaptabilidade.',
          risk: 'baixo',
          consequenceText: `${coachName} elogiou publicamente sua entrega para o coletivo.`,
          effects: {
            coachTrustDelta: 9,
            teammatesTrustDelta: 5,
            ...(isFinal ? { resolvesArcId: arc.id } : { advancesArcId: arc.id }),
          },
        },
      ],
    };
  }

  // media_feud
  const isFinal = isFinalStage;
  return {
    id: `opp_${arc.id}_s${stage}`,
    type: 'fan_clash',
    title: isFinal
      ? `Capítulo Final da Polêmica na Mídia Esportiva`
      : `Mesa Redonda Cobra Resposta Após Declaração Forte`,
    subtitle: `Capítulo ${stage}/${arc.maxStages} • Imprensa & Torcida`,
    description: isFinal
      ? `Todas as câmeras estarão apontadas para você no duelo contra o ${nextOppName}. Hora de fechar o assunto.`
      : `Seu nome dominou os debates esportivos na semana e comentaristas estão apostando se você entrega em campo ou sente a pressão.`,
    source: 'CazéTV / TNT Sports',
    badge: isFinal ? `FINAL DO ARCO ${stage}/${arc.maxStages}` : `ARCO ${stage}/${arc.maxStages} • MÍDIA`,
    badgeColor: '#EC4899',
    arcId: arc.id,
    arcStage: stage,
    arcMaxStages: arc.maxStages,
    options: [
      {
        id: `${arc.id}_media_pitch`,
        ...(player.position === 'GOL' || player.position === 'ZAG'
          ? {
              label: 'Prometer resposta no gramado: média alta e segurança lá atrás',
              description: 'Encerrar microfone e transformar crítica em segurança defensiva.',
              risk: 'medio' as const,
              consequenceText: 'A torcida comprou a briga com você! Agora é fechar o setor defensivo.',
              effects: {
                fansTrustDelta: 6,
                moralDelta: 5,
                resolvesArcId: arc.id,
                createsPromise: {
                  title: 'Calar os Críticos na Defesa',
                  description: `Manter nota média >= 7.2 até a rodada ${Math.min(38, round + 2)}.`,
                  issuer: 'fans' as const,
                  issuerName: 'Torcida & Bancada',
                  metric: 'avg_rating' as const,
                  targetValue: 7.2,
                  startRound: round,
                  deadlineRound: Math.min(38, round + 2),
                  rewardSummary: '+12% Torcida e +€0.7M de valorização',
                  penaltySummary: '-10% Torcida e memes nas redes',
                },
              },
            }
          : (() => {
              const remaining = Math.max(1, 38 - round + 1);
              const target = Math.max(1, Math.min(2, remaining));
              const deadline = Math.min(38, round + 2);
              return {
                label: 'Prometer resposta no gramado: participação em gol ou nota alta',
                description: 'Encerrar microfone e transformar crítica em combustível.',
                risk: 'medio' as const,
                consequenceText: 'A torcida comprou a briga com você! Agora é decidir dentro das quatro linhas.',
                effects: {
                  fansTrustDelta: 6,
                  moralDelta: 5,
                  resolvesArcId: arc.id,
                  createsPromise: {
                    title: 'Calar os Críticos em Campo',
                    description: `Entregar ${target} participação(ões) em gol até a rodada ${deadline}.`,
                    issuer: 'fans' as const,
                    issuerName: 'Torcida & Bancada',
                    metric: 'goal_contributions' as const,
                    targetValue: target,
                    startRound: round,
                    deadlineRound: deadline,
                    rewardSummary: '+12% Torcida e +€0.7M de valorização',
                    penaltySummary: '-10% Torcida e memes nas redes',
                  },
                },
              };
            })()),
      },
      {
        id: `${arc.id}_media_quiet`,
        label: 'Ignorar provocações e manter foco fechado com o elenco',
        description: 'Tirar o oxigênio da polêmica imediatamente.',
        risk: 'baixo',
        consequenceText: 'Postura serena esfriou a bancada e agradou à comissão técnica.',
        effects: {
          coachTrustDelta: 7,
          moralDelta: 3,
          ...(isFinal ? { resolvesArcId: arc.id } : { advancesArcId: arc.id }),
        },
      },
    ],
  };
}

/**
 * Avalia se uma escolha dramática/de risco em qualquer oportunidade avulsa (inclusive Gemini)
 * deve abrir um arco narrativo de múltiplas semanas.
 */
export function maybeSpawnArcFromGenericOpportunity(
  player: PlayerProfile,
  opportunity: CareerOpportunity,
  chosenOption: CareerOpportunityOption
): CareerNarrativeArc | null {
  if (opportunity.arcId) return null;

  if (chosenOption.effects.startsArcKey) {
    return createNarrativeArc(
      player,
      chosenOption.effects.startsArcKey,
      undefined,
      chosenOption.label,
      1
    );
  }

  const labelAndCons = `${opportunity.title} ${chosenOption.label} ${chosenOption.consequenceText}`.toLowerCase();
  const isDramatic =
    chosenOption.risk === 'alto' ||
    (chosenOption.effects.coachTrustDelta ?? 0) <= -5 ||
    (chosenOption.effects.boardTrustDelta ?? 0) <= -5 ||
    (chosenOption.effects.teammatesTrustDelta ?? 0) <= -5 ||
    /(recus|empres[áa]ri|sondagem|boato|imprensa|pol[êe]mic|vesti[áa]ri|t[áa]tic)/i.test(labelAndCons);

  if (!isDramatic) return null;

  let arcKey: CareerNarrativeArc['arcKey'] = 'dressing_room_rift';
  if (opportunity.type === 'scout' || /empres[áa]ri|mercado|sondagem|proposta/i.test(labelAndCons)) {
    arcKey = 'secret_agent_talks';
  } else if (opportunity.type === 'fan_clash' || /imprensa|entrevista|rede social|comentarista/i.test(labelAndCons)) {
    arcKey = 'media_feud';
  } else if (/t[áa]tic|t[ée]cnico|ordem|posi[çc][ãa]o|escala/i.test(labelAndCons)) {
    arcKey = 'tactical_rebellion';
  }

  return createNarrativeArc(player, arcKey, undefined, chosenOption.label, 1);
}

/**
 * Atualiza promessas ativas após uma partida e aplica recompensas/penalidades ao concluir.
 */
export function evaluatePromisesAfterMatch(
  player: PlayerProfile,
  matchResult: {
    round: number;
    goals: number;
    assists: number;
    rating: number;
    won: boolean;
    conceded: number;
    yellowCard: boolean;
    redCard: boolean;
    skipped?: boolean;
  }
): {
  updatedPlayer: PlayerProfile;
  resolvedEvents: Array<{
    promise: CareerPromise;
    fulfilled: boolean;
    headline: string;
    summary: string;
  }>;
} {
  const promises = player.activePromises || [];
  if (promises.length === 0) {
    return { updatedPlayer: player, resolvedEvents: [] };
  }

  if (matchResult.skipped) {
    const expiredUpdated = promises.map(p =>
      p.status === 'active' && matchResult.round >= p.deadlineRound
        ? { ...p, status: 'expired' as const }
        : p
    );
    const activeOnlySkipped = expiredUpdated.filter(p => p.status === 'active');
    const recentDoneSkipped = expiredUpdated.filter(p => p.status !== 'active').slice(0, 6);
    return {
      updatedPlayer: {
        ...player,
        activePromises: [...activeOnlySkipped, ...recentDoneSkipped],
      },
      resolvedEvents: [],
    };
  }

  let nextPlayer: PlayerProfile = { ...player };
  const resolvedEvents: Array<{
    promise: CareerPromise;
    fulfilled: boolean;
    headline: string;
    summary: string;
  }> = [];
  const nextMemories = [...(player.memories || [])];
  const nextNews: NewsArticle[] = [...(player.newsFeed || [])];

  const updatedPromises: CareerPromise[] = promises.map(p => {
    if (p.status !== 'active') return p;

    const tracked = p.matchesTracked + 1;
    let nextValue = p.currentValue;
    let instantFail = false;

    if (p.metric === 'goal_contributions') {
      nextValue += (matchResult.goals || 0) + (matchResult.assists || 0);
    } else if (p.metric === 'wins') {
      nextValue += matchResult.won ? 1 : 0;
    } else if (p.metric === 'clean_sheets') {
      nextValue += matchResult.conceded === 0 ? 1 : 0;
    } else if (p.metric === 'avg_rating') {
      // Acumula soma das notas e compara a média acumulada
      nextValue = Number((nextValue + (matchResult.rating || 6.5)).toFixed(2));
    } else if (p.metric === 'no_cards') {
      if (matchResult.yellowCard || matchResult.redCard) {
        instantFail = true;
      } else {
        nextValue = tracked;
      }
    }

    const reachedDeadline = matchResult.round >= p.deadlineRound;
    let fulfilled = false;
    let broken = false;

    if (instantFail) {
      broken = true;
    } else if (p.metric === 'goal_contributions' || p.metric === 'wins' || p.metric === 'clean_sheets') {
      if (nextValue >= p.targetValue) fulfilled = true;
      else if (reachedDeadline) broken = true;
    } else if (p.metric === 'avg_rating') {
      if (reachedDeadline) {
        const avg = tracked > 0 ? nextValue / tracked : 0;
        if (avg >= p.targetValue) fulfilled = true;
        else broken = true;
      }
    } else if (p.metric === 'no_cards') {
      if (reachedDeadline && !instantFail) fulfilled = true;
    }

    if (!fulfilled && !broken) {
      return {
        ...p,
        currentValue: nextValue,
        matchesTracked: tracked,
      };
    }

    const finalPromise: CareerPromise = {
      ...p,
      currentValue: nextValue,
      matchesTracked: tracked,
      status: fulfilled ? 'fulfilled' : 'broken',
    };

    const club = findClub(nextPlayer.currentClub);
    const coachDelta = fulfilled ? 12 : -12;
    const fansDelta = fulfilled ? 9 : -8;
    const boardDelta = fulfilled ? 7 : -6;
    const moralDelta = fulfilled ? 10 : -10;
    const mvDelta = fulfilled ? 0.6 : -0.3;

    nextPlayer = {
      ...nextPlayer,
      moral: clamp((nextPlayer.moral || 80) + moralDelta, 15, 100),
      marketValueEur: Math.max(0.5, Number(((nextPlayer.marketValueEur || 1.5) + mvDelta).toFixed(1))),
      relationships: {
        ...nextPlayer.relationships,
        coach: clamp((nextPlayer.relationships?.coach || 65) + coachDelta, 0, 100),
        fans: clamp((nextPlayer.relationships?.fans || 70) + fansDelta, 0, 100),
        board: clamp((nextPlayer.relationships?.board || 70) + boardDelta, 0, 100),
        teammates: clamp(
          (nextPlayer.relationships?.teammates || 70) + (fulfilled ? 5 : -4),
          0,
          100
        ),
      },
    };

    const headline = fulfilled
      ? `PROMESSA CUMPRIDA: ${nextPlayer.surname} responde em campo no ${club.shortName}!`
      : `PROMESSA QUEBRADA: cobrança pesa sobre ${nextPlayer.surname} no ${club.shortName}`;
    const summary = fulfilled
      ? `Meta "${p.title}" atingida dentro do prazo! (${p.rewardSummary})`
      : `Meta "${p.title}" não foi cumprida até a rodada ${p.deadlineRound}. (${p.penaltySummary})`;

    nextMemories.unshift(
      createMemory(nextPlayer, {
        title: fulfilled ? `Promessa Cumprida: ${p.title}` : `Promessa Frustrada: ${p.title}`,
        description: summary,
        category: 'milestone',
        impactSummary: fulfilled ? p.rewardSummary : p.penaltySummary,
        tags: [fulfilled ? '#promessa_cumprida' : '#pressao', `#rodada${matchResult.round}`],
        importance: 'alta',
      })
    );

    nextNews.unshift({
      id: `news_promise_${p.id}_${Date.now()}`,
      round: matchResult.round,
      matchDay: matchResult.round,
      dateStr: new Date().toLocaleDateString('pt-BR'),
      outlet: 'ge.globo',
      badgeColor: fulfilled ? '#10B981' : '#EF4444',
      category: 'locker_room',
      categoryLabel: fulfilled ? 'Palavra Cumprida' : 'Cobrança Interna',
      headline,
      snippet: summary,
    });

    resolvedEvents.push({
      promise: finalPromise,
      fulfilled,
      headline,
      summary,
    });

    return finalPromise;
  });

  // Mantém ativas + 6 concluídas mais recentes para histórico enxuto
  const activeOnly = updatedPromises.filter(p => p.status === 'active');
  const recentDone = updatedPromises.filter(p => p.status !== 'active').slice(0, 6);

  return {
    updatedPlayer: {
      ...nextPlayer,
      activePromises: [...activeOnly, ...recentDone],
      memories: nextMemories.slice(0, 60),
      newsFeed: nextNews.slice(0, 25),
    },
    resolvedEvents,
  };
}
