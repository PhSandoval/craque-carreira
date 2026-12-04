import {
  Club,
  MatchDecisionMoment,
  MatchDecisionOption,
  MatchLineupPlayer,
  PlayerProfile,
} from '../types';
import { isDefensiveMatchOption, type DecisionResolutionResult } from './matchSimulator';

export interface PitchKeyframe {
  phaseLabel: string; // Ex.: 'Construção', 'Execução', 'Desfecho'
  caption: string;
  ball: { x: number; y: number };
  playerPos: { x: number; y: number };
  allyPos?: { x: number; y: number; name?: string };
  opponentPos?: { x: number; y: number; name?: string };
  trailFrom?: { x: number; y: number };
  trailStyle?: 'pass' | 'shot' | 'dribble' | 'cross' | 'tackle';
  flash?: 'none' | 'goal' | 'save' | 'miss' | 'tackle' | 'card';
}

export interface MomentFieldContext {
  zoneLabel: string;
  playerCoords: { x: number; y: number };
  allyCoords: { x: number; y: number; name: string };
  opponentCoords: { x: number; y: number; name: string };
  gkName: string;
  atmosphere: string;
}

export interface ImmersivePlayBreakdown {
  badge: string;
  tone: 'emerald' | 'sky' | 'amber' | 'rose';
  cleanTitle: string;
  zoneLabel: string;
  crowdPulse: string;
  steps: Array<{ label: string; text: string }>;
  sidelineReaction: { speaker: string; quote: string };
  keyframes: PitchKeyframe[];
  isAINarrated?: boolean;
}

function lastName(fullName?: string): string {
  if (!fullName) return '';
  const parts = fullName.trim().split(/\s+/);
  return parts[parts.length - 1] || fullName;
}

/**
 * Remove colchetes internos como [GOL!], [CATIMBA & RELÓGIO], [BLOQUEADO], etc., deixando texto limpo de transmissão.
 */
