import { CareerOpportunity, PlayerProfile } from '../types';
import { findClub } from '../data/clubs';
import { getEffectiveClubCoachName } from './backstageTwistsService';

export interface OpportunityMatchContext {
  opponentName?: string;
  playerGoals?: number;
  playerAssists?: number;
  playerRating?: number;
  playerScore?: number;
  opponentScore?: number;
  hadYellowCard?: boolean;
  hadRedCard?: boolean;
  wasInjured?: boolean;
}

export interface OpportunityEligibility {
  allowedThemes: ('scout' | 'sponsorship' | 'locker_room')[];
  totalCareerGames: number;
  seasonGames: number;
  recentAvgRating: number;
  recentGoalContrib: number;
  isAlreadyInEurope: boolean;
}

const EUROPE_COUNTRIES = new Set([
  'Inglaterra',
  'Espanha',
  'Alemanha',
  'Itália',
  'França',
  'Portugal',
  'Holanda',
  'Turquia',
  'Escócia',
  'Bélgica',
  'Grécia',
  'Rússia'
]);

const RECENT_OPP_KEYS_STORAGE = 'craque_recent_opp_keys_v1';
const RECENT_OPP_TITLES_STORAGE = 'craque_recent_opp_titles_v1';
const MAX_RECENT_KEYS = 12;
const MAX_RECENT_TITLES = 8;

let memRecentKeys: string[] = [];
let memRecentTitles: string[] = [];

export function getRecentOpportunityKeys(): string[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(RECENT_OPP_KEYS_STORAGE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          memRecentKeys = parsed.filter((x): x is string => typeof x === 'string');
        }
      }
    }
  } catch {
    // fallback em memória
  }
  return [...memRecentKeys];
}

export function getRecentOpportunityTitles(): string[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(RECENT_OPP_TITLES_STORAGE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          memRecentTitles = parsed.filter((x): x is string => typeof x === 'string');
        }
      }
    }
  } catch {
    // fallback em memória
  }
  return [...memRecentTitles];
}

export function rememberOpportunity(key: string, title: string): void {
  const keys = getRecentOpportunityKeys().filter(k => k !== key);
  const nextKeys = [...keys, key].slice(-MAX_RECENT_KEYS);
  memRecentKeys = nextKeys;

  const titles = getRecentOpportunityTitles().filter(t => t !== title);
  const nextTitles = [...titles, title].slice(-MAX_RECENT_TITLES);
  memRecentTitles = nextTitles;

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_OPP_KEYS_STORAGE, JSON.stringify(nextKeys));
      localStorage.setItem(RECENT_OPP_TITLES_STORAGE, JSON.stringify(nextTitles));
    }
  } catch {
    // fallback silencioso
  }
}

export function clearRecentOpportunities(): void {
  memRecentKeys = [];
  memRecentTitles = [];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(RECENT_OPP_KEYS_STORAGE);
      localStorage.removeItem(RECENT_OPP_TITLES_STORAGE);
    }
  } catch {
    // ignore
  }
}

/**
 * Avalia com rigor quais tipos de acontecimentos fazem sentido considerando partidas reais disputadas,
 * média recente em campo, participações em gol e localização geográfica do clube atual.
 */
export function getEligibleOpportunityThemes(
  player: PlayerProfile,
  matchContext?: OpportunityMatchContext
): OpportunityEligibility {
  const clubObj = findClub(player.currentClub);
  const seasonGames = player.currentSeasonStats?.games || 0;
  const pastGames = (player.history || []).reduce((acc, h) => acc + (h.games || 0), 0);
  const totalCareerGames = pastGames + seasonGames;

  const playedEntries = (player.matchHistory || []).filter(
    m => !m.skippedReason && (m.minutesPlayed === undefined || m.minutesPlayed > 0)
  );
  const recentMatches = playedEntries.slice(-5);

  let recentAvgRating = 0;
  if (recentMatches.length > 0) {
    recentAvgRating =
      recentMatches.reduce((sum, m) => sum + (m.rating || 6.5), 0) / recentMatches.length;
  } else if (seasonGames > 0 && (player.currentSeasonStats?.ratingSum || 0) > 0) {
    recentAvgRating = (player.currentSeasonStats?.ratingSum || 0) / seasonGames;
  } else if (totalCareerGames > 0) {
    recentAvgRating = matchContext?.playerRating ?? 0;
  }

  const recentGoalContrib =
    recentMatches.length > 0
      ? recentMatches.reduce((sum, m) => sum + (m.goals || 0) + (m.assists || 0), 0)
      : (matchContext?.playerGoals || 0) + (matchContext?.playerAssists || 0);

  const canScout =
    totalCareerGames >= 3 &&
    (recentAvgRating >= 7.0 || recentGoalContrib >= 2 || player.ovr >= 74);

  const canSponsorship =
    totalCareerGames >= 2 &&
    (recentAvgRating >= 6.8 ||
      (player.currentSeasonStats?.goals || 0) + (player.currentSeasonStats?.assists || 0) >= 1 ||
      player.ovr >= 72);

  const allowedThemes: ('scout' | 'sponsorship' | 'locker_room')[] = ['locker_room'];
  if (canSponsorship) allowedThemes.push('sponsorship');
  if (canScout) allowedThemes.push('scout');

  const isAlreadyInEurope = EUROPE_COUNTRIES.has(clubObj?.country || '');

  return {
    allowedThemes,
    totalCareerGames,
    seasonGames,
    recentAvgRating,
    recentGoalContrib,
    isAlreadyInEurope
  };
}

interface ScenarioBuildCtx {
  player: PlayerProfile;
  round: number;
  clubObj: ReturnType<typeof findClub>;
  coachName: string;
  veteran: string;
  starPlayer: string;
  positionRival: string;
  youngMate: string;
  eligibility: OpportunityEligibility;
  matchContext?: OpportunityMatchContext;
}

interface OpportunityScenario {
  key: string;
  theme: 'locker_room' | 'sponsorship' | 'scout';
  isEligible?: (player: PlayerProfile) => boolean;
  build: (ctx: ScenarioBuildCtx) => CareerOpportunity;
}

