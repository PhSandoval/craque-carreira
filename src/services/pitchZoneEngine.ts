import {
  Club,
  MatchDecisionMoment,
  MatchDecisionOption,
  MatchLineupPlayer,
  PlayerProfile,
  Position,
  RealPlayer
} from '../types';

export type PitchZoneId =
  | 'defensive_box'
  | 'defensive_flank'
  | 'midfield_build'
  | 'midfield_center'
  | 'midfield_flank'
  | 'attacking_flank'
  | 'attacking_box';

export interface LivePitchState {
  x: number; // 0 (seu gol) -> 100 (gol adversário)
  y: number; // 0 (topo / esquerda ofensiva) -> 100 (base / direita ofensiva)
  possession: 'home' | 'away'; // home = clube do jogador
  zoneId: PitchZoneId;
  zoneLabel: string;
}

const RECENT_SCENARIOS_STORAGE_KEY = 'craque_recent_pitch_scenarios_v1';
const MAX_GLOBAL_RECENT_SCENARIOS = 14;
let inMemoryRecentScenarios: string[] = [];

export function getRecentGlobalScenarios(): string[] {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(RECENT_SCENARIOS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          inMemoryRecentScenarios = parsed.filter((item): item is string => typeof item === 'string');
        }
      }
    }
  } catch {
    // fallback silencioso para ambientes sem sessionStorage
  }
  return [...inMemoryRecentScenarios];
}

export function rememberGlobalScenario(key: string): void {
  const current = getRecentGlobalScenarios().filter(item => item !== key);
  const next = [...current, key].slice(-MAX_GLOBAL_RECENT_SCENARIOS);
  inMemoryRecentScenarios = next;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(RECENT_SCENARIOS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // fallback silencioso
  }
}

