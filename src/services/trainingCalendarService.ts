import { 
  PlayerProfile, 
  CalendarWeekDay, 
  Position, 
  PlayerAttributes, 
  WeeklyTrainingResult, 
  TrainingStatChange,
  PlayingTimeRole
} from '../types';
import { CLUBS, findClub } from '../data/clubs';
import { hydrateFMAttributes } from './footballManagerAttributes';
import { createMemory } from './careerMemory';
import { hasSeasonalHyperbaricUpgrade } from './economyAndContractService';
import { getSquadHierarchy } from './squadHierarchyService';
import { getEffectiveClubCoachName } from './backstageTwistsService';
import { getNextMatchFixture } from './tournamentService';

/**
 * SERVIÇO DE CALENDÁRIO SEMANAL & SISTEMA DE TREINAMENTO BASEADO EM RESULTADOS
 * 
 * Regras do Sistema de Treino:
 * 1. Zero emojis na interface e nos dados.
 * 2. Exibição do Overall real de cada atributo envolvido (escala FM).
 * 3. Treinos NÃO são infinitos: 1 foco semanal por rodada (bloqueado até o próximo jogo).
 * 4. Treinos NÃO garantem evolução certa: o sistema calcula o resultado (crítico, sólido, estável ou negativo).
 * 5. Fatores determinantes: energia do atleta, idade, nível atual do atributo e moral com o técnico.
 */

export type TrainingFocusCategory = 'technical' | 'mental' | 'physical' | 'defense' | 'set_pieces';
export type TrainingRoleTag = 'attack' | 'midfield' | 'defense' | 'flank' | 'setpiece' | 'all';

export interface TrainingFocusOption {
  id: string;
  title: string;
  subtitle: string;
  category: TrainingFocusCategory;
  categoryLabel: string;
  roleTags?: TrainingRoleTag[];
  iconType: 'target' | 'compass' | 'zap' | 'shield' | 'dumbbell' | 'award' | 'flame' | 'activity';
  description: string;
  primaryStat: keyof PlayerAttributes;
  primaryStatLabel: string;
  secondaryStat: keyof PlayerAttributes;
  secondaryStatLabel: string;
  energyCost: number;
  riskNote: string;
}