const OPPORTUNITY_SCENARIOS: OpportunityScenario[] = [
  // ==========================================================
  // LOCKER ROOM (6 CENÁRIOS COMPLETAMENTE DISTINTOS)
  // ==========================================================
  {
    key: 'locker_veteran_pressure',
    theme: 'locker_room',
    build: ({ player, round, coachName, veteran }) => ({
      id: `proc_locker_vet_${round}_${Date.now()}`,
      type: 'locker_room',
      title: `Dilema no Vestiário: Apoiar ${veteran} ou Seguir a Cartilha?`,
      subtitle: 'Tensão Interna · Crise de Confiança & Hierarquia do Elenco',
      description: `O clima esquentou no CT do ${player.currentClub}. O experiente ${veteran} vem sofrendo críticas após as últimas partidas e o técnico ${coachName} avalia tirá-lo do time titular. Os líderes do elenco querem fechar o grupo publicamente em defesa do veterano, mas a comissão exige alinhamento técnico.`,
      source: 'Bastidores do Vestiário',
      badge: '👥 CLIMA NO VESTIÁRIO',
      badgeColor: '#8B5CF6',
      options: [
        {
          id: 'vet_support',
          label: `Fechar com ${veteran} e os Líderes do Grupo`,
          description: 'Sair em defesa pública do companheiro experiente na zona mista e no treino aberto.',
          risk: 'medio',
          consequenceText: 'Moradia eterna com os veteranos no vestiário, embora gere atrito silencioso com a diretoria.',
          effects: {
            teammatesTrustDelta: 12,
            fansTrustDelta: 3,
            coachTrustDelta: -3,
            boardTrustDelta: -4,
            moralDelta: 6,
            tagEarned: '#FechadoComOGrupo',
            memoryTitle: `Apoiou ${veteran} em momento de pressão`,
            memoryDesc: `Comprou a briga dos veteranos no vestiário do ${player.currentClub}.`
          }
        },
        {
          id: 'vet_coach',
          label: `Respaldar a Autoridade Técnica de ${coachName}`,
          description: 'Lembrar o elenco que quem entra melhor nos treinos merece a vaga em campo.',
          risk: 'baixo',
          consequenceText: 'Sobe no conceito do treinador e da cúpula, mas perde simpatia entre os cascudos.',
          effects: {
            coachTrustDelta: 10,
            boardTrustDelta: 6,
            teammatesTrustDelta: -5,
            moralDelta: 3,
            tagEarned: '#DisciplinaTática',
            memoryTitle: 'Priorizou a meritocracia técnica no vestiário',
            memoryDesc: `Defendeu as escolhas de ${coachName} mesmo sob pressão interna.`
          }
        },
        {
          id: 'vet_mediator',
          label: 'Puxar Conversa Privada Antes do Treino para Apaziguar',
          description: 'Reunir os envolvidos longe das câmeras e propor foco absoluto no próximo adversário.',
          risk: 'baixo',
          consequenceText: 'Mostra maturidade rara para a sua idade e evita rachas maiores no grupo.',
          effects: {
            teammatesTrustDelta: 6,
            coachTrustDelta: 5,
            moralDelta: 5,
            tagEarned: '#LiderancaJovem',
            memoryTitle: 'Apaziguou tensão interna no CT',
            memoryDesc: 'Evitou exposição pública em semana turbulenta de vestiário.'
          }
        }
      ]
    })
  },
  {
    key: 'locker_setpiece_dispute',
    theme: 'locker_room',
    isEligible: (p) => p.position !== 'GOL' && p.position !== 'ZAG',
    build: ({ player, round, coachName, starPlayer }) => ({
      id: `proc_locker_setpiece_${round}_${Date.now()}`,
      type: 'locker_room',
      title: `Disputa pelas Bolas Paradas contra ${starPlayer}`,
      subtitle: 'Hierarquia de Campo · Treino de Faltas & Pênaltis',
      description: `No treino tático de encerramento, você acertou uma sequência impressionante de cobranças e ${coachName} abriu a disputa pela hierarquia das bolas paradas. O dono da batida atualmente é ${starPlayer}, que fechou a cara ao ver você pedindo espaço na bola.`,
      source: 'Relatório do Treinamento',
      badge: '🎯 HIERARQUIA NO CAMPO',
      badgeColor: '#F59E0B',
      options: [
        {
          id: 'sp_challenge',
          label: `Desafiar ${starPlayer} no Treino e Assumir a Responsabilidade`,
          description: 'Propor disputa direta em 5 cobranças sob pressão para mostrar quem está mais calibrado.',
          risk: 'alto',
          consequenceText: 'Protagonismo máximo se converter os lances, mas cria rivalidade declarada se falhar.',
          effects: {
            fansTrustDelta: 6,
            coachTrustDelta: 4,
            teammatesTrustDelta: -6,
            moralDelta: 8,
            marketValueDeltaEur: 0.4,
            tagEarned: '#ChamouAResponsabilidade',
            memoryTitle: `Entrou na disputa de bolas paradas com ${starPlayer}`,
            memoryDesc: 'Mostrou personalidade para reivindicar protagonismo técnico nos treinos.'
          }
        },
        {
          id: 'sp_defer',
          label: 'Respeitar a Hierarquia e Se Oferecer Como Opção de Jogada Ensaiada',
          description: 'Deixar a batida principal com a referência do elenco e treinar infiltrações no rebote.',
          risk: 'baixo',
          consequenceText: `${starPlayer} aprova sua postura e o ambiente ofensivo flui em sintonia.`,
          effects: {
            teammatesTrustDelta: 9,
            coachTrustDelta: 5,
            moralDelta: 3,
            tagEarned: '#EspíritoColetivo',
            memoryTitle: 'Manteve sintonia coletiva nas bolas paradas',
            memoryDesc: `Priorizou a harmonia com ${starPlayer} na bola parada.`
          }
        },
        {
          id: 'sp_extra_work',
          label: 'Ficar 40 Minutos Extras Após o Treino Sem Alarde',
          description: 'Não discutir agora e deixar a sua precisão no pé convencer o treinador naturalmente.',
          risk: 'baixo',
          consequenceText: 'Ganho técnico silencioso que impressiona o preparador e o técnico.',
          effects: {
            coachTrustDelta: 8,
            energyDelta: -6,
            moralDelta: 6,
            tagEarned: '#TrabalhoSilencioso',
            memoryTitle: 'Aperfeiçoou cobranças em turno extra no CT',
            memoryDesc: 'Evitou atrito verbal e respondeu trabalhando após o apito do treino.'
          }
        }
      ]
    })
  },
  {
    key: 'locker_nightlife_invite',
    theme: 'locker_room',
    build: ({ player, round, youngMate }) => ({
      id: `proc_locker_night_${round}_${Date.now()}`,
      type: 'locker_room',
      title: `Convite Fora de Hora: Evento VIP às Vésperas de Jogo`,
      subtitle: 'Bastidores · Vida Extracampo & Foco Profissional',
      description: `Depois do treino regenerativo no ${player.currentClub}, ${youngMate} e parte da turma mais jovem chamaram você para um evento privado fechado em uma casa noturna da cidade faltando poucos dias para a rodada. Há risco real de celulares gravarem sua presença.`,
      source: 'Bastidores do Elenco',
      badge: '🌙 EXTRACAMPO',
      badgeColor: '#EC4899',
      options: [
        {
          id: 'night_skip_focus',
          label: 'Recusar o Convite e Ficar na Concentração / Casa',
          description: 'Priorizar sono, gelo e vídeo tático do próximo adversário.',
          risk: 'baixo',
          consequenceText: 'Recupera fôlego físico e ganha respeito da comissão técnica pelo profissionalismo.',
          effects: {
            energyDelta: 10,
            coachTrustDelta: 8,
            boardTrustDelta: 5,
            teammatesTrustDelta: -3,
            tagEarned: '#AtletaDeElite',
            memoryTitle: 'Recusou vida noturna antes de partida decisiva',
            memoryDesc: 'Manteve rotina exemplar de recuperação antes da rodada.'
          }
        },
        {
          id: 'night_quick_show',
          label: 'Passar Rápido por 1 Hora Sem Exageros e Voltar Cedo',
          description: 'Manter a resenha com os companheiros sem perder o controle da noite.',
          risk: 'medio',
          consequenceText: 'Equilibra o vestiário sem desgastar demais o físico, mas deixa margem para rumores.',
          effects: {
            teammatesTrustDelta: 6,
            moralDelta: 5,
            energyDelta: -4,
            coachTrustDelta: -2,
            tagEarned: '#JogoDeCintura',
            memoryTitle: 'Compareceu rápido a confraternização do elenco',
            memoryDesc: 'Manteve moral com os companheiros e recolheu cedo.'
          }
        },
        {
          id: 'night_all_in',
          label: 'Aceitar e Aproveitar a Noite Toda com a Turma',
          description: 'Esquecer a pressão da mídia por uma noite e fechar com o bonde.',
          risk: 'alto',
          consequenceText: 'Fica mais entrosado que nunca com os jovens, mas aparece foto vazada e seu fôlego despenca.',
          effects: {
            teammatesTrustDelta: 10,
            moralDelta: 7,
            energyDelta: -14,
            coachTrustDelta: -9,
            fansTrustDelta: -6,
            tagEarned: '#ResenhaTotal',
            memoryTitle: 'Madrugada agitada às vésperas da rodada',
            memoryDesc: 'Vídeos circulando geraram alerta disciplinar no CT.'
          }
        }
      ]
    })
  },
  {
    key: 'locker_press_leak',
    theme: 'locker_room',
    build: ({ player, round, coachName, veteran }) => ({
      id: `proc_locker_leak_${round}_${Date.now()}`,
      type: 'locker_room',
      title: `Vazamento da Escalação Incendeia o CT do ${player.currentClub}`,
      subtitle: 'Reunião Fechada · Desconfiança & Blindagem',
      description: `Um portal esportivo publicou com 48 horas de antecedência uma mudança tática secreta que ${coachName} só tinha testado com portões fechados. Antes da atividade de hoje, o técnico trancou o vestiário furioso cobrando quem estaria falando com setoristas. ${veteran} olha direto para os mais jovens.`,
      source: 'Portões Fechados no CT',
      badge: '🔒 BLINDAGEM DO CT',
      badgeColor: '#EF4444',
      options: [
        {
          id: 'leak_stand_firm',
          label: 'Olhar nos Olhos do Elenco e Pedir Pacto de Silêncio Coletivo',
          description: 'Sugerir que ninguém atenda ligações de jornalistas até o apito final da rodada.',
          risk: 'medio',
          consequenceText: 'Ganho forte de respeito com comissão técnica e torcida pela postura firme.',
          effects: {
            coachTrustDelta: 9,
            boardTrustDelta: 7,
            fansTrustDelta: 5,
            moralDelta: 4,
            tagEarned: '#VozFirme',
            memoryTitle: 'Liderou pacto de blindagem contra vazamentos',
            memoryDesc: 'Cobrou compromisso total do vestiário diante da imprensa.'
          }
        },
        {
          id: 'leak_back_youth',
          label: 'Defender os Mais Jovens das Suspeitas de Veteranos',
          description: 'Não aceitar que a base vire bode expiatório sem provas.',
          risk: 'alto',
          consequenceText: 'Os jovens do elenco passam a te ver como referência absoluta.',
          effects: {
            teammatesTrustDelta: 9,
            moralDelta: 6,
            coachTrustDelta: -3,
            tagEarned: '#EscudoDaBase',
            memoryTitle: 'Defendeu a base em reunião tensa no vestiário',
            memoryDesc: 'Impediu que suspeitas recaíssem injustamente sobre os garotos.'
          }
        },
        {
          id: 'leak_silent',
          label: 'Ficar Quieto e Responder Correndo o Dobro no Coletivo',
          description: 'Deixar claro pelas ações em campo que seu único foco é jogar futebol.',
          risk: 'baixo',
          consequenceText: 'Passa longe da fofoca política, mantendo estabilidade total.',
          effects: {
            coachTrustDelta: 5,
            energyDelta: -5,
            moralDelta: 3,
            tagEarned: '#ZeroPolêmica',
            memoryTitle: 'Manteve distância de crise interna de vazamentos',
            memoryDesc: 'Deixou a resposta exclusivamente dentro das quatro linhas.'
          }
        }
      ]
    })
  },
  {
    key: 'locker_position_duel',
    theme: 'locker_room',
    build: ({ player, round, coachName, positionRival }) => ({
      id: `proc_locker_duel_${round}_${Date.now()}`,
      type: 'locker_room',
      title: `Duelo Direto por Vaga com ${positionRival} no Coletivo`,
      subtitle: `Disputa de Posição (${player.position}) · Observação do Treinador`,
      description: `O último coletivo virou final antecipada pela camisa da posição ${player.position}. ${coachName} colocou você frente a frente com ${positionRival} em campo reduzido. Numa dividida mais forte, houve bate-boca e todo o elenco parou para ver a sua reação.`,
      source: 'Campo Principal do CT',
      badge: '⚡ BRIGA PELA TITULARIDADE',
      badgeColor: '#0EA5E9',
      options: [
        {
          id: 'duel_raise_intensity',
          label: 'Estender a Mão e Acelerar Ainda Mais o Ritmo de Jogo',
          description: 'Mostrar sangue frio competitividade limpa até vencer o duelo na bola.',
          risk: 'medio',
          consequenceText: 'Impressiona o treinador pela mentalidade competitiva sem perder a cabeça.',
          effects: {
            coachTrustDelta: 9,
            teammatesTrustDelta: 5,
            energyDelta: -7,
            moralDelta: 7,
            tagEarned: '#FomeDeJogo',
            memoryTitle: `Venceu duelo intenso contra ${positionRival} no treino`,
            memoryDesc: 'Respondeu à pressão por titularidade com futebol de alto nível.'
          }
        },
        {
          id: 'duel_smart_pause',
          label: 'Segurar o Ânimo para Evitar Lesão e Preservar Fôlego',
          description: 'Não cair em provocação física e economizar energia para o jogo oficial.',
          risk: 'baixo',
          consequenceText: 'Chega inteiro fisicamente na partida, embora o rival pareça mais agressivo hoje.',
          effects: {
            energyDelta: 6,
            coachTrustDelta: 2,
            teammatesTrustDelta: 4,
            tagEarned: '#CabeçaFria',
            memoryTitle: 'Evitou desgaste desnecessário em dividida de treino',
            memoryDesc: 'Preferiu guardar explosão física para os 90 minutos valendo três pontos.'
          }
        },
        {
          id: 'duel_clinch',
          label: 'Encarar de Frente e Não Recuar um Centímetro no Clima Quente',
          description: 'Marcar território no elenco para deixar claro que ninguém vai passar por cima.',
          risk: 'alto',
          consequenceText: 'Ganha respeito imediato da arquibancada pela raça, mas deixa tensão no vestiário.',
          effects: {
            fansTrustDelta: 8,
            moralDelta: 5,
            teammatesTrustDelta: -6,
            coachTrustDelta: -4,
            tagEarned: '#SangueQuente',
            memoryTitle: `Faísca forte com ${positionRival} pela vaga`,
            memoryDesc: 'Deixou claro que disputa a titularidade sem medo de cara feia.'
          }
        }
      ]
    })
  },
  {
    key: 'locker_viral_interview',
    theme: 'locker_room',
    build: ({ player, round }) => ({
      id: `proc_locker_viral_${round}_${Date.now()}`,
      type: 'locker_room',
      title: `Corte Fora de Contexto Viraliza Antes da Rodada`,
      subtitle: 'Repercussão Digital · Redes Sociais & Imprensa',
      description: `Um corte antigo seu respondendo sobre estilo de jogo e ambição foi editado com legenda sensacionalista e bateu 500 mil visualizações em poucas horas. Torcedores rivais estão provocando seu perfil, e parte da diretoria pediu esclarecimento rápido.`,
      source: 'Monitoramento de Imprensa',
      badge: '📱 REDES EM CHAMAS',
      badgeColor: '#06B6D4',
      options: [
        {
          id: 'viral_own_up',
          label: 'Publicar Vídeo Curto e Direto Esclarecendo com Humildade',
          description: 'Cortar qualquer ruído antes do jogo e reafirmar respeito pelo trabalho diário.',
          risk: 'baixo',
          consequenceText: 'Diretoria elogia sua postura midiática e a torcida abraça a resposta rápida.',
          effects: {
            fansTrustDelta: 9,
            boardTrustDelta: 8,
            coachTrustDelta: 4,
            moralDelta: 5,
            tagEarned: '#PosturaMadura',
            memoryTitle: 'Neutralizou polêmica viral com pronunciamento direto',
            memoryDesc: 'Transformou corte maldoso em engajamento positivo.'
          }
        },
        {
          id: 'viral_fuel_fire',
          label: 'Responder com Ironia e Confiança Provocando os Críticos',
          description: 'Mandar recado ousado avisando que a resposta vai sair dentro do gramado.',
          risk: 'alto',
          consequenceText: 'Engajamento explode e torcida vibra com a personalidade, mas se jogar mal a cobrança dobra.',
          effects: {
            fansTrustDelta: 11,
            moralDelta: 9,
            marketValueDeltaEur: 0.5,
            coachTrustDelta: -5,
            boardTrustDelta: -4,
            tagEarned: '#PersonalidadeForte',
            memoryTitle: 'Dobrou a aposta diante de críticos nas redes',
            memoryDesc: 'Assumiu papel provocador antes da partida.'
          }
        },
        {
          id: 'viral_offline',
          label: 'Desativar Notificações do Celular e Bloquear Comentários',
          description: 'Blindar sua saúde mental e não alimentar polêmica de internet.',
          risk: 'baixo',
          consequenceText: 'Mantém paz mental completa na semana de treinamento.',
          effects: {
            energyDelta: 4,
            moralDelta: 6,
            coachTrustDelta: 6,
            tagEarned: '#BlindagemMental',
            memoryTitle: 'Ignorou barulho digital antes do jogo',
            memoryDesc: 'Fechou redes sociais e preservou concentração máxima.'
          }
        }
      ]
    })
  },

  // ==========================================================
  // SPONSORSHIP (5 CENÁRIOS COMPLETAMENTE DISTINTOS)
  // ==========================================================
  {
    key: 'sponsor_boots_contract',
    theme: 'sponsorship',
    build: ({ player, round, eligibility }) => {
      const isGK = player.position === 'GOL';
      const isCB = player.position === 'ZAG';
      const brands = [
        { brand: 'Nike', boot: 'Mercurial Superfly Elite', glove: 'Vapor Grip3 Pro', bonus: 1.2 },
        { brand: 'Adidas', boot: 'F50 / Predator Elite FT', glove: 'Predator Pro GK', bonus: 1.1 },
        { brand: 'Puma', boot: 'Future Ultimate DNA', glove: 'Future Ultimate NC', bonus: 1.0 },
        { brand: 'New Balance', boot: 'Tekela Pro Signature', glove: 'Furon Destroy GK Pro', bonus: 0.9 }
      ];
      const sp = brands[(round + (player.number || 1)) % brands.length];
      const gearItem = isGK ? sp.glove : sp.boot;
      return {
        id: `proc_sponsor_boots_${round}_${Date.now()}`,
        type: 'sponsorship',
        title: isGK
          ? `Contrato de Luvas & Material Esportivo: Convite Oficial da ${sp.brand}!`
          : `Contrato de Material Esportivo: Convite Oficial da ${sp.brand}!`,
        subtitle: isGK
          ? `Luvas Exclusivas (${sp.glove}) • ${eligibility.seasonGames} Jogos Analisados`
          : `Chuteiras Exclusivas (${sp.boot}) • ${eligibility.seasonGames} Jogos Analisados`,
        description: isGK
          ? `Após sua sequência segura debaixo das traves (média ${eligibility.recentAvgRating.toFixed(1)}), representantes da ${sp.brand} formalizaram oferta ao seu empresário para fornecer luvas personalizadas da linha ${sp.glove}, além de bonificações por metas defensivas.`
          : `Após sua sequência recente em campo (média ${eligibility.recentAvgRating.toFixed(1)}), representantes da ${sp.brand} formalizaram oferta ao seu empresário para fornecer modelos personalizados da linha ${sp.boot}, além de bonificações por metas esportivas.`,
        source: 'Mesa de Negociações Comerciais',
        badge: isGK ? '🧤 CONTRATO DE LUVAS' : '👟 CONTRATO DE CHUTEIRAS',
        badgeColor: '#10B981',
        options: [
          {
            id: 'boots_goals',
            label: isGK
              ? `Exigir Bônus Alto por Jogos Sem Sofrer Gol (Clean Sheets) com a ${sp.brand}`
              : isCB
              ? `Exigir Bônus Alto por Jogos Sem Sofrer Gol e Desarmes com a ${sp.brand}`
              : `Exigir Bônus Alto por Gols e Assistências com a ${sp.brand}`,
            description: isGK
              ? 'Trocar o fixo seguro por premiação agressiva ligada a defesas difíceis e metas invictas.'
              : isCB
              ? 'Trocar o fixo seguro por premiação ligada a solidez defensiva e cortes decisivos.'
              : 'Trocar o fixo seguro por premiação agressiva ligada ao seu desempenho decisivo.',
            risk: 'medio',
            consequenceText: isGK
              ? 'Valoriza muito seu passe e sua moral, mas exige entrega constante debaixo das traves.'
              : isCB
              ? 'Valoriza muito seu passe e sua moral, mas exige consistência defensiva nas partidas grandes.'
              : 'Valoriza muito seu passe e sua moral, mas exige entrega constante no último terço.',
            effects: {
              moralDelta: 10,
              fansTrustDelta: 6,
              marketValueDeltaEur: sp.bonus,
              tagEarned: `#Atleta${sp.brand.replace(/\s+/g, '')}`,
              memoryTitle: isGK
                ? `Assinou contrato de luvas com a ${sp.brand}`
                : `Assinou contrato de chuteiras com a ${sp.brand}`,
              memoryDesc: `Escolheu cláusula ousada por metas com a linha ${gearItem}.`
            }
          },
          {
            id: 'boots_physio',
            label: 'Negociar Palmilhas Sob Medida & Suporte Fisiológico',
            description: 'Priorizar proteção articular e equipamento sob medida para evitar lesões na temporada.',
            risk: 'baixo',
            consequenceText: 'Departamento médico e treinador elogiam a maturidade na decisão.',
            effects: {
              coachTrustDelta: 7,
              boardTrustDelta: 5,
              energyDelta: 6,
              marketValueDeltaEur: Number((sp.bonus * 0.7).toFixed(1)),
              tagEarned: '#LongevidadeFísica',
              memoryTitle: `Parceria técnica com a ${sp.brand} para prevenção física`,
              memoryDesc: 'Priorizou tecnologia biomecânica em vez de marketing agressivo.'
            }
          },
          {
            id: 'boots_charity',
            label: isGK
              ? 'Condicionar à Doação de Luvas e Chuteiras para Sua Escolinha de Origem'
              : 'Condicionar à Doação de Pares para Sua Escolinha de Origem',
            description: 'Pedir menos bônus pessoal em troca de material completo para jovens da base.',
            risk: 'baixo',
            consequenceText: 'Repercussão gigante entre torcedores e elogios unânimes no vestiário.',
            effects: {
              fansTrustDelta: 12,
              teammatesTrustDelta: 8,
              moralDelta: 8,
              tagEarned: '#OrgulhoDaOrigem',
              memoryTitle: 'Incluiu contrapartida social em acordo com fornecedora',
              memoryDesc: `Levou equipamentos da ${sp.brand} para crianças da base.`
            }
          }
        ]
      };
    }
  },
  {
    key: 'sponsor_tv_commercial',
    theme: 'sponsorship',
    build: ({ player, round, coachName }) => ({
      id: `proc_sponsor_tv_${round}_${Date.now()}`,
      type: 'sponsorship',
      title: 'Chamada para Campanha Nacional de TV em Dia de Folga',
      subtitle: 'Publicidade & Exposição · Estúdio Marcado Antes da Rodada',
      description: `Uma grande rede de telecomunicações quer você como rosto jovem da nova campanha publicitária da liga. A gravação toma 7 horas da sua única folga semanal, exigindo deslocamento de carro pela cidade enquanto ${coachName} pede descanso muscular.`,
      source: 'Departamento Comercial & Agência',
      badge: '🎬 CAMPANHA DE TV',
      badgeColor: '#3B82F6',
      options: [
        {
          id: 'tv_accept_main',
          label: 'Gravar a Campanha Completa e Virar Rosto Nacional da Marca',
          description: 'Enfrentar a maratona de estúdio para impulsionar imagem e faturamento.',
          risk: 'medio',
          consequenceText: 'Sua popularidade e valor de mercado disparam, mas o desgaste da semana aumenta.',
          effects: {
            marketValueDeltaEur: 1.4,
            fansTrustDelta: 10,
            energyDelta: -9,
            coachTrustDelta: -3,
            tagEarned: '#FenômenoMidiático',
            memoryTitle: 'Estrelou campanha nacional de TV durante a temporada',
            memoryDesc: 'Virou um dos rostos jovens mais reconhecidos do campeonato.'
          }
        },
        {
          id: 'tv_negotiate_remote',
          label: 'Exigir Gravação Expressa de 2 Horas Dentro do Próprio CT',
          description: 'Só fechar se respeitarem seu cronograma de sono e recuperação física.',
          risk: 'baixo',
          consequenceText: 'Cachê menor, mas equilibra vitrine comercial e preparação intacta.',
          effects: {
            marketValueDeltaEur: 0.7,
            coachTrustDelta: 5,
            boardTrustDelta: 4,
            moralDelta: 6,
            tagEarned: '#AgendaControlada',
            memoryTitle: 'Impôs termos profissionais para gravação comercial',
            memoryDesc: 'Aceitou campanha apenas com proteção total à rotina de treinos.'
          }
        },
        {
          id: 'tv_decline',
          label: 'Recusar o Comercial Agora para Priorizar 100% o Futebol',
          description: 'Avisar os publicitários que o foco total está na sequência do campeonato.',
          risk: 'baixo',
          consequenceText: 'Abre mão de exposição financeira hoje, mas o técnico ganha confiança total em você.',
          effects: {
            coachTrustDelta: 10,
            energyDelta: 7,
            teammatesTrustDelta: 4,
            tagEarned: '#FocoNoGramado',
            memoryTitle: 'Recusou comercial de TV para priorizar rendimento em campo',
            memoryDesc: 'Mostrou aos treinadores que o futebol vem sempre em primeiro lugar.'
          }
        }
      ]
    })
  },
  {
    key: 'sponsor_image_rights',
    theme: 'sponsorship',
    build: ({ player, round, clubObj }) => ({
      id: `proc_sponsor_image_${round}_${Date.now()}`,
      type: 'sponsorship',
      title: 'Agência Global Quer Comprar Parte dos Seus Direitos de Imagem',
      subtitle: 'Gestão de Carreira · Proposta de Exclusividade Comercial',
      description: `Com seu nome em ascensão no ${clubObj.shortName}, um fundo internacional de gestão esportiva apresentou minuta oferecendo bônus imediato e rede global de anunciantes em troca de exclusividade na negociação de seus contratos comerciais pelos próximos 3 anos.`,
      source: 'Estafe Jurídico & Mercado',
      badge: '💼 GESTÃO DE IMAGEM',
      badgeColor: '#6366F1',
      options: [
        {
          id: 'img_sign_global',
          label: 'Fechar Parceria Internacional de Curto Prazo (1 Ano Teste)',
          description: 'Aproveitar o alcance da agência sem amarrar seu futuro por muito tempo.',
          risk: 'medio',
          consequenceText: 'Acesso imediato a marcas maiores com risco jurídico controlado.',
          effects: {
            marketValueDeltaEur: 1.5,
            moralDelta: 8,
            boardTrustDelta: 3,
            tagEarned: '#VisãoGlobal',
            memoryTitle: 'Firmou acordo de imagem com agência internacional',
            memoryDesc: 'Ampliou alcance comercial em modelo de contrato flexível.'
          }
        },
        {
          id: 'img_club_split',
          label: `Envolver o Marketing do ${clubObj.shortName} no Licenciamento Conjunto`,
          description: 'Criar linha oficial compartilhada com o clube para fortalecer vínculo local.',
          risk: 'baixo',
          consequenceText: 'A diretoria e a torcida adoram ver sua marca crescer junto com a camisa.',
          effects: {
            boardTrustDelta: 10,
            fansTrustDelta: 9,
            marketValueDeltaEur: 0.8,
            tagEarned: '#MarcaDoClube',
            memoryTitle: `Lançou licenciamento conjunto com o ${clubObj.shortName}`,
            memoryDesc: 'Alinhou seu crescimento comercial aos interesses da diretoria.'
          }
        },
        {
          id: 'img_family_control',
          label: 'Manter Gestão Independente com Seu Empresário Atual',
          description: 'Rejeitar terceirização global e esperar seu valor subir ainda mais em campo.',
          risk: 'baixo',
          consequenceText: 'Preserva autonomia absoluta sobre suas futuras negociações.',
          effects: {
            moralDelta: 5,
            coachTrustDelta: 3,
            fansTrustDelta: 4,
            tagEarned: '#AutonomiaTotal',
            memoryTitle: 'Manteve controle próprio dos direitos de imagem',
            memoryDesc: 'Recusou fundo externo para evitar interferência futura.'
          }
        }
      ]
    })
  },
  {
    key: 'sponsor_doc_podcast',
    theme: 'sponsorship',
    build: ({ player, round }) => ({
      id: `proc_sponsor_podcast_${round}_${Date.now()}`,
      type: 'sponsorship',
      title: `Convite Especial: Entrevista Longa em Podcast / Série sobre sua Ascensão`,
      subtitle: 'Imprensa & Audiovisual · Bastidores da Sua História',
      description: `Um dos maiores podcasts esportivos do país quer gravar um episódio especial contando sua trajetória até o ${player.currentClub}, bastidores do vestiário e bastidores dos treinos. O episódio vai ao ar ainda nesta semana.`,
      source: 'Produção Audiovisual',
      badge: '🎙️ PODCAST ESPECIAL',
      badgeColor: '#A855F7',
      options: [
        {
          id: 'pod_honest_deep',
          label: 'Abrir o Jogo com Sinceridade sobre Pressões e Ambições',
          description: 'Contar bastidores autênticos, dificuldades reais e onde quer chegar na carreira.',
          risk: 'medio',
          consequenceText: 'Conecta fortemente com o público e dispara sua popularidade, embora frases repercutam.',
          effects: {
            fansTrustDelta: 11,
            moralDelta: 9,
            marketValueDeltaEur: 0.8,
            coachTrustDelta: -2,
            tagEarned: '#AutênticoNaMídia',
            memoryTitle: 'Concedeu entrevista marcante revelando bastidores da carreira',
            memoryDesc: 'Ganhou enorme carisma diante da torcida.'
          }
        },
        {
          id: 'pod_tactical_pro',
          label: 'Focar o Papo em Aprendizado Tático e Elogios ao Grupo',
          description: 'Valorizar companheiros, comissão técnica e evitar qualquer título polêmico.',
          risk: 'baixo',
          consequenceText: 'Imagem exemplar perante técnico, vestiário e conselho diretivo.',
          effects: {
            coachTrustDelta: 8,
            teammatesTrustDelta: 7,
            boardTrustDelta: 6,
            fansTrustDelta: 5,
            tagEarned: '#DiscursoDeCapitão',
            memoryTitle: 'Elogiou o grupo em entrevista de grande audiência',
            memoryDesc: 'Fortaleceu moral coletiva e respeito da comissão técnica.'
          }
        },
        {
          id: 'pod_defer_end',
          label: 'Adiar a Participação para Depois da Sequência Decisiva',
          description: 'Agradecer o convite e prometer gravar apenas após cumprir metas no campeonato.',
          risk: 'baixo',
          consequenceText: 'Mostra humildade competitiva sem gastar energia com gravações agora.',
          effects: {
            coachTrustDelta: 7,
            energyDelta: 4,
            moralDelta: 3,
            tagEarned: '#PéNoChão',
            memoryTitle: 'Adiava compromissos de mídia durante maratona de jogos',
            memoryDesc: 'Mostrou disciplina ao deixar holofotes para o pós-rodadas.'
          }
        }
      ]
    })
  },
  {
    key: 'sponsor_brand_ambassador',
    theme: 'sponsorship',
    build: ({ player, round, clubObj }) => ({
      id: `proc_sponsor_ambassador_${round}_${Date.now()}`,
      type: 'sponsorship',
      title: 'Marca de Performance & Isotônicos Quer Você Como Embaixador Jovem',
      subtitle: 'Patrocínio Nutricional · Contrato Anual com Metas',
      description: `Com boa sequência física e nota média em alta, uma gigante global de bebidas isotônicas e suplementos aprovados pela WADA procurou o estafe do ${clubObj.shortName} querendo vincular sua imagem à linha "Nova Geração".`,
      source: 'Marketing Esportivo',
      badge: '⚡ PARCERIA PERFORMANCE',
      badgeColor: '#14B8A6',
      options: [
        {
          id: 'amb_full_promo',
          label: 'Assinar Contrato Máximo Incluindo Cláusula de Eventos Presenciais',
          description: 'Receber valor cheio e ativações em lojas da marca durante a temporada.',
          risk: 'medio',
          consequenceText: 'Bônus alto de valorização, mas obriga comparecimento em eventos fora de jogo.',
          effects: {
            marketValueDeltaEur: 1.2,
            moralDelta: 7,
            energyDelta: -5,
            fansTrustDelta: 6,
            tagEarned: '#EmbaixadorPro',
            memoryTitle: 'Tornou-se embaixador jovem de marca de performance',
            memoryDesc: 'Aumentou faturamento pessoal fora dos gramados.'
          }
        },
        {
          id: 'amb_recovery_pack',
          label: 'Aceitar Formato Digital com Fornecimento Gratuito para Todo o Elenco',
          description: 'Garantir suporte nutricional oficial também para os companheiros de time.',
          risk: 'baixo',
          consequenceText: 'Todo o vestiário comemora e o departamento médico aprova na hora.',
          effects: {
            teammatesTrustDelta: 11,
            energyDelta: 8,
            coachTrustDelta: 6,
            marketValueDeltaEur: 0.6,
            tagEarned: '#PuxaOGrupo',
            memoryTitle: 'Negociou benefícios coletivos em contrato nutricional',
            memoryDesc: 'Dividiu ganhos de parceria de performance com os companheiros.'
          }
        },
        {
          id: 'amb_counter',
          label: 'Fazer Contraproposta Exigindo Gatilho por Convocação ou Título',
          description: 'Só assinar se a marca pagar prêmio extra caso você conquiste troféus.',
          risk: 'alto',
          consequenceText: 'Mostra ambição enorme e eleva seu teto comercial se o time vencer.',
          effects: {
            marketValueDeltaEur: 1.5,
            moralDelta: 9,
            boardTrustDelta: 4,
            tagEarned: '#AmbiçãoSemTeto',
            memoryTitle: 'Amarrou metas de título em contrato comercial',
            memoryDesc: 'Elevou patamar de negociação junto a patrocinadores.'
          }
        }
      ]
    })
  },

  // ==========================================================
  // SCOUT (4 CENÁRIOS DISTINTOS E CONSCIENTES DA GEOGRAFIA)
  // ==========================================================
  {
    key: 'scout_stands_report',
    theme: 'scout',
    build: ({ player, round, clubObj, eligibility }) => {
      const scoutClubs = [
        {
          name: 'Chelsea FC',
          scout: eligibility.isAlreadyInEurope
            ? 'Olheiro-chefe de Mercado Europeu do Chelsea'
            : 'Olheiro-chefe de América do Sul do Chelsea',
          league: 'Premier League',
          bonusEur: 2.5
        },
        { name: 'Borussia Dortmund', scout: 'Departamento de Captação do Dortmund', league: 'Bundesliga', bonusEur: 2.0 },
        { name: 'Real Madrid CF', scout: 'Juni Calafat e equipe de scouts do Real Madrid', league: 'La Liga', bonusEur: 3.5 },
        { name: 'Brighton & Hove Albion', scout: 'Equipe de Análise de Dados do Brighton', league: 'Premier League', bonusEur: 1.8 },
        { name: 'Arsenal FC', scout: 'Observador Técnico do Arsenal', league: 'Premier League', bonusEur: 2.8 }
      ].filter(
        sc =>
          sc.name.toLowerCase() !== player.currentClub.toLowerCase() &&
          !sc.name.toLowerCase().includes(clubObj.shortName.toLowerCase())
      );

      const safeOvr = Number.isFinite(player.ovr) ? player.ovr : 65;
      const pickedScout = scoutClubs[Math.floor(Math.abs(round + safeOvr)) % scoutClubs.length] || scoutClubs[0];
      const statsSnippet =
        eligibility.seasonGames > 0
          ? `nos seus últimos ${eligibility.seasonGames} jogos (nota média ${eligibility.recentAvgRating.toFixed(1)}) `
          : '';

      return {
        id: `proc_scout_stands_${round}_${Date.now()}`,
        type: 'scout',
        title: `${pickedScout.scout} Presente no Estádio!`,
        subtitle: eligibility.isAlreadyInEurope
          ? `Radar das Top 5 Ligas · Relatório Técnico da ${pickedScout.league}`
          : `Radar Europeu · Relatório Técnico da ${pickedScout.league}`,
        description: `Após as suas boas atuações ${statsSnippet}com a camisa do ${player.currentClub}, emissários enviados por ${pickedScout.name} foram flagrados na tribuna de honra com pranchetas e tablets de scouting. Nos bastidores, já houve consultas preliminares ao seu empresário.`,
        source: eligibility.isAlreadyInEurope
          ? 'Fabrizio Romano & Bastidores do Mercado'
          : 'ge.globo & Bastidores do Mercado',
        badge: '🔍 OLHO DO MERCADO',
        badgeColor: '#F59E0B',
        options: [
          {
            id: 'scout_ambition',
            label: eligibility.isAlreadyInEurope
              ? `Pedir que Seu Empresário Escute Propostas da ${pickedScout.league}`
              : 'Pedir que Seu Empresário Abra Portas na Europa',
            description: 'Avisar seu estafe para demonstrar interesse mútuo e agendar conversas na próxima janela.',
            risk: 'alto',
            consequenceText: eligibility.isAlreadyInEurope
              ? `Seu nome ganha força na ${pickedScout.league} e seu passe dispara, mas a diretoria cobrará entrega.`
              : 'Seu nome ferve na imprensa internacional e seu passe dispara, mas técnico e torcida ficam alertas.',
            effects: {
              marketValueDeltaEur: pickedScout.bonusEur,
              moralDelta: 8,
              fansTrustDelta: -4,
              coachTrustDelta: -3,
              tagEarned: eligibility.isAlreadyInEurope ? '#RadarGigantes' : '#RadarEuropeu',
              memoryTitle: `Sondagem oficial de olheiros do ${pickedScout.name}`,
              memoryDesc: `Abriu escuta com observadores do ${pickedScout.name} (${pickedScout.league}).`
            }
          },
          {
            id: 'scout_focus',
            label: 'Blindar o Foco no Clube e Ignorar Especulações',
            description: 'Reafirmar publicamente que sua prioridade é conquistar títulos aqui antes de pensar em sair.',
            risk: 'baixo',
            consequenceText: 'Moral inquestionável com treinador, vestiário e arquibancada.',
            effects: {
              coachTrustDelta: 10,
              boardTrustDelta: 8,
              teammatesTrustDelta: 6,
              fansTrustDelta: 9,
              moralDelta: 5,
              tagEarned: '#FocoTotal',
              memoryTitle: `Blindou compromisso com o ${player.currentClub}`,
              memoryDesc: `Recusou deslumbramento com olheiros do ${pickedScout.name}.`
            }
          },
          {
            id: 'scout_train',
            label: 'Canalizar a Observação em Trabalho Extra no Treino',
            description: 'Usar a vitrine internacional como combustível para elevar ainda mais sua nota nos jogos.',
            risk: 'medio',
            consequenceText: 'Agrada comissão técnica e garante valorização sólida sem desgaste político.',
            effects: {
              coachTrustDelta: 6,
              moralDelta: 7,
              marketValueDeltaEur: Number((pickedScout.bonusEur * 0.6).toFixed(1)),
              teammatesTrustDelta: 3,
              tagEarned: '#EvolucaoConstante',
              memoryTitle: 'Elevou nível nos treinos sob olhares internacionais',
              memoryDesc: 'Transformou pressão de olheiros em consistência tática.'
            }
          }
        ]
      };
    }
  },
  {
    key: 'scout_agent_precontact',
    theme: 'scout',
    build: ({ player, round, clubObj, eligibility }) => {
      const targetClubs = [
        { name: 'Bayer 04 Leverkusen', league: 'Bundesliga', bonus: 2.2 },
        { name: 'Inter de Milão', league: 'Serie A', bonus: 2.6 },
        { name: 'Olympique de Marseille', league: 'Ligue 1', bonus: 1.9 },
        { name: 'Tottenham Hotspur', league: 'Premier League', bonus: 2.5 }
      ].filter(c => c.name.toLowerCase() !== clubObj.name.toLowerCase());
      const target = targetClubs[(round + (player.ovr || 65)) % targetClubs.length] || targetClubs[0];

      return {
        id: `proc_scout_agent_${round}_${Date.now()}`,
        type: 'scout',
        title: `Diretor Esportivo do ${target.name} Sonda Seu Projeto de Carreira`,
        subtitle: `${target.league} · Consulta Direta ao Empresário (${eligibility.seasonGames} Jogos / Média ${eligibility.recentAvgRating.toFixed(1)})`,
        description: `Seu empresário recebeu uma ligação direta da direção esportiva do ${target.name} (${target.league}) perguntando sobre planos de minutagem, cláusula de saída e interesse em um salto esportivo na janela de transferências.`,
        source: 'Agente & Bastidores da Janela',
        badge: '📞 SONDAGEM DIRETA',
        badgeColor: '#F97316',
        options: [
          {
            id: 'agent_ask_starting_guarantee',
            label: `Exigir Projeto de Minutagem Real na ${target.league}`,
            description: 'Mandar avisar que só cogita transferência se houver plano claro para jogar, não para ficar encostado.',
            risk: 'medio',
            consequenceText: 'Demonstra inteligência de carreira rara e aumenta seu respeito no mercado.',
            effects: {
              marketValueDeltaEur: target.bonus,
              moralDelta: 9,
              boardTrustDelta: -2,
              tagEarned: '#ProjetoEsportivo',
              memoryTitle: `Impôs critério de minutagem ao ${target.name}`,
              memoryDesc: 'Exigiu projeto real de minutos em sondagem internacional.'
            }
          },
          {
            id: 'agent_notify_club',
            label: `Informar a Diretoria do ${clubObj.shortName} com Transparência`,
            description: 'Abrir o jogo internamente para fortalecer confiança mútua sem fechar portas futuras.',
            risk: 'baixo',
            consequenceText: 'Diretoria e comissão técnica passam a enxergar você como peça de confiança.',
            effects: {
              boardTrustDelta: 11,
              coachTrustDelta: 8,
              fansTrustDelta: 4,
              marketValueDeltaEur: 1.0,
              tagEarned: '#TransparênciaTotal',
              memoryTitle: 'Avisou diretoria com lealdade sobre sondagem externa',
              memoryDesc: `Manteve relação transparente com o ${clubObj.shortName}.`
            }
          },
          {
            id: 'agent_freeze_talk',
            label: 'Mandar o Empresário Congelar Qualquer Conversa Até o Fim da Temporada',
            description: 'Zero distração enquanto o campeonato estiver em andamento.',
            risk: 'baixo',
            consequenceText: 'Vestiário e arquibancada aplaudem o comprometimento total.',
            effects: {
              fansTrustDelta: 10,
              teammatesTrustDelta: 8,
              coachTrustDelta: 7,
              moralDelta: 5,
              tagEarned: '#CompromissoMáximo',
              memoryTitle: 'Congelou contatos externos no meio da temporada',
              memoryDesc: 'Priorizou integralmente o objetivo coletivo atual.'
            }
          }
        ]
      };
    }
  },
  {
    key: 'scout_data_shortlist',
    theme: 'scout',
    build: ({ player, round, eligibility }) => ({
      id: `proc_scout_data_${round}_${Date.now()}`,
      type: 'scout',
      title: `Seu Nome Entra na Shortlist Sub-23 de Análise de Dados da ${player.position}`,
      subtitle: `Relatório Estatístico · Média ${eligibility.recentAvgRating.toFixed(1)} em ${eligibility.seasonGames} Jogos`,
      description: `Plataformas internacionais de scouting (Wyscout e Opta) destacaram sua eficiência na posição ${player.position} nas últimas rodadas, colocando seu nome entre os maiores destaques jovens da liga nesta temporada.`,
      source: 'Relatório Internacional de Dados',
      badge: '📊 RADAR DE DADOS',
      badgeColor: '#06B6D4',
      options: [
        {
          id: 'data_share_highlights',
          label: 'Publicar Melhores Momentos Táticos e Aceitar Holofotes',
          description: 'Deixar sua agência circular seu compêndio estatístico nos mercados maiores.',
          risk: 'medio',
          consequenceText: 'Seu valor de mercado dá um salto imediato pela visibilidade técnica.',
          effects: {
            marketValueDeltaEur: 1.9,
            moralDelta: 8,
            fansTrustDelta: 3,
            coachTrustDelta: -2,
            tagEarned: '#DestaqueAnalytics',
            memoryTitle: 'Ganhou destaque em ranking internacional de scouting',
            memoryDesc: 'Compêndio estatístico impulsionou visibilidade de mercado.'
          }
        },
        {
          id: 'data_improve_weakness',
          label: 'Usar o Relatório com os Analistas do Clube para Corrigir Defeitos',
          description: 'Pedir acesso ao mapa de calor completo para lapidar posicionamento nos treinos.',
          risk: 'baixo',
          consequenceText: 'Comissão técnica exalta sua mentalidade de crescimento contínuo.',
          effects: {
            coachTrustDelta: 11,
            moralDelta: 6,
            marketValueDeltaEur: 0.9,
            energyDelta: -3,
            tagEarned: '#EstudiosoDoJogo',
            memoryTitle: 'Usou análise de dados com comissão técnica do clube',
            memoryDesc: 'Transformou elogio estatístico em evolução prática.'
          }
        },
        {
          id: 'data_credit_team',
          label: 'Dividir os Méritos Estatísticos com Seus Companheiros de Setor',
          description: 'Destacar em entrevista que seus números só existem pelo sistema coletivo do time.',
          risk: 'baixo',
          consequenceText: 'Química de vestiário e apoio popular vão às alturas.',
          effects: {
            teammatesTrustDelta: 12,
            fansTrustDelta: 8,
            coachTrustDelta: 5,
            tagEarned: '#ForçaColetiva',
            memoryTitle: 'Atribuiu números de destaque ao coletivo da equipe',
            memoryDesc: 'Reforçou espírito de equipe apesar do reconhecimento individual.'
          }
        }
      ]
    })
  },
  {
    key: 'scout_club_renewal_counter',
    theme: 'scout',
    build: ({ player, round, clubObj, eligibility }) => ({
      id: `proc_scout_counter_${round}_${Date.now()}`,
      type: 'scout',
      title: `Diretoria do ${clubObj.shortName} Chama para Blindagem Diante do Assédio`,
      subtitle: `Bastidores da Presidência · Proteção de Joia (${eligibility.seasonGames} Jogos / Média ${eligibility.recentAvgRating.toFixed(1)})`,
      description: `Preocupada com os olheiros estrangeiros observando suas últimas atuações, a diretoria do ${clubObj.name} chamou você e seu empresário para uma conversa sobre aumento da multa rescisória e plano de protagonismo no clube.`,
      source: 'Sala da Presidência',
      badge: '🛡️ PLANO DO CLUBE',
      badgeColor: '#22C55E',
      options: [
        {
          id: 'counter_ask_release_fair',
          label: 'Aceitar Valorização Salarial com Multa Acessível Para Saída Futura',
          description: 'Fechar compromisso forte agora, mas garantindo porta aberta caso surja gigante.',
          risk: 'medio',
          consequenceText: 'Equilíbrio inteligente: aumenta moral e valorização sem aprisionar sua carreira.',
          effects: {
            moralDelta: 9,
            marketValueDeltaEur: 1.6,
            boardTrustDelta: 4,
            coachTrustDelta: 4,
            tagEarned: '#EstratégiaInteligente',
            memoryTitle: 'Negociou blindagem equilibrada com cláusula justa',
            memoryDesc: 'Valorizou contrato preservando flexibilidade futura.'
          }
        },
        {
          id: 'counter_pledge_idol',
          label: `Sinalizar Vontade de Virar Ídolo e Conquistar Títulos no ${clubObj.shortName}`,
          description: 'Dar confiança absoluta à diretoria e conquistar a torcida para sempre.',
          risk: 'baixo',
          consequenceText: 'Arquibancada e presidência passam a tratar você como joia intocável.',
          effects: {
            fansTrustDelta: 14,
            boardTrustDelta: 13,
            teammatesTrustDelta: 7,
            coachTrustDelta: 6,
            tagEarned: '#ÍdoloEmConstrução',
            memoryTitle: `Reafirmou plano de conquistar títulos pelo ${clubObj.shortName}`,
            memoryDesc: 'Conquistou diretoria e torcida com compromisso forte.'
          }
        },
        {
          id: 'counter_defer_field',
          label: 'Pedir para Discutir Números Só no Fim da Temporada',
          description: 'Deixar claro que quer negociar com ainda mais moral depois dos jogos decisivos.',
          risk: 'alto',
          consequenceText: 'Mostra confiança extrema em seu potencial de valorização dentro de campo.',
          effects: {
            moralDelta: 8,
            marketValueDeltaEur: 1.1,
            boardTrustDelta: -3,
            coachTrustDelta: 5,
            tagEarned: '#ApostaNoTalento',
            memoryTitle: 'Adiou conversa contratual apostando em valorização em campo',
            memoryDesc: 'Preferiu deixar as atuações decidirem o tamanho do próximo contrato.'
          }
        }
      ]
    })
  }
];