export function clearRecentGlobalScenarios(): void {
  inMemoryRecentScenarios = [];
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(RECENT_SCENARIOS_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function classifyBallZone(
  x: number,
  y: number,
  possession: 'home' | 'away'
): { zoneId: PitchZoneId; zoneLabel: string } {
  const cx = Math.max(0, Math.min(100, x));
  const cy = Math.max(0, Math.min(100, y));

  if (cx < 24 && cy >= 22 && cy <= 78) {
    return {
      zoneId: 'defensive_box',
      zoneLabel:
        possession === 'home'
          ? 'Área Defensiva · Saída sob Pressão'
          : 'Área Defensiva · Perigo Iminente'
    };
  }

  if (cx < 35) {
    return {
      zoneId: 'defensive_flank',
      zoneLabel:
        possession === 'home'
          ? 'Corredor Defensivo · Apoio na Saída'
          : 'Corredor Defensivo · Duelo na Marcação'
    };
  }

  if (cx >= 35 && cx < 68 && (cy < 24 || cy > 76)) {
    return {
      zoneId: 'midfield_flank',
      zoneLabel:
        possession === 'home'
          ? 'Corredor Central · Progressão pela Ala'
          : 'Corredor Central · Fechar Linha Lateral'
    };
  }

  if (cx >= 35 && cx < 52) {
    return {
      zoneId: 'midfield_build',
      zoneLabel:
        possession === 'home'
          ? 'Intermediária · Construção Tática'
          : 'Intermediária · Bloco Compacto'
    };
  }

  if (cx >= 52 && cx < 68) {
    return {
      zoneId: 'midfield_center',
      zoneLabel:
        possession === 'home'
          ? 'Zona de Criação · Entrelinhas'
          : 'Meio-Campo · Combate na Transição'
    };
  }

  if (cx >= 68 && (cy < 26 || cy > 74)) {
    return {
      zoneId: 'attacking_flank',
      zoneLabel:
        possession === 'home'
          ? 'Último Terço · Linha de Fundo'
          : 'Terço Ofensivo · Pressão Alta na Saída'
    };
  }

  return {
    zoneId: 'attacking_box',
    zoneLabel:
      possession === 'home'
        ? 'Zona de Decisão · Entrada da Área'
        : 'Pressão Alta · Boca da Área Rival'
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function advanceLivePitchState(
  prev: LivePitchState,
  homeWinProb: number,
  minute: number,
  playerPosition?: Position
): LivePitchState {
  const probEdge = (clamp(homeWinProb, 15, 85) - 50) / 100;
  const keepThreshold =
    prev.possession === 'home' ? 0.66 + probEdge * 0.25 : 0.64 - probEdge * 0.25;

  const possession: 'home' | 'away' =
    Math.random() < keepThreshold ? prev.possession : prev.possession === 'home' ? 'away' : 'home';

  const forwardPush = possession === 'home' ? 5 + Math.random() * 13 : -(5 + Math.random() * 13);
  const lateralJitter = (Math.random() - 0.5) * 32;

  let targetY = prev.y + lateralJitter;
  if (playerPosition && Math.random() < 0.28) {
    if (playerPosition === 'LE' || playerPosition === 'PE') {
      targetY = 14 + Math.random() * 18;
    } else if (playerPosition === 'LD' || playerPosition === 'PD') {
      targetY = 68 + Math.random() * 18;
    } else {
      targetY = 34 + Math.random() * 32;
    }
  }

  const lateGameStretch = minute >= 75 ? (possession === 'home' ? 5 : -5) : 0;
  const nextX = clamp(Math.round(prev.x + forwardPush + lateGameStretch), 8, 93);
  const nextY = clamp(Math.round(targetY), 10, 90);

  const classified = classifyBallZone(nextX, nextY, possession);
  return {
    x: nextX,
    y: nextY,
    possession,
    zoneId: classified.zoneId,
    zoneLabel: classified.zoneLabel
  };
}

/**
 * Alinha a zona da bola no momento de decisão para respeitar o setor real da posição do atleta.
 * Ex.: ZAG não aparece conduzindo em velocidade na ponta ou cavando falta na meia-lua em jogo aberto.
 */
export function alignPitchStateForPositionDecision(
  prev: LivePitchState,
  position: Position,
  minute: number,
  scoreBefore?: { home: number; away: number }
): LivePitchState {
  let x = prev.x;
  let y = prev.y;
  let possession: 'home' | 'away' = prev.possession;

  if (position === 'GOL') {
    x = 12 + Math.round(Math.random() * 9);
    y = 36 + Math.round(Math.random() * 28);
    possession = Math.random() < 0.78 ? 'away' : 'home';
  } else if (position === 'ZAG') {
    const trailingLate = !!(minute >= 78 && scoreBefore && scoreBefore.home < scoreBefore.away);
    const setPieceHeaderChance = trailingLate ? 0.22 : 0.14;
    if (Math.random() < setPieceHeaderChance) {
      // Escanteio / falta lateral ofensiva onde o zagueiro sobe para cabecear
      x = 84;
      y = 48;
      possession = 'home';
    } else if (x >= 52 || prev.zoneId === 'midfield_flank' || prev.zoneId === 'midfield_center') {
      if (Math.random() < 0.62) {
        possession = 'away';
        x = 16 + Math.round(Math.random() * 20);
        y = 26 + Math.round(Math.random() * 48);
      } else {
        possession = 'home';
        x = 22 + Math.round(Math.random() * 24);
        y = 28 + Math.round(Math.random() * 44);
      }
    }
  } else if (position === 'LE') {
    x = clamp(x, 20, 78);
    if (y > 46) y = 12 + Math.round(Math.random() * 22);
  } else if (position === 'LD') {
    x = clamp(x, 20, 78);
    if (y < 54) y = 66 + Math.round(Math.random() * 22);
  } else if (position === 'CA') {
    if (x < 34 && possession === 'home') {
      x = 56 + Math.round(Math.random() * 30);
    }
  }

  const classified = classifyBallZone(x, y, possession);
  return {
    x,
    y,
    possession,
    zoneId: classified.zoneId,
    zoneLabel: classified.zoneLabel
  };
}

export function computePostPlayBallState(
  prev: LivePitchState,
  impact: 'goal' | 'assist' | 'great_play' | 'neutral' | 'mistake',
  success: boolean
): LivePitchState {
  if (impact === 'goal' && success) {
    const classified = classifyBallZone(50, 50, 'away');
    return { x: 50, y: 50, possession: 'away', ...classified };
  }

  if (impact === 'mistake' && !success && prev.x <= 32) {
    const classified = classifyBallZone(26, 48, 'home');
    return { x: 26, y: 48, possession: 'home', ...classified };
  }

  let nextPossession: 'home' | 'away' = prev.possession;
  let nextX = prev.x;
  const nextY = clamp(Math.round(prev.y + (Math.random() - 0.5) * 16), 12, 88);

  if (success) {
    nextPossession = 'home';
    nextX = clamp(Math.round(prev.x + 14 + Math.random() * 10), 20, 92);
  } else {
    nextPossession = 'away';
    nextX = clamp(Math.round(prev.x - (10 + Math.random() * 12)), 10, 82);
  }

  const classified = classifyBallZone(nextX, nextY, nextPossession);
  return {
    x: nextX,
    y: nextY,
    possession: nextPossession,
    ...classified
  };
}

interface ZoneScenarioBlueprint {
  key: string;
  zones: PitchZoneId[];
  possessions: ('home' | 'away')[];
  preferredPositions?: Position[];
  excludePositions?: Position[];
  onlyPositions?: Position[];
  canTrigger?: (ctx: { minute: number; player: PlayerProfile; scoreBefore: { home: number; away: number } }) => boolean;
  build: (ctx: {
    player: PlayerProfile;
    opponent: Club;
    minute: number;
    scoreBefore: { home: number; away: number };
    pitchState: LivePitchState;
    keyOppName: string;
    keyMateName: string;
    strikerName: string;
    keeperName: string;
    oppKeeperName: string;
    isGK: boolean;
  }) => {
    contextTitle: string;
    situationText: string;
    options: MatchDecisionOption[];
  };
}

const FLANK_POSITIONS: Position[] = ['LE', 'LD', 'PE', 'PD'];
const MID_POSITIONS: Position[] = ['VOL', 'MC', 'MEI', 'LE', 'LD'];
const ATT_POSITIONS: Position[] = ['CA', 'PE', 'PD', 'MEI', 'MC'];

function pickBestActor(
  pool: MatchLineupPlayer[] | undefined,
  preferredPositions: Position[],
  fallbackName: string,
  excludeName?: string
): { name: string; position: string } {
  if (pool && pool.length > 0) {
    const activePool = pool.filter(p => !p.isSubstituted && p.name !== excludeName && !p.isUserPlayer);
    for (const pos of preferredPositions) {
      const found = activePool.find(p => p.position === pos);
      if (found) return { name: found.name, position: found.position };
    }
    if (preferredPositions.length === 1 && preferredPositions[0] === 'GOL') {
      return { name: fallbackName, position: 'GOL' };
    }
    const nonGk = activePool.find(p => p.position !== 'GOL');
    if (nonGk) return { name: nonGk.name, position: nonGk.position };
  }
  return { name: fallbackName, position: preferredPositions[0] || 'CA' };
}

const ZONE_SCENARIOS: ZoneScenarioBlueprint[] = [
  // ======================== 1. DEFENSIVE BOX (AWAY POSSESSION) ========================
  {
    key: 'def_box_cross_emergency',
    zones: ['defensive_box'],
    possessions: ['away'],
    build: ({ player, opponent, keyOppName, keeperName, isGK }) => ({
      contextTitle: `Perigo na Sua Área · Contra-Ataque do ${opponent.shortName}`,
      situationText: isGK
        ? `${keyOppName} recebe livre na pequena área após cruzamento rasteiro! A zaga parou e o chute sai à queima-roupa na sua direção!`
        : `${keyOppName} aparece nas costas da zaga dentro da sua área e prepara o chute cruzado contra ${keeperName}! Todo o setor defensivo precisa reagir em milissegundos.`,
      options: [
        {
          id: 'opt1',
          label: isGK ? 'Fechar o ângulo no reflexo puro!' : 'Dar o carrinho cirúrgico no tempo exato da bola!',
          description: 'Bloqueio heroico no limite da área para evitar o gol certo.',
          actionType: 'desarme',
          primaryStat: 'defense',
          secondaryStat: 'physical',
          risk: 'alto',
          contextFit: 'ideal',
          synergyArchetypes: ['zagueiro_xerife', 'lateral_defensivo', 'cao_de_guarda', 'goleiro_paredao'],
          tacticalInsight: 'Corte limpo dentro da área que salva a defesa.',
          successImpact: 'great_play',
          successNarrative: 'Bloqueio monumental dentro da área! Você tirou o gol certo da boca do adversário!',
          failureNarrative: 'Chegou um milésimo atrasado e o atacante conseguiu finalizar com perigo!'
        },
        {
          id: 'opt2',
          label: 'Fechar a linha de passe e empurrar para a linha de fundo',
          description: 'Temporizar sem dar o bote seco para obrigar o erro adversário.',
          actionType: 'posicionamento',
          primaryStat: 'vision',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_construtor', 'volante_construtor', 'lateral_defensivo'],
          tacticalInsight: 'Disciplina posicional que fecha o ângulo frontal do finalizador.',
          successImpact: 'great_play',
          successNarrative: 'Leitura impecável! Você tirou o ângulo de chute e matou a jogada!',
          failureNarrative: 'Ele achou uma brecha mínima para concluir cruzado!'
        },
        {
          id: 'opt3',
          label: 'Chocar o corpo antes do giro do atacante',
          description: 'Impor força física para desequilibrar o finalizador na dividida.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_xerife', 'cao_de_guarda'],
          tacticalInsight: 'Contato firme antes que o atacante consiga armar a perna.',
          successImpact: 'great_play',
          successNarrative: 'Imposição física limpa que tirou o adversário da jogada!',
          failureNarrative: 'O contato foi forte demais e o juiz marcou falta perigosa na entrada da área!'
        },
        {
          id: 'opt4',
          label: 'Gritar a cobertura e organizar a linha defensiva',
          description: `Comandar ${player.position === 'GOL' ? 'os zagueiros' : 'o setor'} em voz alta para fechar os espaços.`,
          actionType: 'lideranca',
          primaryStat: 'vision',
          secondaryStat: 'defense',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Comunicação de vestiário dentro da pequena área.',
          successImpact: 'great_play',
          successNarrative: 'A defesa respondeu ao seu comando e travou a infiltração!',
          failureNarrative: 'Faltou comunicação na pequena área e a bola sobrou viva!'
        }
      ]
    })
  },
  {
    key: 'def_box_second_ball_scramble',
    zones: ['defensive_box', 'defensive_flank'],
    possessions: ['away'],
    build: ({ opponent, keyOppName, keeperName }) => ({
      contextTitle: `Bate-Rebate na Área contra o ${opponent.shortName}`,
      situationText: `Escanteio venenoso do ${opponent.shortName}! ${keeperName} espalma no reflexo, mas a sobra fica viva na entrada da pequena área com ${keyOppName} armando a bomba!`,
      options: [
        {
          id: 'opt1',
          label: 'Antecipar o rebote e rebater de primeira!',
          description: 'Explosão para chegar antes do atacante e limpar o perigo.',
          actionType: 'desarme',
          primaryStat: 'pace',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_defensivo', 'box_to_box', 'zagueiro_xerife'],
          tacticalInsight: 'Reação mais rápida no rebote da pequena área.',
          successImpact: 'great_play',
          successNarrative: 'Você tirou a bola dos pés do atacante e isolou o perigo!',
          failureNarrative: 'O atacante chegou meio passo antes no rebote!'
        },
        {
          id: 'opt2',
          label: 'Se jogar na frente da bola como escudo!',
          description: 'Sacrifício puro para travar a finalização à queima-roupa.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'defense',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_xerife', 'cao_de_guarda'],
          tacticalInsight: 'Coragem tática para fechar o gol com o próprio corpo.',
          successImpact: 'great_play',
          successNarrative: 'Defesa salvadora no corpo! A torcida aplaude de pé!',
          failureNarrative: 'A bola desviou no caminho e passou tirando tinta da trave!'
        },
        {
          id: 'opt3',
          label: 'Dominar com frieza e ligar o contra-ataque!',
          description: 'Em vez de dar chutão, sair jogando com passe vertical limpo.',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'dribbling',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_construtor', 'lateral_ofensivo', 'volante_construtor', 'volante_construtor'],
          tacticalInsight: 'Transforma defesa em contra-ataque fulminante.',
          successImpact: 'assist',
          successNarrative: 'Sangue frio absurdo! Você limpou a área e lançou o contra-ataque letal!',
          failureNarrative: 'Pressão insana na saída — você perdeu a bola na boca da área!'
        },
        {
          id: 'opt4',
          label: 'Pedir calma e cobrar atenção da zaga',
          description: 'Estabilizar o emocional do time no meio da pressão rival.',
          actionType: 'lideranca',
          primaryStat: 'vision',
          secondaryStat: 'physical',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Controle emocional da última linha defensiva.',
          successImpact: 'great_play',
          successNarrative: 'Postura de xerife! O time respirou e retomou o controle!',
          failureNarrative: 'O nervosismo seguiu rondando a área!'
        }
      ]
    })
  },

  // ======================== 2. DEFENSIVE BOX (HOME POSSESSION) ========================
  {
    key: 'def_box_press_resistance',
    zones: ['defensive_box'],
    possessions: ['home'],
    build: ({ player, opponent, keyOppName, keyMateName }) => ({
      contextTitle: `Saída Sufocada pelo ${opponent.shortName}`,
      situationText: `Você recebe na defesa perto da própria área com ${keyOppName} e mais dois atacantes do ${opponent.shortName} fechando todas as linhas de passe em bloco alto!`,
      options: [
        {
          id: 'opt1',
          label: `Tabelar rápido de primeira com ${keyMateName}`,
          description: 'Sair da pressão com passe curto inteligente sem rifar a posse.',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor', 'zagueiro_construtor', 'volante_construtor', 'camisa_10_maestro'],
          tacticalInsight: 'Um-dois limpo para desmontar a pressão alta adversária.',
          successImpact: 'great_play',
          successNarrative: 'Triangulação limpa! A primeira linha de pressão do adversário foi quebrada!',
          failureNarrative: 'O passe saiu curto e o adversário quase interceptou na entrada da área!'
        },
        {
          id: 'opt2',
          label: 'Cortar o marcador com finta curta na saída',
          description: 'Arriscar o drible em espaço reduzido para abrir campo às costas.',
          actionType: 'drible',
          primaryStat: 'dribbling',
          secondaryStat: 'pace',
          risk: 'alto',
          contextFit: 'oportuna',
          tacticalInsight: 'Ousadia na zona defensiva que limpa todo o bloco rival se acertar.',
          successImpact: 'great_play',
          successNarrative: 'Finta de almanaque! Você deixou o atacante no vácuo e ganhou 30 metros!',
          failureNarrative: 'Desarmado na saída de bola — susto gigante lá atrás!'
        },
        {
          id: 'opt3',
          label: 'Proteger a bola com o corpo e cavar a falta',
          description: 'Malandragem defensiva para aliviar a pressão e ganhar respiro.',
          actionType: 'malandragem',
          primaryStat: 'physical',
          secondaryStat: 'dribbling',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Proteção de corpo inteligente quando todas as linhas estão fechadas.',
          successImpact: 'great_play',
          successNarrative: 'Você girou o corpo no tempo certo e sofreu a falta que alivia toda a defesa!',
          failureNarrative: 'O árbitro mandou seguir e você ficou sem ângulo de passe!'
        },
        {
          id: 'opt4',
          label: `Inverter de lado buscando ${player.position === 'LE' || player.position === 'PE' ? 'a direita livre' : 'o corredor oposto'}`,
          description: 'Lançamento longo para escapar da armadilha de pressão.',
          actionType: 'cruzamento',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor', 'zagueiro_construtor'],
          tacticalInsight: 'Virada de jogo para atacar o lado fraco livre.',
          successImpact: 'great_play',
          successNarrative: 'Virada de jogo cirúrgica! Time inteiro respira e já pisa no ataque!',
          failureNarrative: 'A inversão saiu mascada e morreu pela lateral!'
        }
      ]
    })
  },

  // ======================== 3. DEFENSIVE FLANK (AWAY POSSESSION) ========================
  {
    key: 'def_flank_1v1_winger',
    zones: ['defensive_flank'],
    possessions: ['away'],
    preferredPositions: ['LE', 'LD', 'ZAG', 'VOL'],
    build: ({ player, opponent, keyOppName, keyMateName }) => ({
      contextTitle: `Duelo 1x1 no Corredor Defensivo (${player.position})`,
      situationText: `${keyOppName} recebe aberto no seu setor do campo defensivo e parte em velocidade tentando o drible para ganhar o fundo contra a defesa!`,
      options: [
        {
          id: 'opt1',
          label: 'Cercar sem dar bote seco, fechando o corte para dentro',
          description: 'Leitura posicional para empurrar o ponta para fora e esperar cobertura.',
          actionType: 'posicionamento',
          primaryStat: 'defense',
          secondaryStat: 'vision',
          risk: 'baixo',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_defensivo', 'lateral_defensivo', 'zagueiro_xerife'],
          tacticalInsight: 'No seu campo defensivo, cercar e fechar o corredor é a jogada mais segura.',
          successImpact: 'great_play',
          successNarrative: 'Marcação perfeita de manual! Você fechou os ângulos e forçou o recuo do adversário!',
          failureNarrative: 'Ele fingiu que ia fora e cortou seco para dentro com perigo!'
        },
        {
          id: 'opt2',
          label: 'Acompanhar na passada e dar o bote limpo na bola',
          description: 'Usar velocidade lateral para roubar a posse na linha do campo defensivo.',
          actionType: 'desarme',
          primaryStat: 'pace',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_defensivo', 'cao_de_guarda'],
          tacticalInsight: 'Desarme limpo no corredor antes do cruzamento.',
          successImpact: 'great_play',
          successNarrative: 'Desarme limpo e cirúrgico na lateral! Posse retomada com classe!',
          failureNarrative: 'Ele adiantou a bola na frente e passou na corrida!'
        },
        {
          id: 'opt3',
          label: 'Encurtar com tranco firme antes que ele embale',
          description: 'Contato físico legal ombro a ombro para retomar na raça.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_defensivo', 'zagueiro_xerife', 'cao_de_guarda'],
          tacticalInsight: 'Força física no corredor defensivo antes da aceleração rival.',
          successImpact: 'great_play',
          successNarrative: 'Você ganhou no corpo e jogou o ponta direto para a linha lateral!',
          failureNarrative: `Falta marcada na lateral para o ${opponent.shortName} levantar na área!`
        },
        {
          id: 'opt4',
          label: `Sinalizar para ${keyMateName} fechar a dobra no corredor`,
          description: 'Organizar a cobertura dobrada para matar o mano a mano.',
          actionType: 'lideranca',
          primaryStat: 'vision',
          secondaryStat: 'defense',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Superioridade numérica defensiva pelos lados.',
          successImpact: 'great_play',
          successNarrative: 'Dobra encaixada! Sem saída, o adversário acabou desarmado!',
          failureNarrative: 'A dobra atrasou meio segundo e o cruzamento saiu!'
        }
      ]
    })
  },
  {
    key: 'def_flank_throwin_under_press',
    zones: ['defensive_flank'],
    possessions: ['home'],
    preferredPositions: FLANK_POSITIONS,
    build: ({ player, opponent, keyOppName, keeperName, keyMateName }) => ({
      contextTitle: `Lateral no Seu Campo · Saída Travada`,
      situationText: `A bola sai no seu corredor defensivo (longe do ataque). O ${opponent.shortName} adianta a marcação com ${keyOppName} colado em ${keyMateName}. Como ${player.position}, uma cobrança precipitada aqui entrega a bola na boca da sua área!`,
      options: [
        {
          id: 'opt1',
          label: `Segurar e recuar com segurança para ${keeperName} recomeçar`,
          description: 'Frieza para evitar risco no campo de defesa e abrir o jogo pelo outro lado.',
          actionType: 'retencao',
          primaryStat: 'vision',
          secondaryStat: 'passing',
          risk: 'baixo',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_defensivo', 'volante_construtor', 'zagueiro_construtor'],
          tacticalInsight: 'No terço defensivo, priorizar posse segura evita entregar contra-golpe.',
          successImpact: 'great_play',
          successNarrative: 'Decisão madura! Bola segura lá atrás e marcação adversária desmontada.',
          failureNarrative: 'O recuo saiu pressionado e o goleiro teve que dar chutão!'
        },
        {
          id: 'opt2',
          label: 'Cobrar longo pela paralela buscando o pivô na intermediária',
          description: 'Passe direto de desafogo para tirar o time do sufoco defensivo.',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'physical',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor'],
          tacticalInsight: 'Desafogo pela linha lateral superando o bloco alto.',
          successImpact: 'great_play',
          successNarrative: 'Alívio imediato! A bola passou pela primeira linha e o time avançou!',
          failureNarrative: 'O zagueiro deles subiu antes e retomou a posse no meio!'
        },
        {
          id: 'opt3',
          label: 'Receber no pé, proteger de costas e girar o marcador',
          description: 'Qualidade técnica sob pressão ainda no campo de defesa.',
          actionType: 'drible',
          primaryStat: 'dribbling',
          secondaryStat: 'physical',
          risk: 'alto',
          contextFit: 'cautelosa',
          tacticalInsight: 'Giro técnico arriscado no campo próprio — só funciona com alto controle.',
          successImpact: 'great_play',
          successNarrative: 'Giro elegante na lateral! Você transformou sufoco em transição!',
          failureNarrative: 'Pressionado contra a linha, acabou cedendo novo lateral!'
        },
        {
          id: 'opt4',
          label: 'Controlar o relógio e esperar o time se alinhar',
          description: 'Ganhar segundos preciosos enquanto os volantes se aproximam da linha.',
          actionType: 'catimba',
          primaryStat: 'vision',
          secondaryStat: 'physical',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Gerenciamento de tempo e linhas defensivas.',
          successImpact: 'great_play',
          successNarrative: 'Esfriou o ímpeto adversário e recompôs toda a defesa!',
          failureNarrative: 'O árbitro apressou a cobrança com cara fechada!'
        }
      ]
    })
  },
  {
    key: 'def_flank_counter_spring',
    zones: ['defensive_flank'],
    possessions: ['home'],
    build: ({ opponent, strikerName, keyMateName }) => ({
      contextTitle: `Avenida Aberta na Transição Defensiva`,
      situationText: `Você retoma a bola ainda no seu campo defensivo e percebe que o lateral adversário do ${opponent.shortName} ficou espetado no ataque! Há espaço aberto nas costas para acelerar a saída.`,
      options: [
        {
          id: 'opt1',
          label: 'Arrancar em velocidade quebrando a primeira linha!',
          description: 'Condução agressiva saindo da defesa para ganhar campo.',
          actionType: 'drible',
          primaryStat: 'pace',
          secondaryStat: 'dribbling',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_ofensivo', 'ponta_velocista', 'ponta_driblador'],
          tacticalInsight: 'Com campo aberto na transição, velocidade pela ala quebra o time rival.',
          successImpact: 'great_play',
          successNarrative: 'Arrancada fulminante! Você atravessou o meio-campo em três segundos!',
          failureNarrative: 'O volante adversário fez a cobertura e travou a arrancada!'
        },
        {
          id: 'opt2',
          label: `Lançar direto em profundidade para ${strikerName}`,
          description: 'Bola esticada nas costas da linha alta do adversário.',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor', 'camisa_10_maestro', 'volante_construtor'],
          tacticalInsight: 'Ligação direta precisa nas costas da última linha.',
          successImpact: 'assist',
          successNarrative: 'Passe de cinema nas costas da zaga! Jogadaça iniciada lá atrás!',
          failureNarrative: 'Força demais no lançamento — a bola correu para o goleiro deles!'
        },
        {
          id: 'opt3',
          label: `Apoiar curto em ${keyMateName} e esperar o bloco subir`,
          description: 'Avançar com posse controlada mantendo segurança defensiva.',
          actionType: 'retencao',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'baixo',
          contextFit: 'cautelosa',
          synergyArchetypes: ['lateral_defensivo', 'zagueiro_construtor'],
          tacticalInsight: 'Progressão segura mantendo todo o time compacto.',
          successImpact: 'great_play',
          successNarrative: 'Progressão segura mantendo todo o time compacto!',
          failureNarrative: 'A demora deu tempo para a marcação fechar!'
        },
        {
          id: 'opt4',
          label: 'Adiantar a bola e forçar falta tática com cartão',
          description: 'Ganhar vantagem disciplinar aproveitando o espaço na transição.',
          actionType: 'malandragem',
          primaryStat: 'pace',
          secondaryStat: 'physical',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Força o marcador atrasado a cometer falta na transição.',
          successImpact: 'great_play',
          successNarrative: 'Falta tática sofrida e amarelo para o rival! Baita vantagem!',
          failureNarrative: 'Você acabou saindo com bola e tudo pela linha lateral!'
        }
      ]
    })
  },

  // ======================== 4. MIDFIELD FLANK (BOTH POSSESSIONS) ========================
  {
    key: 'mid_flank_sideline_control',
    zones: ['midfield_flank'],
    possessions: ['home'],
    build: ({ player, opponent, keyMateName, strikerName }) => ({
      contextTitle: `Lateral no Meio-Campo · Controle & Progressão`,
      situationText: `A bola sai na faixa central da lateral. O ${opponent.shortName} está postado no meio-campo — aqui o objetivo é construir vantagem para entrar no último terço.`,
      options: [
        {
          id: 'opt1',
          label: `Cobrar em ${keyMateName} e passar por trás para tabelar`,
          description: 'Movimentação de aproximação e ultrapassagem no corredor central.',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'pace',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor', 'lateral_ofensivo', 'camisa_10_maestro', 'box_to_box'],
          tacticalInsight: 'Tabela rápida na linha central abre o corredor do ataque.',
          successImpact: 'great_play',
          successNarrative: 'Tabela bem executada que ganhou o corredor do ataque!',
          failureNarrative: 'A devolução ficou curta e travou a progressão!'
        },
        {
          id: 'opt2',
          label: 'Gesticular e orientar o posicionamento dos companheiros',
          description: `Como ${player.position}, orientar os volantes a adiantarem a linha de pressão.`,
          actionType: 'lideranca',
          primaryStat: 'vision',
          secondaryStat: 'physical',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Liderança tática que organiza o bloco no setor central.',
          successImpact: 'great_play',
          successNarrative: 'Liderança tática! O time subiu compacto e empurrou o rival!',
          failureNarrative: 'O time demorou a reagir ao comando no meio!'
        },
        {
          id: 'opt3',
          label: 'Chamar a torcida erguendo os braços na linha lateral!',
          description: 'Inflamar a arquibancada para empurrar o time rumo ao ataque.',
          actionType: 'torcida',
          primaryStat: 'physical',
          secondaryStat: 'vision',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Energia anímica que contagia os companheiros na etapa decisiva.',
          successImpact: 'great_play',
          successNarrative: 'O estádio explodiu junto com você e o time cresceu no jogo!',
          failureNarrative: 'A torcida cantou, mas o adversário esfriou o ritmo do lance!'
        },
        {
          id: 'opt4',
          label: `Lançar na diagonal para ${strikerName} dominar no ataque`,
          description: 'Quebra de linha buscando o pivô no terço ofensivo.',
          actionType: 'cruzamento',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor', 'camisa_10_maestro'],
          tacticalInsight: 'Bola diagonal para acelerar a transição ofensiva.',
          successImpact: 'assist',
          successNarrative: 'Bola teleguiada no peito do companheiro já dentro da zona ofensiva!',
          failureNarrative: 'O zagueiro antecipou a diagonal pelo alto!'
        }
      ]
    })
  },
  {
    key: 'mid_flank_transition_stop',
    zones: ['midfield_flank'],
    possessions: ['away'],
    build: ({ opponent, keyOppName }) => ({
      contextTitle: `Contra-Ataque pelo Corredor · Bloqueio Tático`,
      situationText: `O ${opponent.shortName} recupera no meio e tenta esticar velocidade pela faixa lateral com ${keyOppName}! Se ele vencer esse espaço, chega inteiro no terço final.`,
      options: [
        {
          id: 'opt1',
          label: 'Encurtar a distância e travar no bote certeiro!',
          description: 'Atacar a bola no momento em que o adversário baixa a cabeça.',
          actionType: 'desarme',
          primaryStat: 'defense',
          secondaryStat: 'pace',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_defensivo', 'cao_de_guarda', 'box_to_box'],
          tacticalInsight: 'Corte limpo no meio antes do adversário pisar na entrada da área.',
          successImpact: 'great_play',
          successNarrative: 'Bote limpo e recuperação instantânea no meio-campo!',
          failureNarrative: 'Ele tocou antes do bote e deu sequência à transição!'
        },
        {
          id: 'opt2',
          label: 'Acompanhar lateralmente fechando o passe pelo meio',
          description: 'Retardar o contragolpe para a zaga se recompor atrás.',
          actionType: 'posicionamento',
          primaryStat: 'vision',
          secondaryStat: 'defense',
          risk: 'baixo',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_defensivo', 'volante_construtor'],
          tacticalInsight: 'Temporização inteligente para ganhar tempo defensivo.',
          successImpact: 'great_play',
          successNarrative: 'Temporização perfeita! O contra-ataque perdeu força e foi neutralizado!',
          failureNarrative: 'Ele conseguiu cavar espaço para a inversão!'
        },
        {
          id: 'opt3',
          label: 'Matar o contra-ataque com falta tática longe da área',
          description: 'Parar o lance no meio antes que vire perigo real.',
          actionType: 'catimba',
          primaryStat: 'physical',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'oportuna',
          tacticalInsight: 'Falta tática cirúrgica no meio-campo para estancar transição.',
          successImpact: 'great_play',
          successNarrative: 'Falta tática inteligente no meio — zerou a transição sem punição grave!',
          failureNarrative: 'O árbitro deu vantagem ou aplicou advertência severa!'
        },
        {
          id: 'opt4',
          label: 'Disputar na força bruta ombro a ombro',
          description: 'Ganhar na imposição física pela linha lateral.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'pace',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['cao_de_guarda', 'zagueiro_xerife'],
          tacticalInsight: 'Duelo de corpo para retomar a posse no corredor.',
          successImpact: 'great_play',
          successNarrative: 'Atropelo limpo! Você retomou a bola sob aplausos!',
          failureNarrative: 'Ele escapou do contato e seguiu avançando!'
        }
      ]
    })
  },

  // ======================== 5. MIDFIELD BUILD (BOTH POSSESSIONS) ========================
  {
    key: 'mid_build_block_breaker',
    zones: ['midfield_build'],
    possessions: ['home'],
    build: ({ opponent, keyOppName, keyMateName, strikerName }) => ({
      contextTitle: `Construção na Intermediária · Bloco Fechado`,
      situationText: `O ${opponent.shortName} baixou duas linhas de quatro na altura do meio-campo e ${keyOppName} fecha seu lado forte. O jogo pede paciência ou um passe que rompa a marcação.`,
      options: [
        {
          id: 'opt1',
          label: `Puxar a marcação e achar ${strikerName} nas entrelinhas`,
          description: 'Passe vertical rasteiro entre os dois volantes adversários.',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['camisa_10_maestro', 'volante_construtor', 'lateral_ofensivo', 'volante_construtor'],
          tacticalInsight: 'Passe que rompe linhas quebra o bloco fechado sem precisar de drible.',
          successImpact: 'assist',
          successNarrative: 'Passe cirúrgico que fura a linha de meio-campo e deixa o ataque cara a cara!',
          failureNarrative: 'Passe interceptado pelo volante na intermediária!'
        },
        {
          id: 'opt2',
          label: 'Conduzir para cima do marcador e quebrar a linha no drible',
          description: 'Atrair dois marcadores para abrir espaço no corredor.',
          actionType: 'drible',
          primaryStat: 'dribbling',
          secondaryStat: 'pace',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['camisa_10_maestro', 'box_to_box'],
          tacticalInsight: 'Condução vertical para desencaixar a marcação por zona.',
          successImpact: 'great_play',
          successNarrative: 'Corte seco no meio-campo! Você deixou dois para trás!',
          failureNarrative: 'Ficou preso no funil de marcadores!'
        },
        {
          id: 'opt3',
          label: `Girar a posse com ${keyMateName} e fazer a bola rodar`,
          description: 'Desgastar o bloco adversário invertendo o ritmo com calma.',
          actionType: 'retencao',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'baixo',
          contextFit: 'cautelosa',
          synergyArchetypes: ['volante_construtor', 'lateral_defensivo'],
          tacticalInsight: 'Posse paciente até abrir a brecha certa.',
          successImpact: 'great_play',
          successNarrative: 'Posse madura! O adversário começa a abrir buracos pelo desgaste.',
          failureNarrative: 'O ritmo caiu demais e o rival seguiu confortável!'
        },
        {
          id: 'opt4',
          label: 'Mudar o corredor com lançamento aberto na ponta oposta',
          description: 'Aproveitar o lado fraco completamente vazio do campo.',
          actionType: 'cruzamento',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor', 'camisa_10_maestro'],
          tacticalInsight: 'Inversão longa para o ponta livre no lado contrário.',
          successImpact: 'great_play',
          successNarrative: 'Inversão de craque! Seu ponta recebeu livre com todo o corredor aberto!',
          failureNarrative: 'Lançamento saiu muito forte direto pela linha!'
        }
      ]
    })
  },
  {
    key: 'mid_build_press_trap',
    zones: ['midfield_build'],
    possessions: ['away'],
    build: ({ opponent, keyOppName }) => ({
      contextTitle: `Marcação no Meio · Armadilha de Pressão`,
      situationText: `O ${opponent.shortName} troca passes tentando atrair sua marcação na intermediária. ${keyOppName} recebe de costas para o ataque e hesita por uma fração de segundo!`,
      options: [
        {
          id: 'opt1',
          label: 'Saltar na pressão e roubar antes dele girar!',
          description: 'Timing agressivo de marcação para recuperar a bola em zona alta.',
          actionType: 'desarme',
          primaryStat: 'pace',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['cao_de_guarda', 'box_to_box', 'lateral_defensivo'],
          tacticalInsight: 'Gatilho clássico de pressão quando o receptor está de costas.',
          successImpact: 'assist',
          successNarrative: 'Bote fulminante! Você roubou e já deixou o time em superioridade numérica!',
          failureNarrative: 'Ele protegeu bem e tocou de primeira para escapar!'
        },
        {
          id: 'opt2',
          label: 'Fechar a linha de passe central e manter o bloco firme',
          description: 'Evitar sair do setor à toa e proteger o funil defensivo.',
          actionType: 'posicionamento',
          primaryStat: 'vision',
          secondaryStat: 'defense',
          risk: 'baixo',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_construtor', 'volante_construtor'],
          tacticalInsight: 'Controle de espaço central sem abrir buracos às costas.',
          successImpact: 'great_play',
          successNarrative: 'Posicionamento impecável obrigando o adversário a recuar para o goleiro!',
          failureNarrative: 'Ficou uma brecha entre as linhas e eles avançaram!'
        },
        {
          id: 'opt3',
          label: 'Chegar junto na dividida firme para intimidar o setor',
          description: 'Mostrar presença física para o rival sentir o peso do jogo.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['cao_de_guarda', 'zagueiro_xerife'],
          tacticalInsight: 'Duelo físico no círculo central.',
          successImpact: 'great_play',
          successNarrative: 'Dividida limpa e feroz! Bola recuperada na marra!',
          failureNarrative: 'Falta marcada no círculo central!'
        },
        {
          id: 'opt4',
          label: 'Cobrar o juiz após entrada dura anterior para pressionar',
          description: 'Usar o clima do jogo para reclamar de faltas táticas do rival.',
          actionType: 'reclamacao',
          primaryStat: 'vision',
          secondaryStat: 'physical',
          risk: 'medio',
          contextFit: 'cautelosa',
          tacticalInsight: 'Pressão psicológica sobre o critério da arbitragem.',
          successImpact: 'great_play',
          successNarrative: 'O árbitro ouviu o recado e passou a marcar com mais firmeza!',
          failureNarrative: 'O juiz pediu silêncio e quase mostrou cartão por reclamação!'
        }
      ]
    })
  },

  // ======================== 6. MIDFIELD CENTER (BOTH POSSESSIONS) ========================
  {
    key: 'mid_center_creative_pocket',
    zones: ['midfield_center'],
    possessions: ['home'],
    preferredPositions: MID_POSITIONS,
    excludePositions: ['GOL', 'ZAG'],
    build: ({ opponent, strikerName, keyMateName }) => ({
      contextTitle: `Entrelinhas do Meio · Abertura Decisiva`,
      situationText: `Você domina na zona de criação entre o meio e a defesa do ${opponent.shortName}! ${strikerName} faz o facão às costas do zagueiro e ${keyMateName} passa livre na ponta.`,
      options: [
        {
          id: 'opt1',
          label: `Enfiar bola açucarada no facão para ${strikerName}!`,
          description: 'Assistência cirúrgica quebrando a última linha defensiva.',
          actionType: 'passe',
          primaryStat: 'vision',
          secondaryStat: 'passing',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['camisa_10_maestro', 'volante_construtor', 'lateral_ofensivo', 'volante_construtor'],
          tacticalInsight: 'Nas entrelinhas, o passe vertical desmonta a última linha de zaga.',
          successImpact: 'assist',
          successNarrative: 'Passe de gênio! Você deixou o companheiro na cara do gol!',
          failureNarrative: 'O zagueiro esticou a perna e cortou o passe por centímetros!'
        },
        {
          id: 'opt2',
          label: 'Acelerar pelo meio e arriscar a bomba de média distância!',
          description: 'Finalização seca de fora da área aproveitando a linha baixa.',
          actionType: 'finalizacao',
          primaryStat: 'finalization',
          secondaryStat: 'physical',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['meia_infiltrador', 'centroavante_matador', 'centroavante_matador'],
          tacticalInsight: 'Quando a defesa recua demais, o chute de fora pune o bloco.',
          successImpact: 'goal',
          successNarrative: 'FOGUETE INDEFENSÁVEL NO ÂNGULO! Que golaço de fora da área!',
          failureNarrative: 'A bomba explodiu na marcação ou subiu acima do travessão!'
        },
        {
          id: 'opt3',
          label: 'Cortar o volante no drible curto e invadir a meia-lua',
          description: 'Rompimento individual para desmontar a cobertura defensiva.',
          actionType: 'drible',
          primaryStat: 'dribbling',
          secondaryStat: 'pace',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['camisa_10_maestro', 'ponta_driblador'],
          tacticalInsight: 'Quebra de linha no mano a mano central.',
          successImpact: 'great_play',
          successNarrative: 'Que drible desconcertante! Você entrou livre na entrada da área!',
          failureNarrative: 'O segundo volante fechou a porta na meia-lua!'
        },
        {
          id: 'opt4',
          label: 'Proteger a bola na meia-lua e cavar falta frontal perigosa',
          description: 'Inteligência de jogo para ganhar falta de frente para o gol.',
          actionType: 'malandragem',
          primaryStat: 'physical',
          secondaryStat: 'dribbling',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Falta frontal oferece chance direta de bola parada.',
          successImpact: 'great_play',
          successNarrative: 'Falta frontal perfeitamente cavada na meia-lua!',
          failureNarrative: 'O árbitro entendeu simulação e mandou o jogo seguir!'
        }
      ]
    })
  },
  {
    key: 'mid_center_referee_tension',
    zones: ['midfield_center'],
    possessions: ['away'],
    build: ({ opponent, keyOppName }) => ({
      contextTitle: `Clima Quente no Círculo Central`,
      situationText: `Jogo pegado contra o ${opponent.shortName}! ${keyOppName} chega solando numa dividida no círculo central e o banco adversário grita na orelha do bandeira tentando intimidar.`,
      options: [
        {
          id: 'opt1',
          label: 'Disputar a segunda bola com firmeza e sair jogando!',
          description: 'Foco total na bola para punir o adversário dentro de campo.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['cao_de_guarda', 'box_to_box', 'zagueiro_xerife'],
          tacticalInsight: 'Imposição na segunda bola decide jogos truncados.',
          successImpact: 'great_play',
          successNarrative: 'Você venceu a dividida limpa e ainda iniciou o ataque!',
          failureNarrative: 'A bola espirrou no bate-rebate e sobrou para eles!'
        },
        {
          id: 'opt2',
          label: 'Pressionar o árbitro com postura firme exigindo o cartão!',
          description: 'Usar a moral do lance para forçar o juiz a punir o jogo duro rival.',
          actionType: 'reclamacao',
          primaryStat: 'vision',
          secondaryStat: 'physical',
          risk: 'medio',
          contextFit: 'cautelosa',
          tacticalInsight: 'Pressão controlada sobre a arbitragem após entrada violenta.',
          successImpact: 'great_play',
          successNarrative: 'O árbitro sentiu a pressão justa e amarelou o volante adversário!',
          failureNarrative: 'O árbitro perdeu a paciência com a reclamação!'
        },
        {
          id: 'opt3',
          label: 'Acalmar seus companheiros e reorganizar o meio-campo',
          description: 'Impedir que o time perca a cabeça com provocações.',
          actionType: 'lideranca',
          primaryStat: 'vision',
          secondaryStat: 'passing',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Liderança fria que evita expulsões bobas em jogo tenso.',
          successImpact: 'great_play',
          successNarrative: 'Cabeça fria de capitão! O time manteve o foco e tomou conta do meio!',
          failureNarrative: 'O jogo continuou truncado e nervoso!'
        },
        {
          id: 'opt4',
          label: 'Antecipar o passe errado na confusão!',
          description: 'Ler a reposição desatenta do adversário e roubar no meio.',
          actionType: 'desarme',
          primaryStat: 'vision',
          secondaryStat: 'pace',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_defensivo', 'box_to_box'],
          tacticalInsight: 'Antecipação aproveitando a desatenção emocional rival.',
          successImpact: 'assist',
          successNarrative: 'Leitura cirúrgica! Roubou a bola limpa e pegou a defesa aberta!',
          failureNarrative: 'Passou raspando na ponta da chuteira!'
        }
      ]
    })
  },

  // ======================== 7. ATTACKING FLANK (HOME POSSESSION) ========================
  {
    key: 'att_flank_byline_cross',
    zones: ['attacking_flank'],
    possessions: ['home'],
    preferredPositions: [...FLANK_POSITIONS, 'MC', 'MEI'],
    excludePositions: ['GOL', 'ZAG'],
    build: ({ player, opponent, strikerName, keyMateName, keyOppName }) => ({
      contextTitle: `Último Terço · Chegada à Linha de Fundo (${player.position})`,
      situationText: `Você pisa no terço ofensivo pela ala com o ${opponent.shortName} recuado na área! ${strikerName} pede na primeira trave e ${keyMateName} fecha no segundo pau. ${keyOppName} tenta fechar seu cruzamento!`,
      options: [
        {
          id: 'opt1',
          label: `Cruzamento venenoso buscando a cabeça de ${strikerName}!`,
          description: 'Bola fechada com curva perfeita entre o zagueiro e o goleiro.',
          actionType: 'cruzamento',
          primaryStat: 'crossing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_ofensivo', 'ponta_velocista', 'lateral_ofensivo', 'volante_construtor', 'ponta_velocista'],
          tacticalInsight: 'No último terço pela ala, a chegada no fundo pede assistência precisa na área.',
          successImpact: 'assist',
          successNarrative: `Cruzamento na medida! ${strikerName} testou firme para o fundo das redes!`,
          failureNarrative: 'O cruzamento pegou um pouco forte e passou por toda a área!'
        },
        {
          id: 'opt2',
          label: 'Pedalar, deixar o marcador no chão e bater colocado no ângulo!',
          description: 'Cortar da ponta/ala para dentro em busca da finalização própria.',
          actionType: 'finalizacao',
          primaryStat: 'finalization',
          secondaryStat: 'dribbling',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['meia_infiltrador', 'ponta_driblador', 'lateral_ofensivo'],
          tacticalInsight: 'Corte para a perna boa abre o ângulo de finalização no terço final.',
          successImpact: 'goal',
          successNarrative: 'Pintura absoluta! Cortou para dentro e chapou no ângulo sem chance!',
          failureNarrative: 'O zagueiro bloqueou o chute na hora H!'
        },
        {
          id: 'opt3',
          label: 'Dar uma caneta/elástico no marcador e invadir a pequena área!',
          description: 'Drible ousado no 1x1 da linha de fundo para quebrar toda a zaga.',
          actionType: 'drible',
          primaryStat: 'dribbling',
          secondaryStat: 'pace',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_ofensivo', 'ponta_velocista', 'ponta_driblador'],
          tacticalInsight: 'Explosão no 1x1 de linha de fundo desmancha toda a defesa.',
          successImpact: 'assist',
          successNarrative: 'Drible desconcertante! Você rolou para trás e criou gol feito!',
          failureNarrative: 'O marcador esperou o drible e travou na linha de fundo!'
        },
        {
          id: 'opt4',
          label: 'Passe atrasado inteligente na marca do pênalti',
          description: 'Encontrar quem vem chegando livre de frente para o gol.',
          actionType: 'passe',
          primaryStat: 'vision',
          secondaryStat: 'passing',
          risk: 'baixo',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor', 'camisa_10_maestro'],
          tacticalInsight: 'Cut-back clássico na entrada da área para quem chega de trás.',
          successImpact: 'assist',
          successNarrative: 'Visão de ouro! O companheiro chegou chapando de frente pro gol!',
          failureNarrative: 'O volante acompanhou e interceptou o passe para trás!'
        }
      ]
    })
  },
  {
    key: 'att_flank_quick_offensive_throw',
    zones: ['attacking_flank'],
    possessions: ['home'],
    excludePositions: ['GOL', 'ZAG'],
    // Cobrança rápida só acontece em casos específicos e raros (reta do 2º tempo com defesa desatenta)
    canTrigger: ({ minute }) => minute >= 55 && Math.random() < 0.22,
    build: ({ opponent, strikerName, keyMateName }) => ({
      contextTitle: `Pressão na Bandeirinha · Lateral Rápido no Ataque`,
      situationText: `A bola sai no terço final bem perto da bandeirinha de escanteio! A defesa do ${opponent.shortName} ainda bate cabeça reclamando do lance — uma reposição rápida pode surpreender!`,
      options: [
        {
          id: 'opt1',
          label: `Cobrança rápida nas costas do zagueiro para ${strikerName}!`,
          description: 'Aproveitar que não há impedimento no lateral para gerar chance rápida na área.',
          actionType: 'passe',
          primaryStat: 'vision',
          secondaryStat: 'passing',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_ofensivo', 'volante_construtor', 'ponta_velocista'],
          tacticalInsight: 'Lateral rápido no último terço funciona quando pega a zaga desorganizada.',
          successImpact: 'assist',
          successNarrative: 'Cobrança rápida inteligente — pegou a defesa olhando e gerou chance claríssima na área!',
          failureNarrative: 'O bandeirinha mandou voltar ou a zaga acordou a tempo!'
        },
        {
          id: 'opt2',
          label: `Receber a cobrança rápida de ${keyMateName} e ir para cima!`,
          description: 'Partir no 1x1 contra o marcador ainda desposicionado na quina da área.',
          actionType: 'drible',
          primaryStat: 'dribbling',
          secondaryStat: 'pace',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['ponta_velocista', 'ponta_driblador', 'lateral_ofensivo'],
          tacticalInsight: 'Explosão imediata na quina da área antes do encaixe defensivo.',
          successImpact: 'great_play',
          successNarrative: 'Arrancada forte pela quina da área deixando o marcador para trás e criando perigo!',
          failureNarrative: 'O lateral recuperou o posicionamento e fechou a linha!'
        },
        {
          id: 'opt3',
          label: 'Inflamar a arquibancada no setor de ataque!',
          description: 'Erguer os braços colado na torcida para transformar a pressão em gol.',
          actionType: 'torcida',
          primaryStat: 'physical',
          secondaryStat: 'vision',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Atmosfera de estádio perto da grande área rival.',
          successImpact: 'great_play',
          successNarrative: 'A torcida veio junto no caldeirão e o time engoliu a defesa rival!',
          failureNarrative: 'Os zagueiros aproveitaram a pausa para se alinhar na área!'
        },
        {
          id: 'opt4',
          label: 'Dividir firme e garantir o escanteio no sufoco!',
          description: 'Imposição no último terço para manter a pressão sem perder campo.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'defense',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Bola parada ganha na raça perto da bandeirinha.',
          successImpact: 'great_play',
          successNarrative: 'Você ganhou o escanteio no limite da raça mantendo o sufoco!',
          failureNarrative: 'Bola bateu em você antes de sair — tiro de meta!'
        }
      ]
    })
  },
  {
    key: 'att_flank_cutback_duel',
    zones: ['attacking_flank'],
    possessions: ['home'],
    excludePositions: ['GOL', 'ZAG'],
    build: ({ player, opponent, strikerName, keyMateName, keyOppName }) => ({
      contextTitle: `Quina da Área · Tabela Curta & Infiltração (${player.position})`,
      situationText: `Você recebe em velocidade na quina da grande área do ${opponent.shortName} com ${keyOppName} fechando a linha de fundo e ${keyMateName} se aproximando por dentro para a tabela.`,
      options: [
        {
          id: 'opt1',
          label: `Tabelar curto com ${keyMateName} e invadir a área livre`,
          description: 'Um-dois vertical quebrando a dobra defensiva pela lateral da área.',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'pace',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['lateral_ofensivo', 'camisa_10_maestro', 'ponta_velocista'],
          tacticalInsight: 'Tabela rápida na quina da área desmonta o bloqueio de dois marcadores.',
          successImpact: 'great_play',
          successNarrative: 'Um-dois cirúrgico! Você rompeu a linha defensiva e ganhou o fundo com espaço!',
          failureNarrative: 'O zagueiro fechou a linha de devolução no meio do caminho!'
        },
        {
          id: 'opt2',
          label: `Cruzamento rasteiro forte na pequena área para ${strikerName}`,
          description: 'Bola tensa entre a zaga e o goleiro buscando o desvio de primeira.',
          actionType: 'cruzamento',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['lateral_ofensivo', 'ponta_velocista', 'ponta_driblador'],
          tacticalInsight: 'Bola rasteira forte dificulta o corte do zagueiro e do goleiro.',
          successImpact: 'assist',
          successNarrative: `Bola perfeita na pequena área para ${strikerName} empurrar para as redes!`,
          failureNarrative: 'O zagueiro esticou o pé no limite e cortou para escanteio!'
        },
        {
          id: 'opt3',
          label: 'Proteger a bola na quina da área e ganhar escanteio ou falta',
          description: 'Manter a posse viva no terço ofensivo sem forçar o passe errado.',
          actionType: 'retencao',
          primaryStat: 'dribbling',
          secondaryStat: 'physical',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Posse segura na quina da área mantém o time instalado no ataque.',
          successImpact: 'great_play',
          successNarrative: 'Você protegeu com inteligência e garantiu bola parada perigosa na ponta!',
          failureNarrative: 'A marcação dobrou rápido e retomou a posse!'
        },
        {
          id: 'opt4',
          label: 'Soltar a bomba cruzada com pouco ângulo mesmo assim!',
          description: 'Chute surpresa no contrapé do goleiro buscando a segunda trave.',
          actionType: 'finalizacao',
          primaryStat: 'finalization',
          secondaryStat: 'pace',
          risk: 'alto',
          contextFit: 'cautelosa',
          synergyArchetypes: ['meia_infiltrador', 'ponta_driblador'],
          tacticalInsight: 'Finalização agressiva de quina de área pode surpreender o goleiro.',
          successImpact: 'goal',
          successNarrative: 'CHUTE VENENOSO NO ÂNGULO CONTRÁRIO! Golaço improvável da quina da área!',
          failureNarrative: 'O goleiro fechou bem o canto e defendeu em dois tempos!'
        }
      ]
    })
  },

  // ======================== 8. ATTACKING FLANK (AWAY POSSESSION) ========================
  {
    key: 'att_flank_high_press_trap',
    zones: ['attacking_flank', 'attacking_box'],
    possessions: ['away'],
    excludePositions: ['GOL', 'ZAG'],
    build: ({ opponent, keyOppName, strikerName }) => ({
      contextTitle: `Blitz no Campo Rival · Pressão Alta na Saída`,
      situationText: `O ${opponent.shortName} tenta sair jogando curto perto da bandeirinha com ${keyOppName} encostado na linha! Se você roubar aqui, é gol certo para ${strikerName} ou você mesmo!`,
      options: [
        {
          id: 'opt1',
          label: 'Dar o bote surpresa no ponto cego e roubar dentro do terço final!',
          description: 'Ataque rápido na bola no domínio travado do defensor.',
          actionType: 'desarme',
          primaryStat: 'pace',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['falso_nove', 'box_to_box', 'lateral_ofensivo'],
          tacticalInsight: 'Pressão alta no terço ofensivo gera chances imediatas de gol.',
          successImpact: 'assist',
          successNarrative: 'Roubo espetacular na bandeirinha! Bola servida limpa pro gol!',
          failureNarrative: 'Ele deu um balão na hora H antes da sua chegada!'
        },
        {
          id: 'opt2',
          label: 'Fechar a saída curta pelo meio para forçar o erro do zagueiro',
          description: 'Sombra tática obrigando o chutão torto.',
          actionType: 'posicionamento',
          primaryStat: 'vision',
          secondaryStat: 'pace',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Sombra de passe corta a saída apoiada do adversário.',
          successImpact: 'great_play',
          successNarrative: 'Você fechou todas as linhas e recuperou a posse no erro rival!',
          failureNarrative: 'Ele achou um passe milimétrico pelo corredor!'
        },
        {
          id: 'opt3',
          label: 'Chamar o time todo para abafar a saída adversária!',
          description: 'Comandar a subida coordenada de pressão alta.',
          actionType: 'lideranca',
          primaryStat: 'vision',
          secondaryStat: 'physical',
          risk: 'baixo',
          contextFit: 'oportuna',
          tacticalInsight: 'Gatilho coletivo de gegenpress no campo rival.',
          successImpact: 'great_play',
          successNarrative: 'O bloco subiu em sintonia perfeita e recuperou a bola no campo ofensivo!',
          failureNarrative: 'A primeira linha não acompanhou e eles escaparam da pressão!'
        },
        {
          id: 'opt4',
          label: 'Pressionar no corpo, roubar e bater pro gol!',
          description: 'Imposição física para roubar na quina da área e finalizar.',
          actionType: 'finalizacao',
          primaryStat: 'physical',
          secondaryStat: 'finalization',
          risk: 'alto',
          contextFit: 'oportuna',
          tacticalInsight: 'Recuperação agressiva perto da meta adversária.',
          successImpact: 'goal',
          successNarrative: 'Você atropelou na bola, invadiu e guardou com categoria!',
          failureNarrative: 'O juiz marcou falta de ataque na pressão!'
        }
      ]
    })
  },

  // ======================== 9. ATTACKING BOX (HOME POSSESSION) ========================
  {
    key: 'att_box_edge_decision',
    zones: ['attacking_box'],
    possessions: ['home'],
    preferredPositions: ATT_POSITIONS,
    excludePositions: ['GOL', 'ZAG'],
    build: ({ opponent, strikerName, keyOppName }) => ({
      contextTitle: `Boca da Área · Decisão em Fração de Segundo`,
      situationText: `Bola viva na entrada da área do ${opponent.shortName}! ${keyOppName} fecha o ângulo frontal enquanto ${strikerName} pede no lado esquerdo da pequena área. O estádio inteiro prende a respiração!`,
      options: [
        {
          id: 'opt1',
          label: 'Chapa de primeira no cantinho sem deixar a bola quicar!',
          description: 'Finalização técnica mortal aproveitando o espaço curto.',
          actionType: 'finalizacao',
          primaryStat: 'finalization',
          secondaryStat: 'vision',
          risk: 'alto',
          contextFit: 'ideal',
          synergyArchetypes: ['centroavante_matador', 'meia_infiltrador', 'centroavante_matador', 'meia_infiltrador'],
          tacticalInsight: 'Na entrada da área, bater de primeira impede o bloqueio dos zagueiros.',
          successImpact: 'goal',
          successNarrative: 'CAIXA! Chute colocado cirúrgico no canto do goleiro!',
          failureNarrative: 'O goleiro voou de mão trocada e fez milagre!'
        },
        {
          id: 'opt2',
          label: `Ameaçar o chute e dar passe nojento para ${strikerName}!`,
          description: 'Finta de corpo + assistência desmontando toda a zaga.',
          actionType: 'passe',
          primaryStat: 'vision',
          secondaryStat: 'passing',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['camisa_10_maestro', 'falso_nove', 'lateral_ofensivo', 'volante_construtor'],
          tacticalInsight: 'Passe disfarçado deixa o companheiro sem goleiro.',
          successImpact: 'assist',
          successNarrative: `Todo mundo caiu no fake! ${strikerName} só empurrou para o gol vazio!`,
          failureNarrative: 'O zagueiro não engoliu o fake e interceptou o passe!'
        },
        {
          id: 'opt3',
          label: 'Cortar o zagueiro na área e tocar na saída do goleiro!',
          description: 'Drible curto dentro da área sob altíssimo risco e recompensa.',
          actionType: 'drible',
          primaryStat: 'dribbling',
          secondaryStat: 'pace',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['ponta_driblador', 'camisa_10_maestro', 'falso_nove'],
          tacticalInsight: 'Drible de ruptura dentro da grande área.',
          successImpact: 'goal',
          successNarrative: 'Drible de craque na pequena área e toque sutil na saída do goleiro!',
          failureNarrative: 'Desarmado na última passada dentro da área!'
        },
        {
          id: 'opt4',
          label: 'Proteger dentro da área e esperar o carrinho imprudente',
          description: 'Malandragem de área para cavar pênalti ou falta colada na linha.',
          actionType: 'malandragem',
          primaryStat: 'dribbling',
          secondaryStat: 'physical',
          risk: 'medio',
          contextFit: 'cautelosa',
          tacticalInsight: 'Proteção de bola contra zagueiro afobado na área.',
          successImpact: 'great_play',
          successNarrative: 'O zagueiro caiu na armadilha e fez falta clara na entrada da área!',
          failureNarrative: 'O árbitro fez sinal de "levanta" e mandou seguir!'
        }
      ]
    })
  },
  {
    key: 'att_box_setpiece_chaos',
    zones: ['attacking_box'],
    possessions: ['home'],
    excludePositions: ['GOL'],
    build: ({ opponent, keyMateName, strikerName }) => ({
      contextTitle: `Bola Parada Letal · Escanteio / Falta Lateral`,
      situationText: `Todo o time na área do ${opponent.shortName}! ${keyMateName} prepara a cobrança venenosa na bola parada. O lance pode decidir o jogo no detalhe aéreo ou no rebote!`,
      options: [
        {
          id: 'opt1',
          label: 'Atacar o primeiro pau e testar firme para o gol!',
          description: 'Explosão e timing aéreo para antecipar a zaga adversária.',
          actionType: 'finalizacao',
          primaryStat: 'heading',
          secondaryStat: 'physical',
          risk: 'alto',
          contextFit: 'ideal',
          synergyArchetypes: ['centroavante_matador', 'zagueiro_xerife', 'zagueiro_xerife'],
          tacticalInsight: 'Ataque ao primeiro poste surpreende marcação por zona.',
          successImpact: 'goal',
          successNarrative: 'CABECEIO DE MANUAL NO ÂNGULO! Gol imponente de bola parada!',
          failureNarrative: 'Subiu bem, mas a testada tirou tinta do travessão!'
        },
        {
          id: 'opt2',
          label: `Desviar de casquinha no primeiro pau para ${strikerName} completar!`,
          description: 'Jogada ensaiada tática abrindo o segundo poste.',
          actionType: 'passe',
          primaryStat: 'vision',
          secondaryStat: 'passing',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['camisa_10_maestro', 'box_to_box'],
          tacticalInsight: 'Casquinha ensaiada no primeiro pau tira o goleiro da jogada.',
          successImpact: 'assist',
          successNarrative: `Desvio perfeito! ${strikerName} apareceu livre na segunda trave e marcou!`,
          failureNarrative: 'A zaga afastou no meio do caminho!'
        },
        {
          id: 'opt3',
          label: 'Ganhar espaço no corpo dentro da confusão da pequena área',
          description: 'Força bruta para abrir o bloqueio defensivo e gerar rebote.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'oportuna',
          tacticalInsight: 'Imposição física no bolo da pequena área.',
          successImpact: 'great_play',
          successNarrative: 'Imposição física que gerou sobra perigosíssima na pequena área!',
          failureNarrative: 'O árbitro apitou falta de ataque no empurrão!'
        },
        {
          id: 'opt4',
          label: 'Levantar os braços pedindo o rugido da torcida antes da batida!',
          description: 'Colocar pressão psicológica máxima no goleiro adversário.',
          actionType: 'torcida',
          primaryStat: 'vision',
          secondaryStat: 'physical',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Pressão anímica total antes da bola alçada na área.',
          successImpact: 'great_play',
          successNarrative: 'Estádio ensurdecedor! A zaga rival tremeu na bola aérea!',
          failureNarrative: 'O goleiro saiu de soco firme e afastou!'
        }
      ]
    })
  },
  {
    key: 'att_box_direct_free_kick',
    zones: ['attacking_box'],
    possessions: ['home'],
    preferredPositions: ['MEI', 'MC', 'VOL', 'PE', 'PD', 'CA', 'LE', 'LD'],
    excludePositions: ['GOL', 'ZAG'],
    build: ({ player, opponent, strikerName, keyMateName, oppKeeperName }) => {
      const footAdj = player.preferredFoot === 'Esquerda' ? 'esquerda' : 'direita';
      return {
        contextTitle: 'Bola Parada Frontal · Falta na Meia-Lua',
        situationText: `Falta perigosa cavada na meia-lua contra o ${opponent.shortName}! A barreira fica perfilada com ${oppKeeperName} gritando para ajustar o canto. O ângulo para a perna ${footAdj} está perfeito para decidir na bola parada!`,
        options: [
          {
            id: 'opt1',
            label: `Cobrança venenosa com curva por cima da barreira buscando o ângulo de ${oppKeeperName}`,
            description: 'Bater com efeito buscando a gaveta indefensável sobre a barreira.',
            actionType: 'finalizacao',
            primaryStat: 'freeKicks',
            secondaryStat: 'finalization',
            risk: 'alto',
            contextFit: 'ideal',
            synergyArchetypes: ['camisa_10_maestro', 'volante_construtor', 'meia_infiltrador', 'ponta_driblador'],
            tacticalInsight: 'Cobrança colocada por cima da barreira depende diretamente de Bolas Paradas.',
            successImpact: 'goal',
            successNarrative: `GOLAÇO DE FALTA! Curva perfeita por cima da barreira sem qualquer chance para ${oppKeeperName}!`,
            failureNarrative: `${oppKeeperName} voou no ângulo e espalmou a falta no reflexo!`
          },
          {
            id: 'opt2',
            label: `Cavadinha ensaiada por cima da barreira para ${strikerName} entrar livre`,
            description: 'Bola parada sutil nas costas da linha defensiva.',
            actionType: 'passe',
            primaryStat: 'freeKicks',
            secondaryStat: 'vision',
            risk: 'medio',
            contextFit: 'oportuna',
            synergyArchetypes: ['camisa_10_maestro', 'volante_construtor', 'falso_nove'],
            tacticalInsight: 'Passe de bola parada que desmonta a linha da barreira.',
            successImpact: 'assist',
            successNarrative: `Jogada ensaiada genial! ${strikerName} saiu na cara de ${oppKeeperName} e mandou para a rede!`,
            failureNarrative: 'A barreira subiu no tempo certo e cortou a cavadinha no meio do caminho!'
          },
          {
            id: 'opt3',
            label: 'Chute rasteiro por baixo da barreira no salto dos defensores!',
            description: 'Batida fria rente à grama apostando que a barreira vai pular.',
            actionType: 'finalizacao',
            primaryStat: 'freeKicks',
            secondaryStat: 'composure',
            risk: 'alto',
            contextFit: 'oportuna',
            synergyArchetypes: ['camisa_10_maestro', 'ponta_driblador', 'centroavante_matador'],
            tacticalInsight: 'Batida baixa de bola parada surpreende barreira e goleiro no contrapé.',
            successImpact: 'goal',
            successNarrative: `MALANDRAGEM DE CRAQUE! A barreira saltou e a bola morreu no cantinho de ${oppKeeperName}!`,
            failureNarrative: 'O último homem da barreira não pulou e travou o chute rasteiro!'
          },
          {
            id: 'opt4',
            label: `Toque curto de lado para ${keyMateName} soltar a bomba de trás`,
            description: 'Ação coletiva para mudar o ângulo da batida contra a barreira.',
            actionType: 'passe',
            primaryStat: 'passing',
            secondaryStat: 'vision',
            risk: 'baixo',
            contextFit: 'cautelosa',
            tacticalInsight: 'Rolagem segura para tirar a linha do bloqueio frontal.',
            successImpact: 'assist',
            successNarrative: `Rolagem milimétrica! ${keyMateName} acertou um petardo de primeira e estufou a rede!`,
            failureNarrative: 'A defesa antecipou a rolagem curta e bloqueou a finalização!'
          }
        ]
      };
    }
  },

  // ======================== 10. CENÁRIOS ESPECÍFICOS DE ZAGUEIRO (ZAG) ========================
  {
    key: 'def_box_zag_1v1_striker',
    zones: ['defensive_box', 'defensive_flank'],
    possessions: ['away'],
    preferredPositions: ['ZAG', 'LE', 'LD', 'VOL'],
    excludePositions: ['GOL'],
    build: ({ opponent, keyOppName, keeperName, keyMateName }) => ({
      contextTitle: 'Duelo 1x1 na Entrada da Área · Marcação Cerrada',
      situationText: `O atacante ${keyOppName} arranca em velocidade na direção da sua área pelo ${opponent.shortName}! Você é a última barreira antes de ${keeperName} — qualquer erro de tempo abre o gol!`,
      options: [
        {
          id: 'opt1',
          label: `Dar o bote seco e limpo na bola antes do chute de ${keyOppName}!`,
          description: 'Desarme cirúrgico com o pé firme para neutralizar a infiltração.',
          actionType: 'desarme',
          primaryStat: 'tackling',
          secondaryStat: 'defense',
          risk: 'alto',
          contextFit: 'ideal',
          synergyArchetypes: ['zagueiro_xerife', 'cao_de_guarda', 'lateral_defensivo'],
          tacticalInsight: 'Desarme limpo do último defensor salva o gol e inflama o estádio.',
          successImpact: 'great_play',
          successNarrative: `DESARME MONUMENTAL! Você tirou a bola limpa de ${keyOppName} na entrada da área sem cometer falta!`,
          failureNarrative: `${keyOppName} conseguiu adiantar no último instante e o contato acabou em falta dura!`
        },
        {
          id: 'opt2',
          label: `Fechar o ângulo da perna boa e travar o chute de ${keyOppName}`,
          description: 'Temporizar de pé trocado sem dar o bote precipitado.',
          actionType: 'posicionamento',
          primaryStat: 'marking',
          secondaryStat: 'positioning',
          risk: 'baixo',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_xerife', 'zagueiro_construtor'],
          tacticalInsight: 'Cercar sem se atirar impede o drible seco do atacante.',
          successImpact: 'great_play',
          successNarrative: `Leitura defensiva perfeita! Você empurrou ${keyOppName} para fora da área e travou o chute sem ângulo!`,
          failureNarrative: `${keyOppName} achou uma fresta curta e finalizou com perigo!`
        },
        {
          id: 'opt3',
          label: `Antecipar a enfiada de bola antes que chegue ao centroavante`,
          description: `Cortar a linha de passe e sair tocando com ${keyMateName}.`,
          actionType: 'desarme',
          primaryStat: 'positioning',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_construtor', 'volante_construtor'],
          tacticalInsight: 'Antecipação limpa transforma defesa em contra-ataque rápido.',
          successImpact: 'great_play',
          successNarrative: `Antecipação de manual! Você interceptou o passe na frente de ${keyOppName} e ligou ${keyMateName} limpo!`,
          failureNarrative: 'A bola passou por centímetros e pegou a linha desencaixada!'
        },
        {
          id: 'opt4',
          label: 'Encostar o ombro firme no corpo e tirar da zona de perigo!',
          description: 'Imposição física para desequilibrar o atacante fora da área.',
          actionType: 'dividida_firme',
          primaryStat: 'physical',
          secondaryStat: 'defense',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_xerife', 'cao_de_guarda'],
          tacticalInsight: 'Jogo de corpo limpo tira o centroavante da rota do gol.',
          successImpact: 'great_play',
          successNarrative: `Xerife absoluto! Você venceu ${keyOppName} no corpo e afastou o perigo de vez!`,
          failureNarrative: 'O choque foi forte demais na chegada e o árbitro apitou falta!'
        }
      ]
    })
  },
  {
    key: 'mid_build_zag_long_diagonal',
    zones: ['midfield_build', 'defensive_box'],
    possessions: ['home'],
    preferredPositions: ['ZAG', 'VOL', 'LE', 'LD'],
    excludePositions: ['GOL'],
    build: ({ opponent, keyOppName, keeperName, keyMateName, strikerName }) => ({
      contextTitle: 'Saída de Bola Qualificada · Pressão Alta Rival',
      situationText: `Você domina na linha de zaga com ${keyOppName} fechando o passe curto! O ${opponent.shortName} adianta as linhas e ${keyMateName} aparece como válvula de escape no meio-campo.`,
      options: [
        {
          id: 'opt1',
          label: `Passe vertical firme quebrando a primeira linha para ${keyMateName}`,
          description: `Passe tenso entre os atacantes do ${opponent.shortName} para acelerar o jogo.`,
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['zagueiro_construtor', 'volante_construtor'],
          tacticalInsight: 'Quebrar a primeira linha pelo zagueiro deixa o meio-campo em superioridade.',
          successImpact: 'great_play',
          successNarrative: `Passe cirúrgico de zagueiro moderno! ${keyMateName} recebeu livre entre as linhas e armou o ataque!`,
          failureNarrative: `${keyOppName} fechou o ângulo no último segundo e interceptou o passe!`
        },
        {
          id: 'opt2',
          label: `Lançamento diagonal longo às costas do lateral buscando ${strikerName}!`,
          description: 'Inversão longa direta surpreendendo a marcação alta.',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'composure',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_construtor', 'lateral_ofensivo'],
          tacticalInsight: 'Ligação direta longa pune times que sobem demais a marcação.',
          successImpact: 'assist',
          successNarrative: `LANÇAMENTO DE CINEMA! A bola caiu no peito de ${strikerName} na cara do gol!`,
          failureNarrative: 'O lançamento saiu comprido demais e foi direto para as mãos do goleiro rival!'
        },
        {
          id: 'opt3',
          label: `Recuo frio e seguro para ${keeperName} recomeçar pelo outro lado`,
          description: 'Sem rifar a bola: proteger a posse com tranquilidade sob pressão.',
          actionType: 'retencao',
          primaryStat: 'composure',
          secondaryStat: 'passing',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Calma na saída evita entregar gols bobos na pressão alta.',
          successImpact: 'great_play',
          successNarrative: `Frieza total! Você atraiu ${keyOppName} e entregou limpo para ${keeperName} desafogar a zaga!`,
          failureNarrative: 'O recuo saiu curto e obrigou o goleiro a dar um chutão de emergência!'
        },
        {
          id: 'opt4',
          label: `Proteger a bola no corpo e limpar ${keyOppName} saindo jogando!`,
          description: 'Cortar a corrida do atacante e conduzir até o círculo central.',
          actionType: 'drible',
          primaryStat: 'physical',
          secondaryStat: 'dribbling',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['zagueiro_construtor'],
          tacticalInsight: 'Limpar o primeiro atacante abre um corredor inteiro para o time avançar.',
          successImpact: 'great_play',
          successNarrative: `Classe pura! Você tirou ${keyOppName} com o corpo e quebrou a pressão avançando limpo!`,
          failureNarrative: `${keyOppName} apertou o passo na saída e travou a condução na intermediária!`
        }
      ]
    })
  },

  // ======================== 11. CENÁRIOS EXCLUSIVOS DE GOLEIRO (GOL) ========================
  {
    key: 'gk_penalty_kick_duel',
    zones: ['defensive_box'],
    possessions: ['away'],
    onlyPositions: ['GOL'],
    canTrigger: () => Math.random() < 0.28,
    build: ({ opponent, keyOppName }) => ({
      contextTitle: `Pênalti Contra o ${opponent.shortName} · Marca da Cal!`,
      situationText: `O árbitro aponta a marca da cal para o ${opponent.shortName}! ${keyOppName} ajeita a bola sob pressão ensurdecedora no estádio. Todo o jogo passa pelas suas luvas agora!`,
      options: [
        {
          id: 'opt1',
          label: 'Ler a passada do batedor e saltar explosivo no canto direito!',
          description: 'Esperar a definição do pé de apoio e reagir no reflexo puro.',
          actionType: 'posicionamento',
          primaryStat: 'reflexes',
          secondaryStat: 'composure',
          risk: 'alto',
          contextFit: 'ideal',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Leitura do pé de apoio somada ao reflexo decide defesas de pênalti.',
          successImpact: 'great_play',
          successNarrative: `MILAGRE NA MARCA DA CAL! Você adivinhou o canto de ${keyOppName} e espalmou a cobrança de pênalti!`,
          failureNarrative: `${keyOppName} deslocou você com frieza na cobrança e balançou a rede!`
        },
        {
          id: 'opt2',
          label: 'Ficar firme até o último segundo e reagir no meio/canto esquerdo',
          description: 'Segurar o centro de gravidade para não cair antes da hora.',
          actionType: 'posicionamento',
          primaryStat: 'composure',
          secondaryStat: 'reflexes',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Compostura evita ser enganado por paradinhas ou batidas no meio.',
          successImpact: 'great_play',
          successNarrative: `FRIEZA ABSURDA! Você não caiu antes da batida e segurou o pênalti de ${keyOppName}!`,
          failureNarrative: `A batida forte de ${keyOppName} entrou colada na trave sem chance de alcance!`
        },
        {
          id: 'opt3',
          label: 'Fazer jogo psicológico, apontar o canto e crescer debaixo da trave!',
          description: 'Desestabilizar emocionalmente o cobrador rival antes do apito.',
          actionType: 'posicionamento',
          primaryStat: 'oneOnOne',
          secondaryStat: 'composure',
          risk: 'alto',
          contextFit: 'oportuna',
          tacticalInsight: 'Pressão mental pode forçar o erro ou entrega do cobrador.',
          successImpact: 'great_play',
          successNarrative: `DEIXOU O BATEDOR NERVOSO! ${keyOppName} telegrafou o canto e você salvou o pênalti!`,
          failureNarrative: `${keyOppName} ignorou a provocação e bateu firme no ângulo superior!`
        },
        {
          id: 'opt4',
          label: 'Saltar rasante bem esticado no pé da trave para fechar o chute rasteiro',
          description: 'Explosão lateral rente à grama buscando o canto baixo.',
          actionType: 'posicionamento',
          primaryStat: 'agility',
          secondaryStat: 'reflexes',
          risk: 'medio',
          contextFit: 'oportuna',
          tacticalInsight: 'Agilidade na queda baixa chega nas bolas mais difíceis junto à trave.',
          successImpact: 'great_play',
          successNarrative: `ELÁSTICO NO CANTINHO! Ponta dos dedos para tirar o pênalti de ${keyOppName} da rede!`,
          failureNarrative: 'A cobrança foi alta no ângulo, fora do alcance da queda baixa!'
        }
      ]
    })
  },
  {
    key: 'gk_1v1_breakaway',
    zones: ['defensive_box'],
    possessions: ['away'],
    onlyPositions: ['GOL'],
    build: ({ opponent, keyOppName }) => ({
      contextTitle: 'Mano a Mano Mortal · Atacante Cara a Cara!',
      situationText: `A linha de zaga furou! ${keyOppName}, do ${opponent.shortName}, invade a sua grande área completamente livre e acelera cara a cara com você! Decisão de milésimos de segundo!`,
      options: [
        {
          id: 'opt1',
          label: `Sair abafando rápido em X nos pés de ${keyOppName}!`,
          description: 'Encolher o ângulo de finalização atacando a bola no mano a mano.',
          actionType: 'posicionamento',
          primaryStat: 'oneOnOne',
          secondaryStat: 'bravery',
          risk: 'alto',
          contextFit: 'ideal',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Sair no timing exato fecha 80% do gol no mano a mano.',
          successImpact: 'great_play',
          successNarrative: `PAREDÃO NO MANO A MANO! Você saiu gigante em X nos pés de ${keyOppName} e abafou o gol feito!`,
          failureNarrative: `${keyOppName} deu um toque sutil na saída e tirou da sua luva para marcar!`
        },
        {
          id: 'opt2',
          label: 'Aguardar no risco da pequena área e reagir na batida à queima-roupa',
          description: 'Não dar o bote antes da hora e confiar no reflexo puro.',
          actionType: 'posicionamento',
          primaryStat: 'reflexes',
          secondaryStat: 'positioning',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Manter a base equilibrada evita tomar cobertura.',
          successImpact: 'great_play',
          successNarrative: `REFLEXO DE GATO! À queima-roupa, você espalmou a bomba de ${keyOppName} para escanteio!`,
          failureNarrative: `${keyOppName} soltou uma bomba seca no canto sem chance de defesa!`
        },
        {
          id: 'opt3',
          label: 'Dar dois passos à frente fintando o mergulho para forçar erro no ângulo',
          description: 'Induzir o atacante a chutar para o lado já coberto pelo seu corpo.',
          actionType: 'posicionamento',
          primaryStat: 'positioning',
          secondaryStat: 'oneOnOne',
          risk: 'medio',
          contextFit: 'oportuna',
          tacticalInsight: 'Posicionamento fechado obriga o atacante a arriscar o ângulo mínimo.',
          successImpact: 'great_play',
          successNarrative: `LEITURA DE GIGANTE! ${keyOppName} perdeu o ângulo e parou em você na pequena área!`,
          failureNarrative: `${keyOppName} encontrou uma brecha mínima no canto oposto e converteu!`
        },
        {
          id: 'opt4',
          label: 'Atirar o corpo de cabeça na trava da bola dividida!',
          description: 'Bravura máxima para abafar antes que o pé arme o chute.',
          actionType: 'posicionamento',
          primaryStat: 'bravery',
          secondaryStat: 'oneOnOne',
          risk: 'alto',
          contextFit: 'oportuna',
          tacticalInsight: 'Sacrifício corajoso desarma atacantes que adiantam demais a passada.',
          successImpact: 'great_play',
          successNarrative: `CORAGEM ABSURDA! Você mergulhou nos pés de ${keyOppName} e travou a bola com segurança!`,
          failureNarrative: `${keyOppName} antecipou a cavadinha por cima do seu mergulho e marcou!`
        }
      ]
    })
  },
  {
    key: 'gk_long_range_top_corner',
    zones: ['defensive_box'],
    possessions: ['away'],
    onlyPositions: ['GOL'],
    build: ({ opponent, keyOppName }) => ({
      contextTitle: 'Bomba de Fora da Área · Chute Venenoso no Ângulo',
      situationText: `${keyOppName} limpa o volante na intermediária e solta um foguete de rara felicidade buscando o seu ângulo superior! A bola faz curva fechada em alta velocidade!`,
      options: [
        {
          id: 'opt1',
          label: 'Saltar de mão trocada buscando a bola exatamente na forquilha!',
          description: 'Voo plástico e alcance máximo no canto alto do gol.',
          actionType: 'posicionamento',
          primaryStat: 'reflexes',
          secondaryStat: 'aerialReach',
          risk: 'alto',
          contextFit: 'ideal',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Mão trocada amplia o alcance nos chutes colocados no ângulo.',
          successImpact: 'great_play',
          successNarrative: `DEFESA DE PLACA NO ÂNGULO! Mão trocada cirúrgica para tirar o golaço de ${keyOppName}!`,
          failureNarrative: `A bola de ${keyOppName} entrou no ângulo do seu gol, impossível de alcançar!`
        },
        {
          id: 'opt2',
          label: 'Ajustar a passada lateral rápida e encaixar firme no peito!',
          description: 'Privilegiar o encaixe seguro para não dar rebote dentro da área.',
          actionType: 'posicionamento',
          primaryStat: 'handling',
          secondaryStat: 'positioning',
          risk: 'baixo',
          contextFit: 'oportuna',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Encaixe limpo mata o ataque e impede segundo chute no rebote.',
          successImpact: 'great_play',
          successNarrative: `SEGURANÇA DE MONSTRO! Você acompanhou a curva e encaixou o foguete de ${keyOppName} sem dar rebote!`,
          failureNarrative: 'A bola desviou no último segundo na grama e morreu no fundo da rede!'
        },
        {
          id: 'opt3',
          label: 'Espalmar forte para a linha lateral longe da zona do centroavante',
          description: 'Desviar lateralmente com precisão em bola que quica na frente.',
          actionType: 'posicionamento',
          primaryStat: 'agility',
          secondaryStat: 'handling',
          risk: 'medio',
          contextFit: 'oportuna',
          tacticalInsight: 'Espalmar para o lado evita rebotes mortais na boca da pequena área.',
          successImpact: 'great_play',
          successNarrative: `ESCOLA DE GOLEIROS! Salto ágil e tapa firme jogando o perigo bem longe da pequena área!`,
          failureNarrative: 'O chute entrou rápido rente à trave antes que você completasse o salto!'
        },
        {
          id: 'opt4',
          label: 'Antecipar o ângulo fechado e cobrir o canto curto do goleiro',
          description: 'Leitura tática da perna dominante para não tomar gol defensável.',
          actionType: 'posicionamento',
          primaryStat: 'positioning',
          secondaryStat: 'reflexes',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Posicionamento corrige a necessidade de milagres em bolas defensáveis.',
          successImpact: 'great_play',
          successNarrative: `FECHOU O GOL! Já estava posicionado no canto exato e segurou firme a batida de ${keyOppName}!`,
          failureNarrative: `${keyOppName} acertou o canto oposto com efeito impossível!`
        }
      ]
    })
  },
  {
    key: 'gk_corner_aerial_command',
    zones: ['defensive_box'],
    possessions: ['away'],
    onlyPositions: ['GOL'],
    build: ({ opponent, keyOppName }) => ({
      contextTitle: 'Blitz Aérea na Pequena Área · Escanteio Fechado',
      situationText: `Escanteio venenoso cobrado fechado no coração da sua pequena área pelo ${opponent.shortName}! Três zagueiros rivais e ${keyOppName} sobem no bolo buscando o desvio mortal!`,
      options: [
        {
          id: 'opt1',
          label: 'Sair dominante no ponto mais alto e encaixar a bola no ar!',
          description: 'Cortar o cruzamento no tempo exato gritando "Minha!" para a zaga.',
          actionType: 'posicionamento',
          primaryStat: 'aerialReach',
          secondaryStat: 'handling',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Goleiro que domina a pequena área desarma metade das bolas paradas rivais.',
          successImpact: 'great_play',
          successNarrative: `SOBERANO PELO ALTO! Você subiu acima de todo mundo e encaixou a bola com autoridade de xerife!`,
          failureNarrative: `O cruzamento passou pela ponta dos seus dedos e ${keyOppName} testou para o gol!`
        },
        {
          id: 'opt2',
          label: 'Sair de soco firme afastando o perigo da pequena área!',
          description: 'Decisão segura no meio do bolo congestionado com chuva/contato.',
          actionType: 'posicionamento',
          primaryStat: 'aerialReach',
          secondaryStat: 'bravery',
          risk: 'baixo',
          contextFit: 'oportuna',
          synergyArchetypes: ['all'],
          tacticalInsight: 'No tráfego pesado da pequena área, o soco firme evita soltar a bola.',
          successImpact: 'great_play',
          successNarrative: `SOCO DE AÇO! Você cortou a pequena área e tirou a bola da zona mortal sob aplausos!`,
          failureNarrative: `${keyOppName} ganhou a disputa na frente do bolo e desviou para a rede!`
        },
        {
          id: 'opt3',
          label: 'Ficar sob a trave esperando a cabeçada à queima-roupa para espalmar',
          description: 'Se não dá para sair no bolo, proteger a linha do gol no reflexo puro.',
          actionType: 'posicionamento',
          primaryStat: 'reflexes',
          secondaryStat: 'positioning',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Permanecer na linha permite reagir às cabeçadas desviadas no primeiro pau.',
          successImpact: 'great_play',
          successNarrative: `QUE DEFESA À QUEIMA-ROUPA! ${keyOppName} testou forte no canto e você tirou em cima da linha!`,
          failureNarrative: 'A cabeçada picada no chão morreu no cantinho sem tempo de recuperação!'
        },
        {
          id: 'opt4',
          label: `Organizar os encaixes da marcação e cobrir a segunda trave`,
          description: 'Ajustar os zagueiros pelo grito para matar o lance antes do chute.',
          actionType: 'posicionamento',
          primaryStat: 'positioning',
          secondaryStat: 'concentration',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Comando vocal organiza as coberturas da bola parada defensiva.',
          successImpact: 'great_play',
          successNarrative: `COMANDO DE ÁREA! Seu grito ajustou a marcação no primeiro pau e o perigo foi neutralizado!`,
          failureNarrative: 'A zaga vacilou na cobertura da segunda trave e o lance acabou em gol rival!'
        }
      ]
    })
  },
  {
    key: 'gk_free_kick_wall_save',
    zones: ['defensive_box'],
    possessions: ['away'],
    onlyPositions: ['GOL'],
    build: ({ opponent, keyOppName }) => ({
      contextTitle: 'Falta Perigosa Contra · Barreira Montada na Meia-Lua',
      situationText: `Falta perigosíssima na meia-lua para o ${opponent.shortName}! ${keyOppName} respira fundo com a bola a poucos passos da área. Você alinha a barreira e se prepara para o veneno!`,
      options: [
        {
          id: 'opt1',
          label: 'Deixar a barreira cobrindo o canto curto e voar no canto do goleiro!',
          description: 'Leitura posicional exata para não tomar gol no seu próprio canto.',
          actionType: 'posicionamento',
          primaryStat: 'positioning',
          secondaryStat: 'reflexes',
          risk: 'medio',
          contextFit: 'ideal',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Acertar a barreira evita dar passo falso e permite chegar nos chutes por cima.',
          successImpact: 'great_play',
          successNarrative: `VOO ESPETACULAR! ${keyOppName} bateu com veneno por cima da barreira e você buscou no ângulo!`,
          failureNarrative: `${keyOppName} acertou curva cirúrgica na gaveta sem chance de defesa!`
        },
        {
          id: 'opt2',
          label: 'Ler a batida colocada e buscar na extensão máxima no ângulo oposto!',
          description: 'Impulso explosivo e alcance aéreo sobre a barreira.',
          actionType: 'posicionamento',
          primaryStat: 'aerialReach',
          secondaryStat: 'reflexes',
          risk: 'alto',
          contextFit: 'oportuna',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Alcance aéreo é decisivo nas cobranças com curva sobre a barreira.',
          successImpact: 'great_play',
          successNarrative: `PONTA DOS DEDOS MILAGROSA! Você voou inteiro para tirar a cobrança do ângulo!`,
          failureNarrative: 'A bola tocou na rede exatamente onde a coruja dorme!'
        },
        {
          id: 'opt3',
          label: 'Ficar alerta para chute forte rasteiro se a barreira abrir!',
          description: 'Reflexo baixo e concentração contra desvios no meio da barreira.',
          actionType: 'posicionamento',
          primaryStat: 'anticipation',
          secondaryStat: 'reflexes',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Antecipação evita ser surpreendido por cobrança rasteira sob o salto.',
          successImpact: 'great_play',
          successNarrative: `OLHO DE ÁGUIA! Você leu o chute rasteiro por baixo da barreira e encaixou no chão!`,
          failureNarrative: 'O desvio no meio da barreira matou sua passada e a bola entrou no cantinho!'
        },
        {
          id: 'opt4',
          label: 'Cobrar firme mais um homem na barreira antes do apito!',
          description: 'Comandar o posicionamento defensivo para fechar completamente o ângulo.',
          actionType: 'posicionamento',
          primaryStat: 'concentration',
          secondaryStat: 'positioning',
          risk: 'baixo',
          contextFit: 'cautelosa',
          tacticalInsight: 'Barreira bem montada reduz drasticamente o alvo do cobrador.',
          successImpact: 'great_play',
          successNarrative: `MURALHA MONTADA! A falta explodiu direto na barreira que você posicionou!`,
          failureNarrative: `${keyOppName} achou brecha mínima entre os ombros da barreira e converteu!`
        }
      ]
    })
  },
  {
    key: 'gk_buildup_counter_launch',
    zones: ['defensive_box'],
    possessions: ['home'],
    onlyPositions: ['GOL'],
    build: ({ opponent, keyOppName, strikerName, keyMateName }) => ({
      contextTitle: 'Saída de Gol & Reposição Rápida · Pressão Rival',
      situationText: `Você acabou de encaixar a bola na sua área com o ${opponent.shortName} todo adiantado! ${strikerName} dispara livre no meio-campo pedindo o lançamento longo enquanto ${keyOppName} aperta sua saída.`,
      options: [
        {
          id: 'opt1',
          label: `Lançamento longo cirúrgico em profundidade para ${strikerName}!`,
          description: 'Reposição de primeira de goleiro-líbero puxando o contra-ataque mortal!',
          actionType: 'passe',
          primaryStat: 'passing',
          secondaryStat: 'vision',
          risk: 'alto',
          contextFit: 'ideal',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Reposição rápida pega toda a linha defensiva adversária fora do lugar.',
          successImpact: 'assist',
          successNarrative: `ASSISTÊNCIA DE GOLEIRO-LÍBERO! Lançamento milimétrico nas costas da zaga deixando ${strikerName} na cara do gol!`,
          failureNarrative: 'O lançamento saiu um pouco comprido e o goleiro rival chegou antes para cortar!'
        },
        {
          id: 'opt2',
          label: `Passe curto frio com os pés para ${keyMateName} quebrar a pressão`,
          description: 'Qualidade na saída de bola sob marcação alta do centroavante.',
          actionType: 'passe',
          primaryStat: 'firstTouch',
          secondaryStat: 'passing',
          risk: 'medio',
          contextFit: 'oportuna',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Atrair o atacante antes do passe curto libera todo o corredor do meio.',
          successImpact: 'great_play',
          successNarrative: `CLASSE DE GOLEIRO MODERNO! Você limpou a pressão de ${keyOppName} e ligou ${keyMateName} limpo!`,
          failureNarrative: `${keyOppName} fechou o ângulo do passe curto e forçou o chutão para a lateral!`
        },
        {
          id: 'opt3',
          label: 'Segurar a bola nos braços, acalmar o time e organizar a respiração',
          description: 'Esfriar a pressão adversária quando o time precisa de fôlego.',
          actionType: 'retencao',
          primaryStat: 'composure',
          secondaryStat: 'concentration',
          risk: 'baixo',
          contextFit: 'cautelosa',
          synergyArchetypes: ['all'],
          tacticalInsight: 'Controle emocional do goleiro dita o ritmo da equipe nos momentos quentes.',
          successImpact: 'great_play',
          successNarrative: 'Cabeça fria de camisa 1! Você esfriou a blitz rival e devolveu calma à defesa!',
          failureNarrative: 'O árbitro cobrou pressa na reposição e o time saiu um pouco travado!'
        },
        {
          id: 'opt4',
          label: 'Fazer cera inteligente protegendo a área após queda segura',
          description: 'Ganhar segundos preciosos e quebrar o embalo ofensivo do rival.',
          actionType: 'catimba',
          primaryStat: 'composure',
          secondaryStat: 'physical',
          risk: 'medio',
          contextFit: 'oportuna',
          tacticalInsight: 'Gerir o relógio debaixo das traves desarma a pressão psicológica rival.',
          successImpact: 'great_play',
          successNarrative: 'Malandragem pura na meta! Você esfriou o jogo e tirou o ímpeto do adversário!',
          failureNarrative: 'O árbitro deu advertência verbal exigindo reposição imediata!'
        }
      ]
    })
  }
];

