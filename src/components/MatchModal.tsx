import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Club, 
  MatchDecisionMoment, 
  MatchDecisionOption, 
  MatchOutcome, 
  PlayerProfile, 
  MatchFixture, 
  PostMatchInterview,
  MatchLineupPlayer,
  MatchSubstitutionEvent,
  PlayerInjury,
  MatchGoalEvent,
  PlayingTimeRole,
  LiveMatchPosture
} from '../types';
import { 
  generateMatchMoments, 
  resolveDecision, 
  DecisionResolutionResult,
  evaluateOptionSuitability, 
  calculateMatchProbabilities, 
  generateMatchTimeline, 
  generateMatchMomentMinutes, 
  createContextualMoment, 
  DecisionEvaluation, 
  MatchOdds, 
  AmbientMatchEvent,
  generateTeamLineupAndBench,
  tickLineupStamina,
  tickLineupLiveRatings,
  triggerTacticalSubstitution,
  updateRatingsOnGoal,
  updateRatingsOnAmbientEvent,
  updateRatingsOnDecisionDuel,
  evaluatePreMatchRest,
  findNamedTeammateInTexts
} from '../services/matchSimulator';
import { evaluateInMatchInjuryRisk, createInjuryNewsArticle } from '../services/injuryAndMedicalService';
import { generatePostMatchStory } from '../services/aiStoryEngine';
import { generatePostMatchInterview, generateAIPostMatchInterview } from '../services/postMatchInterviewService';
import { generateAIDecisionMoment, narratePlayOutcomeWithGemini } from '../services/dynamicCareerEngine';
import { createMemory } from '../services/careerMemory';
import { recordMatchTeammateChemistry, recordBrawlTeammateDefense } from '../services/teammateAffinityService';
import { generateMatchNewsArticle, getOrInitNewsFeed } from '../services/newsService';
import { getSquadHierarchy } from '../services/squadHierarchyService';
import { simulateMarketWindowForClubs } from '../services/clubTransferAIService';
import { syncActiveLeaguesUpToRound } from '../services/syncLeagueSimulationService';
import { nationalTeamToClub } from '../services/tournamentService';
import { triggerHaptic } from '../services/hapticsService';
import { getNationalTeamForPlayer } from '../data/nationalTeams';
import { CLUBS, findClub } from '../data/clubs';
import { ClubBadge } from './ClubBadge';
import { MatchPitchRadar, getCoordinatesForPosition } from './MatchPitchRadar';
import { MatchLineupSidebar } from './MatchLineupSidebar';
import { MatchIntroView } from './match/MatchIntroView';
import { MatchHalftimeView } from './match/MatchHalftimeView';
import { MatchMicroDuelView } from './match/MatchMicroDuelView';
import { MatchDecisionView } from './match/MatchDecisionView';
import { MatchPostMatchView } from './match/MatchPostMatchView';
import {
  evaluatePlayerTransferStatus,
  updateCompetitorFormFromLineup,
} from '../services/playingTimeService';
import {
  advanceLivePitchState,
  alignPitchStateForPositionDecision,
  classifyBallZone,
  computePostPlayBallState,
  LivePitchState,
} from '../services/pitchZoneEngine';
import {
  buildAmbientGoalNarration,
  buildImmersivePlayBreakdown,
  getMomentFieldContext,
  ImmersivePlayBreakdown,
  MomentFieldContext,
  stripBracketTags,
} from '../services/matchImmersionService';
import {
  MatchPlayLogEntry,
  ActiveSeniorLeader,
  PendingChainEvent,
  evaluateChainedFollowUp,
  buildChainedProceduralMoment,
} from '../services/matchChainEngine';
import { getEffectiveClubCoachName, rollMatchWeatherCondition } from '../services/backstageTwistsService';
import { getCoachPersonality } from '../services/coachPersonalityService';
import {
  LIVE_POSTURE_CONFIGS,
  buildHalftimeTalk,
  HalftimeTalkData,
  HalftimeTalkOption,
  shouldTriggerMicroDuel,
  resolveMicroDuel,
  MicroDuelContext,
  DuelCorner,
  DuelStyle,
  recordRivalryHeat,
  getHottestMatchRival,
  MatchRivalryHeat,
  computeMatchEnergyImpact,
} from '../services/liveMatchInteractivityService';
import confetti from 'canvas-confetti';
import { 
  Trophy, 
  Sparkles, 
  ShieldAlert, 
  CheckCircle, 
  ArrowRight, 
  Play, 
  Pause, 
  FastForward, 
  RotateCcw,
  X,
  Volume2,
  Zap,
  Eye,
  Shield,
  BarChart3,
  Flame,
  Battery,
  BatteryCharging,
  BatteryWarning,
  Activity,
  ArrowRightLeft,
  Users,
  HeartPulse,
  MessageSquare,
  Clock,
  Radio,
  Square,
  Crown,
  Swords,
  AlertTriangle,
  Heart
} from 'lucide-react';

interface MatchModalProps {
  player: PlayerProfile;
  opponent: Club;
  fixture?: MatchFixture;
  apiKey?: string;
  onMatchComplete: (updatedPlayer: PlayerProfile, outcome: MatchOutcome) => void;
  onClose: () => void;
}

interface MatchCommentaryItem {
  id: string;
  minute: number;
  text: string;
  type: 'info' | 'danger' | 'goal' | 'decision' | 'card' | 'whistle';
}