/**
 * Seleciona um cenário variado e inédito dentro dos temas elegíveis, mantendo memória anti-repetição.
 */
export function pickProceduralCareerOpportunity(
  player: PlayerProfile,
  round: number,
  matchContext?: OpportunityMatchContext,
  eligibilityArg?: OpportunityEligibility
): CareerOpportunity {
  const eligibility = eligibilityArg || getEligibleOpportunityThemes(player, matchContext);
  const clubObj = findClub(player.currentClub);
  const coachName = getEffectiveClubCoachName(player, clubObj);
  const squad = clubObj.squad || [];

  const surnameLower = (player.surname || '').toLowerCase();
  const notUser = (s: { id?: string; name: string }) =>
    s.id !== player.id && !s.name.toLowerCase().includes(surnameLower);

  const veteran = squad.find(s => s.age >= 27 && notUser(s))?.name || 'Capitão Experiente';
  const starPlayer =
    squad.find(s => s.isStar && notUser(s))?.name ||
    squad.find(s => s.ovr >= 78 && notUser(s))?.name ||
    veteran;
  const positionRival =
    squad.find(s => s.position === player.position && notUser(s))?.name ||
    squad.find(s => notUser(s) && s.position !== 'GOL')?.name ||
    'Concorrente Direto';
  const youngMate = squad.find(s => s.age <= 22 && notUser(s))?.name || 'Companheiro da Base';

  const eligibleScenarios = OPPORTUNITY_SCENARIOS.filter(sc =>
    eligibility.allowedThemes.includes(sc.theme) && (!sc.isEligible || sc.isEligible(player))
  );

  const recentKeys = getRecentOpportunityKeys();
  const recentSet = new Set(recentKeys);
  const lastKey = recentKeys[recentKeys.length - 1];
  const lastScenarioTheme = lastKey
    ? OPPORTUNITY_SCENARIOS.find(s => s.key === lastKey)?.theme
    : undefined;

  // Prioridade 1: cenários ainda não vistos nos últimos N sorteios
  let candidates = eligibleScenarios.filter(s => !recentSet.has(s.key));

  // Quando possível, variar também o tema em relação ao evento imediatamente anterior
  if (candidates.length > 1 && lastScenarioTheme) {
    const diffTheme = candidates.filter(s => s.theme !== lastScenarioTheme);
    if (diffTheme.length > 0) candidates = diffTheme;
  }

  // Fallback se todos elegíveis já foram vistos: evitar repetir o último imediatamente visto
  if (candidates.length === 0) {
    candidates = eligibleScenarios.filter(s => s.key !== lastKey);
    if (candidates.length === 0) candidates = eligibleScenarios;
  }

  const chosen = candidates[Math.floor(Math.random() * candidates.length)] || OPPORTUNITY_SCENARIOS[0];
  const built = chosen.build({
    player,
    round,
    clubObj,
    coachName,
    veteran,
    starPlayer,
    positionRival,
    youngMate,
    eligibility,
    matchContext
  });

  rememberOpportunity(chosen.key, built.title);
  return built;
}
