import { PlayerProfile, Club, MatchDecisionMoment, CareerOpportunity, PlayerAttributes } from '../types';
import { CLUBS, findClub } from '../data/clubs';
import { buildCareerPromptDossier } from './careerMemory';
import { createContextualMoment } from './matchSimulator';
import { callGeminiJson } from './geminiClient';
import { getPositionDisplayLabel } from '../utils/playerDisplay';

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
  const lineupBlock = lineupContext
    ? `
ESCALAÇÕES EM CAMPO AGORA (USE NOMES REAIS):
- Companheiros no ${player.currentClub}: ${(lineupContext.homeNames || []).slice(0, 6).join(', ') || lineupContext.allyName || 'Titulares'}
- Adversários no ${opponent.shortName}: Goleiro ${lineupContext.oppGk || 'Goleiro rival'}, Marcação direta ${lineupContext.oppDef || 'Zagueiro'}, Outros: ${(lineupContext.awayNames || []).slice(0, 5).join(', ')}`
    : '';

  const pz = lineupContext?.pitchZone;
  const zoneBlock = pz
    ? `
LOCALIZAÇÃO EXATA DA BOLA NO MAPA AGORA (RESPEITE OBRIGATORIAMENTE):
- Zona do gramado: ${pz.zoneLabel} (eixo X=${pz.x}/100 onde 0=seu gol e 100=gol rival; Y=${pz.y}/100)
- Posse atual: ${pz.possession === 'home' ? `COM SEU CLUBE (${player.currentClub})` : `COM O ADVERSÁRIO (${opponent.shortName})`}
- COERÊNCIA ESPACIAL RÍGIDA:
  ${pz.possession === 'away' ? `* A bola é do ${opponent.shortName}: crie um lance DEFENSIVO ou de PRESSÃO/DESARME (não invente chute seu ao gol agora).` : ''}
  ${pz.x < 35 ? `* A bola está no SEU CAMPO DE DEFESA: crie um lance de marcação, proteção de área, recuo ou saída sob pressão — NUNCA crie lateral ofensivo ou finalização perto da área rival.` : pz.x >= 68 ? `* A bola está no ÚLTIMO TERÇO DE ATAQUE: agora cabem cruzamentos, dribles na área, lateral ofensivo rápido ou finalizações.` : `* A bola está no MEIO-CAMPO: crie construção tática, quebra de linhas, transição ou combate no setor central.`}`
    : '';

  const prompt = `Você é o gerador de lances e decisões táticas de um jogo RPG de futebol realista no Brasil (estilo Football Manager + EA Sports FC).
Crie um lance capital de jogo no minuto ${minute}' da partida entre ${player.currentClub} (${score.home}) x (${score.away}) ${opponent.name}.

PERFIL DO JOGADOR:
- Nome: ${player.name} "${player.surname}" (#${player.number})
- Posição: ${player.position} (${getPositionDisplayLabel(player.position)})
- Estilo/Arquétipo: ${player.playStyleName || getPositionDisplayLabel(player.position)}
- Idade: ${player.age} anos | OVR: ${player.ovr}
- Atributos principais: Finalização ${player.attributes.finalization}, Passe ${player.attributes.passing}, Drible ${player.attributes.dribbling}, Visão ${player.attributes.vision}, Físico ${player.attributes.physical}, Velocidade ${player.attributes.pace}, Defesa ${player.attributes.defense}.
${lineupBlock}${zoneBlock}

${dossier}

O jogador acabou de entrar em um lance importante da partida.
Gere 4 OPÇÕES DE ESCOLHA autênticas e coerentes com a posição ${player.position}, misturando técnica, inteligência tática e intensidade real (ex: finalização, passe/enfiada decisiva, fechamento defensivo/desarme ou drible).
REGRA DE OURO DO CAMPO "successImpact":
- Use "goal" APENAS se a opção for um chute/finalização direta ao gol.
- Use "assist" APENAS se a opção for um passe ou cruzamento direto que deixa o companheiro na cara do gol.
- Use "great_play" para TODO lance defensivo (fechar linha de passe, desarme, interceptação, recuo seguro), drible no meio, retenção de bola ou liderança. NUNCA marque ação defensiva como "assist" ou "goal".

Responda ESTRITAMENTE em formato JSON com esta estrutura:
{
  "contextTitle": "Título curto e limpo do lance sem colchetes",
  "situationText": "Texto de 2 a 3 frases descrevendo vividamente o lance, os nomes reais de companheiros/adversários e onde a bola está no gramado.",
  "options": [
    {
      "id": "opt_1",
      "label": "Nome curto da jogada",
      "description": "Detalhe técnico e corporal da execução",
      "primaryStat": "finalizacao" | "passe" | "drible" | "visao" | "fisico" | "velocidade" | "defesa",
      "risk": "baixo" | "medio" | "alto",
      "actionType": "finalizacao" | "passe" | "cruzamento" | "drible" | "desarme" | "posicionamento" | "retencao" | "malandragem" | "briga" | "lideranca" | "catimba",
      "successImpact": "goal" | "assist" | "great_play",
      "successNarrative": "Explicação passo a passo de como a jogada deu certo sem tags entre colchetes",
      "failureNarrative": "Explicação passo a passo do corte, defesa do goleiro ou erro sem tags entre colchetes"
    }
  ]
}`;

  const parsed = await callGeminiJson<any>(prompt, {
    temperature: 0.82,
    apiKeyOverride: apiKey,
    timeoutMs: 6000
  });

  if (parsed && Array.isArray(parsed.options) && parsed.options.length >= 3) {
    const statMap: Record<string, keyof PlayerAttributes> = {
      finalizacao: 'finalization',
      finalization: 'finalization',
      finishing: 'finishing',
      passe: 'passing',
      passing: 'passing',
      drible: 'dribbling',
      dribbling: 'dribbling',
      visao: 'vision',
      vision: 'vision',
      fisico: 'physical',
      physical: 'physical',
      velocidade: 'pace',
      pace: 'pace',
      defesa: 'defense',
      defense: 'defense'
    };

    return {
      id: `ai_moment_${minute}_${Date.now()}`,
      minute,
      isAIGenerated: true,
      contextTitle: parsed.contextTitle || `Lance Decisivo aos ${minute}'`,
      scoreBefore: score,
      situationText: parsed.situationText || `A bola queima nos pés de ${player.surname} no minuto ${minute}!`,
      zoneId: pz?.zoneId,
      zoneLabel: pz?.zoneLabel,
      ballCoords: pz ? { x: pz.x, y: pz.y } : undefined,
      possession: pz?.possession,
      options: parsed.options.slice(0, 4).map((opt: any, idx: number) => {
        const sanitizedImpact =
          opt.successImpact === 'goal' || opt.successImpact === 'assist' || opt.successImpact === 'great_play'
            ? opt.successImpact
            : undefined;
        return {
          id: opt.id || `opt_${idx}`,
          label: opt.label || 'Ação Tática',
          description: opt.description || '',
          primaryStat: statMap[opt.primaryStat] || 'passing',
          risk: opt.risk || (idx === 2 ? 'alto' : idx === 0 ? 'medio' : 'baixo'),
          actionType: opt.actionType || 'passe',
          successImpact: sanitizedImpact,
          successNarrative: opt.successNarrative,
          failureNarrative: opt.failureNarrative,
          statBonus: opt.risk === 'alto' ? 12 : opt.risk === 'medio' ? 8 : 5,
          coachBonus: opt.actionType === 'lideranca' ? 6 : 3,
          fansBonus: opt.risk === 'alto' || opt.actionType === 'briga' ? 8 : 3,
          teammatesBonus: opt.actionType === 'briga' || opt.actionType === 'lideranca' ? 10 : 2
        };
      })
    };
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
  assisterName?: string;
  scorerName?: string;
  markerName: string;
  gkName: string;
  coachName: string;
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
    assisterName,
    scorerName,
    markerName,
    gkName,
    coachName,
    apiKey,
  } = params;

  const outcomeRule =
    impact === 'goal'
      ? `DESFECHO OFICIAL CONFIRMADO: GOL DE ${player.name} "${player.surname}"! ${assisterName ? `Assistência de ${assisterName}.` : 'Jogada individual.'} Goleiro batido: ${gkName}. NÃO invente outro autor do gol.`
      : impact === 'assist'
      ? `DESFECHO OFICIAL CONFIRMADO: ASSISTÊNCIA DE ${player.surname} PARA O GOL DE ${scorerName || 'companheiro'}! Goleiro batido: ${gkName}.`
      : impact === 'yellow_card' || impact === 'red_card'
      ? `DESFECHO OFICIAL CONFIRMADO: ${impact === 'red_card' ? 'CARTÃO VERMELHO / EXPULSÃO' : 'CARTÃO AMARELO'} no lance envolvendo ${markerName}. NÃO foi gol nem assistência.`
      : success
      ? `DESFECHO OFICIAL CONFIRMADO: ÓTIMA JOGADA TÁTICA / DEFENSIVA (${impact}) sem gol nem assistência. Explique claramente como ${player.surname} executou a ação diante de ${markerName}.`
      : `DESFECHO OFICIAL CONFIRMADO: LANCE NÃO CONCLUÍDO EM GOL (${impact}). ${gkName} ou ${markerName} interromperam a jogada. NÃO diga que foi gol.`;

  const prompt = `Você é o narrador de campo oficial de uma partida de futebol em português do Brasil (estilo transmissão emocionante de TV/rádio, sem usar tags entre colchetes).
Narre em detalhes como a jogada aconteceu dentro do gramado aos ${minute}' de ${clubName} ${score.home} x ${score.away} ${opponentName} no estádio ${stadium}.

CONTEXTO DO LANCE:
- Jogador controlado: ${player.name} "${player.surname}" (#${player.number}, ${player.position}, pé ${player.preferredFoot})
- Setor do campo: ${zoneLabel}
- Situação original: ${situationText}
- Decisão escolhida pelo jogador: ${optionLabel}
- Marcador envolvido: ${markerName} | Goleiro rival: ${gkName} | Técnico: ${coachName}
- ${outcomeRule}

Responda ESTRITAMENTE em JSON com 4 campos curtos e vívidos (máx 2 frases cada, ZERO colchetes como [GOL]):
{
  "cleanTitle": "Manchete curta do lance (ex: Pintura de canhota no ângulo! ou Cortou a linha de passe de Tsygankov!)",
  "buildStep": "Como a bola chegou ao lance e a movimentação antes do toque.",
  "actionStep": "Como o jogador posicionou o corpo e executou '${optionLabel}' contra ${markerName}.",
  "outcomeStep": "Consequência exata no gramado fiel ao desfecho oficial confirmado acima.",
  "coachQuote": "Fala curta do técnico ${coachName} (ou companheiro) reagindo da beira do campo sem aspas duplicadas."
}`;

  const parsed = await callGeminiJson<any>(prompt, {
    temperature: 0.72,
    apiKeyOverride: apiKey,
    timeoutMs: 1650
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

/**
 * Avalia com rigor quais tipos de acontecimentos fazem sentido considerando partidas reais disputadas,
 * média recente em campo, participações em gol e localização geográfica do clube atual.
 */
export function getEligibleOpportunityThemes(
  player: PlayerProfile,
  matchContext?: RecentMatchContext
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

/**
 * Gera acontecimentos aleatórios e oportunidades de carreira entre as rodadas.
 * Conecta com o Google Gemini 2.5 Flash para criar dilemas e oportunidades inéditos
 * ou aciona o gerador procedural de alta fidelidade como fallback contínuo.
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
  const coachName = clubObj.coachName || 'Comissão Técnica';
  const squad = clubObj.squad || [];
  const veteranTeammate = squad.find(s => s.age >= 28 && s.id !== player.id)?.name || 'Líder Experiente';
  const youngTeammate = squad.find(s => s.age <= 21 && s.id !== player.id)?.name || 'Jovem da Base';

  const matchSummary = matchContext ? `
- Último Jogo: contra ${matchContext.opponentName || 'adversário'}
- Gols Marcados no Jogo: ${matchContext.playerGoals ?? 0} | Assistências: ${matchContext.playerAssists ?? 0}
- Nota da Partida: ${matchContext.playerRating ?? 6.5}
- Placar Final: ${matchContext.playerScore ?? 0} x ${matchContext.opponentScore ?? 0}
- Levou Cartão Amarelo: ${matchContext.hadYellowCard ? 'Sim (em dividida ou discussão)' : 'Não'}
- Foi Expulso (Vermelho): ${matchContext.hadRedCard ? 'Sim' : 'Não'}
- Sofreu Alerta Médico / Lesão: ${matchContext.wasInjured ? 'Sim (sentiu desconforto no jogo)' : 'Não'}
` : '- Sem dados detalhados da última partida.';

  const allowedVertentesText = [
    eligibility.allowedThemes.includes('scout')
      ? `- 'scout' (Sondagens de Olheiros): Gigantes das Top 5 ligas europeias com observadores na tribuna após as últimas atuações reais (${eligibility.seasonGames} jogos, nota média ${eligibility.recentAvgRating.toFixed(1)}). ${eligibility.isAlreadyInEurope ? `ATENÇÃO: o jogador JÁ ATUA NA EUROPA (${clubObj.name} - ${clubObj.country}). NUNCA diga "abrir portas na Europa" ou "ir para a Europa"; fale de interesse de clubes das Top 5 ligas europeias (Premier League, Bundesliga, La Liga).` : ''}`
      : null,
    eligibility.allowedThemes.includes('sponsorship')
      ? `- 'sponsorship' (Contratos de Patrocínio & Marcas): Propostas comerciais de marcas esportivas (Nike, Adidas, Puma, Mizuno) com chuteiras exclusivas e bônus por metas.`
      : null,
    `- 'locker_room' (Dilemas de Vestiário & Política do Clube): Apoiar um companheiro experiente em crise que foi vaiado vs apoiar o treinador; disputa de batedor de pênalti; bastidores do elenco no CT.`
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `Você é o Diretor Criativo e Roteirista de Bastidores do jogo RPG de futebol 'CRAQUE: Modo Carreira'.
Crie um ACONTECIMENTO DE BASTIDORES & OPORTUNIDADE DE CARREIRA realista, vivo e contextual entre uma rodada e outra.

PERFIL DO JOGADOR:
- Nome: ${player.name} "${player.surname}" (#${player.number})
- Idade: ${player.age} anos | Posição: ${player.position} | OVR: ${player.ovr}
- Clube Atual: ${player.currentClub} (${clubObj.country} - Técnico: ${coachName})
- Companheiro Veterano do Elenco: ${veteranTeammate}
- Companheiro Jovem: ${youngTeammate}
- Rodada da Temporada: ${round} de 38 (Ano ${player.seasonYear})
- Jogos na Carreira: ${eligibility.totalCareerGames} (${eligibility.seasonGames} na temporada atual, ${player.currentSeasonStats?.goals || 0} gols, ${player.currentSeasonStats?.assists || 0} assistências, nota média recente ${eligibility.recentAvgRating.toFixed(1)}).
- Confiança da Torcida: ${player.relationships?.fans ?? 70}% | Confiança do Técnico: ${player.relationships?.coach ?? 65}% | Vestiário: ${player.relationships?.teammates ?? 75}%
${matchSummary}

ESCOLHA ESTRITAMENTE UMA DESTAS VERTENTES ELEGÍVEIS AGORA:
${allowedVertentesText}

A situação deve ser CRUA, REALISTA e coerente com o número real de jogos e clube do atleta.
Gere 3 OPÇÕES DE ESCOLHA com prós e contras reais (nenhuma opção deve ser 100% perfeita, todas têm consequências e trade-offs).

Responda ESTRITAMENTE em formato JSON com esta estrutura:
{
  "type": ${eligibility.allowedThemes.map(t => `"${t}"`).join(' | ')},
  "title": "Manchete impactante de bastidor",
  "subtitle": "Subtítulo contextual",
  "description": "Texto imersivo de 2 a 3 parágrafos curtos detalhando a situação com nomes reais e bastidores do clube.",
  "source": "${eligibility.isAlreadyInEurope ? 'Fabrizio Romano / Bastidores do Futebol Europeu' : 'ge.globo / Fabrizio Romano / Bastidores do Mercado'}",
  "badge": "TAG CURTA (ex: 🔍 OLHO DO MERCADO / 👟 PATROCÍNIO NIKE / 👥 DILEMA NO VESTIÁRIO)",
  "badgeColor": "#F59E0B",
  "options": [
    {
      "id": "opt_1",
      "label": "Título da postura",
      "description": "Explicação da atitude tomada pelo atleta",
      "risk": "baixo" | "medio" | "alto",
      "consequenceText": "Resumo em 1 frase da repercussão no clube e na mídia",
      "effects": {
        "moralDelta": 5,
        "coachTrustDelta": 8,
        "fansTrustDelta": -3,
        "teammatesTrustDelta": 4,
        "boardTrustDelta": 5,
        "marketValueDeltaEur": 1.2,
        "tagEarned": "#TagDePersonalidade",
        "memoryTitle": "Título para o Caderno de Memórias",
        "memoryDesc": "Descrição do marco no dossiê da carreira"
      }
    }
  ]
}`;

  const parsed = await callGeminiJson<any>(prompt, {
    temperature: 0.85,
    apiKeyOverride: apiKey
  });

  if (
    parsed &&
    parsed.title &&
    Array.isArray(parsed.options) &&
    parsed.options.length >= 2 &&
    eligibility.allowedThemes.includes(parsed.type)
  ) {
    return {
      id: `gemini_opp_${round}_${Date.now()}`,
      type: parsed.type,
      title: parsed.title,
      subtitle: parsed.subtitle || 'Acontecimento de Carreira',
      description: parsed.description,
      source: parsed.source || 'Bastidores do Futebol',
      badge: parsed.badge || '✨ OPORTUNIDADE',
      badgeColor: parsed.badgeColor || '#F59E0B',
      options: parsed.options.slice(0, 3).map((opt: any, idx: number) => ({
        id: opt.id || `opt_${idx}`,
        label: opt.label || 'Decisão',
        description: opt.description || '',
        risk: opt.risk || (idx === 0 ? 'medio' : idx === 1 ? 'alto' : 'baixo'),
        consequenceText: opt.consequenceText || 'Sua escolha foi registrada nos bastidores.',
        effects: {
          moralDelta: opt.effects?.moralDelta ?? 0,
          energyDelta: opt.effects?.energyDelta ?? 0,
          coachTrustDelta: opt.effects?.coachTrustDelta ?? 0,
          fansTrustDelta: opt.effects?.fansTrustDelta ?? 0,
          boardTrustDelta: opt.effects?.boardTrustDelta ?? 0,
          teammatesTrustDelta: opt.effects?.teammatesTrustDelta ?? 0,
          marketValueDeltaEur: opt.effects?.marketValueDeltaEur ?? 0,
          tagEarned: opt.effects?.tagEarned,
          memoryTitle: opt.effects?.memoryTitle,
          memoryDesc: opt.effects?.memoryDesc
        }
      }))
    };
  }

  // 2. Motor Procedural Vivo e Contextual (Fallback Imediato de Alta Fidelidade)
  return generateProceduralCareerOpportunity(player, round, matchContext, eligibility);
}

/**
 * Gerador procedural vivo e hiper-realista que analisa o contexto do jogador
 * quando o Gemini estiver offline ou sem chave configurada.
 */
function generateProceduralCareerOpportunity(
  player: PlayerProfile,
  round: number,
  matchContext?: RecentMatchContext,
  eligibilityArg?: OpportunityEligibility
): CareerOpportunity {
  const eligibility = eligibilityArg || getEligibleOpportunityThemes(player, matchContext);
  const clubObj = findClub(player.currentClub);
  const coachName = clubObj.coachName || 'Comissão Técnica';
  const squad = clubObj.squad || [];
  const veteran = squad.find(s => s.age >= 28 && s.id !== player.id)?.name || 'Líder Experiente';
  const playerGoals = matchContext?.playerGoals ?? 0;
  const isHighScorer = playerGoals >= 2 || (player.currentSeasonStats?.goals || 0) >= 3;

  // Decide a temática ESTRITAMENTE dentre os temas elegíveis
  const eligible = eligibility.allowedThemes;
  let chosenTheme: 'scout' | 'sponsorship' | 'locker_room' =
    eligible[Math.floor(Math.abs(round + (player.id?.length || 0))) % eligible.length] || 'locker_room';

  if (isHighScorer && Math.random() < 0.6) {
    const perfThemes = eligible.filter(t => t === 'scout' || t === 'sponsorship');
    if (perfThemes.length > 0) {
      chosenTheme = perfThemes[Math.floor(Math.random() * perfThemes.length)];
    }
  } else if (matchContext?.hadYellowCard || matchContext?.wasInjured) {
    chosenTheme = 'locker_room';
  }

  // VERTENTE 1: SONDAGENS DE OLHEIROS & MERCADO
  if (chosenTheme === 'scout') {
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
      id: `proc_scout_${round}_${Date.now()}`,
      type: 'scout',
      title: `${pickedScout.scout} Presente no Estádio!`,
      subtitle: eligibility.isAlreadyInEurope
        ? `Radar das Top 5 Ligas: Relatório Técnico da ${pickedScout.league}`
        : `Radar Europeu: Relatório Técnico da ${pickedScout.league}`,
      description: `Após as suas boas atuações ${statsSnippet}com a camisa do ${player.currentClub}, emissários enviados por ${pickedScout.name} foram flagrados na tribuna de honra com pranchetas e tablets de scouts. Nos bastidores do clube, corre a informação de que eles buscam jovens com personalidade técnica sob pressão e já fizeram consultas preliminares ao seu empresário.`,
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
            ? `Seu nome ganha força na ${pickedScout.league} e seu valor dispara, mas o técnico e a diretoria cobrarão compromisso total.`
            : 'Seu nome vira febre nos jornais europeus e seu valor dispara, mas o técnico e a diretoria cobrarão compromisso total.',
          effects: {
            marketValueDeltaEur: pickedScout.bonusEur,
            moralDelta: 8,
            fansTrustDelta: -4,
            coachTrustDelta: -3,
            tagEarned: eligibility.isAlreadyInEurope ? '#RadarGigantes' : '#RadarEuropeu',
            memoryTitle: `Sondagem oficial de olheiros do ${pickedScout.name}`,
            memoryDesc: `Abriu conversas com observadores do ${pickedScout.name} (${pickedScout.league}), agitando os bastidores do mercado.`
          }
        },
        {
          id: 'scout_focus',
          label: 'Blindar o Foco no Clube e Ignorar Especulações',
          description: 'Reafirmar que sua prioridade absoluta é vencer títulos pelo clube antes de qualquer transferência.',
          risk: 'baixo',
          consequenceText: 'Ganha moral inquestionável com o treinador, diretoria e lideranças do vestiário.',
          effects: {
            coachTrustDelta: 10,
            boardTrustDelta: 8,
            teammatesTrustDelta: 6,
            fansTrustDelta: 9,
            moralDelta: 5,
            tagEarned: '#FocoTotal',
            memoryTitle: `Demonstrou lealdade ao ${player.currentClub} diante do assédio europeu`,
            memoryDesc: `Recusou se deslumbrar com olheiros do ${pickedScout.name} para priorizar o momento do clube.`
          }
        },
        {
          id: 'scout_performance',
          label: 'Usar o Assédio como Combustível nos Treinos',
          description: 'Dobrar a intensidade física e técnica nos coletivos para provar que está pronto para o topo mundial.',
          risk: 'medio',
          consequenceText: 'Chama a atenção positiva da comissão técnica e eleva seu rendimento em campo.',
          effects: {
            coachTrustDelta: 6,
            moralDelta: 7,
            marketValueDeltaEur: Number((pickedScout.bonusEur * 0.6).toFixed(1)),
            teammatesTrustDelta: 3,
            tagEarned: '#EvolucaoConstante',
            memoryTitle: 'Intensificou a rotina sob olhares europeus',
            memoryDesc: `Canalizou o interesse estrangeiro para subir o nível de dedicação tática diária.`
          }
        }
      ]
    };
  }

  // VERTENTE 2: CONTRATOS DE PATROCÍNIO & MARCAS ESPORTIVAS
  if (chosenTheme === 'sponsorship') {
    const sponsors = [
      { brand: 'Nike', boot: 'Mercurial Superfly Elite', rival: 'Adidas', bonus: 1.2 },
      { brand: 'Adidas', boot: 'Predator FT Accuracy', rival: 'Puma', bonus: 1.1 },
      { brand: 'Puma', boot: 'Future Ultimate DNA', rival: 'Nike', bonus: 1.0 },
      { brand: 'Red Bull Energy', boot: 'Campanha de Atleta Radical & Comercial de TV', rival: 'Gatorade', bonus: 0.9 }
    ];
    const sp = sponsors[Math.floor(Math.abs(round + (player.id?.charCodeAt(0) || 1))) % sponsors.length] || sponsors[0];

    return {
      id: `proc_sponsorship_${round}_${Date.now()}`,
      type: 'sponsorship',
      title: `Proposta de Patrocínio Oficial: Contrato com a ${sp.brand}!`,
      subtitle: `Contrato de Chuteiras (${sp.boot}) & Direitos Comerciais`,
      description: `Representantes comerciais da ${sp.brand} procuraram a diretoria e seu empresário formalizando uma proposta de patrocínio individual. A oferta inclui o fornecimento de modelos exclusivos da chuteira ${sp.boot}, bonificação financeira a cada gol e participação em campanhas publicitárias de alcance nacional.`,
      source: 'Mesa de Negociações Comerciais',
      badge: '👟 CONTRATO COMERCIAL',
      badgeColor: '#10B981',
      options: [
        {
          id: 'sponsor_aggressive',
          label: `Assinar com a ${sp.brand} com Cláusula Agressiva de Bônus por Gol`,
          description: 'Exigir bônus financeiro quadruplicado por gols decisivos em clássicos e jogos de mata-mata.',
          risk: 'medio',
          consequenceText: 'Contrato milionário assinado! Aumenta muito sua moral e valor comercial, mas coloca pressão por gols todo jogo.',
          effects: {
            moralDelta: 10,
            fansTrustDelta: 7,
            marketValueDeltaEur: sp.bonus,
            tagEarned: `#Atleta${sp.brand}`,
            memoryTitle: `Assinou contrato de patrocínio com a ${sp.brand}`,
            memoryDesc: `Firmou parceria comercial de peso para calçar a linha ${sp.boot} com bônus por gols decisivos.`
          }
        },
        {
          id: 'sponsor_safe',
          label: 'Priorizar Cláusula de Apoio Fisiológico e Longevidade',
          description: 'Negociar foco total em equipamentos de recuperação muscular e tecnologia de suporte médico.',
          risk: 'baixo',
          consequenceText: 'A comissão técnica e os preparadores físicos elogiam sua visão madura de carreira.',
          effects: {
            coachTrustDelta: 8,
            boardTrustDelta: 6,
            moralDelta: 6,
            marketValueDeltaEur: Number((sp.bonus * 0.7).toFixed(1)),
            tagEarned: '#ProfissionalismoTotal',
            memoryTitle: `Parceria com a ${sp.brand} focada em longevidade física`,
            memoryDesc: `Priorizou tecnologia de suporte muscular e condicionamento em contrato de patrocínio esportivo.`
          }
        },
        {
          id: 'sponsor_social',
          label: 'Incluir Cláusula Social de Doação para a Base de Sua Cidade',
          description: 'Condicionar a assinatura ao envio de pares de chuteiras e bolas para escolinhas da sua infância.',
          risk: 'baixo',
          consequenceText: 'Gesto elogiado por torcedores em todas as redes sociais e reverenciado no vestiário.',
          effects: {
            fansTrustDelta: 12,
            teammatesTrustDelta: 8,
            moralDelta: 8,
            tagEarned: '#ÍdoloDaComunidade',
            memoryTitle: 'Cláusula social exemplar em contrato de chuteiras',
            memoryDesc: `Exigiu doação de materiais para escolinhas da base em seu acordo com a ${sp.brand}.`
          }
        }
      ]
    };
  }

  // VERTENTE 3: DILEMAS DE VESTIÁRIO & POLÍTICA DO CLUBE
  return {
    id: `proc_locker_${round}_${Date.now()}`,
    type: 'locker_room',
    title: `Dilema no Vestiário: Apoiar o Colega ${veteran} ou Seguir a Cartilha?`,
    subtitle: `Tensão Interna: Crise de Confiança & Hierarquia do Elenco`,
    description: `O clima esquentou após a reunião técnica no CT do ${player.currentClub}. O veterano ${veteran} vem sofrendo duras críticas da imprensa e foi vaiado por parte da torcida. O técnico ${coachName} cogita tirá-lo do time titular. No vestiário fechado, alguns atletas mais velhos cobraram que o grupo faça um pacto público em defesa do veterano, enquanto a diretoria pede foco estrito nas decisões da comissão técnica.`,
    source: 'Bastidores do Vestiário & Zona Mista',
    badge: '👥 CLIMA NO VESTIÁRIO',
    badgeColor: '#8B5CF6',
    options: [
      {
        id: 'locker_defend_friend',
        label: `Ficar ao Lado de ${veteran} e dos Líderes do Vestiário`,
        description: 'Dar declarações públicas de apoio ao companheiro e abraçá-lo diante das câmeras no treino.',
        risk: 'medio',
        consequenceText: 'Ganha respeito eterno dos jogadores mais influentes do elenco, mas gera desconforto com a diretoria.',
        effects: {
          teammatesTrustDelta: 12,
          fansTrustDelta: 3,
          coachTrustDelta: -2,
          boardTrustDelta: -5,
          moralDelta: 6,
          tagEarned: '#FechadoComOGrupo',
          memoryTitle: `Defendeu publicamente o colega ${veteran} em momento de crise`,
          memoryDesc: `Comprou o barulho dos veteranos no vestiário e fortaleceu os laços de união do elenco.`
        }
      },
      {
        id: 'locker_align_coach',
        label: `Alinhar-se à Decisão Tática do Treinador ${coachName}`,
        description: 'Declarar que o treinador é a autoridade máxima e que o clube está sempre acima de qualquer nome individual.',
        risk: 'alto',
        consequenceText: 'Conquista confiança irrestrita de Abel/treinador e da diretoria, mas causa faíscas com a ala dos cascudos.',
        effects: {
          coachTrustDelta: 10,
          boardTrustDelta: 8,
          teammatesTrustDelta: -7,
          moralDelta: 4,
          tagEarned: '#SoldadoDoTreinador',
          memoryTitle: `Respaldou a soberania tática de ${coachName}`,
          memoryDesc: `Defendeu a hierarquia da comissão técnica perante o elenco, priorizando o coletivo.`
        }
      },
      {
        id: 'locker_diplomatic',
        label: 'Postura Conciliadora: Chamar o Companheiro para uma Conversa no CT',
        description: 'Evitar holofotes da imprensa e oferecer apoio direto e reservado nos treinamentos da semana.',
        risk: 'baixo',
        consequenceText: 'Demonstra maturidade precoce de capitão, mantendo a paz com a comissão e com o elenco.',
        effects: {
          teammatesTrustDelta: 6,
          coachTrustDelta: 5,
          fansTrustDelta: 4,
          moralDelta: 5,
          tagEarned: '#LiderancaMaturidade',
          memoryTitle: 'Intermediou crise de vestiário com serenidade',
          memoryDesc: `Agiu nos bastidores para apagar o incêndio entre líderes do elenco e a comissão técnica.`
        }
      }
    ]
  };
}
