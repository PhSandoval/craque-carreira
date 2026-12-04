import { PlayerProfile, Club, MatchDecisionMoment, MatchDecisionOption, CareerOpportunity, PlayerAttributes, LiveMatchPosture } from '../types';
import { CLUBS, findClub } from '../data/clubs';
import { buildCareerPromptDossier } from './careerMemory';
import { createContextualMoment } from './matchSimulator';
import { callGeminiJson, trimPromptSafely } from './geminiClient';
import { getPositionDisplayLabel } from '../utils/playerDisplay';
import { hydrateFMAttributes } from './footballManagerAttributes';
import { alignPitchStateForPositionDecision } from './pitchZoneEngine';
import { computePlayerReputations, POSITION_SPATIAL_PROFILE } from './playerFameService';
import { getEffectiveClubCoachName } from './backstageTwistsService';
import { getCoachPersonality } from './coachPersonalityService';
import {
  MatchPlayLogEntry,
  ActiveSeniorLeader,
  PendingChainEvent,
  buildChainedProceduralMoment
} from './matchChainEngine';
import {
  getEligibleOpportunityThemes,
  getRecentOpportunityTitles,
  OpportunityEligibility,
  pickProceduralCareerOpportunity,
  rememberOpportunity,
  clearRecentOpportunities
} from './careerOpportunityCatalog';

export { getEligibleOpportunityThemes, clearRecentOpportunities, trimPromptSafely };
export type { OpportunityEligibility };

const VALID_ACTION_TYPES = new Set<NonNullable<MatchDecisionOption['actionType']>>([
  'finalizacao',
  'passe',
  'drible',
  'desarme',
  'posicionamento',
  'cruzamento',
  'retencao',
  'torcida',
  'lideranca',
  'briga',
  'malandragem',
  'catimba',
  'reclamacao',
  'dividida_firme',
]);

function normalizeAIActionType(raw: unknown): NonNullable<MatchDecisionOption['actionType']> {
  if (typeof raw !== 'string') return 'passe';
  const norm = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (VALID_ACTION_TYPES.has(norm as NonNullable<MatchDecisionOption['actionType']>)) {
    return norm as NonNullable<MatchDecisionOption['actionType']>;
  }
  if (norm.includes('chut') || norm.includes('finaliz')) return 'finalizacao';
  if (norm.includes('cruz')) return 'cruzamento';
  if (norm.includes('drib')) return 'drible';
  if (norm.includes('desarm') || norm.includes('carrin')) return 'desarme';
  if (norm.includes('reclam')) return 'reclamacao';
  if (norm.includes('lider')) return 'lideranca';
  if (norm.includes('posicion') || norm.includes('defes')) return 'posicionamento';
  return 'passe';
}

function normalizeAIRisk(raw: unknown, idx: number): 'baixo' | 'medio' | 'alto' {
  if (typeof raw === 'string') {
    const norm = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (norm === 'baixo' || norm === 'medio' || norm === 'alto') return norm;
  }
  return idx === 2 ? 'alto' : idx === 0 ? 'medio' : 'baixo';
}

function clampFiniteDelta(val: unknown, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(min, Math.min(max, Math.round(val * 100) / 100));
}

