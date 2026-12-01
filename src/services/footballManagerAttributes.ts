import { PlayerAttributes, Position } from '../types';

/**
 * SERVIÇO DE ATRIBUTOS REAIS DO FOOTBALL MANAGER (FM)
 * 
 * Modela os 3 grandes pilares clássicos do Football Manager:
 * 1. Atributos Técnicos (Finalização, Primeiro Toque, Passe, Drible, Cruzamento, Desarme, Marcação, Chute Longe, Cabeceio, Bola Parada, Pênalti)
 * 2. Atributos Mentais (Visão de Jogo, Compostura/Frieza, Decisões, Sem Bola/Desmarque, Posicionamento, Determinação, Bravura/Raça, Trabalho em Equipe, Antecipação, Concentração)
 * 3. Atributos Físicos (Aceleração, Velocidade, Resistência/Fôlego, Força, Agilidade, Equilíbrio, Impulsão)
 */

export interface FMAttributeMeta {
  key: keyof PlayerAttributes;
  label: string;
  shortLabel: string;
  category: 'technical' | 'mental' | 'physical';
  description: string;
}

export const FM_TECHNICAL_ATTRIBUTES: FMAttributeMeta[] = [
  { key: 'finishing', label: 'Finalização', shortLabel: 'Fin', category: 'technical', description: 'Capacidade de colocar a bola no fundo das redes na cara do gol.' },
  { key: 'firstTouch', label: 'Primeiro Toque', shortLabel: 'Dom', category: 'technical', description: 'Qualidade do domínio e controle imediato sob pressão.' },
  { key: 'passing', label: 'Passe', shortLabel: 'Pas', category: 'technical', description: 'Precisão e peso da bola em passes curtos e longos.' },
  { key: 'dribbling', label: 'Drible', shortLabel: 'Dri', category: 'technical', description: 'Habilidade para desequilibrar no um contra um e passar pelo marcador.' },
  { key: 'crossing', label: 'Cruzamentos', shortLabel: 'Cru', category: 'technical', description: 'Precisão de bolas alçadas das laterais para a grande área.' },
  { key: 'tackling', label: 'Desarme', shortLabel: 'Des', category: 'technical', description: 'Eficácia em roubar a bola no chão de forma limpa sem cometer falta.' },
  { key: 'marking', label: 'Marcação', shortLabel: 'Mar', category: 'technical', description: 'Capacidade de colar no adversário e anular suas movimentações.' },
  { key: 'longShots', label: 'Chutes de Longe', shortLabel: 'C.Lon', category: 'technical', description: 'Poder de fogo e perigo em finalizações de fora da grande área.' },
  { key: 'heading', label: 'Cabeceio', shortLabel: 'Cab', category: 'technical', description: 'Precisão e direção em cabeçadas ofensivas e defensivas.' },
  { key: 'freeKicks', label: 'Bolas Paradas', shortLabel: 'B.Par', category: 'technical', description: 'Cobranças perigosas e com efeito em faltas e escanteios.' },
  { key: 'penalties', label: 'Pênaltis', shortLabel: 'Pên', category: 'technical', description: 'Frieza e categoria na marca da cal.' }
];

export const FM_GOALKEEPER_ATTRIBUTES: FMAttributeMeta[] = [
  { key: 'reflexes', label: 'Reflexos', shortLabel: 'Ref', category: 'technical', description: 'Tempo de reação instantâneo em chutes à queima-roupa e desvios.' },
  { key: 'oneOnOne', label: 'Um Contra Um', shortLabel: '1x1', category: 'technical', description: 'Coragem e leitura ao sair nos pés do atacante no mano a mano.' },
  { key: 'handling', label: 'Segurança / Jogo de Mãos', shortLabel: 'Mão', category: 'technical', description: 'Firmeza para encaixar a bola sem soltar rebotes perigosos.' },
  { key: 'aerialReach', label: 'Alcance Aéreo', shortLabel: 'Aér', category: 'technical', description: 'Envergadura e domínio em cruzamentos, escanteios e bolas no ângulo.' },
  { key: 'passing', label: 'Reposição / Jogo com os Pés', shortLabel: 'Rep', category: 'technical', description: 'Precisão em passes sob pressão e ligações diretas para contra-ataque.' },
  { key: 'firstTouch', label: 'Domínio sob Pressão', shortLabel: 'Dom', category: 'technical', description: 'Controle limpo de recuos da defesa sob marcação alta.' },
  { key: 'freeKicks', label: 'Tiro de Meta / Lançamento', shortLabel: 'Lan', category: 'technical', description: 'Força e direção para encontrar pontas e atacantes em profundidade.' }
];