const GOALKEEPER_TRAINING_CATALOG: TrainingFocusOption[] = [
  {
    id: 'focus_gk_reflexes',
    title: 'Reflexos à Queima-Roupa & Quedas Laterais',
    subtitle: 'Tempo de reação instantâneo e explosão sob a trave',
    category: 'technical',
    categoryLabel: 'Goleiro',
    iconType: 'zap',
    description: 'Baterias curtas com máquina de chutes e desvios à queima-roupa para afiar o reflexo e a queda no canto.',
    primaryStat: 'reflexes',
    primaryStatLabel: 'Reflexos',
    secondaryStat: 'agility',
    secondaryStatLabel: 'Agilidade',
    energyCost: 9,
    riskNote: 'Exige agilidade lateral e recuperação muscular entre séries'
  },
  {
    id: 'focus_gk_one_on_one',
    title: 'Saída nos Pés, 1x1 & Fechamento de Ângulo',
    subtitle: 'Coragem no mano a mano e leitura de infiltração adversária',
    category: 'defense',
    categoryLabel: 'Goleiro',
    iconType: 'shield',
    description: 'Simulações reais contra atacantes em velocidade para fechar o ângulo sem cometer pênalti.',
    primaryStat: 'oneOnOne',
    primaryStatLabel: 'Um Contra Um',
    secondaryStat: 'bravery',
    secondaryStatLabel: 'Bravura / Divididas',
    energyCost: 9,
    riskNote: 'Risco moderado de choque físico se estiver desgastado'
  },
  {
    id: 'focus_gk_handling',
    title: 'Segurança de Mãos, Encaixe & Defesa de Pênaltis',
    subtitle: 'Firmeza na pegada sem dar rebotes na pequena área',
    category: 'technical',
    categoryLabel: 'Goleiro',
    iconType: 'award',
    description: 'Repetição de chutes fortes com efeito, encaixes seguros e leitura de batedores na marca da cal.',
    primaryStat: 'handling',
    primaryStatLabel: 'Segurança / Jogo de Mãos',
    secondaryStat: 'concentration',
    secondaryStatLabel: 'Concentração',
    energyCost: 7,
    riskNote: 'Exige foco mental máximo durante os 90 minutos'
  },
  {
    id: 'focus_gk_aerial',
    title: 'Domínio da Área, Saídas pelo Alto & Impulsão',
    subtitle: 'Soberania nos escanteios e bolas alçadas no segundo pau',
    category: 'physical',
    categoryLabel: 'Goleiro',
    iconType: 'dumbbell',
    description: 'Saídas de soco e encaixe no alto entre zagueiros e centroavantes na pequena área.',
    primaryStat: 'aerialReach',
    primaryStatLabel: 'Alcance Aéreo',
    secondaryStat: 'jumping',
    secondaryStatLabel: 'Impulsão Aérea',
    energyCost: 8,
    riskNote: 'Exige impulsão vertical limpa e proteção aérea'
  },
  {
    id: 'focus_gk_distribution',
    title: 'Jogo com os Pés, Saída sob Pressão & Reposição Longa',
    subtitle: 'Construção moderna com a zaga e lançamentos para contra-ataque',
    category: 'technical',
    categoryLabel: 'Técnico',
    iconType: 'compass',
    description: 'Passes curtos sob pressão alta do centroavante rival e reposições precisas para acelerar pelas pontas.',
    primaryStat: 'passing',
    primaryStatLabel: 'Reposição / Passe',
    secondaryStat: 'vision',
    secondaryStatLabel: 'Visão de Jogo',
    energyCost: 7,
    riskNote: 'Exige calma e precisão com os pés sob pressão'
  },
  {
    id: 'focus_gk_positioning',
    title: 'Posicionamento sob as Traves & Comando de Zaga',
    subtitle: 'Ajuste de barreira, leitura de ângulos e liderança defensiva',
    category: 'defense',
    categoryLabel: 'Defesa & Tática',
    iconType: 'target',
    description: 'Correção de passada lateral para cobrir o gol, ajuste de barreira em faltas frontais e comando da linha de zaga.',
    primaryStat: 'positioning',
    primaryStatLabel: 'Posicionamento Tático',
    secondaryStat: 'composure',
    secondaryStatLabel: 'Compostura / Frieza',
    energyCost: 7,
    riskNote: 'Disciplina posicional evita gols defensáveis de longa distância'
  },
  {
    id: 'focus_gk_kicking',
    title: 'Tiros de Meta Longos, Reposicionamento & Domínio Recuado',
    subtitle: 'Ligação direta com atacantes e controle limpo em recuos',
    category: 'set_pieces',
    categoryLabel: 'Bola Parada',
    iconType: 'award',
    description: 'Baterias de tiros de meta longos, lançamentos quebrando a linha média e domínio seguro de bolas recuadas.',
    primaryStat: 'freeKicks',
    primaryStatLabel: 'Tiro de Meta / Lançamento',
    secondaryStat: 'firstTouch',
    secondaryStatLabel: 'Domínio sob Pressão',
    energyCost: 7,
    riskNote: 'Exige precisão técnica de batida para não entregar a posse'
  },
  {
    id: 'focus_gk_decisions',
    title: 'Leitura de Saída, Comunicação & Comando Coletivo',
    subtitle: 'Decisões rápidas entre sair da meta ou proteger a linha',
    category: 'mental',
    categoryLabel: 'Mental',
    iconType: 'compass',
    description: 'Análise em vídeo e simulações de tomada de decisão para orientar linha de impedimento e coberturas.',
    primaryStat: 'decisions',
    primaryStatLabel: 'Tomada de Decisão',
    secondaryStat: 'teamwork',
    secondaryStatLabel: 'Trabalho em Equipe',
    energyCost: 6,
    riskNote: 'Baixo desgaste físico, alta demanda de concentração tática'
  },
  {
    id: 'focus_gk_anticipation',
    title: 'Leitura de Cruzamentos, Antecipação & Fator Decisivo',
    subtitle: 'Prever a trajetória do passe antes da finalização rival',
    category: 'mental',
    categoryLabel: 'Mental',
    iconType: 'flame',
    description: 'Exercícios de reação cognitiva para antecipar tabelas na área e crescer em momentos de pressão.',
    primaryStat: 'anticipation',
    primaryStatLabel: 'Antecipação',
    secondaryStat: 'determination',
    secondaryStatLabel: 'Determinação / Raça',
    energyCost: 6,
    riskNote: 'Exige foco mental elevado em sequências rápidas'
  },
  {
    id: 'focus_gk_strength',
    title: 'Estabilidade de Tronco, Força & Equilíbrio em Choques',
    subtitle: 'Sustentação aérea contra centroavantes na pequena área',
    category: 'physical',
    categoryLabel: 'Físico',
    iconType: 'dumbbell',
    description: 'Treino funcional de core, estabilidade articular e resistência ao contato em disputas pelo alto.',
    primaryStat: 'strength',
    primaryStatLabel: 'Força / Porte Físico',
    secondaryStat: 'balance',
    secondaryStatLabel: 'Equilíbrio',
    energyCost: 10,
    riskNote: 'Carga física pesada: evite se estiver com energia abaixo de 55%'
  },
  {
    id: 'focus_gk_sweeper_speed',
    title: 'Goleiro-Líbero: Cobertura em Profundidade & Explosão',
    subtitle: 'Arrancada fora da área para interceptar bolas nas costas da zaga',
    category: 'physical',
    categoryLabel: 'Físico',
    iconType: 'zap',
    description: 'Sprints curtos de saída da meta, leitura de lançamento nas costas da defesa e recuperação veloz.',
    primaryStat: 'acceleration',
    primaryStatLabel: 'Aceleração',
    secondaryStat: 'pace',
    secondaryStatLabel: 'Velocidade de Ponta',
    energyCost: 9,
    riskNote: 'Risco muscular em arrancadas se não estiver bem aquecido'
  },
  {
    id: 'focus_gk_endurance',
    title: 'Resistência Específica, Quedas Repetidas & Agilidade',
    subtitle: 'Manter explosão e tempo de reação até os acréscimos',
    category: 'physical',
    categoryLabel: 'Físico',
    iconType: 'activity',
    description: 'Circuito contínuo de deslocamentos no gol, quedas alternadas e reposicionamento em alta rotação.',
    primaryStat: 'stamina',
    primaryStatLabel: 'Resistência / Fôlego',
    secondaryStat: 'agility',
    secondaryStatLabel: 'Agilidade',
    energyCost: 10,
    riskNote: 'Desgaste elevado nas pernas: exige boa recuperação pós-treino'
  }
];