export interface RecentMatchContext {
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

/**
 * MOTOR DE INTELIGÊNCIA ARTIFICIAL DINÂMICO PARA DECISÕES & OPORTUNIDADES
 * 
 * Conecta com a API do Google Gemini (se houver chave configurada) ou utiliza
 * o motor procedural nativo de alta fidelidade para:
 * 1. Gerar momentos e 4 opções de escolha inéditas e contextuais durante o jogo.
 * 2. Criar acontecimentos aleatórios e desafios de carreira (olheiros, patrocínios,
 *    convocações para Seleção de Base, cobranças e união de vestiário).
 */

export interface DecisionLineupContext {
  homeNames?: string[];
  awayNames?: string[];
  oppGk?: string;
  oppDef?: string;
  allyName?: string;
  seniorLeader?: ActiveSeniorLeader;
  recentPlays?: MatchPlayLogEntry[];
  usedMomentTitles?: string[];
  chainedEvent?: PendingChainEvent;
  livePosture?: LiveMatchPosture;
  weatherLabel?: string;
  activeRivalName?: string;
  coachPersonalityTag?: string;
  pitchZone?: {
    zoneId?: string;
    zoneLabel: string;
    x: number;
    y: number;
    possession: 'home' | 'away';
  };
}

/**
 * Gera um momento de decisão tática dinâmico durante a partida via Gemini 2.5 Flash
 */
export async function generateAIDecisionMoment(
  player: PlayerProfile,
  opponent: Club,
  minute: number,
  score: { home: number; away: number },
  usedScenarioKeys: Set<string>,
  apiKey?: string,
  lineupContext?: DecisionLineupContext
): Promise<MatchDecisionMoment> {
  const dossier = buildCareerPromptDossier(player, opponent.name);
  const fmAttrs = hydrateFMAttributes(player.attributes, player.position);
  const reputations = computePlayerReputations(player);

  const spatialProfile = POSITION_SPATIAL_PROFILE[player.position] || '';
  const weeklyTrainingBlock = player.lastTrainingResult
    ? `\nTREINO DA SEMANA NO CT:\n- Foco treinado: ${player.lastTrainingResult.focusTitle}\n- Desempenho no CT: ${player.lastTrainingResult.outcomeTitle} (${player.lastTrainingResult.outcomeType})\n- Atributos trabalhados: ${player.lastTrainingResult.statChanges.map(s => `${s.statLabel} ${s.before}->${s.after}`).join(', ') || 'Manutenção física'}`
    : '';
  const fameBlock = `\nFAMAS & COMPORTAMENTO (DENTRO E FORA DE CAMPO):\n- Postura extracampo: ${player.lifestylePersonaLabel || 'Profissional Focado'}\n- Reputações ativas: ${reputations.length > 0 ? reputations.map(r => `[${r.label}: ${r.promptHint}]`).join(' | ') : 'Em construção na temporada'}`;
  const hierarchyBlock = lineupContext?.seniorLeader
    ? `\nHIERARQUIA EM CAMPO (VETERANO / LÍDER ATIVO):\n- ${lineupContext.seniorLeader.name} (${lineupContext.seniorLeader.position}, ${lineupContext.seniorLeader.age} anos, OVR ${lineupContext.seniorLeader.ovr}${lineupContext.seniorLeader.clique ? `, ${lineupContext.seniorLeader.clique}` : ''}, Afinidade com você: ${lineupContext.seniorLeader.affinity ?? 50}/100). Ele pode disputar bolas paradas, orientar ou cobrar você conforme suas famas e idade.`
    : '';
  const recentPlaysList = lineupContext?.recentPlays || [];
  const historyBlock =
    recentPlaysList.length > 0
      ? `\nHISTÓRICO VIVO DESTA PARTIDA (FAÇA CONTINUIDADE!):\n${recentPlaysList
          .slice(-4)
          .map(
            p =>
              `- ${p.minute}' [${p.zoneLabel}]: Você tentou "${p.chosenLabel}" -> ${p.outcomeTitle} (${p.outcomeText})`
          )
          .join('\n')}`
      : '';
  const forbiddenRepeatBlock =
    lineupContext?.usedMomentTitles && lineupContext.usedMomentTitles.length > 0
      ? `\nPROIBIDO REPETIR ESTES LANCES JÁ JOGADOS NESTA PARTIDA:\n- ${lineupContext.usedMomentTitles.join(' | ')}`
      : '';
  const chainedBlock = lineupContext?.chainedEvent
    ? `\nCONTINUAÇÃO DIRETA OBRIGATÓRIA (${lineupContext.chainedEvent.sourceLabel}):\n- Contexto anterior: ${lineupContext.chainedEvent.previousPlaySummary}\n- DIRETRIZ: ${lineupContext.chainedEvent.geminiDirective}`
    : '';
  const liveMatchContextBlock =
    lineupContext?.livePosture || lineupContext?.weatherLabel || lineupContext?.activeRivalName || lineupContext?.coachPersonalityTag
      ? `\nCLIMA, POSTURA & TENSÃO AO VIVO:\n${lineupContext.weatherLabel ? `- Gramado/Clima: ${lineupContext.weatherLabel}\n` : ''}${lineupContext.livePosture ? `- Postura Tática escolhida pelo jogador: ${lineupContext.livePosture}\n` : ''}${lineupContext.activeRivalName ? `- Rivalidade acesa em campo agora contra: ${lineupContext.activeRivalName} (mencione provocação/marcação dura dele se fizer sentido)\n` : ''}${lineupContext.coachPersonalityTag ? `- Estilo do treinador no banco: ${lineupContext.coachPersonalityTag}` : ''}`
      : '';

  const lineupBlock = lineupContext
    ? `
ESCALAÇÕES EM CAMPO AGORA (USE NOMES REAIS):
- Companheiros no ${player.currentClub}: ${(lineupContext.homeNames || []).slice(0, 6).join(', ') || lineupContext.allyName || 'Titulares'}
- Adversários no ${opponent.shortName}: Goleiro ${lineupContext.oppGk || 'Goleiro rival'}, Marcação direta ${lineupContext.oppDef || 'Zagueiro'}, Outros: ${(lineupContext.awayNames || []).slice(0, 5).join(', ')}${liveMatchContextBlock}`
    : liveMatchContextBlock;

  const rawPz = lineupContext?.pitchZone;
  const preserveAttackingZone =
    Boolean(lineupContext?.chainedEvent) ||
    Boolean(rawPz && rawPz.zoneId === 'attacking_box' && rawPz.possession === 'home');
  const pz = rawPz
    ? preserveAttackingZone
      ? {
          x: rawPz.x,
          y: rawPz.y,
          possession: rawPz.possession,
          zoneId: (rawPz.zoneId as any) || 'attacking_box',
          zoneLabel: rawPz.zoneLabel
        }
      : alignPitchStateForPositionDecision(
          {
            x: rawPz.x,
            y: rawPz.y,
            possession: rawPz.possession,
            zoneId: (rawPz.zoneId as any) || 'midfield_center',
            zoneLabel: rawPz.zoneLabel
          },
          player.position,
          minute,
          score
        )
    : undefined;

  const positionRuleBlock =
    player.position === 'ZAG'
      ? `\nREGRA ESTRITA DE ZAGUEIRO (ZAG): Crie EXCLUSIVAMENTE lances reais de zagueiro — marcação 1x1 contra atacante rival, corte aéreo/escanteio defensivo, bloqueio de chute, saída de bola sob pressão ou (APENAS em escanteio/falta lateral ofensiva) cabeceio na área rival. É PROIBIDO criar contra-ataque em velocidade no ataque, drible na área rival, cobrança de falta frontal ou cavar falta no ataque para um zagueiro!`
      : player.position === 'GOL'
      ? `\nREGRA ESTRITA DE GOLEIRO (GOL): Crie EXCLUSIVAMENTE lances reais de goleiro na SUA GRANDE ÁREA — defesa difícil no ângulo, pênalti contra, mano a mano (1x1) nos pés do atacante, saída pelo alto em escanteio/cruzamento, defesa em falta frontal ou reposição/saída de bola com os pés. É PROIBIDO criar lateral na bandeirinha rival, chamar torcida na linha lateral, drible no ataque, cobrança de falta ofensiva ou chute a gol adversário!`
      : '';

  const zoneBlock = pz
    ? `