export const FM_MENTAL_ATTRIBUTES: FMAttributeMeta[] = [
  { key: 'vision', label: 'Visão de Jogo', shortLabel: 'Vis', category: 'mental', description: 'Capacidade de enxergar linhas de passe e opções que outros não veem.' },
  { key: 'composure', label: 'Compostura / Frieza', shortLabel: 'Fri', category: 'mental', description: 'Serenidade mental sob marcação pesada e em momentos decisivos.' },
  { key: 'decisions', label: 'Tomada de Decisão', shortLabel: 'Dec', category: 'mental', description: 'Inteligência para escolher a jogada correta na fração de segundo certa.' },
  { key: 'offTheBall', label: 'Sem Bola / Desmarque', shortLabel: 'Desm', category: 'mental', description: 'Movimentação inteligente no ataque para receber livre.' },
  { key: 'positioning', label: 'Posicionamento Tático', shortLabel: 'Pos', category: 'mental', description: 'Leitura tática para estar exatamente no local correto na defesa.' },
  { key: 'determination', label: 'Determinação / Raça', shortLabel: 'Det', category: 'mental', description: 'Vontade de vencer, buscar viradas e lutar até o último minuto.' },
  { key: 'bravery', label: 'Bravura / Divididas', shortLabel: 'Bra', category: 'mental', description: 'Coragem para disputar bolas divididas ríspidas e arriscar o corpo.' },
  { key: 'teamwork', label: 'Trabalho em Equipe', shortLabel: 'Equ', category: 'mental', description: 'Dedicação ao coletivo, cumprimento tático e disciplina com o técnico.' },
  { key: 'anticipation', label: 'Antecipação', shortLabel: 'Ant', category: 'mental', description: 'Prever o movimento de companheiros e adversários antes de acontecer.' },
  { key: 'concentration', label: 'Concentração', shortLabel: 'Con', category: 'mental', description: 'Foco nos 90 minutos para evitar desatenção e erros fatais.' }
];

export const FM_PHYSICAL_ATTRIBUTES: FMAttributeMeta[] = [
  { key: 'acceleration', label: 'Aceleração', shortLabel: 'Ace', category: 'physical', description: 'Velocidade instantânea com que o atleta atinge seu sprint máximo.' },
  { key: 'pace', label: 'Velocidade de Ponta', shortLabel: 'Vel', category: 'physical', description: 'Velocidade máxima em corridas longas.' },
  { key: 'stamina', label: 'Resistência / Fôlego', shortLabel: 'Res', category: 'physical', description: 'Capacidade de sustentar intensidade física do minuto 1 ao 90.' },
  { key: 'strength', label: 'Força / Porte Físico', shortLabel: 'For', category: 'physical', description: 'Capacidade de usar o corpo para proteger a bola e ganhar divididas.' },
  { key: 'agility', label: 'Agilidade', shortLabel: 'Agi', category: 'physical', description: 'Facilidade para mudar de direção e rodar o corpo em espaço curto.' },
  { key: 'balance', label: 'Equilíbrio', shortLabel: 'Equi', category: 'physical', description: 'Sustentação do corpo sob tranco para não cair facilmente.' },
  { key: 'jumping', label: 'Impulsão Aérea', shortLabel: 'Imp', category: 'physical', description: 'Altura alcançada em saltos verticais.' }
];

/**
 * Garante que qualquer jogador (mesmo de saves antigos) tenha todos os atributos do Football Manager
 * preenchidos com valores harmônicos e realistas de acordo com sua posição!
 */