export function stripBracketTags(raw = ''): string {
  return String(raw)
    .replace(/\[[A-Z0-9À-ÖØ-Þ][A-Z0-9À-ÖØ-Þ\s&\/!:\-]{1,45}\]\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getMomentFieldContext(
  moment: MatchDecisionMoment,
  player: PlayerProfile,
  opponent: Club,
  playerClub: Club,
  homeLineup: MatchLineupPlayer[],
  awayLineup: MatchLineupPlayer[],
  score: { home: number; away: number }
): MomentFieldContext {
  const combined = `${moment.contextTitle || ''} ${moment.situationText || ''}`.toLowerCase();

  let zoneLabel = moment.zoneLabel || 'Terço Final · Armação';
  let playerCoords = { x: 68, y: 50 };
  let allyCoordsBase = { x: 54, y: 34 };
  let oppCoordsBase = { x: 78, y: 48 };

  if (moment.ballCoords) {
    const bx = Math.max(8, Math.min(92, moment.ballCoords.x));
    const by = Math.max(10, Math.min(90, moment.ballCoords.y));
    const clampY = (y: number) => Math.max(10, Math.min(90, y));
    const clampX = (x: number) => Math.max(8, Math.min(92, x));

    if (moment.possession === 'away') {
      // Marcando a bola do adversário
      playerCoords = { x: clampX(bx - 5), y: clampY(by + (by < 50 ? 5 : -5)) };
      allyCoordsBase = { x: clampX(bx - 12), y: clampY(50 + (by - 50) * 0.35) };
      oppCoordsBase = { x: bx, y: by };
    } else {
      // Com a posse no setor real da bola
      playerCoords = { x: bx, y: by };
      allyCoordsBase = {
        x: clampX(bx >= 68 ? bx + 6 : bx + 12),
        y: clampY(by < 45 ? by + 24 : by - 24)
      };
      oppCoordsBase = { x: clampX(bx + 7), y: clampY(by + (by < 50 ? 4 : -4)) };
    }
  } else if (/(bandeirinha|escanteio|linha de fundo|ponta|cruzamento|beira do campo)/i.test(combined)) {
    zoneLabel = /bandeirinha|escanteio/i.test(combined) ? 'Bandeirinha de Escanteio' : 'Corredor Lateral · Ataque';
    playerCoords = /bandeirinha|escanteio/i.test(combined) ? { x: 86, y: 18 } : { x: 78, y: 80 };
    allyCoordsBase = { x: 78, y: 46 };
    oppCoordsBase = /bandeirinha|escanteio/i.test(combined) ? { x: 82, y: 24 } : { x: 82, y: 72 };
  } else if (/(falta|barreira|cobran[cç]a frontal)/i.test(combined)) {
    zoneLabel = 'Entrada da Área · Bola Parada';
    playerCoords = { x: 74, y: 42 };
    allyCoordsBase = { x: 70, y: 60 };
    oppCoordsBase = { x: 83, y: 45 };
  } else if (/(contra-ataque|velocidade|campo aberto|arrancada)/i.test(combined)) {
    zoneLabel = 'Transição Rápida · Campo Aberto';
    playerCoords = { x: 64, y: 48 };
    allyCoordsBase = { x: 52, y: 32 };
    oppCoordsBase = { x: 74, y: 52 };
  } else if (/(dentro da [áa]rea|rebote|cara do gol|acr[ée]scimos|pequena [áa]rea)/i.test(combined)) {
    zoneLabel = 'Dentro da Grande Área';
    playerCoords = { x: 82, y: 50 };
    allyCoordsBase = { x: 72, y: 28 };
    oppCoordsBase = { x: 87, y: 48 };
  } else if (/(contra-golpe|desarme|roubar|volante|zaga|dividida)/i.test(combined)) {
    zoneLabel = 'Campo Defensivo · Combate';
    playerCoords = { x: 34, y: 52 };
    allyCoordsBase = { x: 24, y: 44 };
    oppCoordsBase = { x: 40, y: 50 };
  } else if (/(torcida|arquibancada|lateral)/i.test(combined)) {
    zoneLabel = 'Linha Lateral · Caldeirão';
    playerCoords = { x: 60, y: 86 };
    allyCoordsBase = { x: 68, y: 62 };
    oppCoordsBase = { x: 66, y: 74 };
  }

  const allies = homeLineup.filter(p => !p.isSubstituted && !p.isUserPlayer && p.position !== 'GOL');
  const preferredAlly =
    allies.find(p => ['MEI', 'MC', 'CA', 'PD', 'PE'].includes(p.position)) ||
    allies[0];

  const rivals = awayLineup.filter(p => !p.isSubstituted && p.position !== 'GOL');
  const keyOppNeedle = moment.keyOpponentPlayer?.name?.trim().toLowerCase() || '';
  const marker =
    (keyOppNeedle
      ? rivals.find(p => p.name.toLowerCase() === keyOppNeedle) ||
        rivals.find(p => p.name.toLowerCase().includes(keyOppNeedle) || keyOppNeedle.includes(p.name.toLowerCase()))
      : undefined) ||
    (player.position === 'GOL'
      ? rivals.find(p => ['CA', 'PE', 'PD', 'MEI'].includes(p.position)) || rivals[0]
      : rivals.find(p => ['ZAG', 'VOL', 'LD', 'LE'].includes(p.position)) || rivals[0]);
  const oppGk =
    awayLineup.find(p => !p.isSubstituted && p.position === 'GOL') ||
    awayLineup.find(p => p.position === 'GOL') ||
    opponent.squad?.find(p => p.position === 'GOL');

  if (player.position === 'GOL') {
    zoneLabel =
      moment.possession === 'home'
        ? 'Sua Área · Reposição e Saída com os Pés'
        : 'Sua Grande Área · Debaixo das Traves';
    playerCoords = { x: 11, y: 50 };
    oppCoordsBase = { x: 24, y: 48 };
    allyCoordsBase = { x: 20, y: 34 };
  }

  const stadium = playerClub.stadium || 'Estádio';
  const diff = score.home - score.away;
  let atmosphere = `${stadium} em ebulição`;
  if (moment.minute >= 75 && diff === 0) {
    atmosphere = `Tensão máxima no ${stadium}`;
  } else if (moment.minute >= 75 && diff < 0) {
    atmosphere = `Pressão desesperada no ${stadium}`;
  } else if (diff > 0 && moment.minute >= 70) {
    atmosphere = `${stadium} empurra o time`;
  }

  return {
    zoneLabel,
    playerCoords,
    allyCoords: {
      ...allyCoordsBase,
      name: lastName(preferredAlly?.name) || lastName(player.currentClub) || 'Companheiro',
    },
    opponentCoords: {
      ...oppCoordsBase,
      name: marker?.name || 'Marcador',
    },
    gkName: oppGk?.name || 'Goleiro rival',
    atmosphere,
  };
}

function clampCoord(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function pickVariant<T>(items: T[], seed: number): T {
  return items[Math.abs(seed) % items.length];
}

export function buildImmersivePlayBreakdown(params: {
  moment: MatchDecisionMoment;
  option: MatchDecisionOption;
  result: DecisionResolutionResult;
  player: PlayerProfile;
  playerClub: Club;
  opponent: Club;
  fieldCtx: MomentFieldContext;
  assisterName?: string;
  scorerName?: string;
  coachName: string;
}): ImmersivePlayBreakdown {
  const {
    moment,
    option,
    result,
    player,
    playerClub,
    opponent,
    fieldCtx,
    assisterName,
    scorerName,
    coachName,
  } = params;

  const stadium = playerClub.stadium || 'Estádio';
  const footStr = player.preferredFoot === 'Esquerda' ? 'esquerdo' : 'direito';
  const markerShort = lastName(fieldCtx.opponentCoords.name) || 'marcador';
  const gkShort = lastName(fieldCtx.gkName) || 'goleiro';
  const allyShort = lastName(assisterName || scorerName || fieldCtx.allyCoords.name) || 'Companheiro';
  const cleanResultText = stripBracketTags(result.text);
  const cleanMomentTitle = stripBracketTags(moment.contextTitle || 'Lance Decisivo');
  const pPos = fieldCtx.playerCoords;
  const oppPos = fieldCtx.opponentCoords;
  const allyPos = { x: fieldCtx.allyCoords.x, y: fieldCtx.allyCoords.y };
  const isDefensiveAction = isDefensiveMatchOption(option, moment);
  const narrationSeed = moment.minute * 31 + option.label.length * 7 + (player.surname?.length || 3);

  // 1. GOLAÇO DO USUÁRIO
  if (result.impact === 'goal') {
    const isSetPieceOrFirstTime = /(falta|p[eê]nalti|cabece|bomba|fora da [áa]rea|primeira|escanteio|voleio|bicicleta)/i.test(
      option.label
    );
    const buildText = assisterName
      ? pickVariant(
          [
            `${assisterName} encontrou espaço na entrelinha e serviu na medida para você atacar em ${fieldCtx.zoneLabel.toLowerCase()}.`,
            `Jogada trabalhada: ${assisterName} clareou a defesa do ${opponent.shortName} e deixou a bola limpa para você definir.`,
            `${assisterName} percebeu sua movimentação em ${fieldCtx.zoneLabel.toLowerCase()} e colocou você de frente para o gol.`,
            `Abertura cirúrgica de ${assisterName} quebrando a marcação e acionando você na zona decisiva.`
          ],
          narrationSeed
        )
      : pickVariant(
          [
            `Você atacou o espaço vazio em ${fieldCtx.zoneLabel.toLowerCase()} e ficou em condições de definir diante da zaga do ${opponent.shortName}.`,
            `Leitura rápida em ${fieldCtx.zoneLabel.toLowerCase()}: você se desmarcou de ${fieldCtx.opponentCoords.name} e pediu no tempo certo.`,
            `Em ${fieldCtx.zoneLabel.toLowerCase()}, você ganhou a frente da marcação e abriu janela clara para finalizar.`,
            `Você sentiu a brecha no sistema defensivo do ${opponent.shortName} e partiu para a definição aos ${moment.minute}'.`
          ],
          narrationSeed
        );

    const actionText = isSetPieceOrFirstTime
      ? pickVariant(
          [
            `Com frieza absoluta, executou "${option.label}" sem dar chance de reação a ${fieldCtx.opponentCoords.name}.`,
            `Você foi letal na definição: "${option.label}", acertando o tempo perfeito contra ${fieldCtx.gkName}.`,
            `Escolha cirúrgica ao aplicar "${option.label}" na hora em que o ${opponent.shortName} tentava fechar os espaços.`,
            `Execução limpa de "${option.label}", tirando totalmente de ${fieldCtx.gkName}.`
          ],
          narrationSeed + 1
        )
      : pickVariant(
          [
            `Sem hesitar, aplicou "${option.label}", deixando ${fieldCtx.opponentCoords.name} para trás antes de armar o pé ${footStr}.`,
            `Você limpou ${fieldCtx.opponentCoords.name} com "${option.label}" e bateu seco de pé ${footStr}.`,
            `Decisão corajosa: executou "${option.label}", superou a cobertura e finalizou firme.`,
            `Com personalidade, você encaixou "${option.label}" e colocou no canto longe de ${fieldCtx.gkName}.`
          ],
          narrationSeed + 1
        );

    const outcomeText =
      cleanResultText && /(gol|rede|gaveta|ângulo|goleiro|bola morreu|estufou)/i.test(cleanResultText)
        ? cleanResultText
        : `Finalização cirúrgica no canto de ${fieldCtx.gkName}! A bola morreu no fundo da rede e o ${stadium} veio abaixo aos ${moment.minute}'!`;

    const moveX = clampCoord(pPos.x + 10, 62, 89);
    const moveY = clampCoord(pPos.y > 50 ? pPos.y - 8 : pPos.y + 4, 24, 76);

    return {
      badge: 'GOOOOL!',
      tone: 'emerald',
      cleanTitle: pickVariant(
        [
          `Gol de ${player.surname} no ${stadium}`,
          `${player.surname} estufa as redes do ${opponent.shortName}!`,
          `Pintura de ${player.surname} aos ${moment.minute}'!`,
          `Frieza de craque: ${player.surname} marca!`
        ],
        narrationSeed + 2
      ),
      zoneLabel: fieldCtx.zoneLabel,
      crowdPulse: pickVariant(
        [
          `Torcida em êxtase total no ${stadium}`,
          `Explosão nas arquibancadas com ${player.surname}!`,
          `${stadium} vem abaixo aos ${moment.minute}'!`,
          `Grito ensurdecedor de gol no ${stadium}`
        ],
        narrationSeed + 3
      ),
      steps: [
        { label: 'Construção', text: buildText },
        { label: 'Sua Ação', text: actionText },
        { label: 'Desfecho', text: outcomeText },
      ],
      sidelineReaction: {
        speaker: `Téc. ${coachName}`,
        quote: pickVariant(
          [
            `"Isso que eu cobro no treino, ${player.surname}! Leitura rápida e frieza letal!"`,
            `"Decisão de gente grande, ${player.surname}! É isso que muda o jogo!"`,
            `"Bateu com convicção! Continua atacando esse espaço nas costas deles!"`,
            `"Golaço, ${player.surname}! Você sentiu o cheiro do gol e não perdoou!"`
          ],
          narrationSeed + 4
        ),
      },
      keyframes: [
        {
          phaseLabel: 'Construção',
          caption: assisterName
            ? `${lastName(assisterName)} aciona ${player.surname} na zona ofensiva`
            : `${player.surname} domina sob pressão de ${markerShort}`,
          ball: { x: pPos.x, y: pPos.y },
          playerPos: { x: pPos.x, y: pPos.y },
          allyPos: { x: allyPos.x, y: allyPos.y, name: allyShort },
          opponentPos: { x: oppPos.x, y: oppPos.y, name: markerShort },
          trailFrom: allyPos,
          trailStyle: 'pass',
          flash: 'none',
        },
        {
          phaseLabel: 'Sua Ação',
          caption: `${player.surname} limpa ${markerShort} e prepara o chute de pé ${footStr}`,
          ball: { x: moveX, y: moveY },
          playerPos: { x: moveX, y: moveY },
          allyPos: { x: allyPos.x + 6, y: allyPos.y, name: allyShort },
          opponentPos: { x: clampCoord(oppPos.x - 3, 55, 86), y: clampCoord(oppPos.y + 6, 20, 82), name: markerShort },
          trailFrom: pPos,
          trailStyle: 'dribble',
          flash: 'none',
        },
        {
          phaseLabel: 'Desfecho',
          caption: `GOOOOL! Bola no fundo da rede de ${gkShort}!`,
          ball: { x: 96, y: moveY < 50 ? 45 : 55 },
          playerPos: { x: moveX + 2, y: moveY },
          allyPos: { x: allyPos.x + 10, y: allyPos.y, name: allyShort },
          opponentPos: { x: oppPos.x, y: oppPos.y, name: markerShort },
          trailFrom: { x: moveX, y: moveY },
          trailStyle: 'shot',
          flash: 'goal',
        },
      ],
    };
  }

  // 2. ASSISTÊNCIA DO USUÁRIO
  if (result.impact === 'assist') {
    const finalScorer = scorerName || 'seu companheiro de ataque';
    const scorerShort = lastName(finalScorer) || 'Atacante';
    const isCross =
      option.actionType === 'cruzamento' || /cruzamento|trivela|segundo pau|al[cç]ar|levantar na [áa]rea/i.test(option.label);
    const isQuickFreeKick =
      option.actionType === 'malandragem' ||
      /(bola parada r[áa]pido|cobran[cç]a r[áa]pida|bater .*r[áa]pido)/i.test(`${option.label} ${cleanResultText}`);
    const alreadyDescribesFinish =
      Boolean(cleanResultText) &&
      (cleanResultText.toLowerCase().includes(finalScorer.toLowerCase()) ||
        cleanResultText.toLowerCase().includes(scorerShort.toLowerCase()) ||
        /\b(gol|golaço|golaco|rede|redes|empurrou|concluiu|fuzilou|guardou|estufou|caixa|marcador)\b/i.test(cleanResultText));

    const assistTitle = isQuickFreeKick
      ? `Cobrança rápida de ${player.surname} encontra ${scorerShort}`
      : isCross
      ? `Cruzamento perfeito de ${player.surname} para ${scorerShort}`
      : pickVariant(
          [
            `Passe milimétrico de ${player.surname} para ${scorerShort}`,
            `Visão de jogo de ${player.surname} deixa ${scorerShort} na cara do gol`,
            `Garçom em campo: ${player.surname} serve ${scorerShort}!`,
            `Assistência decisiva de ${player.surname} para ${scorerShort}`
          ],
          narrationSeed
        );

    const buildAssistText = isQuickFreeKick
      ? `Enquanto o ${opponent.shortName} ainda reclamava e ajustava a barreira, você notou ${finalScorer} disparando livre às costas de ${fieldCtx.opponentCoords.name}.`
      : isCross
      ? `Você ganhou espaço em ${fieldCtx.zoneLabel.toLowerCase()} e observou a chegada de ${finalScorer} atacando a área diante de ${fieldCtx.opponentCoords.name}.`
      : pickVariant(
          [
            `Você levantou a cabeça em ${fieldCtx.zoneLabel.toLowerCase()} e percebeu a infiltração de ${finalScorer} nas costas de ${fieldCtx.opponentCoords.name}.`,
            `Em ${fieldCtx.zoneLabel.toLowerCase()}, você atraiu ${fieldCtx.opponentCoords.name} e abriu o corredor para ${finalScorer} atacar o espaço.`,
            `Com leitura rápida no setor (${fieldCtx.zoneLabel.toLowerCase()}), você enxergou o facão de ${finalScorer} antes da cobertura rival.`,
            `${finalScorer} apontou o movimento em velocidade e você encontrou o tempo exato do passe frente a ${fieldCtx.opponentCoords.name}.`
          ],
          narrationSeed + 1
        );

    const actionAssistText = isQuickFreeKick
      ? `Sem esperar a recomposição, executou "${option.label}", pegando toda a zaga do ${opponent.shortName} desligada.`
      : isCross
      ? `Executou "${option.label}", colocando a bola na medida certa para a chegada do ataque.`
      : pickVariant(
          [
            `Executou "${option.label}", quebrando a linha defensiva do ${opponent.shortName} com precisão.`,
            `Com um toque refinado em "${option.label}", você fatiou a marcação e deixou o colega em condição clara.`,
            `Você escolheu "${option.label}" no segundo exato em que ${fieldCtx.opponentCoords.name} deu o bote errado.`,
            `Passe limpo ao aplicar "${option.label}", desmontando o bloco defensivo do ${opponent.shortName}.`
          ],
          narrationSeed + 2
        );

    const assistQuote = isQuickFreeKick
      ? `"Que malandragem genial, ${player.surname}! Você bateu antes de todo mundo!"`
      : pickVariant(
          [
            `"Que bola você me deu, ${player.surname}! Era só empurrar pro gol!"`,
            `"Passe açucarado, ${player.surname}! Você me deixou de frente com o goleiro!"`,
            `"Quando você olha pra frente assim, ${player.surname}, eu só preciso correr pro abraço!"`,
            `"Meia assistência dessa é gol praticamente feito, ${player.surname}!"`
          ],
          narrationSeed + 3
        );

    return {
      badge: 'ASSISTÊNCIA!',
      tone: 'emerald',
      cleanTitle: assistTitle,
      zoneLabel: fieldCtx.zoneLabel,
      crowdPulse: pickVariant(
        [
          `Aplausos de pé para a visão de ${player.surname}`,
          `Torcida reconhece o passe cirúrgico de ${player.surname}`,
          `Passe de maestro inflama o ${stadium}!`,
          `${stadium} ovaciona a assistência de ${player.surname}`
        ],
        narrationSeed + 4
      ),
      steps: [
        {
          label: 'Construção',
          text: buildAssistText,
        },
        {
          label: 'Sua Ação',
          text: actionAssistText,
        },
        {
          label: 'Desfecho',
          text: cleanResultText
            ? alreadyDescribesFinish
              ? cleanResultText
              : `${cleanResultText} ${finalScorer} concluiu com categoria na saída de ${fieldCtx.gkName}!`
            : `${finalScorer} recebeu limpo diante de ${fieldCtx.gkName} e estufou as redes! Gol e assistência na conta!`,
        },
      ],
      sidelineReaction: {
        speaker: `${scorerShort} (em campo)`,
        quote: assistQuote,
      },
      keyframes: [
        {
          phaseLabel: 'Construção',
          caption: `${player.surname} identifica a corrida de ${scorerShort}`,
          ball: { x: pPos.x, y: pPos.y },
          playerPos: { x: pPos.x, y: pPos.y },
          allyPos: { x: 76, y: 42, name: scorerShort },
          opponentPos: { x: oppPos.x, y: oppPos.y, name: markerShort },
          flash: 'none',
        },
        {
          phaseLabel: 'Sua Ação',
          caption: `Passe decisivo de ${player.surname} encontra ${scorerShort} livre`,
          ball: { x: 86, y: 46 },
          playerPos: { x: pPos.x, y: pPos.y },
          allyPos: { x: 86, y: 46, name: scorerShort },
          opponentPos: { x: clampCoord(oppPos.x - 4, 52, 85), y: 58, name: markerShort },
          trailFrom: pPos,
          trailStyle: isCross ? 'cross' : 'pass',
          flash: 'none',
        },
        {
          phaseLabel: 'Desfecho',
          caption: `GOOOOL! ${scorerShort} guarda após assistência de ${player.surname}!`,
          ball: { x: 96, y: 50 },
          playerPos: { x: pPos.x + 3, y: pPos.y },
          allyPos: { x: 88, y: 47, name: scorerShort },
          opponentPos: { x: oppPos.x, y: 58, name: markerShort },
          trailFrom: { x: 86, y: 46 },
          trailStyle: 'shot',
          flash: 'goal',
        },
      ],
    };
  }

  // 3. CARTÕES / DISCIPLINA / FALHAS / QUASE GOL
  if (!result.success || result.cardType === 'yellow' || result.cardType === 'red') {
    const isRed = result.cardType === 'red' || result.impact === 'red_card';
    const isYellow = result.cardType === 'yellow' || result.impact === 'yellow_card';
    const isGkConceded = player.position === 'GOL' && result.title.includes('GOL SOFRIDO');
    const isGkPostSaved = player.position === 'GOL' && result.title.includes('NA TRAVE');
    const isTeammateFreeKickFail =
      option.id === 'chain_vet_rebound' ||
      option.id === 'chain_vet_ensaiada' ||
      /(ceder a batida|pegar o rebote|sem sobra na [áa]rea|finaliza[çc][ãa]o dele explodiu na barreira)/i.test(
        `${option.label} ${cleanResultText}`
      );
    const isShotFail =
      !isDefensiveAction &&
      !isGkConceded &&
      !isGkPostSaved &&
      !isTeammateFreeKickFail &&
      (option.actionType === 'finalizacao' ||
        /(chutar|finalizar|voleio|bomba|bicicleta|cavadinha|por cobertura|chute colocado|chute cruzado|chute forte|cobran[çc]a de falta|cobran[çc]a direta|bater .* falta)/i.test(
          option.label
        ));
    const isDefensiveFail =
      !isRed && !isYellow && !isGkConceded && !isGkPostSaved && isDefensiveAction;
    const isNearMiss =
      isShotFail &&
      ((result.ratingDelta !== undefined && result.ratingDelta >= 0) ||
        (/quase o gol/i.test(result.title) && !/desperdi[cç]ada|isolou/i.test(result.title)));
    const isBadShotMiss = isShotFail && !isNearMiss;

    const badge = isRed
      ? 'EXPULSÃO!'
      : isYellow
      ? 'CARTÃO AMARELO'
      : isGkConceded
      ? 'GOL SOFRIDO'
      : isGkPostSaved
      ? 'NA TRAVE!'
      : isTeammateFreeKickFail
      ? /barreira/i.test(cleanResultText)
        ? 'COBRANÇA NA BARREIRA'
        : 'SEM REBOTE'
      : isDefensiveFail
      ? 'MARCAÇÃO SUPERADA'
      : isNearMiss
      ? 'QUASE O GOL!'
      : isBadShotMiss
      ? 'ISOLOU / PRA FORA'
      : option.actionType === 'passe' || option.actionType === 'cruzamento'
      ? 'PASSE INTERCEPTADO'
      : 'LANCE TRAVADO';

    const tone: ImmersivePlayBreakdown['tone'] = isRed || isBadShotMiss || isGkConceded ? 'rose' : 'amber';
    const cleanTitle = stripBracketTags(result.title) || badge;
    const stopX = isGkConceded
      ? 4
      : isGkPostSaved
      ? 7
      : isTeammateFreeKickFail
      ? 86
      : isDefensiveFail
      ? clampCoord(pPos.x - 8, 12, 42)
      : isBadShotMiss
      ? 96
      : isNearMiss
      ? 92
      : clampCoord(pPos.x + 7, 38, 86);
    const stopY = isGkConceded || isGkPostSaved
      ? 50
      : isTeammateFreeKickFail
      ? 46
      : isDefensiveFail
      ? clampCoord(pPos.y + (pPos.y < 50 ? 6 : -6), 22, 78)
      : isBadShotMiss
      ? pPos.y < 50
        ? 22
        : 78
      : isNearMiss
      ? 49
      : clampCoord(oppPos.y, 22, 78);

    return {
      badge,
      tone,
      cleanTitle,
      zoneLabel: fieldCtx.zoneLabel,
      crowdPulse: isRed
        ? `Clima tenso e protestos no ${stadium}`
        : isGkConceded
        ? `Silêncio sentido no ${stadium} após o gol do ${opponent.shortName}`
        : isGkPostSaved
        ? `Ufa! O ${stadium} respira aliviado com a bola na trave!`
        : isTeammateFreeKickFail
        ? `Lamento no ${stadium} — a cobrança não deu sobra na área`
        : isDefensiveFail
        ? `Tensão no ${stadium} com o avanço do ${opponent.shortName} na área`
        : isNearMiss
        ? `Quase! O ${stadium} levantou da cadeira!`
        : isBadShotMiss
        ? `Lamento no ${stadium} com a finalização desperdiçada`
        : `${opponent.shortName} fecha os espaços na marcação`,
      steps: [
        {
          label: 'Situação',
          text: isDefensiveAction
            ? `${cleanMomentTitle} em ${fieldCtx.zoneLabel.toLowerCase()}, com o ataque do ${opponent.shortName} pressionando a sua defesa.`
            : `${cleanMomentTitle} em ${fieldCtx.zoneLabel.toLowerCase()}, com ${fieldCtx.opponentCoords.name} fechando o espaço.`,
        },
        {
          label: 'Sua Ação',
          text: isTeammateFreeKickFail
            ? `Você respeitou a hierarquia ao escolher "${option.label}", ocupando a área caso a bola sobrasse viva.`
            : isDefensiveAction
            ? `Você tentou "${option.label}", buscando fechar o espaço e conter o avanço rival.`
            : `Você tentou "${option.label}", buscando surpreender a marcação rival.`,
        },
        {
          label: 'Desfecho',
          text: cleanResultText || `${fieldCtx.opponentCoords.name} conseguiu cortar no tempo exato e neutralizou a jogada.`,
        },
      ],
      sidelineReaction: {
        speaker: `Téc. ${coachName}`,
        quote: isRed
          ? `"Cabeça no lugar! Não dá pra perder jogador assim num momento decisivo!"`
          : isYellow
          ? `"Olho vivo agora, ${player.surname}, você já está pendurado em campo!"`
          : isGkConceded
          ? `"Levanta a cabeça, ${player.surname}! Esquece esse lance, goleiro tem que manter a mente fria pro resto do jogo!"`
          : isTeammateFreeKickFail
          ? `"Boa disciplina tática, ${player.surname}! Você se posicionou bem na área, faltou a bola sobrar viva."`
          : isDefensiveFail
          ? `"Atenção no 1x1, ${player.surname}! Fecha a perna boa e não dá espaço na entrada da área!"`
          : isBadShotMiss
          ? `"Calma na hora de bater, ${player.surname}! Capricha mais no corpo na próxima!"`
          : `"Boa leitura, continua pressionando que a próxima entra!"`,
      },
      keyframes: [
        {
          phaseLabel: 'Construção',
          caption: isTeammateFreeKickFail
            ? `${player.surname} deixa a cobrança com o colega e acompanha a jogada`
            : isDefensiveFail
            ? `${player.surname} fecha a marcação sobre o ataque do ${opponent.shortName}`
            : `${player.surname} recebe e encara ${markerShort}`,
          ball: { x: pPos.x, y: pPos.y },
          playerPos: { x: pPos.x, y: pPos.y },
          allyPos: { x: allyPos.x, y: allyPos.y, name: allyShort },
          opponentPos: { x: oppPos.x, y: oppPos.y, name: markerShort },
          flash: 'none',
        },
        {
          phaseLabel: 'Execução',
          caption: isGkConceded || isGkPostSaved
            ? `${markerShort} finaliza na área e ${player.surname} salta no lance`
            : isTeammateFreeKickFail
            ? `${player.surname} infiltra na área buscando o rebote`
            : isDefensiveFail
            ? `Ataque rival ameaça o corte enquanto ${player.surname} tenta fechar o ângulo`
            : isShotFail
            ? `Bomba de ${player.surname} em direção ao gol de ${gkShort}`
            : `${player.surname} tenta "${option.label}" diante da dobra rival`,
          ball: { x: clampCoord((pPos.x + stopX) / 2, 6, 88), y: clampCoord((pPos.y + stopY) / 2, 20, 80) },
          playerPos: { x: clampCoord(pPos.x + (player.position === 'GOL' || isDefensiveFail ? 0 : 3), 8, 86), y: pPos.y },
          allyPos: { x: allyPos.x, y: allyPos.y, name: allyShort },
          opponentPos: { x: stopX, y: stopY, name: markerShort },
          trailFrom: pPos,
          trailStyle: isTeammateFreeKickFail
            ? 'dribble'
            : isShotFail || isGkConceded || isGkPostSaved
            ? 'shot'
            : 'dribble',
          flash: 'none',
        },
        {
          phaseLabel: 'Desfecho',
          caption: isRed
            ? `Cartão vermelho mostrado ao vivo pelo árbitro!`
            : isYellow
            ? `Árbitro apita e aplica o cartão amarelo`
            : isGkConceded
            ? `${markerShort} supera ${player.surname} e marca para o ${opponent.shortName}!`
            : isGkPostSaved
            ? `A bola explode no travessão e sai pela linha de fundo!`
            : isTeammateFreeKickFail
            ? `A cobrança não gerou sobra na área e ${gkShort} controlou o lance`
            : isDefensiveFail
            ? `Atacante do ${opponent.shortName} escapa da marcação perto da área!`
            : isNearMiss
            ? `${gkShort} evita o gol por centímetros!`
            : isBadShotMiss
            ? `A finalização sai sem direção pela linha de fundo!`
            : `${markerShort} trava o lance e recupera`,
          ball: { x: stopX, y: stopY },
          playerPos: { x: clampCoord(pPos.x + (player.position === 'GOL' || isDefensiveFail ? 0 : 4), 8, 86), y: pPos.y },
          allyPos: { x: allyPos.x, y: allyPos.y, name: allyShort },
          opponentPos: { x: stopX, y: stopY, name: markerShort },
          trailFrom: pPos,
          trailStyle: isTeammateFreeKickFail || isDefensiveFail
            ? 'dribble'
            : isShotFail || isGkConceded || isGkPostSaved
            ? 'shot'
            : 'tackle',
          flash: isRed || isYellow ? 'card' : isNearMiss || isGkPostSaved ? 'save' : 'miss',
        },
      ],
    };
  }

  // 4. GRANDE JOGADA / DESARME / DRIBLE / LIDERANÇA / CATIMBA / CLIMA QUENTE
  const badgeMap: Record<string, string> = {
    clima_quente: 'CLIMA QUENTE',
    catimba: 'CATIMBA COPEIRA',
    reclamacao: 'PRESSÃO NO JUIZ',
    lideranca: 'VOZ DE COMANDO',
    great_play: option.actionType === 'desarme'
      ? 'DESARME LIMPO'
      : isDefensiveAction
      ? 'BLOQUEIO / MARCAÇÃO'
      : option.actionType === 'drible'
      ? 'DRIBLE DE GALA'
      : option.actionType === 'torcida'
      ? 'CALDEIRÃO ACESO'
      : 'LEITURA TÁTICA',
    neutral: 'LANCE CONTROLADO',
  };

  const isGkSaveSuccess =
    player.position === 'GOL' &&
    result.success &&
    result.impact === 'great_play' &&
    (/defesa|milagre|p[eê]nalti|parede|trav|espalma|soco|encaix/i.test(result.title) ||
      option.actionType === 'posicionamento');

  const isFoulWon =
    result.success &&
    (option.actionType === 'malandragem' ||
      /(cavar.*falta|forçar falta|falta frontal|cavar p[eê]nalti|infração conquistada)/i.test(
        `${option.label} ${result.title}`
      ));

  const badge = isGkSaveSuccess
    ? /p[eê]nalti/i.test(result.title)
      ? 'PÊNALTI DEFENDIDO!'
      : 'DEFESAÇA!'
    : isFoulWon
    ? /p[eê]nalti/i.test(`${option.label} ${result.title}`)
      ? 'PÊNALTI CAVADO!'
      : 'FALTA CAVADA!'
    : badgeMap[result.impact] || 'JOGADA DECISIVA';
  const cleanTitle = stripBracketTags(result.title) || badge;
  const isTackle = option.actionType === 'desarme' || option.actionType === 'dividida_firme' || isDefensiveAction;
  const advX = isGkSaveSuccess ? pPos.x : clampCoord(pPos.x + (isTackle ? 5 : 8), 26, 86);
  const advY = isGkSaveSuccess ? pPos.y : clampCoord(pPos.y + (pPos.y > 55 ? -6 : 5), 20, 82);

  return {
    badge,
    tone: result.impact === 'reclamacao' || result.impact === 'clima_quente' ? 'amber' : 'sky',
    cleanTitle,
    zoneLabel: fieldCtx.zoneLabel,
    crowdPulse: isFoulWon
      ? `Torcida aplaude a inteligência de ${player.surname} para ganhar a bola parada`
      : `Torcida vibra com a entrega de ${player.surname}`,
    steps: [
      {
        label: 'Situação',
        text: `${cleanMomentTitle} em ${fieldCtx.zoneLabel.toLowerCase()}, frente a ${fieldCtx.opponentCoords.name}.`,
      },
      {
        label: 'Sua Decisão',
        text: isFoulWon
          ? `Você protegeu a posse com o corpo ao tentar "${option.label}", induzindo ${fieldCtx.opponentCoords.name} ao contato.`
          : `Você escolheu "${option.label}", executando a jogada com inteligência e firmeza.`,
      },
      {
        label: 'Repercussão',
        text: cleanResultText || `Você manteve o ${playerClub.shortName} por cima no momento chave da partida.`,
      },
    ],
    sidelineReaction: {
      speaker: `Téc. ${coachName}`,
      quote:
        result.impact === 'lideranca' || result.impact === 'catimba'
          ? pickVariant(
              [
                `"Personalidade gigante, ${player.surname}! É assim que se ganha jogo grande!"`,
                `"Cabeça fria e liderança no momento certo, ${player.surname}!"`
              ],
              narrationSeed
            )
          : isFoulWon
          ? `"Boa proteção de corpo, ${player.surname}! Bola parada perigosa pra gente!"`
          : pickVariant(
              [
                `"Boa execução! Mantém a intensidade que o time está mandando no jogo!"`,
                `"Leitura inteligente, ${player.surname}! Segue acelerando quando tiver brecha!"`,
                `"Excelente escolha no lance! É exatamente isso que a equipe precisa!"`
              ],
              narrationSeed + 1
            ),
    },
    keyframes: [
      {
        phaseLabel: 'Situação',
        caption: `${player.surname} analisa o lance diante de ${markerShort}`,
        ball: { x: pPos.x, y: pPos.y },
        playerPos: { x: pPos.x, y: pPos.y },
        allyPos: { x: allyPos.x, y: allyPos.y, name: allyShort },
        opponentPos: { x: oppPos.x, y: oppPos.y, name: markerShort },
        flash: 'none',
      },
      {
        phaseLabel: 'Sua Decisão',
        caption: `${player.surname} executa "${option.label}"`,
        ball: { x: advX, y: advY },
        playerPos: { x: advX, y: advY },
        allyPos: { x: clampCoord(allyPos.x + 4, 18, 86), y: allyPos.y, name: allyShort },
        opponentPos: { x: oppPos.x, y: oppPos.y, name: markerShort },
        trailFrom: pPos,
        trailStyle: isTackle ? 'tackle' : option.actionType === 'drible' ? 'dribble' : 'pass',
        flash: isGkSaveSuccess ? 'save' : isTackle ? 'tackle' : 'none',
      },
      {
        phaseLabel: 'Repercussão',
        caption: cleanTitle,
        ball: { x: isGkSaveSuccess ? pPos.x + 2 : clampCoord(advX + 4, 24, 88), y: advY },
        playerPos: { x: advX, y: advY },
        allyPos: { x: clampCoord(allyPos.x + 8, 20, 88), y: allyPos.y, name: allyShort },
        opponentPos: { x: clampCoord(oppPos.x - 2, 24, 88), y: oppPos.y, name: markerShort },
        trailFrom: { x: advX, y: advY },
        trailStyle: 'pass',
        flash: isGkSaveSuccess ? 'save' : isTackle ? 'tackle' : 'none',
      },
    ],
  };
}

/**
 * Gera narração rica de como aconteceu cada gol simulado de companheiros ou adversários.
 */
export function buildAmbientGoalNarration(
  scorerName: string,
  assistName: string | undefined,
  gkName: string,
  clubShort: string,
  isUserTeam: boolean
): string {
  const cleanGk = gkName || 'o goleiro';
  if (assistName) {
    const templates = [
      `Gol do ${clubShort}! ${assistName} enfiou por trás da zaga e ${scorerName} tocou na saída de ${cleanGk}!`,
      `Gol do ${clubShort}! Cruzamento preciso de ${assistName} pela ponta e ${scorerName} subiu firme para estufar a rede!`,
      `Gol do ${clubShort}! Tabela rápida com ${assistName} na entrada da área e chute seco de ${scorerName} sem chance para ${cleanGk}!`,
    ];
    const idx = (scorerName.length + assistName.length + (isUserTeam ? 1 : 0)) % templates.length;
    return templates[idx];
  }

  const soloTemplates = [
    `Gol do ${clubShort}! ${scorerName} aproveitou sobra na grande área e soltou uma bomba no canto de ${cleanGk}!`,
    `Gol do ${clubShort}! ${scorerName} cortou para o meio na entrada da área e acertou um chutaço indefensável!`,
    `Gol do ${clubShort}! ${scorerName} se antecipou ao zagueiro na primeira trave e desviou para o fundo das redes!`,
  ];
  const idx = (scorerName.length + (isUserTeam ? 1 : 0)) % soloTemplates.length;
  return soloTemplates[idx];
}