LOCALIZAÇÃO EXATA DA BOLA NO MAPA AGORA (RESPEITE OBRIGATORIAMENTE):
- Zona do gramado: ${pz.zoneLabel} (eixo X=${pz.x}/100 onde 0=seu gol e 100=gol rival; Y=${pz.y}/100)
- Posse atual: ${pz.possession === 'home' ? `COM SEU CLUBE (${player.currentClub})` : `COM O ADVERSÁRIO (${opponent.shortName})`}
- COERÊNCIA ESPACIAL RÍGIDA:
  ${pz.possession === 'away' ? `* A bola é do ${opponent.shortName}: crie um lance DEFENSIVO ou de PRESSÃO/DESARME (não invente chute seu ao gol agora).` : ''}
  ${pz.x < 35 ? `* A bola está no SEU CAMPO DE DEFESA: crie um lance de marcação, proteção de área, recuo ou saída sob pressão — NUNCA crie lateral ofensivo ou finalização perto da área rival.` : pz.x >= 68 ? `* A bola está no ÚLTIMO TERÇO DE ATAQUE: agora cabem cruzamentos, dribles na área, lateral ofensivo rápido ou finalizações.` : `* A bola está no MEIO-CAMPO: crie construção tática, quebra de linhas, transição ou combate no setor central.`}${positionRuleBlock}`
    : positionRuleBlock;

  const prompt = `Você é o gerador de lances e decisões táticas de um jogo RPG de futebol realista no Brasil (estilo Football Manager + EA Sports FC).
Crie um lance capital de jogo no minuto ${minute}' da partida entre ${player.currentClub} (${score.home}) x (${score.away}) ${opponent.name}.