export const MatchModal: React.FC<MatchModalProps> = ({
  player,
  opponent,
  fixture,
  apiKey,
  onMatchComplete,
  onClose
}) => {
  const userNT = getNationalTeamForPlayer(player.nationality);
  const playerClub = fixture?.isNationalTeamMatch
    ? nationalTeamToClub(userNT)
    : findClub(player.currentClub);

  const [stage, setStage] = useState<
    | 'intro'
    | 'simulating'
    | 'halftime_talk'
    | 'decision_prompt'
    | 'micro_duel'
    | 'play_replay'
    | 'decision_result'
    | 'post_match'
  >('intro');
  const [activeMoment, setActiveMoment] = useState<MatchDecisionMoment | null>(null);
  const [momentMinutes, setMomentMinutes] = useState<number[]>([]);
  const usedScenarioKeys = useRef<Set<string>>(new Set());

  // Imersão em Campo & Replay 2D
  const [activeFieldContext, setActiveFieldContext] = useState<MomentFieldContext | null>(null);
  const [activeBreakdown, setActiveBreakdown] = useState<ImmersivePlayBreakdown | null>(null);
  const [replayFrameIndex, setReplayFrameIndex] = useState<number>(0);
  const replayTimersRef = useRef<number[]>([]);
  const replayTokenRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const hasFinishedRef = useRef<boolean>(false);
  const chosenInterviewAnswerRef = useRef<any | null>(null);
  const subAlertTimerRef = useRef<number | null>(null);

  const clearReplayTimers = () => {
    replayTimersRef.current.forEach(id => window.clearTimeout(id));
    replayTimersRef.current = [];
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      replayTokenRef.current += 1;
      clearReplayTimers();
      if (subAlertTimerRef.current !== null) {
        window.clearTimeout(subAlertTimerRef.current);
        subAlertTimerRef.current = null;
      }
    };
  }, []);

  const showSubAlertBanner = (subEvent: MatchSubstitutionEvent) => {
    setActiveSubstitutionAlert(subEvent);
    if (subAlertTimerRef.current !== null) {
      window.clearTimeout(subAlertTimerRef.current);
    }
    subAlertTimerRef.current = window.setTimeout(() => {
      subAlertTimerRef.current = null;
      if (isMountedRef.current) {
        setActiveSubstitutionAlert(null);
      }
    }, 4500);
  };

  const startPlayReplay = (breakdown: ImmersivePlayBreakdown, onFinalFrameReached?: () => void) => {
    clearReplayTimers();
    setActiveBreakdown(breakdown);
    setReplayFrameIndex(0);
    setStage('play_replay');

    const t1 = window.setTimeout(() => {
      setReplayFrameIndex(1);
    }, 550);
    const t2 = window.setTimeout(() => {
      setReplayFrameIndex(2);
      if (onFinalFrameReached) onFinalFrameReached();
    }, 1150);
    const t3 = window.setTimeout(() => {
      setStage('decision_result');
    }, 1750);

    replayTimersRef.current = [t1, t2, t3];
  };

  // Relógio Minuto a Minuto (0 a 90)
  const [currentMinute, setCurrentMinute] = useState(0);
  const currentMinuteRef = useRef(0);
  const [isPaused, setIsPaused] = useState(false);
  const [simSpeed, setSimSpeed] = useState<1 | 2 | 4>(1); // 1 = normal (padrão), 2 = rápido, 4 = turbo

  // Coordenadas da Bola no Campo (Memoizado para evitar recriação contínua e cancelamento do timer)
  const playerBaseCoords = useMemo(() => {
    return getCoordinatesForPosition(player.position, playerClub.formation || '4-3-3');
  }, [player.position, playerClub.formation]);
  const [ballCoords, setBallCoords] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [isBallWithPlayer, setIsBallWithPlayer] = useState(false);
  const initialLivePitch: LivePitchState = {
    x: 50,
    y: 50,
    possession: 'home',
    ...classifyBallZone(50, 50, 'home')
  };
  const [livePitchState, setLivePitchState] = useState<LivePitchState>(initialLivePitch);
  const livePitchStateRef = useRef<LivePitchState>(initialLivePitch);

  // Feed de Comentários / Lances Minuto a Minuto
  const [commentaryFeed, setCommentaryFeed] = useState<MatchCommentaryItem[]>([]);
  const commentaryScrollRef = useRef<HTMLDivElement>(null);

  // Placar do Jogo & Autores dos Gols
  const [playerScore, setPlayerScore] = useState(0);
  const [opponentScore, setOpponentScore] = useState(0);
  const [matchGoalEvents, setMatchGoalEvents] = useState<MatchGoalEvent[]>([]);
  const matchGoalEventsRef = useRef<MatchGoalEvent[]>([]);

  // Estatísticas do Jogador no Jogo
  const [playerGoals, setPlayerGoals] = useState(0);
  const [playerAssists, setPlayerAssists] = useState(0);
  const [playerRating, setPlayerRating] = useState(6.5);
  const [highlightMoments, setHighlightMoments] = useState<MatchOutcome['highlightMoments']>([]);
  const highlightMomentsRef = useRef<MatchOutcome['highlightMoments']>([]);
  const playerGoalsRef = useRef(0);
  const playerAssistsRef = useRef(0);

  const appendGoalEvent = (evt: MatchGoalEvent) => {
    const next = [...matchGoalEventsRef.current, evt];
    matchGoalEventsRef.current = next;
    setMatchGoalEvents(next);
  };

  const appendHighlightMoment = (item: MatchOutcome['highlightMoments'][number]) => {
    const next = [...highlightMomentsRef.current, item];
    highlightMomentsRef.current = next;
    setHighlightMoments(next);
  };

  // Feedback da Decisão Atual (Suporte Não-Binário & Trade-offs)
  const [lastDecisionTitle, setLastDecisionTitle] = useState('');
  const [lastDecisionText, setLastDecisionText] = useState('');
  const [lastDecisionSuccess, setLastDecisionSuccess] = useState(false);
  const [lastDecisionEval, setLastDecisionEval] = useState<DecisionEvaluation | null>(null);
  const [lastDecisionResult, setLastDecisionResult] = useState<DecisionResolutionResult | null>(null);

  // Cartões & Disciplina em Campo
  const [playerYellowCards, setPlayerYellowCards] = useState<number>(0);
  const [playerIsSentOff, setPlayerIsSentOff] = useState<boolean>(false);

  // História e Manchete pós-jogo
  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [postMatchStory, setPostMatchStory] = useState<any>(null);
  const [matchMotm, setMatchMotm] = useState<MatchOutcome['motm'] | null>(null);

  // Zona Mista & Entrevista Pós-Jogo
  const [interview, setInterview] = useState<PostMatchInterview | null>(null);
  const [chosenInterviewAnswer, setChosenInterviewAnswer] = useState<any | null>(null);
  const [relationshipDeltas, setRelationshipDeltas] = useState({ coach: 0, fans: 0, board: 0, teammates: 0 });
  const [chosenMatchDecisions, setChosenMatchDecisions] = useState<Array<{
    minute: number;
    label: string;
    actionType?: string;
    success: boolean;
    impact: string;
  }>>([]);

  // Probabilidades Táticas e Linha do Tempo Ambiental
  const [matchOdds, setMatchOdds] = useState<MatchOdds | null>(null);
  const [ambientEvents, setAmbientEvents] = useState<AmbientMatchEvent[]>([]);

  // Escalações, Banco, Estamina e Substituições
  const [homeLineup, setHomeLineup] = useState<MatchLineupPlayer[]>([]);
  const [homeBench, setHomeBench] = useState<MatchLineupPlayer[]>([]);
  const [awayLineup, setAwayLineup] = useState<MatchLineupPlayer[]>([]);
  const [awayBench, setAwayBench] = useState<MatchLineupPlayer[]>([]);
  const homeLineupRef = useRef<MatchLineupPlayer[]>([]);
  const homeBenchRef = useRef<MatchLineupPlayer[]>([]);
  const awayLineupRef = useRef<MatchLineupPlayer[]>([]);
  const awayBenchRef = useRef<MatchLineupPlayer[]>([]);

  // Refs de estado para garantir que o timer da simulação não seja recriado e cancelado a cada tick
  const playerScoreRef = useRef(0);
  const opponentScoreRef = useRef(0);
  const momentMinutesRef = useRef<number[]>([]);
  const ambientEventsRef = useRef<AmbientMatchEvent[]>([]);
  const initializedMatchRef = useRef<string | null>(null);

  // Chave única e imutável para esta partida específica
  const matchSessionKey = `${player.id}_${player.currentClub}_${opponent.id}_r${fixture?.roundNumber || player.currentMatchDay || 1}_${player.seasonYear || 2026}`;

  // Clima & Gramado, Postura ao Vivo, Intervalo 45', Micro-Duelos e Memória de Rivalidade em Campo
  const matchWeather = useMemo(
    () => rollMatchWeatherCondition(player, opponent, fixture?.roundNumber || player.currentMatchDay || 1),
    [matchSessionKey]
  );
  const [livePosture, setLivePosture] = useState<LiveMatchPosture>('equilibrado');
  const livePostureRef = useRef<LiveMatchPosture>('equilibrado');
  const halftimeDoneRef = useRef<boolean>(false);
  const halftimeWhistleShownRef = useRef<boolean>(false);
  const [halftimeData, setHalftimeData] = useState<HalftimeTalkData | null>(null);
  const [halftimeReaction, setHalftimeReaction] = useState<string | null>(null);
  const secondHalfBonusRef = useRef<number>(0);
  const halftimeEnergyDeltaRef = useRef<number>(0);
  const [activeMicroDuel, setActiveMicroDuel] = useState<MicroDuelContext | null>(null);
  const [duelCorner, setDuelCorner] = useState<DuelCorner>('left');
  const [duelStyle, setDuelStyle] = useState<DuelStyle>('placed');
  const microDuelsCountRef = useRef<number>(0);
  const matchRivalryRef = useRef<Record<string, MatchRivalryHeat>>({});
  const playerRatingRef = useRef<number>(6.5);
  const playerIsSentOffRef = useRef<boolean>(false);

  // Sincroniza refs com states
  useEffect(() => { currentMinuteRef.current = currentMinute; }, [currentMinute]);
  useEffect(() => { playerScoreRef.current = playerScore; }, [playerScore]);
  useEffect(() => { opponentScoreRef.current = opponentScore; }, [opponentScore]);
  useEffect(() => { momentMinutesRef.current = momentMinutes; }, [momentMinutes]);
  useEffect(() => { ambientEventsRef.current = ambientEvents; }, [ambientEvents]);
  useEffect(() => { livePostureRef.current = livePosture; }, [livePosture]);
  useEffect(() => { playerRatingRef.current = playerRating; }, [playerRating]);
  useEffect(() => { playerIsSentOffRef.current = playerIsSentOff; }, [playerIsSentOff]);

  // Gestão de Carga / Minutagem Dinâmica & Papel no Jogo
  const hierarchy = getSquadHierarchy(player, opponent, fixture);
  const effectiveCoachName = getEffectiveClubCoachName(player, playerClub);
  const effectiveCoachPersonality = getCoachPersonality(effectiveCoachName, playerClub.name);
  const initialRole: PlayingTimeRole = hierarchy.naturalRole || 'sub_60';
  const plannedEntryMinute = hierarchy.plannedEntryMinute ?? (
    initialRole === 'start' ? 0 : initialRole === 'sub_60' ? 62 : initialRole === 'sub_late' ? 79 : 90
  );
  const [userRestMode, setUserRestMode] = useState<PlayingTimeRole>(initialRole);
  const userRestModeRef = useRef<PlayingTimeRole>(initialRole);
  const [actualEntryMinute, setActualEntryMinute] = useState<number | null>(initialRole === 'start' ? 0 : null);
  const actualEntryMinuteRef = useRef<number | null>(initialRole === 'start' ? 0 : null);
  const actualExitMinuteRef = useRef<number | null>(null);
  const [showSuperSubModal, setShowSuperSubModal] = useState(false);
  const [hasSubbedIn, setHasSubbedIn] = useState(initialRole === 'start');
  const hasSubbedInRef = useRef(initialRole === 'start');
  const [preMatchAdvice, setPreMatchAdvice] = useState<ReturnType<typeof evaluatePreMatchRest>>({
    shouldOfferRest: false,
    reason: 'tactical',
    title: '',
    message: '',
    coachQuote: '',
    recommendedAction: 'start'
  });

  // Alerta Visual de Substituição
  const [activeSubstitutionAlert, setActiveSubstitutionAlert] = useState<MatchSubstitutionEvent | null>(null);

  // Lesão em Campo durante o jogo
  const [matchInjury, setMatchInjury] = useState<PlayerInjury | null>(null);
  const [injuryDecisionResolved, setInjuryDecisionResolved] = useState<boolean>(false);

  // Aba Mobile (Campo, Mandante, Visitante)
  const [mobileTab, setMobileTab] = useState<'pitch' | 'lineups'>('pitch');

  // Inicializa a partida (SEMPRE 0 X 0 ao iniciar uma nova partida, sem resetar no meio dela)
  useEffect(() => {
    if (initializedMatchRef.current === matchSessionKey) {
      return; // Partida já inicializada. Não reseta os dados nem congela a partida se o componente pai re-renderizar!
    }
    initializedMatchRef.current = matchSessionKey;

    setStage('intro');
    setIsPaused(false);

    const odds = calculateMatchProbabilities(playerClub, opponent, player);
    setMatchOdds(odds);

    const advice = evaluatePreMatchRest(player, fixture);
    setPreMatchAdvice(advice);

    const currentHierarchy = getSquadHierarchy(player, opponent, fixture);
    const currentRole: PlayingTimeRole = currentHierarchy.naturalRole || 'sub_60';
    const entryMin = currentHierarchy.plannedEntryMinute ?? (
      currentRole === 'start' ? 0 : currentRole === 'sub_60' ? 62 : currentRole === 'sub_late' ? 79 : 90
    );
    setUserRestMode(currentRole);
    userRestModeRef.current = currentRole;
    setHasSubbedIn(currentRole === 'start');
    hasSubbedInRef.current = currentRole === 'start';
    setActualEntryMinute(currentRole === 'start' ? 0 : null);
    actualEntryMinuteRef.current = currentRole === 'start' ? 0 : null;
    actualExitMinuteRef.current = null;
    halftimeDoneRef.current = false;
    halftimeWhistleShownRef.current = false;
    halftimeEnergyDeltaRef.current = 0;
    setInjuryDecisionResolved(false);

    const mins = generateMatchMomentMinutes(odds, player, fixture, currentRole, entryMin);
    setMomentMinutes(mins);
    momentMinutesRef.current = mins;
    usedScenarioKeys.current.clear();
    matchPlayLogRef.current = [];
    usedMomentTitlesRef.current = [];
    pendingChainRef.current = null;
    activeChainKindRef.current = undefined;
    prefetchedAIMomentRef.current = null;
    prefetchRequestIdRef.current += 1;
    setLivePosture('equilibrado');
    livePostureRef.current = 'equilibrado';
    halftimeDoneRef.current = false;
    hasFinishedRef.current = false;
    setHalftimeData(null);
    setHalftimeReaction(null);
    secondHalfBonusRef.current = 0;
    setActiveMicroDuel(null);
    microDuelsCountRef.current = 0;
    matchRivalryRef.current = {};
    liveTeammateAffinitiesRef.current = player.teammateAffinities;

    const timeline = generateMatchTimeline(
      player,
      playerClub,
      opponent,
      mins.map(m => ({ minute: m } as MatchDecisionMoment)),
      odds
    );
    setAmbientEvents(timeline);
    ambientEventsRef.current = timeline;

    const matchDayNum = fixture?.roundNumber || player.currentMatchDay || 1;
    const isDerbyMatch = playerClub.rivalClubs?.some(r => opponent.name.includes(r) || opponent.shortName.includes(r));

    // Simula movimentação de mercado inteligente para reforços dos clubes
    simulateMarketWindowForClubs(matchDayNum, player.currentClub);

    // Gera escalações completas de 11 titulares + reservas com estilos de técnicos e reforços
    const home = generateTeamLineupAndBench(playerClub, player, true, currentRole, {
      matchDay: matchDayNum,
      isDerby: isDerbyMatch,
      opponentName: opponent.name
    });
    const away = generateTeamLineupAndBench(opponent, null, false, undefined, {
      matchDay: matchDayNum,
      isDerby: isDerbyMatch,
      opponentName: playerClub.name
    });
    setHomeLineup(home.starters);
    setHomeBench(home.bench);
    setAwayLineup(away.starters);
    setAwayBench(away.bench);
    homeLineupRef.current = home.starters;
    homeBenchRef.current = home.bench;
    awayLineupRef.current = away.starters;
    awayBenchRef.current = away.bench;

    // O JOGO COMEÇA RIGOROSAMENTE 0 X 0!
    setPlayerScore(0);
    playerScoreRef.current = 0;
    setOpponentScore(0);
    opponentScoreRef.current = 0;
    matchGoalEventsRef.current = [];
    setMatchGoalEvents([]);
    currentMinuteRef.current = 0;
    setCurrentMinute(0);
    playerGoalsRef.current = 0;
    setPlayerGoals(0);
    playerAssistsRef.current = 0;
    setPlayerAssists(0);
    playerRatingRef.current = 6.5;
    setPlayerRating(6.5);
    highlightMomentsRef.current = [];
    setHighlightMoments([]);
    setRelationshipDeltas({ coach: 0, fans: 0, board: 0, teammates: 0 });
    setActiveMoment(null);
    setActiveBreakdown(null);
    setActiveFieldContext(null);
    setChosenMatchDecisions([]);
    setActiveSubstitutionAlert(null);
    if (subAlertTimerRef.current !== null) {
      window.clearTimeout(subAlertTimerRef.current);
      subAlertTimerRef.current = null;
    }
    setMatchInjury(null);
    setPlayerYellowCards(0);
    setPlayerIsSentOff(false);
    playerIsSentOffRef.current = false;
    setInterview(null);
    setChosenInterviewAnswer(null);
    chosenInterviewAnswerRef.current = null;
    setPostMatchStory(null);
    setIsGeneratingStory(false);
    setMatchMotm(null);
    setShowSuperSubModal(false);
    setLastDecisionTitle('');
    setLastDecisionText('');
    setLastDecisionSuccess(false);
    setLastDecisionResult(null);
    setLastDecisionEval(null);
  }, [matchSessionKey]);

  // Watchdog de Auto-recuperação: se stage for 'decision_prompt' mas activeMoment for null,
  // recria o lance imediatamente ou retoma a simulação para NUNCA travar a tela em preto!
  useEffect(() => {
    if (stage === 'decision_prompt' && !activeMoment) {
      const targetMin = Math.max(1, currentMinute);
      const recoveryMoment = createContextualMoment(
        player,
        opponent,
        targetMin,
        { home: playerScore, away: opponentScore },
        usedScenarioKeys.current
      );
      if (recoveryMoment) {
        setActiveMoment(recoveryMoment);
        setIsBallWithPlayer(true);
        setBallCoords(playerBaseCoords);
      } else {
        setStage('simulating');
      }
    }
  }, [stage, activeMoment, currentMinute, playerScore, opponentScore, player, opponent, playerBaseCoords]);

  const handleSelectRestMode = (mode: PlayingTimeRole) => {
    setUserRestMode(mode);
    userRestModeRef.current = mode;
    setHasSubbedIn(mode === 'start');
    hasSubbedInRef.current = mode === 'start';
    setActualEntryMinute(mode === 'start' ? 0 : null);
    actualEntryMinuteRef.current = mode === 'start' ? 0 : null;
    const matchDayNum = fixture?.roundNumber || player.currentMatchDay || 1;
    const isDerbyMatch = playerClub.rivalClubs?.some(r => opponent.name.includes(r) || opponent.shortName.includes(r));
    const home = generateTeamLineupAndBench(playerClub, player, true, mode, {
      matchDay: matchDayNum,
      isDerby: isDerbyMatch,
      opponentName: opponent.name
    });
    setHomeLineup(home.starters);
    setHomeBench(home.bench);
    homeLineupRef.current = home.starters;
    homeBenchRef.current = home.bench;

    if (matchOdds) {
      const newMins = generateMatchMomentMinutes(matchOdds, player, fixture, mode, plannedEntryMinute);
      setMomentMinutes(newMins);
      momentMinutesRef.current = newMins;
      const newTimeline = generateMatchTimeline(
        player,
        playerClub,
        opponent,
        newMins.map(m => ({ minute: m } as MatchDecisionMoment)),
        matchOdds
      );
      setAmbientEvents(newTimeline);
      ambientEventsRef.current = newTimeline;
    }
  };

  // Memória viva da partida e encadeamento causal de lances
  const matchPlayLogRef = useRef<MatchPlayLogEntry[]>([]);
  const usedMomentTitlesRef = useRef<string[]>([]);
  const pendingChainRef = useRef<PendingChainEvent | null>(null);
  const activeChainKindRef = useRef<PendingChainEvent['kind'] | undefined>(undefined);
  const prefetchRequestIdRef = useRef<number>(0);
  const liveTeammateAffinitiesRef = useRef(player.teammateAffinities);

  const getActiveSeniorLeader = (): ActiveSeniorLeader | undefined => {
    const activeMates = homeLineupRef.current.filter(
      p => !p.isSubstituted && !p.isUserPlayer && p.position !== 'GOL'
    );
    if (activeMates.length === 0) return undefined;
    const enriched = activeMates.map(m => {
      const sq = playerClub.squad?.find(s => s.name === m.name || s.id === m.id);
      const age = sq?.age ?? (m.ovr >= 78 ? 29 : 24);
      const affObj =
        (sq && player.teammateAffinities?.[sq.id]) ||
        Object.values(player.teammateAffinities || {}).find(a => a.name === m.name);
      return {
        name: m.name,
        age,
        ovr: m.ovr,
        position: m.position,
        affinity: affObj?.affinity,
        clique: affObj?.socialClique
      };
    });
    enriched.sort((a, b) => {
      const aVet = a.age >= 27 ? 1 : 0;
      const bVet = b.age >= 27 ? 1 : 0;
      if (bVet !== aVet) return bVet - aVet;
      if (b.ovr !== a.ovr) return b.ovr - a.ovr;
      return b.age - a.age;
    });
    return enriched[0];
  };

  // Pré-carrega em segundo plano o próximo lance decisivo via Gemini (/api/gemini) sem travar o relógio
  const prefetchedAIMomentRef = useRef<{ minute: number; moment: MatchDecisionMoment; pitchState?: LivePitchState } | null>(null);

  const prefetchNextMomentForMinute = (
    targetMin: number,
    alignedZone: LivePitchState,
    chainEvent?: PendingChainEvent
  ) => {
    const reqId = ++prefetchRequestIdRef.current;
    const activeHome = homeLineupRef.current.filter(p => !p.isSubstituted && !p.isUserPlayer);
    const activeAway = awayLineupRef.current.filter(p => !p.isSubstituted);
    const homeNames = activeHome.filter(p => p.position !== 'GOL').map(p => p.name);
    const awayNames = activeAway.filter(p => p.position !== 'GOL').map(p => p.name);
    const oppGk = activeAway.find(p => p.position === 'GOL')?.name || opponent.squad?.find(p => p.position === 'GOL')?.name;
    const isDefenderZone =
      (player.position === 'ZAG' || player.position === 'GOL' || player.position === 'LE' || player.position === 'LD') &&
      alignedZone.x < 55;
    const oppDef = isDefenderZone
      ? activeAway.find(p => p.position === 'CA' || p.position === 'PE' || p.position === 'PD' || p.position === 'MEI')?.name ||
        activeAway.find(p => p.position !== 'GOL')?.name
      : activeAway.find(p => p.position === 'ZAG' || p.position === 'VOL')?.name;
    const allyName = activeHome.find(p => p.position === 'MEI' || p.position === 'MC' || p.position === 'CA')?.name;

    generateAIDecisionMoment(
      player,
      opponent,
      targetMin,
      { home: playerScoreRef.current, away: opponentScoreRef.current },
      usedScenarioKeys.current,
      apiKey,
      {
        homeNames,
        awayNames,
        oppGk,
        oppDef,
        allyName,
        seniorLeader: getActiveSeniorLeader(),
        recentPlays: matchPlayLogRef.current.slice(-4),
        usedMomentTitles: usedMomentTitlesRef.current.slice(-10),
        chainedEvent: chainEvent,
        livePosture: livePostureRef.current,
        weatherLabel: matchWeather.label,
        activeRivalName: getHottestMatchRival(matchRivalryRef.current)?.opponentName,
        coachPersonalityTag: effectiveCoachPersonality.shortTag,
        pitchZone: {
          zoneId: alignedZone.zoneId,
          zoneLabel: alignedZone.zoneLabel,
          x: alignedZone.x,
          y: alignedZone.y,
          possession: alignedZone.possession
        }
      }
    ).then(aiMoment => {
      if (prefetchRequestIdRef.current === reqId && aiMoment && aiMoment.id.startsWith('ai_moment_')) {
        prefetchedAIMomentRef.current = { minute: targetMin, moment: aiMoment, pitchState: alignedZone };
      }
    }).catch(() => {});
  };

  useEffect(() => {
    if (stage !== 'simulating' || isPaused || momentMinutes.length === 0) return;
    const targetMin = momentMinutes[0];
    if (prefetchedAIMomentRef.current?.minute === targetMin) return;

    const matchingChain =
      pendingChainRef.current && pendingChainRef.current.minute === targetMin
        ? pendingChainRef.current
        : undefined;
    const alignedZone = matchingChain
      ? matchingChain.pitchZone
      : alignPitchStateForPositionDecision(
          livePitchStateRef.current,
          player.position,
          targetMin,
          { home: playerScoreRef.current, away: opponentScoreRef.current }
        );

    prefetchNextMomentForMinute(targetMin, alignedZone, matchingChain);

    return () => {
      prefetchRequestIdRef.current += 1;
    };
  }, [stage, isPaused, momentMinutes, player, opponent, apiKey]);

  // Auto-scroll nos comentários
  useEffect(() => {
    if (commentaryScrollRef.current) {
      commentaryScrollRef.current.scrollTop = commentaryScrollRef.current.scrollHeight;
    }
  }, [commentaryFeed]);

  const pickWeightedOutfieldActor = (
    lineup: MatchLineupPlayer[],
    opts?: { excludeUser?: boolean; excludeId?: string }
  ): MatchLineupPlayer | undefined => {
    const pool = lineup.filter(
      p =>
        !p.isSubstituted &&
        p.position !== 'GOL' &&
        (!opts?.excludeUser || !p.isUserPlayer) &&
        (!opts?.excludeId || p.id !== opts.excludeId)
    );
    if (pool.length === 0) return undefined;
    const attacking = pool.filter(p =>
      ['CA', 'PE', 'PD', 'MEI', 'MC', 'ME', 'MD'].includes(p.position)
    );
    const chosenGroup = attacking.length > 0 && Math.random() < 0.85 ? attacking : pool;
    return chosenGroup[Math.floor(Math.random() * chosenGroup.length)] || pool[0];
  };

  const applySubstitutionCheckAtMinute = (
    min: number,
    outCommentary: MatchCommentaryItem[]
  ) => {
    const allowGarbageTimeEntry =
      player.position !== 'GOL' &&
      userRestModeRef.current === 'bench_unused' &&
      min === 80 &&
      playerScoreRef.current - opponentScoreRef.current >= 2;
    const allowEmergencyGkEntry =
      player.position === 'GOL' &&
      userRestModeRef.current === 'bench_unused' &&
      min === 65 &&
      Math.random() < 0.04;

    if (![56, 60, 65, 70, 74, 79, 80, 84, plannedEntryMinute].includes(min)) {
      return { userJustSubbedIn: false, emergencyGk: false, garbageTime: false };
    }

    let userJustSubbedIn = false;
    const hSub = triggerTacticalSubstitution(
      min,
      homeLineupRef.current,
      homeBenchRef.current,
      playerClub.shortName,
      true,
      userRestModeRef.current,
      plannedEntryMinute,
      allowGarbageTimeEntry || allowEmergencyGkEntry
    );
    if (hSub.subEvent) {
      homeLineupRef.current = hSub.updatedLineup;
      homeBenchRef.current = hSub.updatedBench;
      setHomeLineup(hSub.updatedLineup);
      setHomeBench(hSub.updatedBench);
      showSubAlertBanner(hSub.subEvent);

      const isUserIn = Boolean(hSub.subEvent.playerIn.isUserPlayer);
      if (isUserIn) {
        userJustSubbedIn = true;
        setHasSubbedIn(true);
        hasSubbedInRef.current = true;
        setActualEntryMinute(min);
        actualEntryMinuteRef.current = min;
        if ((allowGarbageTimeEntry || allowEmergencyGkEntry) && momentMinutesRef.current.length === 0) {
          const extraMin = allowEmergencyGkEntry ? 78 : 85;
          momentMinutesRef.current = [extraMin];
          setMomentMinutes([extraMin]);
        }
      }
      outCommentary.push({
        id: 'sub_h_' + min,
        minute: min,
        text: isUserIn
          ? allowEmergencyGkEntry
            ? `EMERGÊNCIA NO GOL (${min}')! ${hSub.subEvent.playerOut.name} sentiu lesão na queda — você entra debaixo das traves pelo ${playerClub.shortName}!`
            : `O PROFESSOR CHAMA! ${player.surname} (#${player.number}) entra no jogo aos ${min}' para mudar o rumo da partida!`
          : `NO ${playerClub.shortName} (${min}'): Sai ${hSub.subEvent.playerOut.name} (${hSub.subEvent.playerOut.position}), entra ${hSub.subEvent.playerIn.name}. ${hSub.subEvent.reason === 'cansaco' ? 'Atleta exausto em campo.' : 'Ajuste tático.'}`,
        type: isUserIn ? 'decision' : 'whistle'
      });
    }

    const aSub = triggerTacticalSubstitution(
      min,
      awayLineupRef.current,
      awayBenchRef.current,
      opponent.shortName,
      false
    );
    if (aSub.subEvent) {
      awayLineupRef.current = aSub.updatedLineup;
      awayBenchRef.current = aSub.updatedBench;
      setAwayLineup(aSub.updatedLineup);
      setAwayBench(aSub.updatedBench);
      outCommentary.push({
        id: 'sub_a_' + min,
        minute: min,
        text: `NO ${opponent.shortName} (${min}'): Sai ${aSub.subEvent.playerOut.name} (${aSub.subEvent.playerOut.position}), entra ${aSub.subEvent.playerIn.name}.`,
        type: 'info'
      });
    }

    return { userJustSubbedIn, emergencyGk: allowEmergencyGkEntry, garbageTime: allowGarbageTimeEntry };
  };

  const applySingleAmbientEvent = (
    evt: AmbientMatchEvent,
    liveTick: boolean
  ): MatchCommentaryItem | null => {
    if (evt.type === 'goal') {
      if (evt.team === 'opponentTeam') {
        opponentScoreRef.current += 1;
        setOpponentScore(opponentScoreRef.current);
        if (liveTick) {
          setBallCoords({ x: 6, y: 50 });
          triggerHaptic('goal_conceded');
        }
        const oppScorer = pickWeightedOutfieldActor(awayLineupRef.current);
        const oppAssist =
          Math.random() > 0.35
            ? pickWeightedOutfieldActor(awayLineupRef.current, { excludeId: oppScorer?.id })
            : undefined;
        const scorerName = oppScorer?.name || opponent.shortName;
        const assistName = oppAssist?.name;
        const homeGkName =
          homeLineupRef.current.find(p => !p.isSubstituted && p.position === 'GOL')?.name || 'o goleiro';
        const narration = buildAmbientGoalNarration(scorerName, assistName, homeGkName, opponent.shortName, false);

        appendGoalEvent({
          id: `goal_opp_${evt.minute}_${Date.now()}_${Math.random()}`,
          minute: evt.minute,
          scorerName,
          assistName,
          team: 'away',
          clubId: opponent.id,
          clubName: opponent.shortName
        });
        const updated = updateRatingsOnGoal(
          awayLineupRef.current,
          homeLineupRef.current,
          scorerName,
          assistName || 'Companheiro'
        );
        awayLineupRef.current = updated.scoring;
        homeLineupRef.current = updated.conceding;
        setAwayLineup(updated.scoring);
        setHomeLineup(updated.conceding);
        appendHighlightMoment({ minute: evt.minute, text: narration, type: 'goal' });
        return { id: 'amb_goal_' + evt.minute, minute: evt.minute, text: narration, type: 'danger' };
      }

      playerScoreRef.current += 1;
      setPlayerScore(playerScoreRef.current);
      if (liveTick) {
        setBallCoords({ x: 94, y: 50 });
        triggerHaptic('goal_team');
      }
      const tmScorer = pickWeightedOutfieldActor(homeLineupRef.current, { excludeUser: true });
      const tmAssist =
        Math.random() > 0.35
          ? pickWeightedOutfieldActor(homeLineupRef.current, { excludeUser: true, excludeId: tmScorer?.id })
          : undefined;
      const scorerName = tmScorer?.name || playerClub.shortName;
      const assistName = tmAssist?.name;
      const awayGkName =
        awayLineupRef.current.find(p => !p.isSubstituted && p.position === 'GOL')?.name || 'o goleiro rival';
      const narration = buildAmbientGoalNarration(scorerName, assistName, awayGkName, playerClub.shortName, true);

      appendGoalEvent({
        id: `goal_tm_${evt.minute}_${Date.now()}_${Math.random()}`,
        minute: evt.minute,
        scorerName,
        assistName,
        team: 'home',
        clubId: playerClub.id,
        clubName: playerClub.shortName
      });
      const updated = updateRatingsOnGoal(
        homeLineupRef.current,
        awayLineupRef.current,
        scorerName,
        assistName || 'Companheiro'
      );
      homeLineupRef.current = updated.scoring;
      awayLineupRef.current = updated.conceding;
      setHomeLineup(updated.scoring);
      setAwayLineup(updated.conceding);
      appendHighlightMoment({ minute: evt.minute, text: narration, type: 'goal' });
      return { id: 'amb_tm_goal_' + evt.minute, minute: evt.minute, text: narration, type: 'goal' };
    }

    const ambRated = updateRatingsOnAmbientEvent(
      homeLineupRef.current,
      awayLineupRef.current,
      evt.text,
      evt.team
    );
    homeLineupRef.current = ambRated.home;
    awayLineupRef.current = ambRated.away;
    setHomeLineup(ambRated.home);
    setAwayLineup(ambRated.away);
    return {
      id: 'amb_dang_' + evt.minute,
      minute: evt.minute,
      text: stripBracketTags(evt.text),
      type: evt.team === 'opponentTeam' ? 'danger' : 'info'
    };
  };

  const applyMissedEventsUpTo = (
    limitMin: number,
    withTenMenDanger = false,
    stopOnNewMoment = false
  ): {
    updatedHome: number;
    updatedAway: number;
    missedCommentary: MatchCommentaryItem[];
    reachedMomentMinute: number | null;
  } => {
    const startMin = currentMinuteRef.current;
    const missedCommentary: MatchCommentaryItem[] = [];
    const userDrainMult =
      matchWeather.staminaDrainMult *
      (LIVE_POSTURE_CONFIGS[livePostureRef.current]?.staminaDrainMult || 1.0);
    let reachedMomentMinute: number | null = null;
    let finalMinute = limitMin;

    for (let m = startMin + 1; m <= limitMin; m++) {
      if (homeLineupRef.current.length > 0) {
        homeLineupRef.current = tickLineupStamina(homeLineupRef.current, playerClub.playStyle, userDrainMult);
      }
      if (awayLineupRef.current.length > 0) {
        awayLineupRef.current = tickLineupStamina(awayLineupRef.current, opponent.playStyle);
      }

      const eventsAtMin = ambientEventsRef.current.filter(e => e.minute === m);
      for (const evt of eventsAtMin) {
        const item = applySingleAmbientEvent(evt, false);
        if (item) missedCommentary.push(item);
      }

      if (m % 6 === 0 && m < 90 && homeLineupRef.current.length > 0 && awayLineupRef.current.length > 0) {
        const rated = tickLineupLiveRatings(homeLineupRef.current, awayLineupRef.current, {
          minute: m,
          homeScore: playerScoreRef.current,
          awayScore: opponentScoreRef.current,
          pitchX: livePitchStateRef.current.x,
          possession: livePitchStateRef.current.possession
        });
        homeLineupRef.current = rated.home;
        awayLineupRef.current = rated.away;
      }
      applySubstitutionCheckAtMinute(m, missedCommentary);

      if (stopOnNewMoment && momentMinutesRef.current.includes(m)) {
        reachedMomentMinute = m;
        finalMinute = m;
        break;
      }
    }
    setHomeLineup([...homeLineupRef.current]);
    setAwayLineup([...awayLineupRef.current]);

    if (withTenMenDanger && finalMinute - startMin >= 12) {
      const redRisk = Math.min(0.45, ((finalMinute - startMin) / 90) * 0.52);
      if (Math.random() < redRisk) {
        const extraMin = Math.min(89, startMin + Math.max(4, Math.floor((finalMinute - startMin) * 0.6)));
        const item = applySingleAmbientEvent(
          {
            minute: extraMin,
            type: 'goal',
            team: 'opponentTeam',
            text: `Com um jogador a mais após a expulsão, o ${opponent.shortName} aproveitou o espaço e balançou a rede!`
          },
          false
        );
        if (item) missedCommentary.push(item);
      }
    }

    currentMinuteRef.current = finalMinute;
    return {
      updatedHome: playerScoreRef.current,
      updatedAway: opponentScoreRef.current,
      missedCommentary,
      reachedMomentMinute
    };
  };

  // Loop de Simulação Minuto a Minuto com Acontecimentos Dinâmicos Reais
  useEffect(() => {
    if (stage !== 'simulating' || isPaused) return;

    const intervalTime = simSpeed === 4 ? 60 : simSpeed === 2 ? 160 : 350;

    const timer = setInterval(() => {
      if (hasFinishedRef.current) {
        clearInterval(timer);
        return;
      }

      const nextMin = currentMinuteRef.current + 1;
      currentMinuteRef.current = nextMin;
      setCurrentMinute(nextMin);

      // Desgaste de Stamina / Fôlego em tempo real (considerando clima + postura ao vivo)
      if (homeLineupRef.current.length > 0) {
        const userDrainMult =
          matchWeather.staminaDrainMult *
          (LIVE_POSTURE_CONFIGS[livePostureRef.current]?.staminaDrainMult || 1.0);
        const updatedHome = tickLineupStamina(homeLineupRef.current, playerClub.playStyle, userDrainMult);
        homeLineupRef.current = updatedHome;
        setHomeLineup(updatedHome);
      }
      if (awayLineupRef.current.length > 0) {
        const updatedAway = tickLineupStamina(awayLineupRef.current, opponent.playStyle);
        awayLineupRef.current = updatedAway;
        setAwayLineup(updatedAway);
      }

      // Evolução contínua das notas ao vivo em jogo aberto a cada 6 minutos
      if (nextMin % 6 === 0 && nextMin < 90 && homeLineupRef.current.length > 0 && awayLineupRef.current.length > 0) {
        const rated = tickLineupLiveRatings(homeLineupRef.current, awayLineupRef.current, {
          minute: nextMin,
          homeScore: playerScoreRef.current,
          awayScore: opponentScoreRef.current,
          pitchX: livePitchStateRef.current.x,
          possession: livePitchStateRef.current.possession
        });
        homeLineupRef.current = rated.home;
        awayLineupRef.current = rated.away;
        setHomeLineup(rated.home);
        setAwayLineup(rated.away);
      }

      // Substituições Táticas / Cansaço Automáticas + Minutagem Dinâmica
      const subCommentaries: MatchCommentaryItem[] = [];
      const subRes = applySubstitutionCheckAtMinute(nextMin, subCommentaries);
      if (subCommentaries.length > 0) {
        setCommentaryFeed(feed => [...feed, ...subCommentaries]);
      }
      if (subRes.userJustSubbedIn) {
        setIsPaused(true);
        setShowSuperSubModal(true);
      }

      // Processa evento ambiental deste minuto antes de eventual parada para lance decisivo
      const ambientEvt = ambientEventsRef.current.find(e => e.minute === nextMin);
      if (ambientEvt) {
        const ambItem = applySingleAmbientEvent(ambientEvt, true);
        if (ambItem) {
          setCommentaryFeed(feed => [...feed, ambItem]);
        }
      }

      // 1. Verifica se este minuto é um momento de decisão orgânico do atleta
      const isMoment = momentMinutesRef.current.includes(nextMin);
      if (isMoment) {
        momentMinutesRef.current = momentMinutesRef.current.filter(m => m !== nextMin);
        setMomentMinutes(momentMinutesRef.current);

        if (userRestModeRef.current !== 'start' && !hasSubbedInRef.current) {
          const entryAt = Math.min(nextMin, plannedEntryMinute);
          setHasSubbedIn(true);
          hasSubbedInRef.current = true;
          setActualEntryMinute(entryAt);
          actualEntryMinuteRef.current = entryAt;
          const subApplied = triggerTacticalSubstitution(
            entryAt,
            homeLineupRef.current,
            homeBenchRef.current,
            playerClub.shortName,
            true,
            userRestModeRef.current,
            entryAt,
            true
          );
          if (subApplied.subEvent) {
            homeLineupRef.current = subApplied.updatedLineup;
            homeBenchRef.current = subApplied.updatedBench;
            setHomeLineup(subApplied.updatedLineup);
            setHomeBench(subApplied.updatedBench);
          }
        }

        const prefetched = prefetchedAIMomentRef.current;
        const chainForMin =
          pendingChainRef.current && pendingChainRef.current.minute === nextMin
            ? pendingChainRef.current
            : undefined;
        if (chainForMin) {
          pendingChainRef.current = null;
          activeChainKindRef.current = chainForMin.kind;
        } else {
          activeChainKindRef.current = undefined;
        }

        const momentPitchState = chainForMin
          ? chainForMin.pitchZone
          : prefetched && prefetched.minute === nextMin
          ? prefetched.pitchState ||
            alignPitchStateForPositionDecision(
              livePitchStateRef.current,
              player.position,
              nextMin,
              { home: playerScoreRef.current, away: opponentScoreRef.current }
            )
          : alignPitchStateForPositionDecision(
              advanceLivePitchState(
                livePitchStateRef.current,
                matchOdds?.homeWinProb || 50,
                nextMin,
                player.position
              ),
              player.position,
              nextMin,
              { home: playerScoreRef.current, away: opponentScoreRef.current }
            );
        livePitchStateRef.current = momentPitchState;
        setLivePitchState(momentPitchState);

        const dynamicMoment: MatchDecisionMoment =
          prefetched && prefetched.minute === nextMin
            ? {
                ...prefetched.moment,
                minute: nextMin,
                scoreBefore: { home: playerScoreRef.current, away: opponentScoreRef.current },
                ...(chainForMin ? { isChainedFollowUp: true, chainSourceLabel: chainForMin.sourceLabel } : {})
              }
            : chainForMin
            ? {
                ...buildChainedProceduralMoment(
                  chainForMin,
                  player,
                  opponent,
                  { home: homeLineupRef.current, away: awayLineupRef.current },
                  { home: playerScoreRef.current, away: opponentScoreRef.current }
                ),
                scoreBefore: { home: playerScoreRef.current, away: opponentScoreRef.current }
              }
            : createContextualMoment(
                player,
                opponent,
                nextMin,
                { home: playerScoreRef.current, away: opponentScoreRef.current },
                usedScenarioKeys.current,
                momentPitchState,
                { home: homeLineupRef.current, away: awayLineupRef.current }
              );
        if (prefetched?.minute === nextMin) {
          prefetchedAIMomentRef.current = null;
        }

        const fieldCtx = getMomentFieldContext(
          dynamicMoment,
          player,
          opponent,
          playerClub,
          homeLineupRef.current,
          awayLineupRef.current,
          { home: playerScoreRef.current, away: opponentScoreRef.current }
        );

        setActiveMoment(dynamicMoment);
        setActiveFieldContext(fieldCtx);
        setActiveBreakdown(null);
        setIsBallWithPlayer(true);
        setBallCoords(fieldCtx.playerCoords);
        setStage('decision_prompt');
        triggerHaptic('decision_prompt');

        setCommentaryFeed(feed => [
          ...feed,
          {
            id: 'comm_' + nextMin,
            minute: nextMin,
            text: `${stripBracketTags(dynamicMoment.contextTitle) || `A bola chega no domínio de ${player.surname} (#${player.number})!`} (${fieldCtx.zoneLabel})`,
            type: 'decision'
          }
        ]);
        return;
      }

      if (!ambientEvt && nextMin % 9 === 0 && nextMin < 90) {
        const ambientEventsList = [
          `Troca de passes paciente do ${playerClub.shortName || playerClub.name} no meio-campo buscando espaço.`,
          `O ${opponent.shortName} tenta o cruzamento na área, mas a zaga rebate firme de cabeça.`,
          `Disputa acirrada pela posse no círculo central com muita pegada tática.`,
          `A torcida canta alto e empurra o time das arquibancadas!`,
          `Tentativa de inversão de jogo interceptada com categoria.`,
          `O técnico gesticula na beira do gramado cobrando mais compactação.`
        ];
        const text = ambientEventsList[Math.floor(Math.random() * ambientEventsList.length)];
        const ambTeam: 'playerTeam' | 'opponentTeam' = text.includes(opponent.shortName) ? 'opponentTeam' : 'playerTeam';
        const ambRated = updateRatingsOnAmbientEvent(
          homeLineupRef.current,
          awayLineupRef.current,
          text,
          ambTeam
        );
        homeLineupRef.current = ambRated.home;
        awayLineupRef.current = ambRated.away;
        setHomeLineup(ambRated.home);
        setAwayLineup(ambRated.away);

        setCommentaryFeed(feed => [
          ...feed.slice(-8),
          { id: 'comm_' + nextMin, minute: nextMin, text, type: 'info' }
        ]);
      }

      const nextPitch = advanceLivePitchState(
        livePitchStateRef.current,
        matchOdds?.homeWinProb || 50,
        nextMin,
        player.position
      );
      livePitchStateRef.current = nextPitch;
      setLivePitchState(nextPitch);

      // Intervalo do 1º Tempo (45') — Vestiário Interativo!
      if (nextMin >= 45 && !halftimeWhistleShownRef.current) {
        halftimeWhistleShownRef.current = true;
        setCommentaryFeed(feed => [
          ...feed,
          {
            id: 'comm_ht',
            minute: 45,
            text: `⏱️ Apito do árbitro: Fim do Primeiro Tempo! Instruções táticas no vestiário.`,
            type: 'whistle'
          }
        ]);

        if (
          !halftimeDoneRef.current &&
          actualExitMinuteRef.current === null &&
          !playerIsSentOffRef.current &&
          userRestModeRef.current !== 'rest_full' &&
          (hasSubbedInRef.current || plannedEntryMinute <= 78)
        ) {
          halftimeDoneRef.current = true;
          const userLiveRow = homeLineupRef.current.find(p => p.isUserPlayer);
          const talk = buildHalftimeTalk({
            player,
            opponentShortName: opponent.shortName,
            coachName: effectiveCoachName,
            coachPersonality: effectiveCoachPersonality,
            score: { home: playerScoreRef.current, away: opponentScoreRef.current },
            liveRating: playerRatingRef.current,
            liveEnergy: Math.round(userLiveRow?.stamina ?? player.energy ?? 75),
            weatherLabel: matchWeather.label,
          });
          setHalftimeData(talk);
          setHalftimeReaction(null);
          setIsPaused(true);
          setStage('halftime_talk');
          return;
        }
      }

      if (nextMin >= 90) {
        clearInterval(timer);
        finishMatch();
        return;
      }

      setBallCoords({ x: nextPitch.x, y: nextPitch.y });
      setIsBallWithPlayer(false);
    }, intervalTime);

    return () => clearInterval(timer);
  }, [stage, isPaused, simSpeed, player, opponent, playerClub, playerBaseCoords]);

  const handleStartMatch = () => {
    setStage('simulating');
    currentMinuteRef.current = 1;
    setCurrentMinute(1);
    setCommentaryFeed([
      {
        id: 'comm_0',
        minute: 0,
        text: `Autoriza o árbitro! Começa o duelo entre ${playerClub.shortName || playerClub.name} e ${opponent.name}!`,
        type: 'whistle'
      }
    ]);
  };

  const handleSkipToNextLance = () => {
    const canTriggerHalftime =
      currentMinuteRef.current <= 45 &&
      !halftimeWhistleShownRef.current &&
      !halftimeDoneRef.current &&
      actualExitMinuteRef.current === null &&
      !playerIsSentOffRef.current &&
      userRestModeRef.current !== 'rest_full' &&
      (hasSubbedInRef.current || plannedEntryMinute <= 78);

    const queuedFirstMin = momentMinutesRef.current.length > 0 ? momentMinutesRef.current[0] : 90;

    // Ao pular do 1º tempo cruzando os 45' (sem pular um lance exato aos 45'), para no intervalo interativo!
    if (canTriggerHalftime && queuedFirstMin > 45) {
      const { updatedHome, updatedAway, missedCommentary } = applyMissedEventsUpTo(45);
      halftimeDoneRef.current = true;
      halftimeWhistleShownRef.current = true;
      const userLiveRow = homeLineupRef.current.find(p => p.isUserPlayer);
      const talk = buildHalftimeTalk({
        player,
        opponentShortName: opponent.shortName,
        coachName: effectiveCoachName,
        coachPersonality: effectiveCoachPersonality,
        score: { home: updatedHome, away: updatedAway },
        liveRating: playerRatingRef.current,
        liveEnergy: Math.round(userLiveRow?.stamina ?? player.energy ?? 75),
        weatherLabel: matchWeather.label,
      });
      currentMinuteRef.current = 45;
      setCurrentMinute(45);
      setHalftimeData(talk);
      setHalftimeReaction(null);
      setIsPaused(true);
      setStage('halftime_talk');
      setCommentaryFeed(feed => [
        ...feed,
        ...missedCommentary,
        {
          id: 'comm_ht',
          minute: 45,
          text: `⏱️ Apito do árbitro: Fim do Primeiro Tempo! Instruções táticas no vestiário.`,
          type: 'whistle'
        }
      ]);
      return;
    }

    let nextTargetMin: number | null = momentMinutesRef.current.length > 0 ? momentMinutesRef.current[0] : null;
    let skipResult: {
      updatedHome: number;
      updatedAway: number;
      missedCommentary: MatchCommentaryItem[];
      reachedMomentMinute: number | null;
    };

    if (nextTargetMin !== null) {
      const nextQueue = momentMinutesRef.current.slice(1);
      momentMinutesRef.current = nextQueue;
      setMomentMinutes(nextQueue);
      skipResult = applyMissedEventsUpTo(nextTargetMin);
    } else {
      skipResult = applyMissedEventsUpTo(90, false, true);
      if (skipResult.reachedMomentMinute !== null && momentMinutesRef.current.length > 0) {
        nextTargetMin = momentMinutesRef.current[0];
        const nextQueue = momentMinutesRef.current.slice(1);
        momentMinutesRef.current = nextQueue;
        setMomentMinutes(nextQueue);
      }
    }

    if (nextTargetMin !== null) {
      const { updatedHome, updatedAway, missedCommentary } = skipResult;

      // Se entrou no 2º tempo ao pular até o lance, marca entrada oficial em campo
      if (userRestModeRef.current !== 'start' && !hasSubbedInRef.current) {
        const entryAt = Math.min(nextTargetMin, plannedEntryMinute);
        setHasSubbedIn(true);
        hasSubbedInRef.current = true;
        setActualEntryMinute(entryAt);
        actualEntryMinuteRef.current = entryAt;
        const subApplied = triggerTacticalSubstitution(
          entryAt,
          homeLineupRef.current,
          homeBenchRef.current,
          playerClub.shortName,
          true,
          userRestModeRef.current,
          entryAt,
          true
        );
        if (subApplied.subEvent) {
          homeLineupRef.current = subApplied.updatedLineup;
          homeBenchRef.current = subApplied.updatedBench;
          setHomeLineup(subApplied.updatedLineup);
          setHomeBench(subApplied.updatedBench);
        }
      }

      // GERA O MOMENTO COM O PLACAR E A ZONA DO MAPA ATUALIZADOS (Usa lance do Gemini pré-carregado se pronto!)
      const prefetched = prefetchedAIMomentRef.current;
      const chainForMin =
        pendingChainRef.current && pendingChainRef.current.minute === nextTargetMin
          ? pendingChainRef.current
          : undefined;
      if (chainForMin) {
        pendingChainRef.current = null;
        activeChainKindRef.current = chainForMin.kind;
      } else {
        activeChainKindRef.current = undefined;
      }

      let skipPitch = advanceLivePitchState(
        livePitchStateRef.current,
        matchOdds?.homeWinProb || 50,
        nextTargetMin,
        player.position
      );
      if (chainForMin) {
        skipPitch = chainForMin.pitchZone;
      } else if (prefetched && prefetched.minute === nextTargetMin && prefetched.moment.id.startsWith('ai_moment_')) {
        skipPitch = prefetched.pitchState || alignPitchStateForPositionDecision(livePitchStateRef.current, player.position, nextTargetMin, { home: updatedHome, away: updatedAway });
      } else {
        skipPitch = alignPitchStateForPositionDecision(
          advanceLivePitchState(skipPitch, matchOdds?.homeWinProb || 50, nextTargetMin, player.position),
          player.position,
          nextTargetMin,
          { home: updatedHome, away: updatedAway }
        );
      }
      livePitchStateRef.current = skipPitch;
      setLivePitchState(skipPitch);

      const dynamicMoment: MatchDecisionMoment =
        prefetched && prefetched.minute === nextTargetMin && prefetched.moment.id.startsWith('ai_moment_')
          ? {
              ...prefetched.moment,
              minute: nextTargetMin,
              scoreBefore: { home: updatedHome, away: updatedAway },
              ...(chainForMin ? { isChainedFollowUp: true, chainSourceLabel: chainForMin.sourceLabel } : {})
            }
          : chainForMin
          ? {
              ...buildChainedProceduralMoment(
                chainForMin,
                player,
                opponent,
                { home: homeLineupRef.current, away: awayLineupRef.current },
                { home: updatedHome, away: updatedAway }
              ),
              scoreBefore: { home: updatedHome, away: updatedAway }
            }
          : createContextualMoment(
              player,
              opponent,
              nextTargetMin,
              { home: updatedHome, away: updatedAway },
              usedScenarioKeys.current,
              skipPitch,
              { home: homeLineupRef.current, away: awayLineupRef.current }
            );
      if (prefetched?.minute === nextTargetMin) {
        prefetchedAIMomentRef.current = null;
      }
      const fieldCtx = getMomentFieldContext(
        dynamicMoment,
        player,
        opponent,
        playerClub,
        homeLineupRef.current,
        awayLineupRef.current,
        { home: updatedHome, away: updatedAway }
      );

      currentMinuteRef.current = nextTargetMin;
      setCurrentMinute(nextTargetMin);
      setActiveMoment(dynamicMoment);
      setActiveFieldContext(fieldCtx);
      setActiveBreakdown(null);
      setIsBallWithPlayer(true);
      setBallCoords(fieldCtx.playerCoords);
      setStage('decision_prompt');
      triggerHaptic('decision_prompt');

      setCommentaryFeed(feed => [
        ...feed,
        ...missedCommentary,
        {
          id: 'comm_' + nextTargetMin,
          minute: nextTargetMin,
          text: `${stripBracketTags(dynamicMoment.contextTitle) || `A bola chega no domínio de ${player.surname} (#${player.number})!`} (${fieldCtx.zoneLabel})`,
          type: 'decision'
        }
      ]);
    } else {
      // Se não há mais momentos de decisão, avança para o minuto 90 sincronizando refs antes de finishMatch()
      if (skipResult.missedCommentary.length > 0) {
        setCommentaryFeed(feed => [...feed, ...skipResult.missedCommentary]);
      }
      currentMinuteRef.current = 90;
      setCurrentMinute(90);
      finishMatch();
    }
  };

  const handleSelectHalftimeOption = (opt: HalftimeTalkOption) => {
    triggerHaptic('tap');
    setLivePosture(opt.newPosture);
    livePostureRef.current = opt.newPosture;
    secondHalfBonusRef.current = opt.secondHalfBonus;

    if (opt.energyDelta !== 0) {
      halftimeEnergyDeltaRef.current += opt.energyDelta;
      homeLineupRef.current = homeLineupRef.current.map(p =>
        p.isUserPlayer
          ? { ...p, stamina: Math.max(15, Math.min(100, Number((p.stamina + opt.energyDelta).toFixed(1)))) }
          : p
      );
      setHomeLineup(homeLineupRef.current);
    }

    if (opt.coachDelta || opt.fansDelta) {
      setRelationshipDeltas(prev => ({
        ...prev,
        coach: prev.coach + opt.coachDelta,
        fans: prev.fans + opt.fansDelta,
      }));
    }

    if (
      opt.extraMomentMin &&
      actualExitMinuteRef.current === null &&
      !playerIsSentOffRef.current &&
      (hasSubbedInRef.current || opt.extraMomentMin >= plannedEntryMinute) &&
      !momentMinutesRef.current.includes(opt.extraMomentMin)
    ) {
      const nextMins = [...momentMinutesRef.current, opt.extraMomentMin].sort((a, b) => a - b);
      momentMinutesRef.current = nextMins;
      setMomentMinutes(nextMins);
    }

    setHalftimeReaction(opt.reactionQuote);
    setCommentaryFeed(feed => [
      ...feed,
      {
        id: 'comm_ht_choice',
        minute: 45,
        text: `Vestiário (${effectiveCoachName}): "${opt.label}" · Postura ajustada para ${LIVE_POSTURE_CONFIGS[opt.newPosture].label}.`,
        type: 'whistle'
      }
    ]);
  };

  const handleChooseOption = (option: MatchDecisionMoment['options'][0]) => {
    if (!activeMoment) return;
    if (microDuelsCountRef.current < 2) {
      const duel = shouldTriggerMicroDuel(option, activeMoment, player);
      if (duel) {
        setActiveMicroDuel(duel);
        setDuelCorner('left');
        setDuelStyle('placed');
        setStage('micro_duel');
        triggerHaptic('decision_prompt');
        return;
      }
    }
    executeDecisionWithOption(option);
  };

  const executeDecisionWithOption = (
    option: MatchDecisionMoment['options'][0],
    microDuelOverrides?: { chanceDelta: number; narrativePrefix: string }
  ) => {
    if (!activeMoment) return;
    setActiveMicroDuel(null);
    if (microDuelOverrides) {
      microDuelsCountRef.current += 1;
    }
    const baseMatchPlayer = {
      ...player,
      teammateAffinities: liveTeammateAffinitiesRef.current ?? player.teammateAffinities,
    };
    const effectiveMatchPlayer = matchInjury
      ? { ...baseMatchPlayer, activeInjury: matchInjury }
      : baseMatchPlayer;
    const result = resolveDecision(
      effectiveMatchPlayer,
      option,
      activeMoment,
      opponent,
      { home: homeLineupRef.current, away: awayLineupRef.current },
      {
        livePosture: livePostureRef.current,
        matchWeather: matchWeather.type,
        microDuelBonus: microDuelOverrides?.chanceDelta || 0,
        halftimeBonus: secondHalfBonusRef.current,
        narrativePrefix: microDuelOverrides?.narrativePrefix,
      }
    );

    setLastDecisionResult(result);
    setLastDecisionSuccess(result.success);
    setLastDecisionTitle(result.title);
    setLastDecisionText(result.text);
    setLastDecisionEval(result.evaluation);

    // Trata Cartões em Campo (Amarelo, 2º Amarelo -> Vermelho ou Vermelho Direto)
    let currentYellows = playerYellowCards;
    let isNowSentOff = playerIsSentOff;

    if (result.cardType === 'yellow') {
      currentYellows += 1;
      setPlayerYellowCards(currentYellows);
      if (currentYellows >= 2) {
        isNowSentOff = true;
        playerIsSentOffRef.current = true;
        actualExitMinuteRef.current = activeMoment.minute;
        setPlayerIsSentOff(true);
        result.cardType = 'red';
        result.isSentOff = true;
        result.title = '[EXPULSÃO!] SEGUNDO AMARELO E CARTÃO VERMELHO!';
        result.text = `${result.text} Como você já tinha recebido cartão amarelo anteriormente nesta partida, o árbitro mostrou o segundo amarelo seguido do CARTÃO VERMELHO! Você está expulso da partida!`;
        triggerHaptic('red_card');
      } else {
        triggerHaptic('yellow_card');
      }
      homeLineupRef.current = homeLineupRef.current.map(p =>
        p.isUserPlayer
          ? { ...p, yellowCard: true, redCard: currentYellows >= 2 ? true : p.redCard, isSubstituted: currentYellows >= 2 ? true : p.isSubstituted }
          : p
      );
      setHomeLineup([...homeLineupRef.current]);
      setCommentaryFeed(feed => [
        ...feed,
        {
          id: 'comm_card_' + activeMoment.minute,
          minute: activeMoment.minute,
          text: currentYellows >= 2
            ? `[EXPULSÃO!] Segundo amarelo para ${player.surname}! O árbitro puxa o cartão vermelho e manda o craque para o chuveiro!`
            : `[CARTÃO AMARELO] Cartão amarelo aplicado para ${player.surname}!`,
          type: 'danger'
        }
      ]);
    } else if (result.cardType === 'red') {
      isNowSentOff = true;
      playerIsSentOffRef.current = true;
      actualExitMinuteRef.current = activeMoment.minute;
      setPlayerIsSentOff(true);
      homeLineupRef.current = homeLineupRef.current.map(p =>
        p.isUserPlayer ? { ...p, redCard: true, isSubstituted: true } : p
      );
      setHomeLineup([...homeLineupRef.current]);
      triggerHaptic('red_card');
      setCommentaryFeed(feed => [
        ...feed,
        {
          id: 'comm_red_' + activeMoment.minute,
          minute: activeMoment.minute,
          text: `[EXPULSÃO DIRETA!] CARTÃO VERMELHO DIRETO para ${player.surname}! Clima quente e expulsão imediata!`,
          type: 'danger'
        }
      ]);
    }

    // Aplica bônus de união e química do vestiário apenas em defesa real de companheiro
    if (option.actionType === 'briga' && (result.lockerRoomBonus || 0) > 0) {
      const oppDefName = opponent?.squad?.find(p => p.position === 'ZAG' || p.position === 'VOL')?.name || 'marcador rival';
      const defended = recordBrawlTeammateDefense(
        { ...player, teammateAffinities: liveTeammateAffinitiesRef.current ?? player.teammateAffinities },
        oppDefName,
        result.lockerRoomBonus!
      );
      liveTeammateAffinitiesRef.current = defended.teammateAffinities;
    }

    // Avaliação Biomecânica de Risco de Lesão (fadiga acumulada, contato físico real ou sprint)
    // Também reavalia quando o atleta voltou no sacrifício nesta mesma partida (risco de agravamento)
    if (!matchInjury || matchInjury.isPlayingOnSacrifice) {
      const oppGkObj = opponent?.squad?.find(p => p.position === 'GOL');
      const oppDefObj = opponent?.squad?.find(p => p.position === 'ZAG' || p.position === 'VOL');
      const situationLower = activeMoment.situationText.toLowerCase();
      const labelLowerInj = option.label.toLowerCase();

      // Choque com goleiro só existe em disputa 1x1 / saída do goleiro que falhou (nunca em passe, falta ou assistência)
      const isGk =
        player.position !== 'GOL' &&
        !result.success &&
        (option.actionType === 'finalizacao' || option.actionType === 'drible') &&
        /(sa[ií]da do goleiro|goleiro sai|goleiro saiu|1x1|cara a cara|mano a mano)/i.test(`${situationLower} ${result.text}`);

      // Contato violento real: cartão, falta dura, ou dividida/desarme/briga que deu errado
      const isRealContact =
        result.impact === 'yellow_card' ||
        result.impact === 'red_card' ||
        result.cardType === 'yellow' ||
        result.cardType === 'red' ||
        (!result.success &&
          (option.actionType === 'dividida_firme' ||
            option.actionType === 'desarme' ||
            option.actionType === 'briga' ||
            /(carrinho|dividida|trombada|choque)/.test(labelLowerInj)));

      const injuryEvalPlayer = matchInjury ? { ...player, activeInjury: matchInjury } : player;

      const inMatchInjury = evaluateInMatchInjuryRisk(
        injuryEvalPlayer,
        activeMoment.minute,
        option.label,
        isRealContact,
        {
          opponentClub: opponent.shortName,
          opponentPlayerName: isGk ? (oppGkObj?.name || 'Goleiro') : (oppDefObj?.name || 'Zagueiro'),
          isGoalkeeperInvolved: isGk,
          situationText: activeMoment.situationText,
          decisionTitle: result.title,
          isCleanPlayByOpponent: !result.success || result.impact === 'turnover'
        }
      );
      if (inMatchInjury) {
        const wasAggravation = Boolean(matchInjury);
        setInjuryDecisionResolved(false);
        setMatchInjury(inMatchInjury);
        triggerHaptic('injury');
        setCommentaryFeed(feed => [
          ...feed,
          {
            id: 'comm_inj_' + activeMoment.minute,
            minute: activeMoment.minute,
            text: wasAggravation
              ? `[ATENDIMENTO MÉDICO] A lesão de ${player.surname} se agravou após insistir no sacrifício (${inMatchInjury.name})!`
              : `[ATENDIMENTO MÉDICO] Preocupação no gramado! ${player.surname} sentiu a ${inMatchInjury.bodyPart} (${inMatchInjury.name}) e cai no gramado!`,
            type: 'danger'
          }
        ]);
      }
    }

    setChosenMatchDecisions(prev => [
      ...prev,
      {
        minute: activeMoment.minute,
        label: option.label,
        actionType: option.actionType,
        success: result.success,
        impact: result.impact
      }
    ]);

    let newGoals = playerGoals;
    let newAssists = playerAssists;
    let newRating = playerRating;
    let newPlayerScore = playerScore;
    let resolvedAssisterName: string | undefined;
    let resolvedScorerName: string | undefined;
    let celebrationFn: (() => void) | undefined;

    // Aplica o delta de nota específico e calibrado da decisão
    const ratingDelta = result.ratingDelta !== undefined ? result.ratingDelta : (result.success ? 0.4 : -0.3);
    newRating += ratingDelta;

    const fieldCtx =
      activeFieldContext ||
      getMomentFieldContext(
        activeMoment,
        player,
        opponent,
        playerClub,
        homeLineupRef.current,
        awayLineupRef.current,
        { home: playerScore, away: opponentScore }
      );

    if (result.impact === 'goal') {
      newGoals += 1;
      newPlayerScore += 1;

      const namedAssister = findNamedTeammateInTexts(
        [activeMoment.situationText, option.label, option.successNarrative],
        homeLineupRef.current
      );
      const tmAssist = namedAssister || (
        Math.random() > 0.3
          ? pickWeightedOutfieldActor(homeLineupRef.current, { excludeUser: true })
          : undefined
      );
      resolvedAssisterName = tmAssist?.name;

      celebrationFn = () => {
        triggerHaptic('goal_user');
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.7 } });
      };

      appendGoalEvent({
        id: `goal_user_${activeMoment.minute}_${Date.now()}`,
        minute: activeMoment.minute,
        scorerName: `${player.name} ${player.surname}`,
        assistName: resolvedAssisterName,
        team: 'home',
        clubId: playerClub.id,
        clubName: playerClub.shortName,
        isUserGoal: true
      });

      // Atualiza notas ao vivo na escalação
      const updated = updateRatingsOnGoal(
        homeLineupRef.current,
        awayLineupRef.current,
        `${player.name} ${player.surname}`,
        resolvedAssisterName
      );
      homeLineupRef.current = updated.scoring;
      awayLineupRef.current = updated.conceding;
      setHomeLineup(updated.scoring);
      setAwayLineup(updated.conceding);
    } else if (result.impact === 'assist') {
      newAssists += 1;
      newPlayerScore += 1;

      const activeOutfieldHome = homeLineupRef.current.filter(
        p => !p.isSubstituted && !p.isUserPlayer && p.position !== 'GOL'
      );
      const namedScorer = findNamedTeammateInTexts(
        [option.label, option.successNarrative, result.text, activeMoment.situationText],
        homeLineupRef.current
      );
      const resultNamedScorer =
        result.involvedTeammate && result.involvedTeammate !== 'seu companheiro'
          ? result.involvedTeammate
          : undefined;
      const fallbackScorer =
        activeOutfieldHome.find(p => p.position === 'CA') ||
        activeOutfieldHome.find(p => p.position === 'PD' || p.position === 'PE') ||
        activeOutfieldHome.find(p => p.position === 'MEI') ||
        activeOutfieldHome[0] ||
        homeLineupRef.current.find(p => !p.isUserPlayer && p.position !== 'GOL');
      const tmScorerName = namedScorer?.name || resultNamedScorer || fallbackScorer?.name || 'Companheiro de Ataque';
      resolvedScorerName = tmScorerName;

      celebrationFn = () => {
        triggerHaptic('goal_team');
        confetti({ particleCount: 60, spread: 50, origin: { y: 0.7 } });
      };

      appendGoalEvent({
        id: `goal_assist_${activeMoment.minute}_${Date.now()}`,
        minute: activeMoment.minute,
        scorerName: tmScorerName,
        assistName: `${player.name} ${player.surname}`,
        team: 'home',
        clubId: playerClub.id,
        clubName: playerClub.shortName,
        isUserAssist: true
      });

      // Atualiza notas ao vivo na escalação
      const updated = updateRatingsOnGoal(
        homeLineupRef.current,
        awayLineupRef.current,
        tmScorerName,
        `${player.name} ${player.surname}`
      );
      homeLineupRef.current = updated.scoring;
      awayLineupRef.current = updated.conceding;
      setHomeLineup(updated.scoring);
      setAwayLineup(updated.conceding);
    } else if (player.position === 'GOL' && result.title.includes('GOL SOFRIDO')) {
      opponentScoreRef.current += 1;
      setOpponentScore(opponentScoreRef.current);

      const outfieldAway = awayLineupRef.current.filter(p => !p.isSubstituted && p.position !== 'GOL');
      const oppScorer = outfieldAway.find(p => ['CA', 'PE', 'PD', 'MEI'].includes(p.position)) || outfieldAway[0];
      const oppScorerName = oppScorer?.name || fieldCtx.opponentCoords.name || opponent.shortName;

      appendGoalEvent({
        id: `goal_conceded_${activeMoment.minute}_${Date.now()}`,
        minute: activeMoment.minute,
        scorerName: oppScorerName,
        team: 'away',
        clubId: opponent.id,
        clubName: opponent.shortName
      });

      const updated = updateRatingsOnGoal(awayLineupRef.current, homeLineupRef.current, oppScorerName);
      awayLineupRef.current = updated.scoring;
      homeLineupRef.current = updated.conceding;
      setAwayLineup(updated.scoring);
      setHomeLineup(updated.conceding);
    }

    const breakdown = buildImmersivePlayBreakdown({
      moment: activeMoment,
      option,
      result,
      player,
      playerClub,
      opponent,
      fieldCtx,
      assisterName: resolvedAssisterName,
      scorerName: resolvedScorerName,
      coachName: effectiveCoachName,
    });

    setLastDecisionTitle(breakdown.cleanTitle);
    setLastDecisionText(breakdown.steps.map(s => s.text).join(' '));

    if (result.impact === 'goal') {
      const cleanSummary = breakdown.steps.map(s => s.text).join(' ');
      appendHighlightMoment({ minute: activeMoment.minute, text: `Gol de ${player.surname}! ${cleanSummary}`, type: 'goal' });
      setCommentaryFeed(feed => [
        ...feed,
        { id: 'comm_g_' + activeMoment.minute, minute: activeMoment.minute, text: `GOOOOL DO ${playerClub.shortName || playerClub.name}! ${cleanSummary}`, type: 'goal' }
      ]);
    } else if (result.impact === 'assist') {
      const cleanSummary = breakdown.steps.map(s => s.text).join(' ');
      appendHighlightMoment({ minute: activeMoment.minute, text: `Assistência de ${player.surname} para o gol de ${resolvedScorerName}!`, type: 'assist' });
      setCommentaryFeed(feed => [
        ...feed,
        { id: 'comm_a_' + activeMoment.minute, minute: activeMoment.minute, text: cleanSummary, type: 'goal' }
      ]);
    } else if (result.impact === 'clima_quente') {
      setCommentaryFeed(feed => [
        ...feed,
        { id: 'comm_cq_' + activeMoment.minute, minute: activeMoment.minute, text: breakdown.steps[2]?.text || breakdown.cleanTitle, type: 'info' }
      ]);
    } else if (result.impact === 'great_play' || result.impact === 'catimba' || result.impact === 'reclamacao' || result.impact === 'lideranca') {
      setCommentaryFeed(feed => [
        ...feed,
        { id: 'comm_p_' + activeMoment.minute, minute: activeMoment.minute, text: `${breakdown.cleanTitle}: ${breakdown.steps[2]?.text || ''}`, type: 'info' }
      ]);
    } else {
      setCommentaryFeed(feed => [
        ...feed,
        { id: 'comm_f_' + activeMoment.minute, minute: activeMoment.minute, text: `${breakdown.cleanTitle}: ${breakdown.steps[2]?.text || ''}`, type: 'info' }
      ]);
    }

    const clampedRating = Math.min(10.0, Math.max(4.0, newRating));
    playerGoalsRef.current = newGoals;
    playerAssistsRef.current = newAssists;
    playerRatingRef.current = clampedRating;
    playerScoreRef.current = newPlayerScore;
    setPlayerGoals(newGoals);
    setPlayerAssists(newAssists);
    setPlayerRating(clampedRating);
    setPlayerScore(newPlayerScore);

    // Sincroniza nota do usuário na escalação titular/banco
    homeLineupRef.current = homeLineupRef.current.map(p => 
      p.isUserPlayer ? { ...p, rating: Math.min(10.0, Math.max(4.0, newRating)), goals: newGoals, assists: newAssists } : p
    );
    if (result.impact !== 'goal' && result.impact !== 'assist') {
      const duelRated = updateRatingsOnDecisionDuel(homeLineupRef.current, awayLineupRef.current, {
        impact: result.impact,
        success: result.success,
        ratingDelta,
        oppDefName: fieldCtx.opponentCoords.name,
        oppGkName: fieldCtx.gkName,
        allyName: fieldCtx.allyCoords.name
      });
      homeLineupRef.current = duelRated.home;
      awayLineupRef.current = duelRated.away;
      setAwayLineup(duelRated.away);
    }
    setHomeLineup(homeLineupRef.current);

    // Impactos na relação com a torcida, técnico, diretoria e vestiário baseados na decisão
    const coachBonusFinal = result.coachBonus !== undefined ? result.coachBonus : (option.coachBonus || 0);
    const fansBonusFinal = result.fansBonus !== undefined ? result.fansBonus : (option.fansBonus || 0);
    const boardBonusFinal = result.boardBonus !== undefined ? result.boardBonus : (option.boardBonus || 0);
    const teammatesBonusFinal = result.lockerRoomBonus !== undefined ? result.lockerRoomBonus : (option.teammatesBonus || 0);

    if (coachBonusFinal || fansBonusFinal || boardBonusFinal || teammatesBonusFinal) {
      setRelationshipDeltas(prev => ({
        coach: prev.coach + coachBonusFinal,
        fans: prev.fans + fansBonusFinal,
        board: prev.board + boardBonusFinal,
        teammates: prev.teammates + teammatesBonusFinal,
      }));
    }

    const mappedImpact: 'goal' | 'assist' | 'great_play' | 'neutral' | 'mistake' =
      result.impact === 'goal' || result.impact === 'assist' || result.impact === 'great_play'
        ? result.impact
        : result.success
        ? 'great_play'
        : 'mistake';
    const postPitch = computePostPlayBallState(livePitchStateRef.current, mappedImpact, result.success);
    livePitchStateRef.current = postPitch;
    setLivePitchState(postPitch);
    setBallCoords({ x: postPitch.x, y: postPitch.y });

    // Registra na memória viva da partida + avalia continuidade causal do próximo lance
    if (activeMoment.contextTitle) {
      usedMomentTitlesRef.current.push(stripBracketTags(activeMoment.contextTitle));
    }
    matchPlayLogRef.current.push({
      minute: activeMoment.minute,
      zoneLabel: fieldCtx.zoneLabel,
      contextTitle: stripBracketTags(activeMoment.contextTitle || ''),
      chosenLabel: option.label,
      outcomeTitle: breakdown.cleanTitle,
      outcomeText: breakdown.steps[2]?.text || stripBracketTags(result.text),
      success: result.success,
      impact: result.impact,
      involvedTeammate: result.involvedTeammate || resolvedScorerName,
      involvedOpponent: fieldCtx.opponentCoords.name
    });

    // Atualiza calor de rivalidade individual em campo com o marcador deste lance
    const markerActor = fieldCtx.opponentCoords.name;
    let heatDelta = 0;
    let heatReason = `lance aos ${activeMoment.minute}'`;
    if (result.cardType === 'yellow' || result.cardType === 'red' || result.impact === 'clima_quente') {
      heatDelta = 2;
      heatReason = `dividida quente aos ${activeMoment.minute}'`;
    } else if (
      option.actionType === 'dividida_firme' ||
      option.actionType === 'briga' ||
      option.actionType === 'malandragem' ||
      livePostureRef.current === 'provocar_marcador' ||
      !result.success
    ) {
      heatDelta = 1;
      heatReason = `duelo pegado aos ${activeMoment.minute}'`;
    }
    if (heatDelta > 0) {
      matchRivalryRef.current = recordRivalryHeat(matchRivalryRef.current, markerActor, heatDelta, heatReason);
    }

    const hottestRival = getHottestMatchRival(matchRivalryRef.current);
    const seniorLeader = getActiveSeniorLeader();
    const chained = evaluateChainedFollowUp({
      player,
      minute: activeMoment.minute,
      activeMoment,
      chosenOption: option,
      result,
      seniorLeader,
      involvedTeammate: result.involvedTeammate || fieldCtx.allyCoords.name,
      opponent,
      prevChainKind: activeChainKindRef.current,
      hottestRival
    });
    if (chained?.kind === 'on_pitch_rivalry_rematch' && hottestRival) {
      matchRivalryRef.current = {
        ...matchRivalryRef.current,
        [hottestRival.opponentName]: {
          ...hottestRival,
          alreadyRematched: true
        }
      };
    }

    // Invalida qualquer pré-carregamento anterior ao desfecho atual
    prefetchedAIMomentRef.current = null;
    prefetchRequestIdRef.current += 1;

    const remainingMinutes = momentMinutesRef.current.filter(m => m > activeMoment.minute);
    if (isNowSentOff) {
      pendingChainRef.current = null;
      momentMinutesRef.current = [];
      setMomentMinutes([]);
    } else if (chained) {
      pendingChainRef.current = chained;
      const updatedMins = Array.from(new Set([chained.minute, ...remainingMinutes])).sort((a, b) => a - b);
      momentMinutesRef.current = updatedMins;
      setMomentMinutes(updatedMins);
      prefetchNextMomentForMinute(chained.minute, chained.pitchZone, chained);
    } else if (remainingMinutes.length > 0) {
      const nextMin = remainingMinutes[0];
      const nextAligned = alignPitchStateForPositionDecision(
        postPitch,
        player.position,
        nextMin,
        { home: newPlayerScore, away: opponentScore }
      );
      prefetchNextMomentForMinute(nextMin, nextAligned);
    }

    startPlayReplay(breakdown, celebrationFn);

    // Em paralelo durante o replay 2D, solicita ao Gemini 2.5 Flash narração única fiel ao desfecho
    const currentToken = ++replayTokenRef.current;
    narratePlayOutcomeWithGemini({
      player,
      clubName: playerClub.shortName || player.currentClub,
      opponentName: opponent.shortName || opponent.name,
      stadium: playerClub.stadium || 'Estádio',
      minute: activeMoment.minute,
      score: { home: newPlayerScore, away: opponentScoreRef.current },
      zoneLabel: fieldCtx.zoneLabel,
      situationText: activeMoment.situationText,
      optionLabel: option.label,
      impact: result.impact,
      success: result.success,
      concededGoal: player.position === 'GOL' && result.title.includes('GOL SOFRIDO'),
      assisterName: resolvedAssisterName,
      scorerName: resolvedScorerName,
      markerName: fieldCtx.opponentCoords.name,
      gkName: fieldCtx.gkName,
      coachName: effectiveCoachName,
      livePosture: livePostureRef.current,
      weatherLabel: matchWeather.label,
      activeRivalName: getHottestMatchRival(matchRivalryRef.current)?.opponentName,
      coachPersonalityTag: effectiveCoachPersonality.shortTag,
      apiKey,
    }).then(aiNarration => {
      if (!aiNarration || !isMountedRef.current || replayTokenRef.current !== currentToken) return;
      setActiveBreakdown(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          isAINarrated: true,
          cleanTitle: aiNarration.cleanTitle || prev.cleanTitle,
          steps: [
            { label: prev.steps[0]?.label || 'Construção', text: aiNarration.buildStep || prev.steps[0]?.text },
            { label: prev.steps[1]?.label || 'Sua Ação', text: aiNarration.actionStep || prev.steps[1]?.text },
            { label: prev.steps[2]?.label || 'Desfecho', text: aiNarration.outcomeStep || prev.steps[2]?.text },
          ],
          sidelineReaction: aiNarration.coachQuote
            ? { ...prev.sidelineReaction, quote: `"${aiNarration.coachQuote.replace(/^"|"$/g, '')}"` }
            : prev.sidelineReaction,
        };
      });
      setLastDecisionTitle(aiNarration.cleanTitle || breakdown.cleanTitle);
    }).catch(() => {});
  };

  const handleResumeSimulation = () => {
    clearReplayTimers();
    replayTokenRef.current += 1;
    setActiveMoment(null);
    setActiveBreakdown(null);
    setActiveFieldContext(null);
    setIsBallWithPlayer(false);

    if (playerIsSentOff || playerIsSentOffRef.current) {
      const { missedCommentary } = applyMissedEventsUpTo(90, true);
      setCommentaryFeed(feed => [
        ...feed,
        ...missedCommentary,
        {
          id: 'comm_sentoff_end',
          minute: 90,
          text: `[APITO FINAL] O time precisou segurar o resultado com 10 jogadores após a expulsão de ${player.surname}!`,
          type: 'danger'
        }
      ]);
      currentMinuteRef.current = 90;
      setCurrentMinute(90);
      finishMatch();
      return;
    }

    if (momentMinutesRef.current.length === 0 && currentMinuteRef.current >= 88) {
      const { missedCommentary } = applyMissedEventsUpTo(90, false);
      if (missedCommentary.length > 0) {
        setCommentaryFeed(feed => [...feed, ...missedCommentary]);
      }
      currentMinuteRef.current = 90;
      setCurrentMinute(90);
      finishMatch();
    } else {
      setStage('simulating');
    }
  };

  const handleInjurySubOut = () => {
    const exitMin = currentMinuteRef.current;
    setActiveMoment(null);
    setIsBallWithPlayer(false);
    setInjuryDecisionResolved(true);
    actualExitMinuteRef.current = exitMin;

    // Traz um substituto elegível do banco para não deixar a equipe com 10 em campo
    const benchPool = homeBenchRef.current.filter(p => !p.isUserPlayer && !p.isSubstituted);
    const subIn =
      player.position === 'GOL'
        ? benchPool.find(p => p.position === 'GOL') || benchPool[0]
        : benchPool.find(p => p.position === player.position) ||
          benchPool.find(p => p.position !== 'GOL') ||
          benchPool[0];

    const updatedLineup = homeLineupRef.current.map(p =>
      p.isUserPlayer ? { ...p, isSubstituted: true, substitutedMinute: exitMin } : p
    );
    if (subIn) {
      updatedLineup.push({ ...subIn, stamina: Math.min(100, subIn.stamina || 96) });
      homeBenchRef.current = homeBenchRef.current.filter(p => p.id !== subIn.id);
      setHomeBench(homeBenchRef.current);
    }
    homeLineupRef.current = updatedLineup;
    setHomeLineup(updatedLineup);

    setCommentaryFeed(feed => [
      ...feed,
      {
        id: 'comm_inj_sub_' + exitMin,
        minute: exitMin,
        text: `[SUBSTITUIÇÃO MÉDICA] O camisa #${player.number} (${player.surname}) sentiu o trauma e sai de campo sob aplausos de pé da torcida. ${subIn ? `${subIn.name} entra` : 'O reserva entra'} aos ${exitMin}'!`,
        type: 'danger'
      }
    ]);

    // Preserva o físico: se a lesão tiver mais de 1 rodada, reduz 1 rodada por não ter forçado em campo
    setMatchInjury(prev =>
      prev && prev.roundsRemaining > 1
        ? { ...prev, roundsRemaining: Math.max(1, prev.roundsRemaining - 1) }
        : prev
    );

    // Limpa os momentos futuros tanto no state quanto na ref
    momentMinutesRef.current = [];
    setMomentMinutes([]);
    setStage('simulating');
  };

  const handleInjuryPlayOnSacrifice = () => {
    setActiveMoment(null);
    setIsBallWithPlayer(false);
    setInjuryDecisionResolved(true);
    setMatchInjury(prev => (prev ? { ...prev, isPlayingOnSacrifice: true } : null));

    // Penalidade no fôlego/físico no restante do jogo, mas ganho de moral com torcida e técnico pela raça
    const nextR = Math.max(5.0, Number((playerRatingRef.current - 0.3).toFixed(1)));
    playerRatingRef.current = nextR;
    setPlayerRating(nextR);
    setRelationshipDeltas(prev => ({
      ...prev,
      fans: prev.fans + 12,
      coach: prev.coach + 6
    }));
    setCommentaryFeed(feed => [
      ...feed,
      {
        id: 'comm_inj_sac_' + currentMinute,
        minute: currentMinute,
        text: `[RAÇA HEROICA] O camisa #${player.number} recebe spray analgésico e volta mancando para o gramado! A torcida ovaciona a entrega do atleta!`,
        type: 'decision'
      }
    ]);
    setStage('simulating');
  };

  const finishMatch = async () => {
    if (hasFinishedRef.current) return;
    hasFinishedRef.current = true;
    setStage('post_match');
    setIsGeneratingStory(true);

    let finalHomeScore = playerScoreRef.current;
    let finalAwayScore = opponentScoreRef.current;
    const extraHighlights = [...highlightMomentsRef.current];
    const currentGoalEvents = [...matchGoalEventsRef.current];
    const liveFinalRating = playerRatingRef.current;
    const liveFinalGoals = playerGoalsRef.current;
    const liveFinalAssists = playerAssistsRef.current;

    // Mata-mata de Copa NÃO pode terminar empatado: decide nos pênaltis caso termine igual!
    if (fixture?.isCupKnockout && finalHomeScore === finalAwayScore) {
      const wonShootout = Math.random() < (liveFinalRating >= 7.0 ? 0.62 : 0.48);
      if (wonShootout) {
        finalHomeScore += 1;
        playerScoreRef.current = finalHomeScore;
        setPlayerScore(finalHomeScore);
        appendHighlightMoment({
          minute: 90,
          text: `Vitória emocionante nos pênaltis classificando o ${playerClub.shortName || playerClub.name} no ${fixture.competitionShort}!`,
          type: 'goal'
        });
        extraHighlights.push({
          minute: 90,
          text: `Vitória emocionante nos pênaltis classificando o ${playerClub.shortName || playerClub.name} no ${fixture.competitionShort}!`,
          type: 'goal'
        });
      } else {
        finalAwayScore += 1;
        opponentScoreRef.current = finalAwayScore;
        setOpponentScore(finalAwayScore);
        appendHighlightMoment({
          minute: 90,
          text: `Eliminação dolorosa nos pênaltis diante do ${opponent.shortName} no ${fixture.competitionShort}.`,
          type: 'miss'
        });
        extraHighlights.push({
          minute: 90,
          text: `Eliminação dolorosa nos pênaltis diante do ${opponent.shortName} no ${fixture.competitionShort}.`,
          type: 'miss'
        });
      }
    }

    // Garante que a nota e estatísticas do atleta estejam sincronizadas antes de apurar o MOTM
    const syncedHome = homeLineupRef.current.map(p =>
      p.isUserPlayer
        ? { ...p, rating: Number(liveFinalRating.toFixed(1)), goals: liveFinalGoals, assists: liveFinalAssists }
        : p
    );
    homeLineupRef.current = syncedHome;
    setHomeLineup(syncedHome);

    const allLineupCandidates = [
      ...syncedHome.map(p => ({ ...p, clubName: playerClub.shortName })),
      ...awayLineupRef.current.map(p => ({ ...p, clubName: opponent.shortName }))
    ];
    allLineupCandidates.sort((a, b) => {
      if (b.rating !== a.rating) return b.rating - a.rating;
      const bImpact = (b.goals || 0) * 2 + (b.assists || 0);
      const aImpact = (a.goals || 0) * 2 + (a.assists || 0);
      if (bImpact !== aImpact) return bImpact - aImpact;
      return (b.ovr || 70) - (a.ovr || 70);
    });
    const best = allLineupCandidates[0];
    const computedMotm: MatchOutcome['motm'] = best
      ? {
          playerName: best.isUserPlayer ? `${player.name} "${player.surname}"` : best.name,
          clubName: best.clubName,
          rating: Number(best.rating.toFixed(1)),
          goals: best.goals || 0,
          assists: best.assists || 0,
          isUser: Boolean(best.isUserPlayer)
        }
      : {
          playerName: `${player.name} "${player.surname}"`,
          clubName: playerClub.shortName,
          rating: Number(liveFinalRating.toFixed(1)),
          goals: liveFinalGoals,
          assists: liveFinalAssists,
          isUser: true
        };
    setMatchMotm(computedMotm);
    triggerHaptic(computedMotm.isUser ? 'trophy_award' : 'whistle_end');
    if (computedMotm.isUser) {
      confetti({ particleCount: 95, spread: 80, origin: { y: 0.65 } });
    }

    const finishMinutesPlayed = actualEntryMinuteRef.current === null
      ? 0
      : Math.max(1, (actualExitMinuteRef.current ?? 90) - actualEntryMinuteRef.current);
    const finishEndStamina =
      homeLineupRef.current.find(p => p.isUserPlayer)?.stamina ?? player.energy ?? 75;
    const finishEnergyImpact = computeMatchEnergyImpact({
      startEnergy: player.energy ?? 80,
      endStamina: finishEndStamina,
      minutesPlayed: finishMinutesPlayed,
      userRestMode: userRestModeRef.current,
      weatherStaminaMult: matchWeather.staminaDrainMult,
      halftimeEnergyDelta: halftimeEnergyDeltaRef.current,
    });

    const outcome: MatchOutcome = {
      opponent,
      isHome: fixture?.isHome ?? true,
      score: { playerTeam: finalHomeScore, opponentTeam: finalAwayScore },
      goalEvents: currentGoalEvents,
      playerStats: {
        goals: liveFinalGoals,
        assists: liveFinalAssists,
        rating: liveFinalRating,
        energyUsed: finishEnergyImpact.energyUsed,
        yellowCard: playerYellowCards > 0,
        redCard: playerIsSentOffRef.current
      },
      highlightMoments: extraHighlights,
      motm: computedMotm
    };

    // Define entrevista contextual imediata e em paralelo consulta o Gemini (/api/gemini) para Zona Mista + Imprensa
    setInterview(generatePostMatchInterview(player, outcome, fixture, matchInjury));

    const [aiInterview, story] = await Promise.all([
      generateAIPostMatchInterview(player, outcome, fixture, apiKey, matchInjury),
      generatePostMatchStory(player, outcome, apiKey)
    ]);

    if (!isMountedRef.current) return;
    if (!chosenInterviewAnswerRef.current) {
      setInterview(aiInterview);
    }
    setPostMatchStory(story);
    setIsGeneratingStory(false);
  };

  const handleFinalizeAndSave = () => {
    const isWin = playerScore > opponentScore;
    const clubLabel = playerClub.shortName || playerClub.name;
    const isRival = (opponent.rivalClubs || []).some(
      r =>
        r.toLowerCase() === playerClub.name.toLowerCase() ||
        r.toLowerCase() === playerClub.shortName.toLowerCase()
    );

    let newOvr = player.ovr;
    let newMarketValue = player.marketValueEur;

    if (playerRating >= 8.0) {
      newMarketValue += 0.3;
      if (player.currentSeasonStats.games > 0 && player.currentSeasonStats.games % 5 === 0) {
        newOvr = Math.min(99, Number((newOvr + 1).toFixed(1)));
      }
    } else if (playerRating < 5.5) {
      newMarketValue = Math.max(0.5, newMarketValue - 0.1);
    }

    const newMemories = [...player.memories];
    if (playerGoals >= 2 || (isRival && playerGoals >= 1) || playerRating >= 8.5) {
      const memTitle = playerGoals >= 2
        ? `Doblete decisivo contra o ${opponent.shortName}`
        : isRival
        ? `Atuação heroica de gala no clássico`
        : `Atuação de gala contra o ${opponent.shortName}`;

      const mem = createMemory(player, {
        title: memTitle,
        description: `Na rodada ${player.currentMatchDay}, marcou ${playerGoals} gol(s) e teve nota ${playerRating.toFixed(1)} contra o ${opponent.name}.`,
        category: 'match',
        impactSummary: `Ganhou moral gigantesco e idolatria com a torcida do ${clubLabel}`,
        tags: isRival
          ? [opponent.shortName.toLowerCase(), 'gols', 'classico']
          : [opponent.shortName.toLowerCase(), 'gols'],
        importance: isRival ? 'alta' : 'media'
      });
      newMemories.unshift(mem);
    }

    const minutesPlayed = actualEntryMinuteRef.current === null
      ? 0
      : Math.max(1, (actualExitMinuteRef.current ?? 90) - actualEntryMinuteRef.current);
    const didPlay = minutesPlayed > 0;
    const isStarterMatch = userRestMode === 'start' && didPlay;

    const newSeasonStats = {
      ...player.currentSeasonStats,
      games: player.currentSeasonStats.games + (didPlay ? 1 : 0),
      goals: player.currentSeasonStats.goals + (didPlay ? playerGoals : 0),
      assists: player.currentSeasonStats.assists + (didPlay ? playerAssists : 0),
      yellowCards: (player.currentSeasonStats.yellowCards || 0) + playerYellowCards,
      redCards: (player.currentSeasonStats.redCards || 0) + (playerIsSentOff ? 1 : 0),
      ratingSum: player.currentSeasonStats.ratingSum + (didPlay ? playerRating : 0),
      minutesPlayed: (player.currentSeasonStats.minutesPlayed || 0) + minutesPlayed,
      starts: (player.currentSeasonStats.starts || 0) + (isStarterMatch ? 1 : 0),
      unusedBenchGames: (player.currentSeasonStats.unusedBenchGames || 0) + (didPlay ? 0 : 1),
    };

    const pastGames = player.history.reduce((acc, h) => acc + (h.games || 0), 0);
    const pastGoals = player.history.reduce((acc, h) => acc + (h.goals || 0), 0);
    const pastAssists = player.history.reduce((acc, h) => acc + (h.assists || 0), 0);

    let trophiesCount = player.careerTotals.trophies || 0;
    if (fixture?.trophyName && isWin) {
      trophiesCount += 1;
      const trophyMem = createMemory(player, {
        title: `${fixture.trophyName}`,
        description: `Conquistou a taça histórica da ${fixture.competitionName} após vencer o ${opponent.name} por ${playerScore}x${opponentScore}!`,
        category: 'milestone',
        impactSummary: `Campeão eternizado na história do ${clubLabel}!`,
        tags: ['campeao', 'titulo', fixture.competitionShort.toLowerCase()],
        importance: 'lendaria'
      });
      newMemories.unshift(trophyMem);
      confetti({ particleCount: 150, spread: 80, origin: { y: 0.6 } });
    }

    let coachChange = (isWin ? 3 : -2) + relationshipDeltas.coach;
    let fansChange = (playerGoals > 0 ? 5 : isWin ? 2 : -3) + relationshipDeltas.fans;
    let boardChange = relationshipDeltas.board;

    if (chosenInterviewAnswer) {
      coachChange += (chosenInterviewAnswer.coachDelta || 0);
      fansChange += (chosenInterviewAnswer.fansDelta || 0);
      boardChange += (chosenInterviewAnswer.boardDelta || 0);
      if (chosenInterviewAnswer.marketValueDelta) {
        newMarketValue += chosenInterviewAnswer.marketValueDelta;
      }

      newMemories.unshift(createMemory(player, {
        title: `Zona Mista: ${chosenInterviewAnswer.stanceLabel}`,
        description: `${chosenInterviewAnswer.text} Repercussão na imprensa: "${chosenInterviewAnswer.headline}".`,
        category: 'milestone',
        impactSummary: chosenInterviewAnswer.impactSummary,
        tags: ['entrevista', 'zonamista', 'imprensa', `postura_${chosenInterviewAnswer.stance}`],
        importance: 'media'
      }));
    }

    // Registra no Dossiê o perfil das decisões tomadas pelo atleta nesta partida
    if (chosenMatchDecisions.length > 0) {
      const boldCount = chosenMatchDecisions.filter(d => 
        d.actionType === 'finalizacao' || d.actionType === 'drible' || 
        d.label.toLowerCase().includes('chute') || d.label.toLowerCase().includes('drible') || d.label.toLowerCase().includes('bomba')
      ).length;
      const teamCount = chosenMatchDecisions.filter(d => 
        d.actionType === 'passe' || d.actionType === 'cruzamento' || 
        d.label.toLowerCase().includes('passe') || d.label.toLowerCase().includes('enfiada') || d.label.toLowerCase().includes('toca')
      ).length;
      const tacticalCount = chosenMatchDecisions.filter(d => 
        d.actionType === 'posicionamento' ||
        d.actionType === 'retencao' ||
        d.actionType === 'desarme' ||
        d.actionType === 'lideranca' ||
        d.label.toLowerCase().includes('posse') ||
        d.label.toLowerCase().includes('falta') ||
        d.label.toLowerCase().includes('cadencia')
      ).length;

      let styleTag = 'escolha_equilibrada';
      let title = `Decisões em Campo: Equilíbrio Tático vs ${opponent.shortName}`;
      let desc = `Na rodada ${player.currentMatchDay}, alternou momentos de circulação de bola e agressividade ofensiva. Tomou ${chosenMatchDecisions.length} decisões marcantes sob pressão.`;

      if (boldCount > teamCount && boldCount >= tacticalCount) {
        styleTag = 'escolha_ousadia';
        title = `Decisões em Campo: Ousadia & Protagonismo vs ${opponent.shortName}`;
        desc = `Na rodada ${player.currentMatchDay}, assumiu a responsabilidade direta: arriscou dribles desconcertantes e arremates agudos contra a meta adversária.`;
      } else if (teamCount > boldCount && teamCount >= tacticalCount) {
        styleTag = 'escolha_coletiva';
        title = `Decisões em Campo: Visão Coletiva & Garçom vs ${opponent.shortName}`;
        desc = `Na rodada ${player.currentMatchDay}, priorizou a jogada associativa: colocou companheiros na cara do gol com passes e enfiadas precisas.`;
      } else if (tacticalCount > 0) {
        styleTag = 'escolha_tatica';
        title = `Decisões em Campo: Frieza Tática & Controle vs ${opponent.shortName}`;
        desc = `Na rodada ${player.currentMatchDay}, esbanjou maturidade: protegeu a bola com o corpo, cavou faltas e garantiu a posse para o time.`;
      }

      newMemories.unshift(createMemory(player, {
        title,
        description: desc,
        category: 'match',
        impactSummary: `Estilo decisório registrado no Dossiê: ${styleTag.replace('escolha_', '')}`,
        tags: [styleTag, 'estilo_decisao', opponent.shortName.toLowerCase(), 'partida'],
        importance: 'baixa'
      }));
    }

    // Extrai companheiros REAIS do clube atual que participaram de gols/assistências na partida
    const realAssister = matchGoalEvents.find(g => g.isUserGoal && g.assistName)?.assistName
      || homeLineupRef.current.find(p => !p.isUserPlayer && (p.position === 'MEI' || p.position === 'MC' || p.position === 'VOL'))?.name;
    const realScorerFromAssist = matchGoalEvents.find(g => g.isUserAssist)?.scorerName
      || homeLineupRef.current.find(p => !p.isUserPlayer && (p.position === 'CA' || p.position === 'PE' || p.position === 'PD'))?.name;

    const playerWithTeammates = recordMatchTeammateChemistry(
      {
        ...player,
        teammateAffinities: liveTeammateAffinitiesRef.current ?? player.teammateAffinities,
      },
      playerGoals > 0 ? realAssister : undefined,
      playerAssists > 0 ? realScorerFromAssist : undefined
    );

    const endUserStamina =
      homeLineupRef.current.find(p => p.isUserPlayer)?.stamina ?? player.energy ?? 75;
    const energyImpact = computeMatchEnergyImpact({
      startEnergy: player.energy ?? 80,
      endStamina: endUserStamina,
      minutesPlayed,
      userRestMode,
      weatherStaminaMult: matchWeather.staminaDrainMult,
      halftimeEnergyDelta: halftimeEnergyDeltaRef.current,
    });

    const finalOutcome: MatchOutcome = {
      opponent,
      isHome: fixture?.isHome ?? true,
      score: { playerTeam: playerScore, opponentTeam: opponentScore },
      goalEvents: matchGoalEvents,
      playerStats: {
        goals: playerGoals,
        assists: playerAssists,
        rating: playerRating,
        energyUsed: energyImpact.energyUsed,
        yellowCard: playerYellowCards > 0,
        redCard: playerIsSentOff
      },
      highlightMoments,
      generatedNews: postMatchStory,
      motm: matchMotm || undefined
    };

    const newMatchArticle = generateMatchNewsArticle(
      player,
      opponent,
      finalOutcome,
      chosenInterviewAnswer
    );
    const existingFeed = player.newsFeed || getOrInitNewsFeed(player);
    const updatedNewsFeed = [newMatchArticle, ...existingFeed].slice(0, 25);

    // Se houve lesão confirmada em campo, publica o Boletim Médico na imprensa e registra no Dossiê
    if (matchInjury) {
      const injuryArticle = createInjuryNewsArticle(player, matchInjury);
      updatedNewsFeed.unshift(injuryArticle);

      const injMem = createMemory(player, {
        title: `Boletim Médico: ${matchInjury.name}`,
        description: `Sofreu ${matchInjury.name.toLowerCase()} no jogo contra o ${opponent.name}. Causa: ${matchInjury.causeTitle}. Laudo do DM: "${matchInjury.doctorReport}"`,
        category: 'milestone',
        impactSummary: `Afastado por ${matchInjury.initialRounds} rodada(s) para tratamento no Departamento Médico.`,
        tags: ['lesao', 'dm', matchInjury.bodyPart, matchInjury.level],
        importance: matchInjury.level === 'grave' ? 'alta' : 'media'
      });
      newMemories.unshift(injMem);
    }

    const finalEnergy = energyImpact.finalEnergy;

    // Registra eliminação real em copas de mata-mata ou títulos conquistados na temporada
    const updatedSeasonTitles = [...(player.seasonTitlesWon || [])];
    if (fixture?.trophyName && isWin && !updatedSeasonTitles.includes(fixture.trophyName)) {
      updatedSeasonTitles.push(fixture.trophyName);
    }

    const updatedEliminated = [...(player.eliminatedCompetitions || [])];
    if (fixture?.isCupKnockout && !fixture.isNationalTeamMatch && !isWin) {
      if (!updatedEliminated.includes(fixture.competitionType)) {
        updatedEliminated.push(fixture.competitionType);
      }
      newMemories.unshift(createMemory(player, {
        title: `Eliminação no ${fixture.competitionName}`,
        description: `O ${clubLabel} caiu em ${fixture.stageName} diante do ${opponent.name} (${playerScore}x${opponentScore}) e deu adeus à disputa da taça nesta temporada.`,
        category: 'match',
        impactSummary: `Fora da disputa do ${fixture.competitionShort} em ${player.seasonYear}`,
        tags: ['eliminacao', fixture.competitionShort.toLowerCase()],
        importance: 'media'
      }));
    }

    // Suspensão automática por Cartão Vermelho ou 3º Cartão Amarelo acumulado
    let suspensionRoundsRemaining = 0;
    let suspensionReason: string | undefined = undefined;
    if (playerIsSentOff) {
      suspensionRoundsRemaining = 1;
      suspensionReason = `Suspensão Automática por Cartão Vermelho contra o ${opponent.shortName}`;
    } else if (playerYellowCards > 0 && newSeasonStats.yellowCards > 0 && newSeasonStats.yellowCards % 3 === 0) {
      suspensionRoundsRemaining = 1;
      suspensionReason = `Suspensão Automática pelo ${newSeasonStats.yellowCards}º Cartão Amarelo Acumulado`;
    }

    // Reseta isPlayingOnSacrifice para que o Departamento Médico avalie/vete na semana seguinte!
    const rawInjury = matchInjury || player.activeInjury || null;
    const savedActiveInjury: PlayerInjury | null = rawInjury
      ? { ...rawInjury, isPlayingOnSacrifice: false }
      : null;

    const wonMotm = Boolean(matchMotm?.isUser);
    const prevAwards = player.awards || {
      motmCount: 0,
      seasonMotmCount: 0,
      potmHistory: [],
      seasonAwards: [],
      ballonDorCount: 0
    };
    const nextMotmCount = prevAwards.motmCount + (wonMotm ? 1 : 0);
    const nextSeasonMotmCount = prevAwards.seasonMotmCount + (wonMotm ? 1 : 0);

    if (wonMotm) {
      newMarketValue = Number((newMarketValue + 0.2).toFixed(1));
      fansChange += 3;
      coachChange += 3;
      if (nextMotmCount === 1 || nextMotmCount % 5 === 0) {
        newMemories.unshift(createMemory(player, {
          title: `⭐ Craque do Jogo #${nextMotmCount} vs ${opponent.shortName}`,
          description: `Recebeu o troféu oficial de Jogador da Partida (MOTM) com nota ${playerRating.toFixed(1)}, ${playerGoals} gol(s) e ${playerAssists} assistência(s).`,
          category: 'milestone',
          impactSummary: 'Destaque absoluto e valorização no mercado (+€0.2M)',
          tags: ['motm', 'craque_do_jogo', opponent.shortName.toLowerCase()],
          importance: 'alta'
        }));
      }
    }

    const playedRoundNum = fixture?.roundNumber || player.currentMatchDay || 1;
    const historyEntry = {
      round: playedRoundNum,
      seasonYear: player.seasonYear,
      competitionName: fixture?.competitionName || opponent.league,
      competitionShort: fixture?.competitionShort || opponent.league.split(' ')[0],
      competitionType: fixture?.competitionType || ('league' as const),
      stageName: fixture?.stageName || `Rodada ${playedRoundNum}`,
      opponentName: opponent.name,
      opponentShortName: opponent.shortName,
      playerTeamScore: playerScore,
      opponentTeamScore: opponentScore,
      goals: didPlay ? playerGoals : 0,
      assists: didPlay ? playerAssists : 0,
      rating: didPlay ? Number(playerRating.toFixed(1)) : 6.0,
      isMotm: wonMotm,
      motmName: matchMotm?.playerName || `${player.name} ${player.surname}`,
      yellowCard: playerYellowCards > 0,
      redCard: playerIsSentOff,
      minutesPlayed,
      matchRole: userRestMode,
      leagueRoundNumber: fixture?.leagueRoundNumber,
      clubId: playerClub.id,
      opponentClubId: opponent.id,
      isHome: fixture?.isHome ?? true,
      goalScorers: matchGoalEvents.map(g => ({
        team: g.team,
        name: g.scorerName,
        minute: g.minute
      })),
    };
    const updatedMatchHistory = [
      ...(player.matchHistory || []).filter(m => !(m.seasonYear === player.seasonYear && m.round === playedRoundNum)),
      historyEntry
    ];

    const updatedCompetitorForm = updateCompetitorFormFromLineup(player, homeLineupRef.current);

    const draftPlayer: PlayerProfile = {
      ...player,
      ovr: newOvr,
      marketValueEur: Number(newMarketValue.toFixed(1)),
      energy: finalEnergy,
      currentMatchDay: Math.max(player.currentMatchDay + 1, newSeasonStats.games + 1),
      relationships: {
        ...player.relationships,
        coach: Math.min(100, Math.max(10, player.relationships.coach + coachChange)),
        fans: Math.min(100, Math.max(10, player.relationships.fans + fansChange)),
        board: Math.min(100, Math.max(10, player.relationships.board + boardChange)),
        teammates: Math.min(100, Math.max(10, (player.relationships.teammates || 70) + relationshipDeltas.teammates))
      },
      currentSeasonStats: newSeasonStats,
      careerTotals: {
        games: pastGames + newSeasonStats.games,
        goals: pastGoals + newSeasonStats.goals,
        assists: pastAssists + newSeasonStats.assists,
        trophies: trophiesCount
      },
      teammateAffinities: playerWithTeammates.teammateAffinities,
      newsFeed: updatedNewsFeed,
      memories: newMemories,
      activeInjury: savedActiveInjury,
      suspensionRoundsRemaining,
      suspensionReason,
      eliminatedCompetitions: updatedEliminated,
      seasonTitlesWon: updatedSeasonTitles,
      matchHistory: updatedMatchHistory,
      competitorForm: updatedCompetitorForm,
      awards: {
        ...prevAwards,
        motmCount: nextMotmCount,
        seasonMotmCount: nextSeasonMotmCount
      }
    };

    const computedNextTransferStatus = evaluatePlayerTransferStatus(draftPlayer);
    const keepUserRequestedStatus =
      (player.transferStatus === 'emprestavel' || player.transferStatus === 'lista_transferencias') &&
      player.lastMarketDecisionRound === undefined;
    const updatedPlayer: PlayerProfile = {
      ...draftPlayer,
      transferStatus: keepUserRequestedStatus ? player.transferStatus : computedNextTransferStatus,
    };

    onMatchComplete(updatedPlayer, finalOutcome);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-3xl bg-[#0f131b] border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header Limpo do Placar + Alternância Partida / Escalações */}
        <div className="bg-[#141923] border-b border-white/[0.07] px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/25 flex items-center gap-1 shrink-0">
              <Clock className="w-3 h-3" />
              <span>{currentMinute}'</span>
            </span>
            <span className="text-[11px] text-slate-400 truncate hidden md:inline">
              {fixture?.competitionName || opponent.league}
            </span>
          </div>

          {/* Placar Central */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-white truncate max-w-[75px] sm:max-w-[120px]">
                {playerClub.shortName}
              </span>
              <ClubBadge club={playerClub} size="xs" />
            </div>
            <div className="bg-[#0a0d12] px-2.5 py-0.5 rounded-lg border border-white/10 text-base font-black text-white font-['Teko'] tracking-wider">
              {playerScore} - {opponentScore}
            </div>
            <div className="flex items-center gap-1.5">
              <ClubBadge club={opponent} size="xs" />
              <span className="text-xs font-bold text-slate-300 truncate max-w-[75px] sm:max-w-[120px]">
                {opponent.shortName}
              </span>
            </div>
          </div>

          {/* Abas Partida / Escalações + Fechar */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden sm:flex items-center bg-white/[0.04] border border-white/[0.07] p-0.5 rounded-lg text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setMobileTab('pitch')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  mobileTab === 'pitch' ? 'bg-emerald-500 text-black font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                Partida
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('lineups')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  mobileTab === 'lineups' ? 'bg-emerald-500 text-black font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                Escalações
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/[0.06] transition-colors"
              aria-label="Fechar partida"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-barra Mobile (Competição + Alternância Partida/Escalações) */}
        <div className="sm:hidden bg-[#11151d] border-b border-white/[0.06] px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] shrink-0">
          <span className="text-slate-400 truncate">
            {fixture?.competitionShort || opponent.league} • {fixture?.stageName || `R${player.currentMatchDay}`}
          </span>
          <div className="flex items-center bg-white/[0.04] border border-white/[0.07] p-0.5 rounded-lg font-semibold shrink-0">
            <button
              type="button"
              onClick={() => setMobileTab('pitch')}
              className={`px-2.5 py-0.5 rounded-md ${
                mobileTab === 'pitch' ? 'bg-emerald-500 text-black font-bold' : 'text-slate-400'
              }`}
            >
              Partida
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('lineups')}
              className={`px-2.5 py-0.5 rounded-md ${
                mobileTab === 'lineups' ? 'bg-emerald-500 text-black font-bold' : 'text-slate-400'
              }`}
            >
              Escalações
            </button>
          </div>
        </div>

        {/* Faixa Discreta de Gols */}
        {matchGoalEvents.length > 0 && (
          <div className="bg-[#0b0e14] border-b border-white/[0.06] px-4 py-1.5 flex items-start justify-between gap-4 text-[11px] shrink-0">
            <div className="flex-1 flex flex-wrap gap-x-3 gap-y-0.5 text-left">
              {matchGoalEvents.filter(g => g.team === 'home').map(g => (
                <span key={g.id} className={g.isUserGoal ? 'text-emerald-400 font-bold' : 'text-slate-300'}>
                  ⚽ {g.scorerName} <span className="font-mono text-slate-400">{g.minute}'</span>
                </span>
              ))}
            </div>
            <div className="flex-1 flex flex-wrap justify-end gap-x-3 gap-y-0.5 text-right">
              {matchGoalEvents.filter(g => g.team === 'away').map(g => (
                <span key={g.id} className="text-slate-300">
                  ⚽ {g.scorerName} <span className="font-mono text-rose-400">{g.minute}'</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Alerta de Substituição */}
        {activeSubstitutionAlert && (
          <div className="bg-white/[0.03] border-b border-white/[0.07] px-4 py-1.5 flex items-center justify-center gap-2 text-[11px] shrink-0">
            <ArrowRightLeft className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-mono text-amber-400 font-bold">{activeSubstitutionAlert.minute}'</span>
            <span className="text-slate-400 line-through">{activeSubstitutionAlert.playerOut.name}</span>
            <span className="text-slate-500">→</span>
            <span className="text-emerald-400 font-bold">{activeSubstitutionAlert.playerIn.name}</span>
          </div>
        )}

        {/* Corpo Principal */}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {mobileTab === 'lineups' ? (
            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              <MatchLineupSidebar
                club={playerClub}
                lineup={homeLineup}
                bench={homeBench}
                isHome={true}
                isUserTeam={true}
                coachNameOverride={effectiveCoachName}
              />
              <MatchLineupSidebar
                club={opponent}
                lineup={awayLineup}
                bench={awayBench}
                isHome={false}
                isUserTeam={false}
              />
            </div>
          ) : (
            <div className="p-4 sm:p-6 space-y-4">
              {/* Campo 2D durante simulação/decisões */}
              {stage !== 'intro' && stage !== 'post_match' && (
                <div className="p-3 bg-[#0a120c] border border-white/[0.07] rounded-xl">
                  <MatchPitchRadar
                    playerPosition={player.position}
                    playerNumber={player.number}
                    playerSurname={player.surname}
                    ballCoords={ballCoords}
                    isBallWithPlayer={isBallWithPlayer}
                    homeTeamColor={playerClub.colors.primary}
                    awayTeamColor={opponent.colors.primary}
                    homeFormation={playerClub.formation || '4-3-3'}
                    awayFormation={opponent.formation || '4-3-3'}
                    homeTeamName={playerClub.shortName || playerClub.name}
                    awayTeamName={opponent.shortName}
                    isUserOnBench={userRestMode !== 'start' && !hasSubbedIn}
                    starterNameInPosition={(() => {
                      const active = homeLineup.filter(p => !p.isSubstituted && !p.isUserPlayer);
                      const exact = active.find(p => p.position === player.position);
                      if (exact) return exact.name;
                      const compatMap: Record<string, string[]> = {
                        GOL: ['GOL'],
                        ZAG: ['ZAG', 'VOL'],
                        LE: ['LE', 'LD', 'ZAG'],
                        LD: ['LD', 'LE', 'ZAG'],
                        VOL: ['VOL', 'MC', 'MEI'],
                        MC: ['MC', 'VOL', 'MEI'],
                        MEI: ['MEI', 'MC', 'PE', 'PD'],
                        PE: ['PE', 'PD', 'MEI', 'CA'],
                        PD: ['PD', 'PE', 'MEI', 'CA'],
                        CA: ['CA', 'PE', 'PD', 'MEI']
                      };
                      for (const pos of compatMap[player.position] || [player.position]) {
                        const hit = active.find(p => p.position === pos);
                        if (hit) return hit.name;
                      }
                      return active.find(p => p.position !== 'GOL')?.name || active[0]?.name;
                    })()}
                    benchStatusText={
                      userRestMode === 'rest_full'
                        ? `Poupado: #${player.number} ${player.surname}`
                        : userRestMode === 'bench_unused'
                        ? `No Banco: #${player.number} ${player.surname} (Sem previsão)`
                        : `No Banco: #${player.number} ${player.surname} (Prev. ${plannedEntryMinute}')`
                    }
                    activeKeyframe={
                      stage === 'play_replay' || stage === 'decision_result'
                        ? activeBreakdown?.keyframes[replayFrameIndex] || null
                        : null
                    }
                    liveCaption={
                      stage === 'play_replay'
                        ? activeBreakdown?.keyframes[replayFrameIndex]?.caption || null
                        : null
                    }
                    fieldContext={stage === 'decision_prompt' ? activeFieldContext : null}
                    possession={activeMoment?.possession || livePitchState.possession}
                    liveZoneLabel={stage === 'simulating' ? livePitchState.zoneLabel : null}
                    weatherType={matchWeather.type}
                  />

                  <div className="flex items-center justify-between pt-2.5 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-slate-500 uppercase mr-1">Ritmo:</span>
                      {[1, 2, 4].map(spd => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => setSimSpeed(spd as 1 | 2 | 4)}
                          className={`px-2 py-0.5 rounded text-[11px] font-bold transition-colors ${
                            simSpeed === spd
                              ? 'bg-emerald-500 text-black'
                              : 'bg-white/[0.05] text-slate-400 hover:text-white'
                          }`}
                        >
                          {spd === 4 ? 'Turbo' : `${spd}x`}
                        </button>
                      ))}
                    </div>

                    {stage === 'simulating' && (
                      <button
                        type="button"
                        onClick={handleSkipToNextLance}
                        className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 font-semibold text-[11px] flex items-center gap-1 transition-colors"
                      >
                        <FastForward className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Ir para meu lance</span>
                      </button>
                    )}
                  </div>

                  {(stage === 'simulating' || stage === 'decision_prompt') && !playerIsSentOff && userRestMode !== 'rest_full' && (
                    <div className="pt-2.5 mt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-semibold text-slate-400 mr-1">Postura:</span>
                        {(Object.keys(LIVE_POSTURE_CONFIGS) as LiveMatchPosture[]).map(pKey => {
                          const cfg = LIVE_POSTURE_CONFIGS[pKey];
                          const isActive = livePosture === pKey;
                          return (
                            <button
                              key={pKey}
                              type="button"
                              title={cfg.effectHint}
                              onClick={() => {
                                setLivePosture(pKey);
                                livePostureRef.current = pKey;
                                triggerHaptic('tap');
                              }}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors border ${
                                isActive
                                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                                  : 'bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-white'
                              }`}
                            >
                              {cfg.label}
                            </button>
                          );
                        })}
                      </div>
                      <span className="text-[10px] text-slate-400" title={matchWeather.summary}>
                        {matchWeather.icon} {matchWeather.label}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* ESTÁGIO 1: PRÉ-JOGO LIMPO E DIRETO */}
              {stage === 'intro' && (
                <MatchIntroView
                  player={player}
                  playerClub={playerClub}
                  opponent={opponent}
                  fixture={fixture}
                  matchWeather={matchWeather}
                  matchOdds={matchOdds}
                  hierarchy={hierarchy}
                  userRestMode={userRestMode}
                  plannedEntryMinute={plannedEntryMinute}
                  onStartMatch={handleStartMatch}
                />
              )}

              {/* ESTÁGIO 2: SIMULANDO MINUTO A MINUTO */}
              {stage === 'simulating' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold flex items-center gap-1.5 text-emerald-400">
                      <Volume2 className="w-4 h-4" />
                      <span>Tempo Real</span>
                    </span>
                    <span className="font-mono text-slate-300">
                      {playerClub.shortName} {playerScore} × {opponentScore} {opponent.shortName}
                    </span>
                  </div>

                  <div
                    ref={commentaryScrollRef}
                    className="bg-white/[0.02] border border-white/[0.07] rounded-xl p-3.5 max-h-48 overflow-y-auto space-y-1.5 text-xs custom-scrollbar"
                  >
                    {commentaryFeed.map(item => (
                      <div
                        key={item.id}
                        className={`flex items-start gap-2 py-1 border-b border-white/[0.04] last:border-none ${
                          item.type === 'goal'
                            ? 'text-emerald-300 font-semibold'
                            : item.type === 'decision'
                            ? 'text-amber-300 font-semibold'
                            : item.type === 'whistle'
                            ? 'text-sky-300 font-semibold'
                            : 'text-slate-300'
                        }`}
                      >
                        <span className="text-[10px] text-slate-500 font-mono shrink-0">{item.minute}'</span>
                        <span>{item.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ESTÁGIO 2.5: INTERVALO NO VESTIÁRIO (45') */}
              {stage === 'halftime_talk' && halftimeData && (
                <MatchHalftimeView
                  halftimeData={halftimeData}
                  effectiveCoachName={effectiveCoachName}
                  effectiveCoachPersonality={effectiveCoachPersonality}
                  halftimeReaction={halftimeReaction}
                  livePosture={livePosture}
                  onSelectOption={handleSelectHalftimeOption}
                  onResumeSecondHalf={() => {
                    setStage('simulating');
                    setIsPaused(false);
                  }}
                />
              )}

              {/* ESTÁGIO 3.2: MICRO-DUELO DECISIVO (CANTO + ESTILO) */}
              {stage === 'micro_duel' && activeMicroDuel && (
                <MatchMicroDuelView
                  activeMicroDuel={activeMicroDuel}
                  duelCorner={duelCorner}
                  duelStyle={duelStyle}
                  onChangeCorner={setDuelCorner}
                  onChangeStyle={setDuelStyle}
                  onQuickExecute={opt => executeDecisionWithOption(opt)}
                  onExecuteWithDuel={() => {
                    const gkRow = awayLineupRef.current.find(p => p.position === 'GOL');
                    const duelRes = resolveMicroDuel({
                      duel: activeMicroDuel,
                      corner: duelCorner,
                      style: duelStyle,
                      player,
                      gkOvr: gkRow?.ovr || 73,
                      seed: (activeMoment?.minute || 10) * 13 + Math.floor(Math.random() * 100),
                    });
                    executeDecisionWithOption(activeMicroDuel.option, {
                      chanceDelta: duelRes.chanceDelta,
                      narrativePrefix: duelRes.narrativePrefix,
                    });
                  }}
                />
              )}

              {/* ESTÁGIO 3: DECISÃO TÁTICA */}
              {stage === 'decision_prompt' && (
                <MatchDecisionView
                  player={player}
                  activeMoment={activeMoment}
                  activeFieldContext={activeFieldContext}
                  playerScore={playerScore}
                  opponentScore={opponentScore}
                  liveLineup={homeLineupRef.current}
                  liveTeammateAffinities={liveTeammateAffinitiesRef.current}
                  matchInjury={matchInjury}
                  livePosture={livePosture}
                  weatherType={matchWeather.type}
                  secondHalfBonus={secondHalfBonusRef.current}
                  onChooseOption={handleChooseOption}
                  onRecoverMoment={() => {
                    const targetMin = Math.max(1, currentMinute);
                    const recoveryMoment = createContextualMoment(
                      player,
                      opponent,
                      targetMin,
                      { home: playerScoreRef.current, away: opponentScoreRef.current },
                      usedScenarioKeys.current
                    );
                    if (recoveryMoment) {
                      const fieldCtx = getMomentFieldContext(
                        recoveryMoment,
                        player,
                        opponent,
                        playerClub,
                        homeLineupRef.current,
                        awayLineupRef.current,
                        { home: playerScoreRef.current, away: opponentScoreRef.current }
                      );
                      setActiveMoment(recoveryMoment);
                      setActiveFieldContext(fieldCtx);
                      setIsBallWithPlayer(true);
                      setBallCoords(fieldCtx.playerCoords);
                    } else {
                      setStage('simulating');
                    }
                  }}
                />
              )}

              {/* ESTÁGIO 3.5: REPLAY 2D DO LANCE EM TEMPO REAL */}
              {stage === 'play_replay' && activeBreakdown && (
                <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-4 max-w-lg mx-auto space-y-3 animate-fadeIn">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                      <span className="font-bold text-emerald-300 uppercase tracking-wider text-[11px]">
                        Lance em Campo · {activeBreakdown.keyframes[replayFrameIndex]?.phaseLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[0, 1, 2].map(idx => (
                        <span
                          key={idx}
                          className={`w-2 h-2 rounded-full transition-colors ${
                            idx <= replayFrameIndex ? 'bg-emerald-400' : 'bg-white/15'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <p className="text-sm text-white font-medium leading-relaxed min-h-[42px]">
                    {activeBreakdown.keyframes[replayFrameIndex]?.caption}
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                    <span>{activeBreakdown.zoneLabel}</span>
                    <button
                      type="button"
                      onClick={() => {
                        clearReplayTimers();
                        setReplayFrameIndex(2);
                        setStage('decision_result');
                      }}
                      className="text-slate-300 hover:text-white font-semibold underline-offset-2 hover:underline"
                    >
                      Ver resumo do lance →
                    </button>
                  </div>
                </div>
              )}

              {/* ESTÁGIO 4: RESULTADO DA DECISÃO & ANÁLISE DO LANCE */}
              {stage === 'decision_result' && (
                <div className="space-y-4 py-2 animate-fadeIn max-w-lg mx-auto">
                  <div className="text-center space-y-2">
                    <div className="flex items-center justify-center gap-2">
                      <span className={`px-3 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider border ${
                        activeBreakdown?.tone === 'emerald'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          : activeBreakdown?.tone === 'rose'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                          : activeBreakdown?.tone === 'sky'
                          ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      }`}>
                        {activeBreakdown?.badge || (lastDecisionSuccess ? 'JOGADA EXECUTADA' : 'LANCE INTERROMPIDO')}
                      </span>
                      {activeBreakdown?.isAINarrated && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/30 text-purple-300 text-[10px] font-bold">
                          <Sparkles className="w-2.5 h-2.5" />
                          <span>Narração Gemini</span>
                        </span>
                      )}
                      {lastDecisionResult?.cardType === 'red' && (
                        <Square className="w-4 h-4 fill-red-500 text-red-500" />
                      )}
                      {lastDecisionResult?.cardType === 'yellow' && (
                        <Square className="w-4 h-4 fill-amber-400 text-amber-400" />
                      )}
                    </div>

                    <h3 className={`text-base sm:text-lg font-bold ${
                      lastDecisionResult?.cardType === 'red' || lastDecisionResult?.impact === 'red_card'
                        ? 'text-rose-400'
                        : lastDecisionSuccess
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}>
                      {activeBreakdown?.cleanTitle || lastDecisionTitle || (lastDecisionSuccess ? 'Ação Concluída!' : 'Lance Interrompido')}
                    </h3>

                    {activeBreakdown && (
                      <p className="text-[11px] text-slate-400">
                        {activeBreakdown.zoneLabel} · {activeBreakdown.crowdPulse}
                      </p>
                    )}
                  </div>

                  {/* Passo a passo claro de Como Foi o Lance */}
                  {activeBreakdown ? (
                    <div className="bg-white/[0.03] border border-white/[0.07] rounded-2xl p-3.5 space-y-2.5 text-left">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Como foi o lance
                      </span>
                      <div className="space-y-2">
                        {activeBreakdown.steps.map((step, idx) => (
                          <div key={step.label} className="flex items-start gap-2.5 text-xs leading-relaxed">
                            <span className={`px-2 py-0.5 rounded font-bold text-[10px] shrink-0 mt-0.5 ${
                              idx === 2
                                ? activeBreakdown.tone === 'emerald'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : activeBreakdown.tone === 'rose'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-amber-500/20 text-amber-300'
                                : 'bg-white/[0.06] text-slate-300'
                            }`}>
                              {step.label}
                            </span>
                            <p className="text-slate-200">{step.text}</p>
                          </div>
                        ))}
                      </div>

                      <div className="pt-2 border-t border-white/[0.06] text-[11px] text-slate-300 italic">
                        <span className="not-italic font-bold text-slate-200">{activeBreakdown.sidelineReaction.speaker}:</span>{' '}
                        {activeBreakdown.sidelineReaction.quote}
                      </div>
                    </div>
                  ) : (
                    <p className="bg-white/[0.03] border border-white/[0.07] rounded-xl p-3.5 text-xs sm:text-sm text-slate-200 leading-relaxed text-left">
                      {lastDecisionText}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
                    {lastDecisionResult?.lockerRoomBonus ? (
                      <span className="bg-white/[0.05] text-slate-200 px-2.5 py-0.5 rounded-md">
                        {lastDecisionResult.lockerRoomBonus > 0 ? `+${lastDecisionResult.lockerRoomBonus}%` : `${lastDecisionResult.lockerRoomBonus}%`} Vestiário
                      </span>
                    ) : null}
                    {lastDecisionResult?.fansBonus ? (
                      <span className="bg-white/[0.05] text-slate-200 px-2.5 py-0.5 rounded-md">
                        {lastDecisionResult.fansBonus > 0 ? `+${lastDecisionResult.fansBonus}%` : `${lastDecisionResult.fansBonus}%`} Torcida
                      </span>
                    ) : null}
                    {lastDecisionResult?.coachBonus ? (
                      <span className="bg-white/[0.05] text-slate-200 px-2.5 py-0.5 rounded-md">
                        {lastDecisionResult.coachBonus > 0 ? `+${lastDecisionResult.coachBonus}%` : `${lastDecisionResult.coachBonus}%`} Técnico
                      </span>
                    ) : null}
                    {lastDecisionResult?.ratingDelta !== undefined && (
                      <span className={`px-2.5 py-0.5 rounded-md font-mono font-bold ${
                        lastDecisionResult.ratingDelta >= 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                      }`}>
                        {lastDecisionResult.ratingDelta >= 0 ? `+${lastDecisionResult.ratingDelta.toFixed(1)}` : lastDecisionResult.ratingDelta.toFixed(1)} Nota
                      </span>
                    )}
                  </div>

                  {lastDecisionEval && (
                    <p className="text-[11px] text-slate-400 text-center">
                      {lastDecisionEval.primaryStatName} ({lastDecisionEval.effectiveStat})
                      {lastDecisionEval.hasStyleSynergy && ' · Sinergia de Estilo'}
                      {lastDecisionEval.isContextOptimal && ' · Leitura Ideal'}
                    </p>
                  )}

                  {matchInjury && !injuryDecisionResolved && !playerIsSentOff ? (
                    <div className="bg-rose-500/10 border border-rose-500/30 p-4 rounded-xl space-y-3 text-left">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-rose-300 flex items-center gap-1.5">
                          <HeartPulse className="w-4 h-4" />
                          <span>{matchInjury.name}</span>
                        </span>
                        <span className="text-[10px] text-slate-300">
                          {matchInjury.causeDescription.includes('sem falta') ? 'Sem falta' : 'Falta de jogo'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleInjurySubOut}
                          className="p-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-left"
                        >
                          <span className="text-xs font-bold text-white block">Pedir Substituição</span>
                          <span className="text-[10px] text-slate-400 block mt-0.5">Preserva a carreira saindo aos {currentMinute}'</span>
                        </button>

                        {matchInjury.isSacrificeAllowed ? (
                          <button
                            type="button"
                            onClick={handleInjuryPlayOnSacrifice}
                            className="p-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-left"
                          >
                            <span className="text-xs font-bold text-amber-300 block">Voltar no Sacrifício</span>
                            <span className="text-[10px] text-slate-400 block mt-0.5">Spray analgésico com risco físico</span>
                          </button>
                        ) : (
                          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-left">
                            <span className="text-xs font-bold text-rose-300 block">Sacrifício Vetado (Grau {matchInjury.grade})</span>
                            <span className="text-[10px] text-slate-400 block mt-0.5">Substituição obrigatória pelo DM</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      {activeBreakdown && (
                        <button
                          type="button"
                          onClick={() => startPlayReplay(activeBreakdown)}
                          className="py-2.5 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Rever Lance</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleResumeSimulation}
                        className={`py-2.5 px-6 rounded-xl font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors ${
                          playerIsSentOff
                            ? 'bg-rose-500 hover:bg-rose-600 text-white'
                            : 'bg-emerald-500 hover:bg-emerald-400 text-black'
                        }`}
                      >
                        <span>{playerIsSentOff ? 'Expulso — Ir ao Apito Final' : 'Continuar Partida'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* ESTÁGIO 5: PÓS-JOGO */}
              {stage === 'post_match' && (
                <MatchPostMatchView
                  player={player}
                  playerClub={playerClub}
                  opponent={opponent}
                  playerScore={playerScore}
                  opponentScore={opponentScore}
                  playerRating={playerRating}
                  matchMotm={matchMotm}
                  matchGoalEvents={matchGoalEvents}
                  interview={interview}
                  chosenInterviewAnswer={chosenInterviewAnswer}
                  isGeneratingStory={isGeneratingStory}
                  postMatchStory={postMatchStory}
                  onSelectInterviewAnswer={opt => {
                    chosenInterviewAnswerRef.current = opt;
                    setChosenInterviewAnswer(opt);
                    confetti({ particleCount: 70, spread: 60, origin: { y: 0.8 } });
                  }}
                  onFinalizeAndSave={handleFinalizeAndSave}
                />
              )}
            </div>
          )}
        </div>

        {/* Modal de Entrada do Super-Sub (Aos 60') */}
        {showSuperSubModal && (
          <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
            <div className="bg-[#12161f] border border-white/10 rounded-2xl p-5 max-w-md w-full text-center space-y-4 shadow-2xl">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/15 mx-auto flex items-center justify-center text-emerald-400">
                <Zap className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  Substituição aos {actualEntryMinute || plannedEntryMinute}' • {effectiveCoachName}
                </span>
                <h3 className="text-lg font-bold text-white">É a sua hora!</h3>
                <p className="text-xs text-slate-300 italic bg-white/[0.03] p-3 rounded-xl border border-white/[0.07]">
                  "{hierarchy.topCompetitor?.name || 'O titular'} já cansou no 1º tempo. Coloca a camisa #{player.number} e muda o jogo!"
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowSuperSubModal(false);
                  setIsPaused(false);
                }}
                className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm rounded-xl flex items-center justify-center gap-2 transition-colors"
              >
                <Play className="w-4 h-4 fill-black" />
                <span>Entrar em Campo (#{player.number} {player.surname})</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