function selectScenario(
  zoneId: PitchZoneId,
  possession: 'home' | 'away',
  playerPos: Position,
  usedScenarioKeys: Set<string>,
  recentGlobal: Set<string>,
  triggerCtx: { minute: number; player: PlayerProfile; scoreBefore: { home: number; away: number } }
): ZoneScenarioBlueprint {
  const passesTrigger = (s: ZoneScenarioBlueprint) =>
    (!s.canTrigger || s.canTrigger(triggerCtx)) &&
    !s.excludePositions?.includes(playerPos) &&
    (!s.onlyPositions || s.onlyPositions.includes(playerPos)) &&
    (playerPos !== 'GOL' || Boolean(s.onlyPositions?.includes('GOL')));

  const exactZonePoss = ZONE_SCENARIOS.filter(
    s => s.zones.includes(zoneId) && s.possessions.includes(possession) && passesTrigger(s)
  );

  const pickWithPreference = (list: ZoneScenarioBlueprint[]): ZoneScenarioBlueprint => {
    const posPreferred = list.filter(s => s.preferredPositions?.includes(playerPos));
    const pool = posPreferred.length > 0 && Math.random() < 0.7 ? posPreferred : list;
    return pool[Math.floor(Math.random() * pool.length)];
  };

  const t1 = exactZonePoss.filter(s => !usedScenarioKeys.has(s.key) && !recentGlobal.has(s.key));
  if (t1.length > 0) return pickWithPreference(t1);

  const t2 = exactZonePoss.filter(s => !usedScenarioKeys.has(s.key));
  if (t2.length > 0) return pickWithPreference(t2);

  // Nunca pular da zona defensiva para lances de área ofensiva
  const sameThirdAdjacent: Record<PitchZoneId, PitchZoneId[]> = {
    defensive_box: ['defensive_box', 'defensive_flank'],
    defensive_flank: ['defensive_flank', 'defensive_box', 'midfield_build'],
    midfield_build: ['midfield_build', 'midfield_center', 'midfield_flank', 'defensive_flank', 'defensive_box'],
    midfield_flank: ['midfield_flank', 'midfield_center', 'midfield_build'],
    midfield_center: ['midfield_center', 'midfield_build', 'midfield_flank'],
    attacking_flank: ['attacking_flank', 'attacking_box', 'midfield_center'],
    attacking_box: ['attacking_box', 'attacking_flank', 'midfield_center']
  };

  const allowedAdjacent = sameThirdAdjacent[zoneId] || [zoneId];
  const adjacentSamePoss = ZONE_SCENARIOS.filter(
    s => s.zones.some(z => allowedAdjacent.includes(z)) && s.possessions.includes(possession) && passesTrigger(s)
  );
  const t3 = adjacentSamePoss.filter(s => !usedScenarioKeys.has(s.key));
  if (t3.length > 0) return pickWithPreference(t3);

  const adjacentAnyPoss = ZONE_SCENARIOS.filter(
    s => s.zones.some(z => allowedAdjacent.includes(z)) && passesTrigger(s)
  );
  const t4 = adjacentAnyPoss.filter(s => !usedScenarioKeys.has(s.key));
  if (t4.length > 0) return pickWithPreference(t4);

  if (exactZonePoss.length > 0) return pickWithPreference(exactZonePoss);
  const eligibleAny = ZONE_SCENARIOS.filter(passesTrigger);
  return adjacentAnyPoss[0] || eligibleAny[0] || ZONE_SCENARIOS[0];
}