PERFIL DO JOGADOR:
- Nome: ${player.name} "${player.surname}" (#${player.number})
- Posição: ${player.position} (${getPositionDisplayLabel(player.position)})
- Estilo/Arquétipo: ${player.playStyleName || getPositionDisplayLabel(player.position)}
- Idade: ${player.age} anos | OVR: ${player.ovr}
- Atributos principais: ${player.position === 'GOL'
  ? `Reflexos ${fmAttrs.reflexes}, Um Contra Um ${fmAttrs.oneOnOne}, Jogo de Mãos ${fmAttrs.handling}, Alcance Aéreo ${fmAttrs.aerialReach}, Posicionamento ${fmAttrs.positioning}, Compostura ${fmAttrs.composure}, Reposição/Passe ${fmAttrs.passing}, Agilidade ${fmAttrs.agility}.`
  : `Finalização ${player.attributes.finalization}, Passe ${player.attributes.passing}, Drible ${player.attributes.dribbling}, Visão ${player.attributes.vision}, Físico ${player.attributes.physical}, Velocidade ${player.attributes.pace}, Defesa ${player.attributes.defense}.
- Especialidades técnicas: Bolas Paradas ${fmAttrs.freeKicks}, Pênaltis ${fmAttrs.penalties}, Cruzamentos ${fmAttrs.crossing}, Chutes de Longe ${fmAttrs.longShots}, Cabeceio ${fmAttrs.heading}, Desarme ${fmAttrs.tackling}.`}
${lineupBlock}${zoneBlock}
- ESPAÇO TÁTICO DA POSIÇÃO (${player.position}): ${spatialProfile}${weeklyTrainingBlock}${fameBlock}${hierarchyBlock}${historyBlock}${forbiddenRepeatBlock}${chainedBlock}

${dossier}

O jogador acabou de entrar em um lance importante da partida.
Lembre que o futebol é coletivo: companheiros também erram passes, desperdiçam chutes ou disputam a hierarquia das bolas paradas. Crie situações INÉDITAS que reajam às famas do jogador, ao treino da semana e aos lances anteriores deste jogo.
Gere 4 OPÇÕES DE ESCOLHA autênticas e coerentes com a posição ${player.position}, misturando técnica, inteligência tática e intensidade real (ex: finalização, passe/enfiada decisiva, fechamento defensivo/desarme ou drible).
REGRA DE OURO DO CAMPO "successImpact":
- Use "goal" APENAS se a opção for um chute/finalização direta ao gol.
- Use "assist" APENAS se a opção for um passe ou cruzamento direto que deixa o companheiro na cara do gol.
- Use "great_play" para TODO lance defensivo (fechar linha de passe, desarme, interceptação, recuo seguro), drible no meio, retenção de bola ou liderança. NUNCA marque ação defensiva como "assist" ou "goal".

REGRAS DE COERÊNCIA DE TEMPO E BOLA PARADA:
- O minuto atual é ${minute}'. SÓ mencione "acréscimos" ou "placa de acréscimos" se o minuto for >= 88.
- NÃO crie opções de "bater falta rápido" ou "lateral rápido" em jogadas normais de bola rolando — use isso apenas em raríssimas faltas com defesa desatenta.
- Em lances de COBRANÇA DE FALTA (falta direta, barreira, meia-lua ou bola parada alçada pelo jogador), use OBRIGATORIAMENTE "primaryStat": "bolas_paradas" nas opções de cobrança (com "secondaryStat" auxiliar como "finalizacao", "visao" ou "passe"). Em PÊNALTI, use "primaryStat": "penaltis" e "secondaryStat": "compostura".
- Use "perna direita" ou "perna esquerda" (nunca "perna direito").

Responda ESTRITAMENTE em formato JSON com esta estrutura:
{
  "contextTitle": "Título curto e limpo do lance sem colchetes",
  "situationText": "Texto de 2 a 3 frases descrevendo vividamente o lance, os nomes reais de companheiros/adversários e onde a bola está no gramado.",
  "options": [
    {
      "id": "opt_1",
      "label": "Nome curto da jogada",
      "description": "Detalhe técnico e corporal da execução",
      "primaryStat": "finalizacao" | "passe" | "drible" | "visao" | "fisico" | "velocidade" | "defesa" | "bolas_paradas" | "penaltis" | "cruzamento" | "chute_longe" | "cabeceio" | "desarme" | "reflexos" | "um_contra_um" | "jogo_de_maos" | "alcance_aereo" | "posicionamento" | "agilidade",
      "secondaryStat": "finalizacao" | "passe" | "drible" | "visao" | "fisico" | "velocidade" | "defesa" | "bolas_paradas" | "penaltis" | "cruzamento" | "chute_longe" | "cabeceio" | "desarme" | "compostura" | "reflexos" | "um_contra_um" | "jogo_de_maos" | "alcance_aereo" | "posicionamento" | "agilidade",
      "risk": "baixo" | "medio" | "alto",
      "actionType": "finalizacao" | "passe" | "cruzamento" | "drible" | "desarme" | "posicionamento" | "retencao" | "malandragem" | "briga" | "lideranca" | "catimba",
      "successImpact": "goal" | "assist" | "great_play",
      "successNarrative": "Explicação passo a passo de como a jogada deu certo sem tags entre colchetes",
      "failureNarrative": "Explicação passo a passo do corte, defesa do goleiro ou erro sem tags entre colchetes"
    }
  ]
}`;

  const parsed = await callGeminiJson<any>(trimPromptSafely(prompt), {
    temperature: 0.88,
    apiKeyOverride: apiKey,
    timeoutMs: 6000
  });

  if (parsed && Array.isArray(parsed.options) && parsed.options.length >= 3) {
    const normalizeStatKey = (val?: string) =>
      String(val || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/[\s-]+/g, '_');

    const statMap: Record<string, keyof PlayerAttributes> = {
      finalizacao: 'finalization',
      finalization: 'finalization',
      finishing: 'finishing',
      passe: 'passing',
      passing: 'passing',
      drible: 'dribbling',
      dribbling: 'dribbling',
      visao: 'vision',
      visao_de_jogo: 'vision',
      vision: 'vision',
      fisico: 'physical',
      physical: 'physical',
      velocidade: 'pace',
      pace: 'pace',
      defesa: 'defense',
      defense: 'defense',
      bolas_paradas: 'freeKicks',
      bola_parada: 'freeKicks',
      faltas: 'freeKicks',
      falta: 'freeKicks',
      cobranca_de_falta: 'freeKicks',
      freekicks: 'freeKicks',
      free_kicks: 'freeKicks',
      penaltis: 'penalties',
      penalti: 'penalties',
      penalties: 'penalties',
      cruzamento: 'crossing',
      cruzamentos: 'crossing',
      crossing: 'crossing',
      chute_longe: 'longShots',
      chutes_de_longe: 'longShots',
      longshots: 'longShots',
      long_shots: 'longShots',
      cabeceio: 'heading',
      heading: 'heading',
      desarme: 'tackling',
      tackling: 'tackling',
      compostura: 'composure',
      composure: 'composure',
      reflexos: 'reflexes',
      reflexes: 'reflexes',
      um_contra_um: 'oneOnOne',
      oneonone: 'oneOnOne',
      one_on_one: 'oneOnOne',
      jogo_de_maos: 'handling',
      seguranca: 'handling',
      handling: 'handling',
      alcance_aereo: 'aerialReach',
      jogo_aereo: 'aerialReach',
      aerialreach: 'aerialReach',
      aerial_reach: 'aerialReach',
      posicionamento: 'positioning',
      positioning: 'positioning',
      agilidade: 'agility',
      agility: 'agility',
      impulsao: 'jumping',
      jumping: 'jumping',
      antecipacao: 'anticipation',
      anticipation: 'anticipation',
      concentracao: 'concentration',
      concentration: 'concentration'
    };

    const sanitizeNarrativeText = (rawText: string) => {
      let cleaned = rawText
        .replace(/\bperna direito\b/gi, 'perna direita')
        .replace(/\bperna esquerdo\b/gi, 'perna esquerda');
      if (minute < 88) {
        cleaned = cleaned
          .replace(/placa de acr[ée]scimos/gi, 'reta decisiva do jogo')
          .replace(/nos acr[ée]scimos/gi, 'na reta final')
          .replace(/\bacr[ée]scimos\b/gi, 'reta final');
      }
      return cleaned;
    };

    const sanitizedTitle = sanitizeNarrativeText(parsed.contextTitle || `Lance Decisivo aos ${minute}'`);
    const sanitizedSituation = sanitizeNarrativeText(
      parsed.situationText || `A bola queima nos pés de ${player.surname} no minuto ${minute}!`
    );

    if (player.position === 'ZAG') {
      const optCombined = parsed.options
        .slice(0, 4)
        .map((o: any) => `${o.label || ''} ${o.description || ''}`)
        .join(' ');
      const combinedAiText = `${sanitizedTitle} ${sanitizedSituation} ${optCombined}`;
      const isOffensiveHeader = /(escanteio|cabeceio|falta lateral|bola parada.*(cabece|primeiro pau|[áa]rea))/i.test(
        combinedAiText
      );
      const isInvalidForZag = /(cavar falta frontal|transi[cç][ãa]o r[áa]pida|contra-ataque.*ataque|cobran[cç]a de falta frontal|drible.*grande [áa]rea|linha de fundo)/i.test(
        combinedAiText
      );
      if (isInvalidForZag && !isOffensiveHeader) {
        return createContextualMoment(
          player,
          opponent,
          minute,
          score,
          usedScenarioKeys,
          pz
            ? {
                x: pz.x,
                y: pz.y,
                possession: pz.possession,
                zoneId: (pz.zoneId as any) || 'defensive_box',
                zoneLabel: pz.zoneLabel
              }
            : undefined
        );
      }
    }

    if (player.position === 'GOL') {
      const optCombined = parsed.options
        .slice(0, 4)
        .map((o: any) => `${o.label || ''} ${o.description || ''}`)
        .join(' ');
      const combinedAiText = `${sanitizedTitle} ${sanitizedSituation} ${optCombined}`;
      const hasAnyOutfieldAction = parsed.options.slice(0, 4).some((o: any) => o.successImpact === 'goal' || o.actionType === 'torcida');
      const isInvalidForGk =
        hasAnyOutfieldAction ||
        /(linha lateral|bandeirinha|bater no escudo|arquibancada|finaliza[cç][ãa]o no ataque|cruzamento na pequena [áa]rea rival|cavar falta)/i.test(
          combinedAiText
        );
      if (isInvalidForGk) {
        return createContextualMoment(
          player,
          opponent,
          minute,
          score,
          usedScenarioKeys,
          pz
            ? {
                x: pz.x,
                y: pz.y,
                possession: pz.possession,
                zoneId: (pz.zoneId as any) || 'defensive_box',
                zoneLabel: pz.zoneLabel
              }
            : undefined
        );
      }
    }

    const momentText = `${sanitizedTitle} ${sanitizedSituation}`;
    const isTeammateTakingSetPiece = /(prepara a cobran[cç]a|vai bater o escanteio|vai cobrar a falta)/i.test(
      sanitizedSituation
    );
    const isDirectFreeKickMoment =
      player.position !== 'GOL' &&
      pz?.possession !== 'away' &&
      !isTeammateTakingSetPiece &&
      /(falta (direta|perigosa|frontal|na meia-lua|na entrada da [áa]rea|lateral)|barreira|cobran[cç]a de falta|bola parada.*(barreira|falta|meia-lua))/i.test(
        momentText
      );
    const isPenaltyMoment = /(p[eê]nalti|marca da cal)/i.test(momentText);

    return {
      id: `ai_moment_${minute}_${Date.now()}`,
      minute,
      isAIGenerated: true,
      contextTitle: sanitizedTitle,
      scoreBefore: score,
      situationText: sanitizedSituation,
      zoneId: pz?.zoneId,
      zoneLabel: pz?.zoneLabel,
      ballCoords: pz ? { x: pz.x, y: pz.y } : undefined,
      possession: pz?.possession,
      isChainedFollowUp: Boolean(lineupContext?.chainedEvent),
      chainSourceLabel: lineupContext?.chainedEvent?.sourceLabel,
      options: parsed.options.slice(0, 4).map((opt: any, idx: number) => {
        const sanitizedImpact =
          opt.successImpact === 'goal' || opt.successImpact === 'assist' || opt.successImpact === 'great_play'
            ? opt.successImpact
            : undefined;
        let primaryStat: keyof PlayerAttributes = statMap[normalizeStatKey(opt.primaryStat)] || 'passing';
        let secondaryStat: keyof PlayerAttributes | undefined = statMap[normalizeStatKey(opt.secondaryStat)];

        const optText = `${opt.label || ''} ${opt.description || ''}`;
        if (isPenaltyMoment && opt.actionType === 'finalizacao' && !/(cavar|sofrer) p[eê]nalti/i.test(optText)) {
          primaryStat = 'penalties';
          secondaryStat = secondaryStat && secondaryStat !== 'penalties' ? secondaryStat : 'composure';
        } else if (isDirectFreeKickMoment) {
          const isShortLayoff = /(toque curto|rolar de lado|passar curto|recuar|tabelar curto)/i.test(optText);
          const isHeaderInBox = /(cabece|testar|primeiro pau|casquinha)/i.test(optText);
          const isSetPieceExecution =
            /(barreira|cobran[cç]a|bater|falta|gaveta|curva|efeito|cavadinha|rasteiro|levantar na [áa]rea|al[çc]ar na [áa]rea)/i.test(
              optText
            ) ||
            opt.actionType === 'finalizacao' ||
            opt.actionType === 'cruzamento';

          if (!isShortLayoff && !isHeaderInBox && isSetPieceExecution) {
            secondaryStat =
              secondaryStat && secondaryStat !== 'freeKicks'
                ? secondaryStat
                : primaryStat !== 'freeKicks'
                ? primaryStat
                : opt.actionType === 'finalizacao'
                ? 'finalization'
                : 'vision';
            primaryStat = 'freeKicks';
          }
        }

        const normalizedActionType = normalizeAIActionType(opt.actionType);
        const normalizedRisk = normalizeAIRisk(opt.risk, idx);

        return {
          id: opt.id || `opt_${idx}`,
          label: typeof opt.label === 'string' && opt.label.trim() ? opt.label : 'Ação Tática',
          description: typeof opt.description === 'string' ? opt.description : '',
          primaryStat,
          ...(secondaryStat ? { secondaryStat } : {}),
          risk: normalizedRisk,
          actionType: normalizedActionType,
          successImpact: sanitizedImpact,
          successNarrative: typeof opt.successNarrative === 'string' ? opt.successNarrative : undefined,
          failureNarrative: typeof opt.failureNarrative === 'string' ? opt.failureNarrative : undefined,
          statBonus: normalizedRisk === 'alto' ? 12 : normalizedRisk === 'medio' ? 8 : 5,
          coachBonus: normalizedActionType === 'lideranca' ? 6 : 3,
          fansBonus: normalizedRisk === 'alto' || normalizedActionType === 'briga' ? 8 : 3,
          teammatesBonus: normalizedActionType === 'briga' || normalizedActionType === 'lideranca' ? 10 : 2
        };
      })
    };
  }

  if (lineupContext?.chainedEvent) {
    return buildChainedProceduralMoment(lineupContext.chainedEvent, player, opponent, undefined, score);
  }

  // Fallback Inteligente Procedural Instantâneo alinhado à zona do mapa
  return createContextualMoment(
    player,
    opponent,
    minute,
    score,
    usedScenarioKeys,
    pz
      ? {
          x: pz.x,
          y: pz.y,
          possession: pz.possession,
          zoneId: (pz.zoneId as any) || 'midfield_center',
          zoneLabel: pz.zoneLabel
        }
      : undefined
  );
}