const OUTFIELD_TRAINING_CATALOG: TrainingFocusOption[] = [
  {
    id: 'focus_finishing',
    title: 'Finalizações de Chapa, Voleios & 1x1 com Goleiro',
    subtitle: 'Calibração de pontaria e frieza no último terço do campo',
    category: 'technical',
    categoryLabel: 'Técnico',
    roleTags: ['attack'],
    iconType: 'target',
    description: 'Treino de finalização de primeira, batidas com efeito na bochecha da rede e frieza frente a frente com o goleiro.',
    primaryStat: 'finishing',
    primaryStatLabel: 'Finalização',
    secondaryStat: 'composure',
    secondaryStatLabel: 'Compostura / Frieza',
    energyCost: 10,
    riskNote: 'Sobrecarga física e frustração se a energia estiver baixa'
  },
  {
    id: 'focus_long_shots',
    title: 'Chutes de Média Distância & Leitura de Rebote',
    subtitle: 'Bomba da entrada da área e antecipação de sobras',
    category: 'technical',
    categoryLabel: 'Técnico',
    roleTags: ['attack', 'midfield'],
    iconType: 'flame',
    description: 'Sessões de finalização de fora da área contra defesas fechadas e ataque rápido aos rebotes do goleiro.',
    primaryStat: 'longShots',
    primaryStatLabel: 'Chutes de Longe',
    secondaryStat: 'anticipation',
    secondaryStatLabel: 'Antecipação',
    energyCost: 9,
    riskNote: 'Exige boa coordenação muscular na coxa antes das batidas fortes'
  },
  {
    id: 'focus_first_touch',
    title: 'Domínio Orientado sob Pressão & Equilíbrio Corporal',
    subtitle: 'Controle imediato da bola para girar sobre o marcador',
    category: 'technical',
    categoryLabel: 'Técnico',
    roleTags: ['all'],
    iconType: 'activity',
    description: 'Recepções orientadas em espaços curtos sob pressão de costas e sustentação do centro de gravidade no giro.',
    primaryStat: 'firstTouch',
    primaryStatLabel: 'Primeiro Toque',
    secondaryStat: 'balance',
    secondaryStatLabel: 'Equilíbrio',
    energyCost: 8,
    riskNote: 'Exige coordenação fina e atenção constante ao toque inicial'
  },
  {
    id: 'focus_passing',
    title: 'Passes Verticais, Trivelas & Visão de Jogo',
    subtitle: 'Quebra de linhas defensivas adversárias e passes milimétricos',
    category: 'technical',
    categoryLabel: 'Técnico',
    roleTags: ['midfield', 'all'],
    iconType: 'compass',
    description: 'Leitura de espaços entrelinhas, inversões rápidas de jogo, lançamentos longos e peso perfeito da bola.',
    primaryStat: 'passing',
    primaryStatLabel: 'Passe',
    secondaryStat: 'vision',
    secondaryStatLabel: 'Visão de Jogo',
    energyCost: 8,
    riskNote: 'Exige alto foco mental para não cometer erros na tomada de decisão'
  },
  {
    id: 'focus_crossing',
    title: 'Cruzamentos em Movimento & Ataque ao Espaço Vazio',
    subtitle: 'Bolas alçadas na medida certa e desmarque pelos corredores',
    category: 'technical',
    categoryLabel: 'Técnico',
    roleTags: ['flank', 'attack'],
    iconType: 'compass',
    description: 'Acionamentos pelas pontas com cruzamentos rasantes e no segundo pau sincronizados com infiltrações sem bola.',
    primaryStat: 'crossing',
    primaryStatLabel: 'Cruzamentos',
    secondaryStat: 'offTheBall',
    secondaryStatLabel: 'Sem Bola / Desmarque',
    energyCost: 9,
    riskNote: 'Demanda velocidade nos lados do campo e sincronia com os atacantes'
  },
  {
    id: 'focus_dribbling',
    title: 'Circuito de Dribles em Espaço Curto & Agilidade',
    subtitle: 'Mudança rápida de direção e desequilíbrio no um contra um',
    category: 'technical',
    categoryLabel: 'Técnico',
    roleTags: ['attack', 'flank', 'midfield'],
    iconType: 'zap',
    description: 'Slalom em velocidade, cortes secos, fintas de corpo e drible vertical para desmontar marcação individual.',
    primaryStat: 'dribbling',
    primaryStatLabel: 'Drible',
    secondaryStat: 'agility',
    secondaryStatLabel: 'Agilidade',
    energyCost: 10,
    riskNote: 'Risco de desgaste muscular e dores articulares com pouca energia'
  },
  {
    id: 'focus_heading',
    title: 'Jogo Aéreo Ofensivo/Defensivo & Impulsão Vertical',
    subtitle: 'Tempo de salto e direcionamento de cabeçadas na área',
    category: 'technical',
    categoryLabel: 'Técnico',
    roleTags: ['defense', 'attack'],
    iconType: 'target',
    description: 'Disputas pelo alto em escanteios e faltas laterais, ajustando o tempo de bola e a impulsão vertical.',
    primaryStat: 'heading',
    primaryStatLabel: 'Cabeceio',
    secondaryStat: 'jumping',
    secondaryStatLabel: 'Impulsão Aérea',
    energyCost: 9,
    riskNote: 'Impacto alto nas aterrisagens: cuidado com fadiga nas panturrilhas'
  },
  {
    id: 'focus_defense',
    title: 'Fundamentos Defensivos, Desarme Limpo & Posicionamento',
    subtitle: 'Leitura de antecipação, coberturas e rigor tático',
    category: 'defense',
    categoryLabel: 'Defesa & Tática',
    roleTags: ['defense', 'midfield'],
    iconType: 'shield',
    description: 'Bote no chão sem cometer faltas, interceptação de linhas de passe, coberturas nas laterais e fechamento do miolo de zaga.',
    primaryStat: 'tackling',
    primaryStatLabel: 'Desarme',
    secondaryStat: 'positioning',
    secondaryStatLabel: 'Posicionamento Tático',
    energyCost: 8,
    riskNote: 'Exige disciplina rigorosa cobrada pelo treinador'
  },
  {
    id: 'focus_marking',
    title: 'Marcação Individual, Encaixe de Pressão & Concentração',
    subtitle: 'Anular o camisa 10 rival sem desligar um segundo',
    category: 'defense',
    categoryLabel: 'Defesa & Tática',
    roleTags: ['defense', 'midfield'],
    iconType: 'shield',
    description: 'Perseguição curta, leitura de ponto cego do atacante e foco absoluto nos 90 minutos para evitar falhas.',
    primaryStat: 'marking',
    primaryStatLabel: 'Marcação',
    secondaryStat: 'concentration',
    secondaryStatLabel: 'Concentração',
    energyCost: 8,
    riskNote: 'Forte cobrança de disciplina tática e atenção do início ao fim'
  },
  {
    id: 'focus_set_pieces',
    title: 'Cobranças de Falta com Efeito, Pênaltis & Cruzamentos',
    subtitle: 'Batidas na gaveta, efeito venenoso e categoria da marca da cal',
    category: 'set_pieces',
    categoryLabel: 'Bola Parada',
    roleTags: ['setpiece', 'all'],
    iconType: 'award',
    description: 'Repetição exaustiva de bolas paradas laterais e frontais, cobranças de pênalti sob pressão e cruzamentos tensos na área.',
    primaryStat: 'freeKicks',
    primaryStatLabel: 'Bolas Paradas',
    secondaryStat: 'penalties',
    secondaryStatLabel: 'Pênaltis',
    energyCost: 7,
    riskNote: 'Exige serenidade e precisão mecânica do chute'
  },
  {
    id: 'focus_speed_sprint',
    title: 'Explosão de Arranque, Sprints Curtos & Velocidade Final',
    subtitle: 'Ganho de passada e aceleração nos primeiros metros',
    category: 'physical',
    categoryLabel: 'Físico',
    roleTags: ['flank', 'attack', 'all'],
    iconType: 'zap',
    description: 'Tiros progressivos com paraquedas, reação ao apito e corridas de alta velocidade para vencer na corrida.',
    primaryStat: 'pace',
    primaryStatLabel: 'Velocidade de Ponta',
    secondaryStat: 'acceleration',
    secondaryStatLabel: 'Aceleração',
    energyCost: 11,
    riskNote: 'Carga explosiva: alto risco muscular se o fôlego estiver abaixo de 60%'
  },
  {
    id: 'focus_physical',
    title: 'Musculação Funcional, Força & Proteção de Bola',
    subtitle: 'Ganho de sustentação de carga, fôlego e potência de tronco',
    category: 'physical',
    categoryLabel: 'Físico',
    roleTags: ['all'],
    iconType: 'dumbbell',
    description: 'Trabalho de academia e campo com cargas funcionais para aguentar o tranco de defensores e sustentar intensidade os 90 minutos.',
    primaryStat: 'strength',
    primaryStatLabel: 'Força / Porte Físico',
    secondaryStat: 'stamina',
    secondaryStatLabel: 'Resistência / Fôlego',
    energyCost: 12,
    riskNote: 'Carga pesada: alto risco de fadiga se a energia estiver abaixo de 55%'
  },
  {
    id: 'focus_tactical_decisions',
    title: 'Tática em Campo Reduzido, Decisões Rápidas & Coletivo',
    subtitle: 'Escolher a jogada certa sob marcação dobrada',
    category: 'mental',
    categoryLabel: 'Mental',
    roleTags: ['all'],
    iconType: 'compass',
    description: 'Jogos em espaço curto com limite de dois toques para acelerar o raciocínio e sincronizar movimentações coletivas.',
    primaryStat: 'decisions',
    primaryStatLabel: 'Tomada de Decisão',
    secondaryStat: 'teamwork',
    secondaryStatLabel: 'Trabalho em Equipe',
    energyCost: 7,
    riskNote: 'Sessão tática de baixo impacto físico e alta exigência cognitiva'
  },
  {
    id: 'focus_mentality_grit',
    title: 'Mentalidade Vencedora, Raça & Divididas no Chão',
    subtitle: 'Imposição anímica e coragem para dividir cada bola',
    category: 'mental',
    categoryLabel: 'Mental',
    roleTags: ['all'],
    iconType: 'flame',
    description: 'Treinos competitivos valendo vaga no time para fortalecer a determinação nos momentos adversos e a coragem no choque.',
    primaryStat: 'determination',
    primaryStatLabel: 'Determinação / Raça',
    secondaryStat: 'bravery',
    secondaryStatLabel: 'Bravura / Divididas',
    energyCost: 8,
    riskNote: 'Intensidade competitiva alta no gramado entre titulares e reservas'
  },
  {
    id: 'focus_offball_anticipation',
    title: 'Movimentação Sem Bola, Facão & Antecipação Tática',
    subtitle: 'Desmarcar antes do passe e ler o lance um segundo antes',
    category: 'mental',
    categoryLabel: 'Mental',
    roleTags: ['attack', 'midfield'],
    iconType: 'activity',
    description: 'Rotas de desmarque nas costas dos volantes, corridas em diagonal e leitura prévia do movimento do portador da bola.',
    primaryStat: 'offTheBall',
    primaryStatLabel: 'Sem Bola / Desmarque',
    secondaryStat: 'anticipation',
    secondaryStatLabel: 'Antecipação',
    energyCost: 8,
    riskNote: 'Requer sincronia constante e atenção tática entre setores'
  },
  {
    id: 'focus_agility_balance',
    title: 'Circuito Neuromuscular, Agilidade & Resistência Contínua',
    subtitle: 'Mudança rápida de base com fôlego até os acréscimos',
    category: 'physical',
    categoryLabel: 'Físico',
    roleTags: ['all'],
    iconType: 'dumbbell',
    description: 'Escadas de agilidade, cones em alta frequência e trabalho aeróbico intervalado para manter pernas leves no segundo tempo.',
    primaryStat: 'agility',
    primaryStatLabel: 'Agilidade',
    secondaryStat: 'stamina',
    secondaryStatLabel: 'Resistência / Fôlego',
    energyCost: 10,
    riskNote: 'Trabalho aeróbico intenso que consome energia considerável'
  }
];

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getRoleTagsForPosition(position: Position): Set<TrainingRoleTag> {
  const tags = new Set<TrainingRoleTag>(['all', 'setpiece']);
  if (['CA', 'PE', 'PD'].includes(position)) tags.add('attack');
  if (['LE', 'LD', 'PE', 'PD', 'ME', 'MD'].includes(position)) tags.add('flank');
  if (['VOL', 'MC', 'MEI', 'ME', 'MD'].includes(position)) tags.add('midfield');
  if (['ZAG', 'LE', 'LD', 'VOL'].includes(position)) tags.add('defense');
  return tags;
}