export function hydrateFMAttributes(
  rawAttrs: Partial<PlayerAttributes>,
  position: Position
): PlayerAttributes {
  const baseFinalization = rawAttrs.finalization ?? 65;
  const basePassing = rawAttrs.passing ?? 65;
  const baseDribbling = rawAttrs.dribbling ?? 65;
  const basePace = rawAttrs.pace ?? 68;
  const baseDefense = rawAttrs.defense ?? 50;
  const basePhysical = rawAttrs.physical ?? 60;
  const baseVision = rawAttrs.vision ?? 66;

  // Ajustes de posição
  const isGK = position === 'GOL';
  const isDefender = ['ZAG', 'LE', 'LD'].includes(position);
  const isMidfielder = ['VOL', 'MC', 'MEI', 'ME', 'MD'].includes(position);
  const isAttacker = ['CA', 'PE', 'PD'].includes(position);
  const isFlank = ['LE', 'LD', 'PE', 'PD'].includes(position);

  const hydrated: PlayerAttributes = {
    // Principais
    finalization: baseFinalization,
    passing: basePassing,
    dribbling: baseDribbling,
    pace: basePace,
    defense: baseDefense,
    physical: basePhysical,
    vision: baseVision,

    // Goleiros (específicos)
    reflexes: rawAttrs.reflexes ?? (isGK ? Math.min(99, Math.max(58, Math.round((baseDefense + basePace) / 2) + 8)) : 30),
    oneOnOne: rawAttrs.oneOnOne ?? (isGK ? Math.min(99, Math.max(56, Math.round((baseDefense + basePhysical) / 2) + 6)) : 30),
    handling: rawAttrs.handling ?? (isGK ? Math.min(99, Math.max(58, Math.round((baseDefense + baseVision) / 2) + 7)) : 30),
    aerialReach: rawAttrs.aerialReach ?? (isGK ? Math.min(99, Math.max(56, Math.round((basePhysical + baseDefense) / 2) + 6)) : 30),

    // Técnicos
    finishing: rawAttrs.finishing ?? (isAttacker ? baseFinalization : Math.max(45, baseFinalization - 4)),
    firstTouch: rawAttrs.firstTouch ?? Math.round((baseDribbling + basePassing) / 2),
    crossing: rawAttrs.crossing ?? (isFlank ? Math.min(99, basePassing + 6) : Math.max(40, basePassing - 6)),
    tackling: rawAttrs.tackling ?? (isDefender ? Math.min(99, baseDefense + 4) : baseDefense),
    marking: rawAttrs.marking ?? (isDefender ? Math.min(99, baseDefense + 3) : Math.max(35, baseDefense - 5)),
    longShots: rawAttrs.longShots ?? Math.round((baseFinalization + basePhysical) / 2),
    heading: rawAttrs.heading ?? (position === 'ZAG' || position === 'CA' ? Math.min(99, basePhysical + 6) : Math.max(45, basePhysical - 6)),
    freeKicks: rawAttrs.freeKicks ?? (isMidfielder ? Math.min(99, basePassing + 4) : basePassing),
    penalties: rawAttrs.penalties ?? baseFinalization,

    // Mentais
    composure: rawAttrs.composure ?? baseVision,
    decisions: rawAttrs.decisions ?? baseVision,
    offTheBall: rawAttrs.offTheBall ?? (isAttacker ? Math.min(99, baseDribbling + 5) : baseVision),
    positioning: rawAttrs.positioning ?? (isGK ? Math.min(99, Math.max(60, baseDefense + 8)) : isDefender ? Math.min(99, baseDefense + 6) : baseVision),
    determination: rawAttrs.determination ?? 76,
    bravery: rawAttrs.bravery ?? (isGK ? Math.min(99, Math.max(58, basePhysical + 4)) : basePhysical),
    teamwork: rawAttrs.teamwork ?? basePassing,
    anticipation: rawAttrs.anticipation ?? baseVision,
    concentration: rawAttrs.concentration ?? (isGK ? 76 : isDefender ? 74 : 70),

    // Físicos
    acceleration: rawAttrs.acceleration ?? (isFlank ? Math.min(99, basePace + 4) : basePace),
    stamina: rawAttrs.stamina ?? basePhysical,
    strength: rawAttrs.strength ?? (position === 'ZAG' || position === 'CA' ? Math.min(99, basePhysical + 6) : basePhysical),
    agility: rawAttrs.agility ?? (isGK ? Math.min(99, Math.max(58, Math.round((baseDribbling + basePace) / 2) + 6)) : baseDribbling),
    balance: rawAttrs.balance ?? Math.round((basePhysical + baseDribbling) / 2),
    jumping: rawAttrs.jumping ?? (isGK ? Math.min(99, Math.max(58, basePhysical + 6)) : position === 'ZAG' || position === 'CA' ? Math.min(99, basePhysical + 5) : Math.max(45, basePhysical - 4))
  };

  return hydrated;
}