export interface AIOutcomeNarration {
  cleanTitle: string;
  buildStep: string;
  actionStep: string;
  outcomeStep: string;
  coachQuote: string;
}

/**
 * Gera narração imersiva em 3 passos (Construção / Sua Ação / Desfecho) para o replay em tempo real via Gemini.
 */
export async function narratePlayOutcomeWithGemini(params: {
  player: PlayerProfile;
  clubName: string;
  opponentName: string;
  stadium: string;
  minute: number;
  score: { home: number; away: number };
  zoneLabel: string;
  situationText: string;
  optionLabel: string;
  impact: string;
  success: boolean;
  concededGoal?: boolean;
  assisterName?: string;
  scorerName?: string;
  markerName: string;
  gkName: string;
  coachName: string;
  livePosture?: LiveMatchPosture;
  weatherLabel?: string;
  activeRivalName?: string;
  coachPersonalityTag?: string;
  apiKey?: string;
}): Promise<AIOutcomeNarration | null> {
  const {
    player,
    clubName,
    opponentName,
    stadium,
    minute,
    score,
    zoneLabel,
    situationText,
    optionLabel,
    impact,
    success,
    concededGoal,
    assisterName,
    scorerName,
    markerName,
    gkName,
    coachName,
    livePosture,
    weatherLabel,
    activeRivalName,
    coachPersonalityTag,
    apiKey,
  } = params;

  const outcomeRule =
    impact === 'goal'
      ? `DESFECHO OFICIAL CONFIRMADO: GOL DE ${player.name} "${player.surname}"! ${assisterName ? `Assistência de ${assisterName}.` : 'Jogada individual.'} Goleiro batido: ${gkName}. NÃO invente outro autor do gol.`
      : impact === 'assist'
      ? `DESFECHO OFICIAL CONFIRMADO: ASSISTÊNCIA DE ${player.surname} PARA O GOL DE ${scorerName || 'companheiro'}! Goleiro batido: ${gkName}.`
      : concededGoal
      ? `DESFECHO OFICIAL CONFIRMADO: GOL DO ${opponentName} SOFRIDO POR ${player.surname}! O atacante adversário superou o goleiro e a bola morreu no fundo da rede. NÃO diga que o lance foi defendido.`
      : impact === 'yellow_card' || impact === 'red_card'
      ? `DESFECHO OFICIAL CONFIRMADO: ${impact === 'red_card' ? 'CARTÃO VERMELHO / EXPULSÃO' : 'CARTÃO AMARELO'} no lance envolvendo ${markerName}. NÃO foi gol nem assistência.`
      : success
      ? `DESFECHO OFICIAL CONFIRMADO: ÓTIMA JOGADA TÁTICA / DEFENSIVA (${impact}) sem gol nem assistência. Explique claramente como ${player.surname} executou a ação diante de ${markerName}.`
      : `DESFECHO OFICIAL CONFIRMADO: LANCE NÃO CONCLUÍDO EM GOL (${impact}). ${gkName} ou ${markerName} interromperam a jogada. NÃO diga que foi gol.`;

  const prompt = `Você é o narrador de campo oficial de uma partida de futebol em português do Brasil (estilo transmissão emocionante de TV/rádio, sem usar tags entre colchetes).
Narre em detalhes como a jogada aconteceu dentro do gramado aos ${minute}' de ${clubName} ${score.home} x ${score.away} ${opponentName} no estádio ${stadium}.

CONTEXTO DO LANCE:
- Jogador controlado: ${player.name} "${player.surname}" (#${player.number}, ${player.position}, pé ${player.preferredFoot})
- Setor do campo: ${zoneLabel}${weatherLabel ? ` | Clima: ${weatherLabel}` : ''}${livePosture ? ` | Postura em campo: ${livePosture}` : ''}
- Situação original: ${situationText}
- Decisão escolhida pelo jogador: ${optionLabel}
- Marcador envolvido: ${markerName}${activeRivalName ? ` (Rival quente no jogo: ${activeRivalName})` : ''} | Goleiro rival: ${gkName} | Técnico: ${coachName}${coachPersonalityTag ? ` (${coachPersonalityTag})` : ''}
- ${outcomeRule}

Responda ESTRITAMENTE em JSON com 4 campos curtos e vívidos (máx 2 frases cada, ZERO colchetes como [GOL]):
{
  "cleanTitle": "Manchete curta do lance (ex: Pintura de canhota no ângulo! ou Cortou a linha de passe de Tsygankov!)",
  "buildStep": "Como a bola chegou ao lance e a movimentação antes do toque.",
  "actionStep": "Como o jogador posicionou o corpo e executou '${optionLabel}' contra ${markerName}.",
  "outcomeStep": "Consequência exata no gramado fiel ao desfecho oficial confirmado acima.",
  "coachQuote": "Fala curta do técnico ${coachName} (ou companheiro) reagindo da beira do campo sem aspas duplicadas."
}`;

  const parsed = await callGeminiJson<any>(trimPromptSafely(prompt), {
    temperature: 0.72,
    apiKeyOverride: apiKey,
    timeoutMs: 3600
  });

  if (
    parsed &&
    typeof parsed.cleanTitle === 'string' &&
    typeof parsed.buildStep === 'string' &&
    typeof parsed.actionStep === 'string' &&
    typeof parsed.outcomeStep === 'string'
  ) {
    return {
      cleanTitle: parsed.cleanTitle.replace(/\[[^\]]+\]\s*/g, '').trim(),
      buildStep: parsed.buildStep.replace(/\[[^\]]+\]\s*/g, '').trim(),
      actionStep: parsed.actionStep.replace(/\[[^\]]+\]\s*/g, '').trim(),
      outcomeStep: parsed.outcomeStep.replace(/\[[^\]]+\]\s*/g, '').trim(),
      coachQuote: String(parsed.coachQuote || '').replace(/\[[^\]]+\]\s*/g, '').trim(),
    };
  }

  return null;
}