function pickWeightedDrill(
  candidates: TrainingFocusOption[],
  weights: Map<string, number>,
  rng: () => number,
  avoidIds?: Set<string>
): TrainingFocusOption | null {
  if (candidates.length === 0) return null;
  const fresh = avoidIds ? candidates.filter(item => !avoidIds.has(item.id)) : candidates;
  const pool = fresh.length > 0 ? fresh : candidates;
  let totalWeight = 0;
  for (const item of pool) {
    totalWeight += weights.get(item.id) ?? 1;
  }
  if (totalWeight <= 0) return pool[0];
  let roll = rng() * totalWeight;
  for (const item of pool) {
    roll -= weights.get(item.id) ?? 1;
    if (roll <= 0) return item;
  }
  return pool[pool.length - 1];
}

const GK_CORE_DRILL_IDS = new Set([
  'focus_gk_reflexes',
  'focus_gk_one_on_one',
  'focus_gk_handling',
  'focus_gk_aerial',
  'focus_gk_distribution',
  'focus_gk_positioning'
]);

function selectWeeklyDrillsForRound(
  catalog: TrainingFocusOption[],
  position: Position,
  playerKey: string,
  seasonYear: number,
  round: number,
  avoidIds?: Set<string>
): TrainingFocusOption[] {
  const seed = hashSeed(`${playerKey}:${position}:${seasonYear}:${round}`);
  const rng = mulberry32(seed);
  const posTags = getRoleTagsForPosition(position);

  const weights = new Map<string, number>();
  for (const drill of catalog) {
    let w = 1.0;
    if (drill.roleTags?.some(tag => tag !== 'all' && posTags.has(tag))) {
      w += 0.35;
    }
    if (avoidIds?.has(drill.id)) {
      w *= 0.08;
    }
    weights.set(drill.id, w);
  }

  const picked: TrainingFocusOption[] = [];
  const pickedIds = new Set<string>();
  const addPicked = (drill: TrainingFocusOption | null) => {
    if (!drill || pickedIds.has(drill.id)) return;
    picked.push(drill);
    pickedIds.add(drill.id);
  };

  const remaining = () => catalog.filter(d => !pickedIds.has(d.id));

  // Garante diversidade mínima entre pilares (Técnico, Mental, Físico e setor)
  addPicked(pickWeightedDrill(remaining().filter(d => d.category === 'technical'), weights, rng, avoidIds));
  addPicked(pickWeightedDrill(remaining().filter(d => d.category === 'mental'), weights, rng, avoidIds));
  addPicked(pickWeightedDrill(remaining().filter(d => d.category === 'physical'), weights, rng, avoidIds));

  if (position === 'GOL') {
    addPicked(pickWeightedDrill(remaining().filter(d => GK_CORE_DRILL_IDS.has(d.id)), weights, rng, avoidIds));
  } else if (['ZAG', 'LE', 'LD', 'VOL'].includes(position)) {
    addPicked(pickWeightedDrill(remaining().filter(d => d.category === 'defense'), weights, rng, avoidIds));
  } else {
    addPicked(
      pickWeightedDrill(
        remaining().filter(d => d.category === 'technical' || d.category === 'set_pieces'),
        weights,
        rng,
        avoidIds
      )
    );
  }

  while (picked.length < 6) {
    const pool = remaining();
    if (pool.length === 0) break;
    addPicked(pickWeightedDrill(pool, weights, rng, avoidIds));
  }

  return picked;
}