const CANONICAL_ZONE_COORDS: Record<PitchZoneId, { x: number; y: number }> = {
  defensive_box: { x: 14, y: 50 },
  defensive_flank: { x: 24, y: 18 },
  midfield_build: { x: 44, y: 50 },
  midfield_flank: { x: 52, y: 18 },
  midfield_center: { x: 60, y: 50 },
  attacking_flank: { x: 78, y: 18 },
  attacking_box: { x: 84, y: 50 }
};

function syncPitchStateToBlueprint(
  pitch: LivePitchState,
  blueprint: ZoneScenarioBlueprint
): LivePitchState {
  const zoneMatches = blueprint.zones.includes(pitch.zoneId);
  const possMatches = blueprint.possessions.includes(pitch.possession);
  if (zoneMatches && possMatches) return pitch;

  const targetZone = zoneMatches ? pitch.zoneId : blueprint.zones[0];
  const targetPossession = possMatches ? pitch.possession : blueprint.possessions[0];
  const baseCoords = CANONICAL_ZONE_COORDS[targetZone];
  const isFlankZone =
    targetZone === 'defensive_flank' || targetZone === 'midfield_flank' || targetZone === 'attacking_flank';
  const nextX = zoneMatches ? pitch.x : baseCoords.x;
  const nextY = zoneMatches
    ? pitch.y
    : isFlankZone && pitch.y > 50
    ? 100 - baseCoords.y
    : baseCoords.y;

  const reclassified = classifyBallZone(nextX, nextY, targetPossession);
  return {
    x: nextX,
    y: nextY,
    possession: targetPossession,
    zoneId: reclassified.zoneId,
    zoneLabel: reclassified.zoneLabel
  };
}