/**
 * Gera acontecimentos aleatórios e oportunidades de carreira entre as rodadas.
 * Conecta com o Google Gemini 2.5 Flash (com memória anti-repetição) ou aciona o catálogo procedural de 15 cenários.
 */
export async function generateRandomCareerOpportunity(
  player: PlayerProfile,
  round: number,
  apiKey?: string,
  matchContext?: RecentMatchContext
): Promise<CareerOpportunity | null> {
  const eligibility = getEligibleOpportunityThemes(player, matchContext);
  if (eligibility.totalCareerGames === 0) {
    return null;
  }

  const clubObj = findClub(player.currentClub);
  const coachName = getEffectiveClubCoachName(player, clubObj);
  const coachPersonality = getCoachPersonality(coachName, clubObj.name);
  const squad = clubObj.squad || [];
  const veteranTeammate = squad.find(s => s.age >= 28 && s.id !== player.id)?.name || 'Líder Experiente';
  const youngTeammate = squad.find(s => s.age <= 21 && s.id !== player.id)?.name || 'Jovem da Base';

  const last3Games = (player.matchHistory || [])
    .filter(m => !m.skippedReason)
    .slice(-3);
  const last3Summary =
    last3Games.length > 0
      ? `\nHISTÓRICO RECENTE (ÚLTIMOS ${last3Games.length} JOGOS):\n${last3Games
          .map(
            m =>
              `- R${m.round} vs ${m.opponentShortName} (${m.playerTeamScore}×${m.opponentTeamScore}): ${m.goals}G ${m.assists}A · Nota ${m.rating.toFixed(1)}`
          )
          .join('\n')}`
      : '';
  const activeArcsList = (player.activeArcs || []).filter(a => a.status === 'active');
  const activeArcsBlock =
    activeArcsList.length > 0
      ? `\nARCOS NARRATIVOS EM ABERTO:\n${activeArcsList
          .map(a => `- ${a.title} (Cap. ${a.stage}/${a.maxStages} • Envolvido: ${a.keyActorName})`)
          .join('\n')}`
      : '';
  const activePromisesList = (player.activePromises || []).filter(p => p.status === 'active');
  const activePromisesBlock =
    activePromisesList.length > 0
      ? `\nPROMESSAS ATIVAS NO ELENCO:\n${activePromisesList
          .map(p => `- "${p.title}" até R${p.deadlineRound} (${p.description})`)
          .join('\n')}`
      : '';

  const matchSummary = matchContext ? `
- Último Jogo: contra ${matchContext.opponentName || 'adversário'}
- Gols Marcados no Jogo: ${matchContext.playerGoals ?? 0} | Assistências: ${matchContext.playerAssists ?? 0}
- Nota da Partida: ${matchContext.playerRating ?? 6.5}
- Placar Final: ${matchContext.playerScore ?? 0} x ${matchContext.opponentScore ?? 0}
- Levou Cartão Amarelo: ${matchContext.hadYellowCard ? 'Sim (em dividida ou discussão)' : 'Não'}
- Foi Expulso (Vermelho): ${matchContext.hadRedCard ? 'Sim' : 'Não'}
- Sofreu Alerta Médico / Lesão: ${matchContext.wasInjured ? 'Sim (sentiu desconforto no jogo)' : 'Não'}
` : '- Sem dados detalhados da última partida.';

  const recentTitles = getRecentOpportunityTitles().slice(-6);
  const antiRepeatBlock = recentTitles.length > 0
    ? `\nNUNCA repita situações, títulos ou opções parecidas com estes eventos recentes já exibidos:
${recentTitles.map((t, idx) => `  ${idx + 1}. "${t}"`).join('\n')}`
    : '';

  const allowedVertentesText = [
    eligibility.allowedThemes.includes('scout')
      ? `- 'scout' (Sondagens de Olheiros): Gigantes das Top 5 ligas europeias com observadores na tribuna ou consultas ao empresário após suas atuações (${eligibility.seasonGames} jogos, média ${eligibility.recentAvgRating.toFixed(1)}). ${eligibility.isAlreadyInEurope ? `ATENÇÃO: o jogador JÁ ATUA NA EUROPA (${clubObj.name} - ${clubObj.country}). NUNCA diga "abrir portas na Europa" ou "ir para a Europa"; fale de interesse de clubes das Top 5 ligas europeias (Premier League, Bundesliga, La Liga, Serie A).` : ''}`
      : null,
    eligibility.allowedThemes.includes('sponsorship')
      ? `- 'sponsorship' (Contratos de Patrocínio, Mídia & Imagem): Propostas de chuteiras, campanha de TV, direitos de imagem, embaixador de isotônico ou podcast especial.`
      : null,
    `- 'locker_room' (Dilemas de Vestiário & Política do Clube): Defesa de veterano vaiado, disputa de bolas paradas, vazamento da escalação, convite extracampo, duelo direto no coletivo ou viralização de entrevista.`
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `Você é o Diretor Criativo e Roteirista de Bastidores do jogo RPG de futebol 'CRAQUE: Modo Carreira'.
Crie um ACONTECIMENTO DE BASTIDORES & OPORTUNIDADE DE CARREIRA inédito, criativo e contextual entre uma rodada e outra, referenciando fatos recentes se houver.

PERFIL DO JOGADOR:
- Nome: ${player.name} "${player.surname}" (#${player.number})
- Idade: ${player.age} anos | Posição: ${player.position} | OVR: ${player.ovr}
- Clube Atual: ${player.currentClub} (${clubObj.country} - Técnico: ${coachName}, perfil "${coachPersonality.title}", exigências: ${coachPersonality.keyDemands.join(', ')})
- Companheiro Veterano do Elenco: ${veteranTeammate} | Jovem: ${youngTeammate}
- Rivais do jogador: ${(player.rivals || []).slice(0, 4).join(', ') || 'Rivais da liga'}
- Rodada da Temporada: ${round} de 38 (Ano ${player.seasonYear})
- Jogos na Carreira: ${eligibility.totalCareerGames} (${eligibility.seasonGames} na temporada atual, ${player.currentSeasonStats?.goals || 0} gols, ${player.currentSeasonStats?.assists || 0} assistências, média ${eligibility.recentAvgRating.toFixed(1)}).
- Confiança da Torcida: ${player.relationships?.fans ?? 70}% | Técnico: ${player.relationships?.coach ?? 65}% | Vestiário: ${player.relationships?.teammates ?? 75}%
${matchSummary}${last3Summary}${activeArcsBlock}${activePromisesBlock}

ESCOLHA ESTRITAMENTE UMA DESTAS VERTENTES ELEGÍVEIS AGORA:
${allowedVertentesText}${antiRepeatBlock}

Gere 3 OPÇÕES DE ESCOLHA totalmente específicas para este cenário, com prós e contras reais.

Responda ESTRITAMENTE em formato JSON:
{
  "type": ${eligibility.allowedThemes.map(t => '"' + t + '"').join(' | ')},
  "title": "Manchete impactante e única",
  "subtitle": "Subtítulo contextual curto",
  "description": "Texto direto e envolvente de 1 a 2 parágrafos curtos com nomes reais e contexto atual.",
  "source": "${eligibility.isAlreadyInEurope ? 'Fabrizio Romano / Bastidores do Futebol Europeu' : 'ge.globo / Fabrizio Romano / Bastidores do Mercado'}",
  "badge": "TAG CURTA",
  "badgeColor": "#F59E0B",
  "options": [
    {
      "id": "opt_1",
      "label": "Título curto da decisão",
      "description": "Detalhe claro da postura escolhida",
      "risk": "baixo" | "medio" | "alto",
      "consequenceText": "Resumo de 1 frase da consequência",
      "effects": {
        "moralDelta": 5,
        "coachTrustDelta": 6,
        "fansTrustDelta": -3,
        "teammatesTrustDelta": 4,
        "boardTrustDelta": 5,
        "marketValueDeltaEur": 1.0,
        "tagEarned": "#Tag",
        "memoryTitle": "Título para o Caderno de Memórias",
        "memoryDesc": "Descrição curta"
      }
    }
  ]
}`;

  const parsed = await callGeminiJson<any>(trimPromptSafely(prompt), {
    temperature: 0.9,
    apiKeyOverride: apiKey,
    timeoutMs: 8500
  });

  if (
    parsed &&
    typeof parsed.title === 'string' &&
    parsed.title.trim().length > 0 &&
    typeof parsed.description === 'string' &&
    parsed.description.trim().length > 0 &&
    Array.isArray(parsed.options) &&
    parsed.options.length >= 2 &&
    eligibility.allowedThemes.includes(parsed.type)
  ) {
    rememberOpportunity(`gemini_${parsed.type}_${round}`, parsed.title);
    return {
      id: `gemini_opp_${round}_${Date.now()}`,
      type: parsed.type,
      title: parsed.title.trim(),
      subtitle: typeof parsed.subtitle === 'string' && parsed.subtitle.trim() ? parsed.subtitle : 'Acontecimento de Carreira',
      description: parsed.description.trim(),
      source: typeof parsed.source === 'string' && parsed.source.trim() ? parsed.source : 'Bastidores do Futebol',
      badge: typeof parsed.badge === 'string' && parsed.badge.trim() ? parsed.badge : '✨ OPORTUNIDADE',
      badgeColor: typeof parsed.badgeColor === 'string' && parsed.badgeColor.trim() ? parsed.badgeColor : '#F59E0B',
      options: parsed.options.slice(0, 3).map((opt: any, idx: number) => ({
        id: opt.id || `opt_${idx}`,
        label: typeof opt.label === 'string' && opt.label.trim() ? opt.label : 'Decisão',
        description: typeof opt.description === 'string' ? opt.description : '',
        risk: normalizeAIRisk(opt.risk, idx),
        consequenceText:
          typeof opt.consequenceText === 'string' && opt.consequenceText.trim()
            ? opt.consequenceText
            : 'Sua escolha foi registrada nos bastidores.',
        effects: {
          moralDelta: clampFiniteDelta(opt.effects?.moralDelta, -25, 25),
          energyDelta: clampFiniteDelta(opt.effects?.energyDelta, -25, 25),
          coachTrustDelta: clampFiniteDelta(opt.effects?.coachTrustDelta, -25, 25),
          fansTrustDelta: clampFiniteDelta(opt.effects?.fansTrustDelta, -25, 25),
          boardTrustDelta: clampFiniteDelta(opt.effects?.boardTrustDelta, -25, 25),
          teammatesTrustDelta: clampFiniteDelta(opt.effects?.teammatesTrustDelta, -25, 25),
          marketValueDeltaEur: clampFiniteDelta(opt.effects?.marketValueDeltaEur, -5, 5),
          tagEarned: typeof opt.effects?.tagEarned === 'string' ? opt.effects.tagEarned : undefined,
          memoryTitle: typeof opt.effects?.memoryTitle === 'string' ? opt.effects.memoryTitle : undefined,
          memoryDesc: typeof opt.effects?.memoryDesc === 'string' ? opt.effects.memoryDesc : undefined
        }
      }))
    };
  }

  return pickProceduralCareerOpportunity(player, round, matchContext, eligibility);
}