/**
 * Retorna o catálogo completo de treinos possíveis para a posição do jogador.
 */
export function getAllTrainingFocusOptions(position: Position): TrainingFocusOption[] {
  return position === 'GOL' ? GOALKEEPER_TRAINING_CATALOG : OUTFIELD_TRAINING_CATALOG;
}

/**
 * Retorna 6 focos de treinamento com rotação determinística por rodada/temporada,
 * garantindo variedade de atributos sem repetir a mesma grade toda semana.
 */
export function getTrainingFocusOptions(player: PlayerProfile): TrainingFocusOption[] {
  const catalog = getAllTrainingFocusOptions(player.position);
  const round = Math.max(1, player.currentMatchDay || 1);
  const seasonYear = player.seasonYear || 2026;
  const playerKey = player.id || player.surname || 'player';

  let prevIds: Set<string> | undefined;
  const startRound = Math.max(1, round - 8);
  let selected: TrainingFocusOption[] = [];

  for (let r = startRound; r <= round; r++) {
    selected = selectWeeklyDrillsForRound(
      catalog,
      player.position,
      playerKey,
      seasonYear,
      r,
      prevIds
    );
    prevIds = new Set(selected.map(d => d.id));
  }

  // Se o jogador já treinou nesta rodada, garante que o card treinado permaneça visível na grade
  if (
    player.weeklyTrainingDone &&
    player.lastTrainingResult?.round === round &&
    player.lastTrainingResult.focusId &&
    !selected.some(d => d.id === player.lastTrainingResult?.focusId)
  ) {
    const completedDrill = catalog.find(d => d.id === player.lastTrainingResult?.focusId);
    if (completedDrill && selected.length > 0) {
      selected[selected.length - 1] = completedDrill;
    }
  }

  return selected;
}

/**
 * Executa o cálculo oficial do foco de treino semanal da rodada.
 * NÃO É INFINITO: consome o slot semanal (weeklyTrainingDone = true).
 * NÃO GARANTE MELHORIA: calcula resultados positivos, neutros ou negativos.
 */