const POSITION_OVR_WEIGHTS: Record<Position, Array<[keyof PlayerAttributes, number]>> = {
  GOL: [
    ['reflexes', 0.24],
    ['handling', 0.20],
    ['positioning', 0.18],
    ['oneOnOne', 0.16],
    ['aerialReach', 0.12],
    ['passing', 0.10],
  ],
  ZAG: [
    ['tackling', 0.28],
    ['marking', 0.20],
    ['positioning', 0.18],
    ['strength', 0.16],
    ['heading', 0.10],
    ['passing', 0.08],
  ],
  LE: [
    ['tackling', 0.22],
    ['pace', 0.20],
    ['stamina', 0.16],
    ['crossing', 0.14],
    ['passing', 0.14],
    ['positioning', 0.14],
  ],
  LD: [
    ['tackling', 0.22],
    ['pace', 0.20],
    ['stamina', 0.16],
    ['crossing', 0.14],
    ['passing', 0.14],
    ['positioning', 0.14],
  ],
  VOL: [
    ['tackling', 0.22],
    ['positioning', 0.18],
    ['passing', 0.18],
    ['stamina', 0.16],
    ['vision', 0.14],
    ['strength', 0.12],
  ],
  MC: [
    ['passing', 0.24],
    ['vision', 0.20],
    ['stamina', 0.16],
    ['dribbling', 0.14],
    ['decisions', 0.14],
    ['tackling', 0.12],
  ],
  MEI: [
    ['vision', 0.24],
    ['passing', 0.22],
    ['dribbling', 0.20],
    ['finishing', 0.14],
    ['composure', 0.12],
    ['pace', 0.08],
  ],
  PE: [
    ['pace', 0.22],
    ['dribbling', 0.22],
    ['finishing', 0.16],
    ['crossing', 0.14],
    ['passing', 0.14],
    ['agility', 0.12],
  ],
  PD: [
    ['pace', 0.22],
    ['dribbling', 0.22],
    ['finishing', 0.16],
    ['crossing', 0.14],
    ['passing', 0.14],
    ['agility', 0.12],
  ],
  ME: [
    ['pace', 0.22],
    ['dribbling', 0.22],
    ['finishing', 0.16],
    ['crossing', 0.14],
    ['passing', 0.14],
    ['agility', 0.12],
  ],
  MD: [
    ['pace', 0.22],
    ['dribbling', 0.22],
    ['finishing', 0.16],
    ['crossing', 0.14],
    ['passing', 0.14],
    ['agility', 0.12],
  ],
  CA: [
    ['finishing', 0.28],
    ['offTheBall', 0.16],
    ['composure', 0.14],
    ['pace', 0.14],
    ['strength', 0.14],
    ['dribbling', 0.14],
  ],
};

/**
 * Calcula o OVR oficial ponderado pelos atributos reais da posição do atleta (escala FM).
 */
export function computePositionOvr(
  rawAttrs: Partial<PlayerAttributes>,
  position: Position
): number {
  const hydrated = hydrateFMAttributes(rawAttrs, position);
  const weights = POSITION_OVR_WEIGHTS[position] || POSITION_OVR_WEIGHTS.MC;
  let weighted = 0;
  for (const [key, w] of weights) {
    weighted += ((hydrated[key] as number) ?? 65) * w;
  }
  return Math.min(99, Math.max(50, Math.round(weighted)));
}

/**
 * Cores e badges no estilo Football Manager oficial
 */
export function getFMAttributeBadge(val: number): {
  colorClass: string;
  badgeBg: string;
  badgeBorder: string;
  tierLabel: string;
} {
  if (val >= 82) {
    return {
      colorClass: 'text-emerald-400 font-black',
      badgeBg: 'bg-emerald-500/20',
      badgeBorder: 'border-emerald-500/40',
      tierLabel: 'Elite'
    };
  }
  if (val >= 73) {
    return {
      colorClass: 'text-sky-300 font-bold',
      badgeBg: 'bg-sky-500/20',
      badgeBorder: 'border-sky-500/40',
      tierLabel: 'Muito Bom'
    };
  }
  if (val >= 64) {
    return {
      colorClass: 'text-amber-300 font-semibold',
      badgeBg: 'bg-amber-500/20',
      badgeBorder: 'border-amber-500/40',
      tierLabel: 'Médio'
    };
  }
  return {
    colorClass: 'text-slate-400 font-medium',
    badgeBg: 'bg-slate-800/40',
    badgeBorder: 'border-slate-700/40',
    tierLabel: 'Básico'
  };
}