export function createZoneAwareMoment(
  player: PlayerProfile,
  opponent: Club,
  minute: number,
  currentScore: { home: number; away: number },
  usedScenarioKeys: Set<string>,
  pitchState?: LivePitchState,
  lineups?: { home?: MatchLineupPlayer[]; away?: MatchLineupPlayer[] }
): MatchDecisionMoment {
  const rawPitch =
    pitchState || {
      x: 52,
      y: 48,
      possession: 'home' as const,
      ...classifyBallZone(52, 48, 'home')
    };
  const preserveAttackingZone =
    Boolean(pitchState && pitchState.zoneId === 'attacking_box' && pitchState.possession === 'home');
  const initialPitch = preserveAttackingZone
    ? rawPitch
    : alignPitchStateForPositionDecision(rawPitch, player.position, minute, currentScore);

  const recentGlobal = new Set(getRecentGlobalScenarios());
  const blueprint = selectScenario(
    initialPitch.zoneId,
    initialPitch.possession,
    player.position,
    usedScenarioKeys,
    recentGlobal,
    { minute, player, scoreBefore: currentScore }
  );
  const effectivePitch = syncPitchStateToBlueprint(initialPitch, blueprint);

  usedScenarioKeys.add(blueprint.key);
  rememberGlobalScenario(blueprint.key);

  const awayRealPool = opponent.squad || [];
  let preferredOppPos: Position[] = ['ZAG', 'VOL', 'MC'];
  if (effectivePitch.zoneId === 'defensive_flank') preferredOppPos = ['PE', 'PD', 'LE', 'LD'];
  else if (effectivePitch.zoneId === 'defensive_box') preferredOppPos = ['CA', 'PE', 'PD', 'MEI'];
  else if (player.position === 'ZAG' && !effectivePitch.zoneId.includes('attacking')) preferredOppPos = ['CA', 'PE', 'PD', 'MEI'];
  else if (effectivePitch.zoneId === 'attacking_flank') preferredOppPos = ['LE', 'LD', 'ZAG'];
  else if (effectivePitch.zoneId === 'attacking_box') preferredOppPos = ['ZAG', 'GOL', 'VOL'];

  const oppFromLineup = pickBestActor(lineups?.away, preferredOppPos, `craque do ${opponent.shortName}`);
  const hasAwayLineup = Boolean(lineups?.away?.some(p => !p.isSubstituted && p.position !== 'GOL'));
  const oppReal: RealPlayer | undefined = hasAwayLineup
    ? awayRealPool.find(p => p.name === oppFromLineup.name)
    : awayRealPool.find(p => p.name === oppFromLineup.name) ||
      awayRealPool.find(p => preferredOppPos.includes(p.position)) ||
      awayRealPool[0];

  const keyOppName = hasAwayLineup ? oppFromLineup.name : oppReal ? oppReal.name : oppFromLineup.name;

  const mateActor = pickBestActor(
    lineups?.home,
    effectivePitch.zoneId.includes('attacking') ? ['MEI', 'MC', 'PE', 'PD', 'CA'] : ['VOL', 'MC', 'ZAG'],
    'seu companheiro',
    player.surname || player.name
  );
  const strikerActor = pickBestActor(
    lineups?.home,
    ['CA', 'PE', 'PD', 'MEI'],
    'seu centroavante',
    player.surname || player.name
  );
  const keeperActor = pickBestActor(lineups?.home, ['GOL'], 'seu goleiro');
  const activeAwayGk = (lineups?.away || []).find(p => !p.isSubstituted && p.position === 'GOL');
  const oppKeeperName =
    activeAwayGk?.name ||
    opponent.squad?.find(p => p.position === 'GOL')?.name ||
    `goleiro do ${opponent.shortName}`;

  const built = blueprint.build({
    player,
    opponent,
    minute,
    scoreBefore: currentScore,
    pitchState: effectivePitch,
    keyOppName,
    keyMateName: mateActor.name,
    strikerName: strikerActor.name,
    keeperName: keeperActor.name,
    oppKeeperName,
    isGK: player.position === 'GOL'
  });

  return {
    id: `moment_${minute}_${Math.random().toString(36).slice(2, 7)}`,
    minute,
    contextTitle: built.contextTitle,
    scoreBefore: { ...currentScore },
    situationText: built.situationText,
    keyOpponentPlayer: oppReal,
    options: built.options,
    zoneId: effectivePitch.zoneId,
    zoneLabel: effectivePitch.zoneLabel,
    ballCoords: { x: effectivePitch.x, y: effectivePitch.y },
    possession: effectivePitch.possession
  };
}