export function executeWeeklyTrainingFocus(
  player: PlayerProfile,
  focusId: string
): { updatedPlayer: PlayerProfile; result: WeeklyTrainingResult } {
  const fullCatalog = getAllTrainingFocusOptions(player.position);
  const focus =
    fullCatalog.find(o => o.id === focusId) ||
    getTrainingFocusOptions(player)[0];
  const club = CLUBS[player.currentClub] || Object.values(CLUBS)[0];
  const coachName = getEffectiveClubCoachName(player, club);

  // Obtém os atributos atuais hidratados na escala real FM
  const hydrated = hydrateFMAttributes(player.attributes, player.position);
  const primaryVal = (hydrated as any)[focus.primaryStat] ?? 65;
  const secondaryVal = (hydrated as any)[focus.secondaryStat] ?? 65;

  // ====================================================
  // CÁLCULO DE PROBABILIDADES BASEADO EM ENERGIA E IDADE
  // ====================================================
  const energy = player.energy;
  let probCritSuccess = 0.15;
  let probSuccess = 0.55;
  let probNeutral = 0.22;
  let probNegative = 0.08;

  if (energy >= 85) {
    probCritSuccess = 0.25;
    probSuccess = 0.55;
    probNeutral = 0.16;
    probNegative = 0.04;
  } else if (energy >= 65) {
    probCritSuccess = 0.15;
    probSuccess = 0.55;
    probNeutral = 0.22;
    probNegative = 0.08;
  } else if (energy >= 45) {
    probCritSuccess = 0.05;
    probSuccess = 0.40;
    probNeutral = 0.30;
    probNegative = 0.25;
  } else {
    // Treinar exausto (energia < 45%): altíssimo risco de desgaste negativo!
    probCritSuccess = 0.00;
    probSuccess = 0.20;
    probNeutral = 0.35;
    probNegative = 0.45;
  }

  // Bônus de desenvolvimento para jovens (16-20 anos)
  if (player.age <= 20) {
    probCritSuccess += 0.12;
    probNegative = Math.max(0.03, probNegative - 0.05);
  }

  // Penalidade de evolução se o atributo já for de elite (82+)
  if (primaryVal >= 82) {
    probCritSuccess = Math.max(0.04, probCritSuccess - 0.10);
    probSuccess = Math.max(0.25, probSuccess - 0.15);
    probNeutral += 0.20;
  }

  // Sorteio com distribuição cumulativa
  const roll = Math.random();
  let outcomeType: 'crit_success' | 'success' | 'neutral' | 'negative' = 'success';

  if (roll < probCritSuccess) {
    outcomeType = 'crit_success';
  } else if (roll < probCritSuccess + probSuccess) {
    outcomeType = 'success';
  } else if (roll < probCritSuccess + probSuccess + probNeutral) {
    outcomeType = 'neutral';
  } else {
    outcomeType = 'negative';
  }

  // ====================================================
  // DEFINIÇÃO DOS DELTAS E TEXTOS POR DESFECHO
  // ====================================================
  let primaryDelta = 0;
  let secondaryDelta = 0;
  let ovrDelta = 0;
  let coachTrustDelta = 0;
  let outcomeTitle = '';
  let outcomeDescription = '';
  let coachFeedback = '';
  let earnedRole: PlayingTimeRole = 'sub_60';
  let earnedRoleLabel = 'Banco de Reservas';
  let effectiveEnergyCost = focus.energyCost;

  // Trava Realista da Base em Gigantes: Jovens de 16-18 anos com OVR < 76 em gigantes entram gradualmente aos 60'
  const currentClubObj = findClub(player.currentClub);
  const isGiant = currentClubObj ? currentClubObj.prestige >= 4 : false;
  const isRookieInGiant = isGiant && player.age <= 18;
  const gamesPlayed = player.careerTotals?.games || 0;
  const isPromotedToStarter = !isRookieInGiant || player.ovr >= 76 || (gamesPlayed >= 5 && player.relationships.coach >= 80);

  const isGK = player.position === 'GOL';

  if (outcomeType === 'crit_success') {
    primaryDelta = player.age <= 18 && primaryVal < 75 ? 2 : 1;
    secondaryDelta = 1;
    ovrDelta = 0.4;
    coachTrustDelta = +6;
    earnedRole = isPromotedToStarter ? 'start' : isGK ? 'bench_unused' : 'sub_60';
    earnedRoleLabel = isPromotedToStarter
      ? isGK
        ? 'Goleiro Titular Conquistado no Treino'
        : 'Titular Conquistado no Treino'
      : isGK
      ? 'Goleiro Reserva (Banco)'
      : '12º Jogador de Impacto (Entrará aos 60\')';
    outcomeTitle = 'Sessão de Destaque Absoluto (+)';
    outcomeDescription = `Atuação primorosa no CT do ${player.currentClub}. O atleta dominou os fundamentos de ${focus.primaryStatLabel.toLowerCase()}, mostrando maturidade, técnica refinada e intensidade de alto nível.`;
    coachFeedback = isPromotedToStarter
      ? `"${coachName}: 'Treino brilhante essa semana! Você mostrou uma precisão impressionante em ${focus.primaryStatLabel.toLowerCase()} e entendeu exatamente o que a equipe precisa. Vai para o jogo como peça titular!' "`
      : isGK
      ? `"${coachName}: 'Treino de altíssimo nível embaixo das traves! A disputa pela camisa 1 segue aberta, mantenha esse ritmo no CT que a sua chance como titular vai chegar.' "`
      : `"${coachName}: 'Treino de gala, garoto! Sua precisão em ${focus.primaryStatLabel.toLowerCase()} foi espetacular. Mas aqui no ${player.currentClub} temos hierarquia de vestiário. Você é meu 12º jogador e entra aos 60 minutos para botar fogo na partida!' "`;
  } else if (outcomeType === 'success') {
    primaryDelta = 1;
    secondaryDelta = 0;
    ovrDelta = 0.2;
    coachTrustDelta = +3;
    earnedRole = (isPromotedToStarter && player.relationships.coach >= 65) ? 'start' : isGK ? 'bench_unused' : 'sub_60';
    earnedRoleLabel = earnedRole === 'start'
      ? 'Titular Confirmado'
      : isGK
      ? 'Goleiro Reserva (Banco)'
      : 'Opção Imediata no Banco (Entra aos 60\')';
    outcomeTitle = 'Evolução Sólida Aprovada (+)';
    outcomeDescription = `Treino consistente e produtivo. A comissão técnica aprovou sua dedicação em ${focus.primaryStatLabel.toLowerCase()}, gerando aprimoramento técnico perceptível.`;
    coachFeedback = earnedRole === 'start'
      ? `"${coachName}: 'Boa sessão de treinamento. Você cumpriu a rotina com disciplina e a evolução em ${focus.primaryStatLabel.toLowerCase()} é nítida. Vai para o 11 inicial!' "`
      : isGK
      ? `"${coachName}: 'Boa semana de treinos no gol! Você segue evoluindo em ${focus.primaryStatLabel.toLowerCase()} e fica como opção imediata no banco para a posição.' "`
      : `"${coachName}: 'Boa sessão de treinamento. A evolução em ${focus.primaryStatLabel.toLowerCase()} é nítida. Siga concentrado no banco que aos 60 minutos você entra para decidir.' "`;
  } else if (outcomeType === 'neutral') {
    primaryDelta = 0;
    secondaryDelta = 0;
    ovrDelta = 0;
    coachTrustDelta = +1;
    earnedRole = isGK ? 'bench_unused' : 'sub_60';
    earnedRoleLabel = isGK ? 'Goleiro Reserva (Banco)' : 'Banco de Reservas';
    outcomeTitle = 'Sessão Estável de Manutenção (=)';
    outcomeDescription = `O atleta cumpriu a carga física e tática estabelecida, mas sem saltos qualitativos imediatos. No futebol profissional, a evolução de fundamentos consolidados exige semanas contínuas de repetição.`;
    coachFeedback = `"${coachName}: 'Treino regular. Cumpriu o cronograma da semana, mas na próxima rodada quero ver mais sangue nos olhos e intensidade máxima.' "`;
  } else {
    // Desfecho Negativo
    primaryDelta = primaryVal > 55 ? -1 : 0;
    secondaryDelta = 0;
    ovrDelta = primaryDelta < 0 ? -0.2 : 0;
    effectiveEnergyCost += 6; // Desgaste físico a mais
    coachTrustDelta = -3;
    earnedRole = energy < 40 ? 'rest_full' : 'sub_60';
    earnedRoleLabel = earnedRole === 'rest_full' ? 'Preservado por Desgaste' : 'Banco de Reservas (Cuidado Físico)';
    outcomeTitle = 'Sobrecarga & Desgaste Negativo (-)';
    outcomeDescription = `Sessão difícil no CT. Sob desgaste físico acumulado, o atleta cometeu erros repetitivos, sentiu o ritmo pesado da atividade e teve uma leve queda de rendimento.`;
    coachFeedback = `"${coachName}: 'O treino hoje foi abaixo do esperado. Você pareceu pesado e desconcentrado em campo. O departamento físico vai monitorar sua recuperação para evitar lesão.' "`;
  }

  // ====================================================
  // APLICAÇÃO NOS ATRIBUTOS DO JOGADOR
  // ====================================================
  const newAttributes: PlayerAttributes = {
    ...hydrated,
    [focus.primaryStat]: Math.min(99, Math.max(35, primaryVal + primaryDelta)),
    [focus.secondaryStat]: Math.min(99, Math.max(35, secondaryVal + secondaryDelta))
  };

  // Também sincroniza os atributos legados compostos sem sobrescrever com sub-atributos menores
  const clampStat = (val: number) => Math.min(99, Math.max(35, val));
  const nudgeLegacyStat = (key: keyof PlayerAttributes, delta: number) => {
    if (delta === 0) return;
    const base = newAttributes[key] ?? 65;
    newAttributes[key] = clampStat(base + delta);
  };

  if (focus.primaryStat === 'finishing') {
    newAttributes.finalization = newAttributes.finishing ?? newAttributes.finalization;
  } else if (focus.primaryStat === 'longShots' || focus.primaryStat === 'heading') {
    nudgeLegacyStat('finalization', primaryDelta);
  }

  if (focus.primaryStat === 'strength' || focus.primaryStat === 'stamina') {
    nudgeLegacyStat('physical', primaryDelta);
  }
  if (focus.primaryStat === 'tackling' || focus.primaryStat === 'marking') {
    nudgeLegacyStat('defense', primaryDelta);
  }
  if (focus.primaryStat === 'acceleration') {
    nudgeLegacyStat('pace', primaryDelta);
  }
  if (focus.primaryStat === 'firstTouch') {
    nudgeLegacyStat('dribbling', primaryDelta);
  }
  if (focus.primaryStat === 'crossing') {
    nudgeLegacyStat('passing', primaryDelta);
  }
  if (
    focus.primaryStat === 'decisions' ||
    focus.primaryStat === 'composure' ||
    focus.primaryStat === 'anticipation'
  ) {
    nudgeLegacyStat('vision', primaryDelta);
  }

  if (player.position === 'GOL' && ['reflexes', 'oneOnOne', 'handling', 'aerialReach'].includes(focus.primaryStat)) {
    const gkAvg = Math.round(
      ((newAttributes.reflexes ?? 65) +
        (newAttributes.oneOnOne ?? 64) +
        (newAttributes.handling ?? 65) +
        (newAttributes.aerialReach ?? 64)) /
        4
    );
    newAttributes.defense = Math.min(99, Math.max(newAttributes.defense, gkAvg));
  }

  const statChanges: TrainingStatChange[] = [
    {
      statKey: focus.primaryStat,
      statLabel: focus.primaryStatLabel,
      before: primaryVal,
      after: newAttributes[focus.primaryStat] ?? primaryVal,
      delta: primaryDelta
    }
  ];

  if (secondaryDelta !== 0) {
    statChanges.push({
      statKey: focus.secondaryStat,
      statLabel: focus.secondaryStatLabel,
      before: secondaryVal,
      after: newAttributes[focus.secondaryStat] ?? secondaryVal,
      delta: secondaryDelta
    });
  }

  const finalOvr = Number(Math.min(99, Math.max(50, player.ovr + ovrDelta)).toFixed(1));
  const newEnergy = Math.max(15, player.energy - effectiveEnergyCost);

  const preHierarchy = getSquadHierarchy(player);
  const preliminaryResult: WeeklyTrainingResult = {
    round: player.currentMatchDay || 1,
    focusId: focus.id,
    focusTitle: focus.title,
    outcomeType,
    outcomeTitle,
    description: outcomeDescription,
    statChanges,
    ovrDelta,
    coachTrustDelta,
    energyCost: effectiveEnergyCost,
    coachFeedback,
    earnedRole,
    earnedRoleLabel
  };

  const draftPlayer: PlayerProfile = {
    ...player,
    energy: newEnergy,
    ovr: finalOvr,
    attributes: newAttributes,
    relationships: {
      ...player.relationships,
      coach: Math.min(100, Math.max(10, player.relationships.coach + coachTrustDelta))
    },
    weeklyTrainingDone: true,
    lastTrainingResult: preliminaryResult,
  };

  const postTrainingHierarchy = getSquadHierarchy(draftPlayer);
  earnedRole = postTrainingHierarchy.naturalRole;
  earnedRoleLabel = postTrainingHierarchy.naturalRoleLabel;

  // Alinha a fala do técnico ao papel real atribuído pós-treino
  if (outcomeType === 'crit_success' || outcomeType === 'success') {
    const statPhrase = focus.primaryStatLabel.toLowerCase();
    if (earnedRole === 'start') {
      coachFeedback = `"${coachName}: 'Ótima semana no CT! A evolução em ${statPhrase} foi clara e você garantiu presença no 11 inicial para a partida!' "`;
    } else if (earnedRole === 'sub_60') {
      coachFeedback = `"${coachName}: 'Excelente entrega em ${statPhrase}. A disputa é forte no grupo, mas você entra com moral aos 60 minutos para mudar o jogo!' "`;
    } else if (earnedRole === 'sub_late') {
      coachFeedback = `"${coachName}: 'Boa sessão em ${statPhrase}. Mantenha esse ritmo que você está no banco pronto para entrar na reta final!' "`;
    } else if (earnedRole === 'rest_full') {
      coachFeedback = `"${coachName}: 'Bom foco em ${statPhrase}, mas o DM recomendou preservar sua minutagem nesta rodada pelo desgaste.' "`;
    } else {
      coachFeedback = `"${coachName}: 'Boa dedicação em ${statPhrase} nos treinos. Siga evoluindo para ganhar minutos nas próximas rodadas.' "`;
    }
  }

  const result: WeeklyTrainingResult = {
    ...preliminaryResult,
    coachFeedback,
    earnedRole,
    earnedRoleLabel,
  };

  const updatedPlayer: PlayerProfile = {
    ...draftPlayer,
    lastTrainingResult: result,
    trainingVerdict: {
      routineTitle: focus.title,
      coachFeedback,
      earnedRole,
      earnedRoleLabel,
      competitorName: postTrainingHierarchy.topCompetitor?.name || preHierarchy.topCompetitor?.name || 'Titular',
      competitorOvr: postTrainingHierarchy.topCompetitor?.ovr || Math.round(finalOvr + 2),
      trainingScore: outcomeType === 'crit_success' ? 95 : outcomeType === 'success' ? 80 : outcomeType === 'neutral' ? 65 : 45
    }
  };

  return { updatedPlayer, result };
}

/**
 * Regeneração Semanal Automática de Energia entre Partidas.
 * Garante que o atleta descanse e recupere fôlego natural entre cada rodada.
 */
export function applyWeeklyRestRecovery(player: PlayerProfile): PlayerProfile {
  const bonus = hasSeasonalHyperbaricUpgrade(player) ? 12 : 0;
  const recoveredEnergy = Math.min(100, player.energy + 25 + bonus);
  return {
    ...player,
    energy: recoveredEnergy
  };
}

/**
 * Regeneração Semanal via Fisioterapia / DM
 * Não contém emojis. Restaura energia física do atleta com responsabilidade.
 */
export function applyWeeklyPhysioRecovery(player: PlayerProfile): { updatedPlayer: PlayerProfile; message: string } {
  if (player.weeklyPhysioDone) {
    return {
      updatedPlayer: player,
      message: 'Você já realizou a sessão gratuita de fisioterapia do CT nesta rodada. Próxima sessão liberada após o jogo.'
    };
  }

  const currentEnergy = player.energy;
  if (currentEnergy >= 100) {
    return {
      updatedPlayer: player,
      message: 'O atleta já está com 100% de energia e fôlego no ápice para a partida.'
    };
  }

  const restored = Math.min(100, currentEnergy + 30);
  const updatedPlayer: PlayerProfile = {
    ...player,
    energy: restored,
    weeklyPhysioDone: true
  };

  return {
    updatedPlayer,
    message: `Sessão de fisioterapia e crioterapia realizada. Sua energia física subiu de ${currentEnergy}% para ${restored}%.`
  };
}

/**
 * Retorna os dias do calendário semanal (zero emojis, apenas identificadores de ícones)
 */
export function getCleanWeeklyCalendar(player: PlayerProfile): CalendarWeekDay[] {
  const matchDay = player.currentMatchDay || 1;
  const weekDay = player.currentWeekDay || 1;
  let isCupWeek = false;
  try {
    const fx = getNextMatchFixture(player);
    isCupWeek = fx.competitionType !== 'league';
  } catch {
    isCupWeek = false;
  }

  return [
    {
      dayName: 'Segunda-feira',
      dateLabel: 'Início da Semana',
      title: 'Fisioterapia & Regeneração Muscular',
      type: 'physio',
      icon: 'activity',
      description: 'Banheira de gelo, massagem miofascial e recuperação de fôlego após o último confronto.',
      completed: weekDay >= 2 || Boolean(player.weeklyPhysioDone)
    },
    {
      dayName: 'Terça-feira',
      dateLabel: 'Dia de Carga',
      title: 'Academia & Força Funcional',
      type: 'training',
      icon: 'dumbbell',
      description: 'Trabalho de impulsão, força explosiva e potência física no centro de excelência.',
      completed: weekDay >= 2
    },
    {
      dayName: 'Quarta-feira',
      dateLabel: 'Trabalho Técnico',
      title: isCupWeek ? 'Sessão Especial de Taça (Mata-Mata)' : 'Coletivo Tático no Gramado',
      type: 'tactical',
      icon: 'target',
      description: 'Simulações de jogo reduzido, calibragem de passes e transições ofensivas rápidas.',
      completed: weekDay >= 3
    },
    {
      dayName: 'Quinta-feira',
      dateLabel: 'Especialização',
      title: 'Treino de Foco Específico da Posição',
      type: 'training',
      icon: 'target',
      description: 'Fundamentos da sua posição, movimentação sem bola e cobranças de bola parada.',
      completed: Boolean(player.weeklyTrainingDone) || weekDay >= 4
    },
    {
      dayName: 'Sexta-feira',
      dateLabel: 'Véspera do Duelo',
      title: 'Preleção Tática & Análise de Vídeo',
      type: 'pre_match',
      icon: 'clipboard',
      description: 'Estudo das fragilidades táticas do adversário da rodada e ajustes de posicionamento.',
      completed: weekDay >= 4
    },
    {
      dayName: 'Fim de Semana',
      dateLabel: `Rodada ${matchDay}`,
      title: 'Match Day: Entrada em Campo',
      type: 'match',
      icon: 'trophy',
      description: 'Concentração no vestiário e apito inicial valendo a vitória pelo campeonato.',
      completed: false
    }
  ];
}
