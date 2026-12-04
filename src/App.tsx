import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import {
  PlayerProfile,
  Club,
  MatchOutcome,
  MatchFixture,
  NewsArticle,
  MatchHistoryEntry,
  WeeklyTrainingResult
} from './types';
import { Header } from './components/Header';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PlayerIdentitySetup } from './components/PlayerIdentitySetup';
import { CareerDashboard, DashboardTab, PerfilSubTab } from './components/CareerDashboard';
import { EventPopupModal, CareerPopupEvent } from './components/EventPopupModal';

const MatchModal = lazy(() => import('./components/MatchModal').then(m => ({ default: m.MatchModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then(m => ({ default: m.SettingsModal })));
const MedicalCenterModal = lazy(() => import('./components/MedicalCenterModal').then(m => ({ default: m.MedicalCenterModal })));
const CareerOpportunityModal = lazy(() => import('./components/CareerOpportunityModal').then(m => ({ default: m.CareerOpportunityModal })));
const ProactiveActionsModal = lazy(() => import('./components/ProactiveActionsModal').then(m => ({ default: m.ProactiveActionsModal })));
const PositionTransitionModal = lazy(() => import('./components/PositionTransitionModal').then(m => ({ default: m.PositionTransitionModal })));
import { getNextMatchFixture } from './services/tournamentService';
import { applyWeeklyRestRecovery } from './services/trainingCalendarService';
import { createMemory } from './services/careerMemory';
import { advanceInjuryRound } from './services/injuryAndMedicalService';
import {
  syncActiveLeaguesUpToRound,
  recordStateCupPlayerMatch,
  getStateCupStandings,
  resetLeagueSimulationState,
  resetClubsMemoryToBaseline,
  getSynchronizedLeagueStandings,
  ensureSupplementalClubsHydrated,
  getCompletedLeagueRoundsForPlayer
} from './services/syncLeagueSimulationService';
import { applySavedClubSigningsToClubs, clearClubSigningsStorage } from './services/clubTransferAIService';
import { generateRandomCareerOpportunity } from './services/dynamicCareerEngine';
import { calculatePlayerYearlyProgression, checkPositionTransitionOpportunity, PositionTransitionRecommendation } from './services/playerAgingService';
import { applyWorldStateToClubs, simulateWorldSeasonAdvance } from './services/worldSimulationService';
import { ensurePlayerEconomy, calculateContractOffer, processPostMatchEconomy, formatEurCurrency } from './services/economyAndContractService';
import { evaluatePlayerOfTheMonth, evaluateEndOfSeasonAwards } from './services/awardsService';
import { triggerHaptic } from './services/hapticsService';
import { getPlayerKnownName } from './utils/playerDisplay';
import type { CloudUserInfo } from './services/cloudSaveService';
import { isFirebaseConfigured } from './services/firebaseEnv';
import { findClub } from './data/clubs';
import { evaluateLowMinutesMarketOffer, getUserRecentMinutesAvg } from './services/playingTimeService';
import {
  buildArcChapterOpportunity,
  evaluatePromisesAfterMatch,
  getDueNarrativeArc,
} from './services/narrativeArcService';
import {
  evaluateWeeklyBackstageTwist,
  getEffectiveClubCoachName,
} from './services/backstageTwistsService';

const STORAGE_KEY_PLAYER = 'craque_carreira_player_v3';
const STORAGE_KEY_API = 'craque_gemini_api_key_v1';

export const App: React.FC = () => {
  const [player, setPlayer] = useState<PlayerProfile | null>(() => {
    try {
      ensureSupplementalClubsHydrated();
      applyWorldStateToClubs();
      applySavedClubSigningsToClubs();
      // Limpa versões legadas de teste para garantir nova carreira limpa
      localStorage.removeItem('craque_carreira_player_v1');
      localStorage.removeItem('craque_carreira_player_v2');

      const saved = localStorage.getItem(STORAGE_KEY_PLAYER);
      if (!saved) return null;
      const parsed = JSON.parse(saved);

      // Auto-cura de estatísticas: recalcula careerTotals sem duplicações a partir do histórico e da temporada atual
      const pastGames = (parsed.history || []).reduce((acc: number, h: any) => acc + (h.games || 0), 0);
      const pastGoals = (parsed.history || []).reduce((acc: number, h: any) => acc + (h.goals || 0), 0);
      const pastAssists = (parsed.history || []).reduce((acc: number, h: any) => acc + (h.assists || 0), 0);

      parsed.careerTotals = {
        games: pastGames + (parsed.currentSeasonStats?.games || 0),
        goals: pastGoals + (parsed.currentSeasonStats?.goals || 0),
        assists: pastAssists + (parsed.currentSeasonStats?.assists || 0),
        trophies: parsed.careerTotals?.trophies || 0
      };

      // Auto-cura de sincronização de rodada:
      // Se o atleta já disputou N partidas na temporada, a rodada atual NUNCA pode ser menor que N + 1!
      const minMatchDay = (parsed.currentSeasonStats?.games || 0) + 1;
      if (!parsed.currentMatchDay || parsed.currentMatchDay < minMatchDay) {
        parsed.currentMatchDay = minMatchDay;
      }

      // Auto-cura de personalidade & dinâmica de vestiário
      if (!parsed.lifestylePersona) {
        parsed.lifestylePersona = 'disciplinado_extremo';
        parsed.lifestylePersonaLabel = 'Profissional Obsessivo (Zero Festas)';
      }
      if (!parsed.relationships) {
        parsed.relationships = { coach: 65, fans: 75, board: 70, teammates: 70 };
      }
      if (parsed.relationships.veteransRespect === undefined) {
        parsed.relationships.veteransRespect = 75;
      }
      if (parsed.relationships.partyCliqueChemistry === undefined) {
        parsed.relationships.partyCliqueChemistry = 55;
      }
      if (!parsed.knownName && parsed.surname) {
        parsed.knownName = parsed.surname;
      }
      if (!parsed.currentWeekDay) {
        parsed.currentWeekDay = 1;
      }

      // Descarta oportunidades legadas salvas no localStorage antes do catálogo anti-repetição
      if (parsed.activeOpportunity) {
        const oppId = String(parsed.activeOpportunity.id || '');
        const oppText = `${parsed.activeOpportunity.title || ''} ${parsed.activeOpportunity.description || ''}`;
        if (
          /^proc_(locker|scout|sponsorship)_\d+_/.test(oppId) ||
          oppText.includes('Abel/treinador') ||
          oppText.includes('em defesa do camisa 10')
        ) {
          parsed.activeOpportunity = null;
        }
      }

      return ensurePlayerEconomy(parsed);
    } catch {
      return null;
    }
  });

  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_API);
      return stored && stored.trim().length > 10 ? stored : '';
    } catch {
      return '';
    }
  });

  // Navegação Compartimentada por Abas
  const [activeTab, setActiveTab] = useState<DashboardTab>('resumo');
  const [trainingSubTab, setTrainingSubTab] = useState<'attributes' | 'agenda' | 'coach_prep' | 'calendar' | 'physio'>('attributes');
  const [mercadoSubTab, setMercadoSubTab] = useState<'transfer' | 'finance'>('transfer');
  const [perfilSubTab, setPerfilSubTab] = useState<PerfilSubTab>('atributos');

  // Fila de Pop-ups Obrigatórios (decisões, acontecimentos, avisos e notícias)
  const [popupQueue, setPopupQueue] = useState<CareerPopupEvent[]>([]);

  // Modais de Ação & Decisão
  const [showMatchModal, setShowMatchModal] = useState(false);
  const [activeOpponent, setActiveOpponent] = useState<Club | null>(null);
  const [activeFixture, setActiveFixture] = useState<MatchFixture | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showMedicalCenterModal, setShowMedicalCenterModal] = useState(false);
  const [showOpportunityModal, setShowOpportunityModal] = useState(false);
  const [showProactiveActionsModal, setShowProactiveActionsModal] = useState(false);
  const [transitionRecommendation, setTransitionRecommendation] = useState<PositionTransitionRecommendation | null>(null);
  const [showTransitionModal, setShowTransitionModal] = useState(false);

  // Nuvem Firebase
  const [cloudUser, setCloudUser] = useState<CloudUserInfo | null>(null);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<number | null>(null);
  const advancingToMatchRef = useRef(false);
  const dayCheckInFlightRef = useRef(false);
  const careerGenerationRef = useRef(0);
  const skipNextCloudUploadRef = useRef(false);
  const playerRef = useRef<PlayerProfile | null>(player);
  playerRef.current = player;
  const prevPlayerRef = useRef<PlayerProfile | null>(player);
  const hasLocalChangesSinceSyncRef = useRef(false);
  const cloudConflictCheckedUidRef = useRef<string | null>(null);
  const popupHandlersRef = useRef<{
    onTransfer: (clubName: string) => void;
    onLoan: (clubName: string) => void;
    onSimulateSkip: () => void;
    onStartMatch: () => void;
  }>({
    onTransfer: () => {},
    onLoan: () => {},
    onSimulateSkip: () => {},
    onStartMatch: () => {},
  });

  const enqueuePopup = (event: CareerPopupEvent) => {
    setPopupQueue(prev => [...prev, event]);
  };

  const dismissCurrentPopup = () => {
    setPopupQueue(prev => prev.slice(1));
  };

  // Observa sessão Firebase Auth apenas quando configurado (carrega SDK dinamicamente)
  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    let active = true;
    let unsub: (() => void) | null = null;
    import('./services/cloudSaveService')
      .then(mod => {
        if (!active) return;
        unsub = mod.subscribeCloudAuth(u => setCloudUser(u));
      })
      .catch(() => {});
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, []);

  // Verifica conflito de progresso na nuvem ao autenticar antes de permitir auto-upload
  useEffect(() => {
    const uid = cloudUser?.uid;
    if (!uid || !isFirebaseConfigured()) {
      cloudConflictCheckedUidRef.current = null;
      return;
    }
    if (cloudConflictCheckedUidRef.current === uid) return;

    let cancelled = false;
    import('./services/cloudSaveService')
      .then(async mod => {
        const meta = await mod.getCloudSaveMetadata(uid);
        if (cancelled) return;
        const currentLocal = playerRef.current;
        const cloudExistsForEmptyDevice = Boolean(meta && !currentLocal);
        const cloudAhead = Boolean(
          meta &&
            currentLocal &&
            (meta.seasonYear > currentLocal.seasonYear ||
              (meta.seasonYear === currentLocal.seasonYear &&
                meta.currentMatchDay > currentLocal.currentMatchDay))
        );

        if ((cloudAhead || cloudExistsForEmptyDevice) && meta) {
          enqueuePopup({
            id: `popup_cloud_conflict_${uid}_${Date.now()}`,
            category: 'welcome',
            badge: cloudExistsForEmptyDevice ? 'Save Encontrado na Nuvem' : 'Save na Nuvem Mais Avançado',
            title: `Carreira encontrada na nuvem (${meta.seasonYear} • R${meta.currentMatchDay})`,
            subtitle: `${meta.playerName} • ${meta.club} (${meta.ovr} OVR)`,
            description: cloudExistsForEmptyDevice
              ? 'Sua conta já possui uma carreira salva na nuvem. Deseja restaurá-la neste dispositivo ou começar uma nova (mantendo a nuvem protegida até escolher)?'
              : 'Sua conta já possui um progresso mais avançado na nuvem do que este dispositivo. Deseja baixar a carreira da nuvem ou manter a local?',
            primaryActionLabel: 'Baixar Carreira da Nuvem',
            onPrimaryAction: () => {
              mod
                .loadCareerFromCloud(uid)
                .then(loaded => {
                  careerGenerationRef.current += 1;
                  resetClubsMemoryToBaseline();
                  applyWorldStateToClubs();
                  applySavedClubSigningsToClubs();
                  skipNextCloudUploadRef.current = true;
                  hasLocalChangesSinceSyncRef.current = false;
                  cloudConflictCheckedUidRef.current = uid;
                  setLastCloudSyncAt(loaded.metadata.updatedAt);
                  setPlayer({ ...loaded.player, currentWeekDay: loaded.player.currentWeekDay || 1 });
                })
                .catch(err => {
                  console.warn('[CloudSync] Falha ao carregar save da nuvem:', err);
                  cloudConflictCheckedUidRef.current = uid;
                });
            },
            secondaryActionLabel: cloudExistsForEmptyDevice ? 'Começar Nova Carreira' : 'Manter Save Local',
            onSecondaryAction: () => {
              cloudConflictCheckedUidRef.current = uid;
            }
          });
          return;
        }
        cloudConflictCheckedUidRef.current = uid;
      })
      .catch(err => {
        console.warn('[CloudSync] Falha ao checar metadados:', err);
        if (!cancelled) cloudConflictCheckedUidRef.current = uid;
      });

    return () => {
      cancelled = true;
    };
  }, [cloudUser?.uid]);

  // Salvar jogador no localStorage automaticamente + debounce sync na nuvem apenas após mutações locais verificadas
  useEffect(() => {
    const mutatedLocally = prevPlayerRef.current !== player;
    prevPlayerRef.current = player;
    if (mutatedLocally && player) {
      if (skipNextCloudUploadRef.current) {
        skipNextCloudUploadRef.current = false;
      } else {
        hasLocalChangesSinceSyncRef.current = true;
      }
    }

    if (player) {
      try {
        localStorage.setItem(STORAGE_KEY_PLAYER, JSON.stringify(player));
      } catch (err) {
        console.error('Erro ao salvar jogador no storage:', err);
      }

      if (
        cloudUser?.uid &&
        isFirebaseConfigured() &&
        hasLocalChangesSinceSyncRef.current &&
        cloudConflictCheckedUidRef.current === cloudUser.uid
      ) {
        const uid = cloudUser.uid;
        const timeout = setTimeout(() => {
          import('./services/cloudSaveService')
            .then(mod => mod.saveCareerToCloud(uid, player))
            .then(ts => {
              hasLocalChangesSinceSyncRef.current = false;
              setLastCloudSyncAt(ts);
            })
            .catch(() => {});
        }, 1600);
        return () => clearTimeout(timeout);
      }
    }
  }, [player, cloudUser?.uid]);

  const handleSaveApiKey = (key: string) => {
    setApiKey(key);
    try {
      localStorage.setItem(STORAGE_KEY_API, key);
    } catch (err) {
      console.error('Erro ao salvar API key:', err);
    }
  };

  const handleResetCareer = () => {
    careerGenerationRef.current += 1;
    advancingToMatchRef.current = false;
    dayCheckInFlightRef.current = false;
    try {
      localStorage.removeItem(STORAGE_KEY_PLAYER);
      localStorage.removeItem('craque_world_state_v1');
      localStorage.removeItem('craque_world_state_v2');
      localStorage.removeItem('craque_club_signings_v1');
      localStorage.removeItem('craque_recent_opp_keys_v1');
      resetLeagueSimulationState();
      resetClubsMemoryToBaseline();
    } catch (err) {
      console.warn('[App] Falha ao limpar storage durante reset:', err);
    }
    setPopupQueue([]);
    setActiveTab('resumo');
    setPlayer(null);
  };

  const handleCareerCreated = (newPlayer: PlayerProfile) => {
    const clubObj = findClub(newPlayer.currentClub);
    const known = getPlayerKnownName(newPlayer);
    setPlayer({ ...newPlayer, currentWeekDay: 1 });
    setActiveTab('resumo');

    enqueuePopup({
      id: `popup_welcome_${Date.now()}`,
      category: 'welcome',
      badge: 'Apresentação Oficial',
      title: `Bem-vindo ao ${clubObj.name}, ${known}!`,
      subtitle: `Camisa #${newPlayer.number} • Estilo: ${newPlayer.playStyleName || newPlayer.position}`,
      description: `Você assinou seu primeiro contrato profissional e já se apresenta ao técnico ${clubObj.coachName}. Acompanhe sua agenda semanal no Resumo e avance os dias até a estreia na Rodada 1.`,
      highlights: [
        { label: 'OVR Inicial', value: String(newPlayer.ovr), tone: 'emerald' },
        { label: 'Salário/Mês', value: formatEurCurrency(newPlayer.contract?.monthlySalaryEur || 15000), tone: 'sky' },
        { label: 'Clube', value: clubObj.shortName, tone: 'amber' }
      ],
      primaryActionLabel: 'Ir para Minha Agenda'
    });
  };

  const handleTrainingCompleted = (result: WeeklyTrainingResult, updatedPlayer: PlayerProfile) => {
    const known = getPlayerKnownName(updatedPlayer);
    const statSummary = result.statChanges
      .map(c => `${c.statLabel}: ${c.before} → ${c.after} (${c.delta >= 0 ? `+${c.delta}` : c.delta})`)
      .join('\n');

    enqueuePopup({
      id: `popup_train_${Date.now()}`,
      category: result.outcomeType === 'negative' ? 'coach_note' : 'training',
      badge: 'Relatório do CT',
      title: `${result.outcomeTitle} • ${known}`,
      subtitle: `Foco: ${result.focusTitle}`,
      description: `${result.description}\n\n${statSummary}\n\nTécnico: "${result.coachFeedback}"`,
      highlights: [
        { label: 'OVR Atual', value: String(updatedPlayer.ovr), tone: 'emerald' },
        {
          label: 'Variação',
          value: result.ovrDelta > 0 ? `+${result.ovrDelta} OVR` : result.ovrDelta < 0 ? `${result.ovrDelta} OVR` : 'Estável',
          tone: result.ovrDelta >= 0 ? 'sky' : 'rose'
        },
        { label: 'Fôlego', value: `${updatedPlayer.energy}%`, tone: 'amber' }
      ],
      primaryActionLabel: 'Voltar ao Resumo',
      onPrimaryAction: () => setActiveTab('resumo'),
      secondaryActionLabel: 'Ficar nos Treinos'
    });
  };

  const handleOpenNewsPopup = (article: NewsArticle) => {
    const socialTxt = article.socialMediaPost
      ? `\n\n💬 ${article.socialMediaPost.author} (${article.socialMediaPost.handle}):\n"${article.socialMediaPost.text}"`
      : '';
    const quoteTxt = article.interviewQuote ? `\n\n🎙️ Sua declaração:\n"${article.interviewQuote}"` : '';

    enqueuePopup({
      id: `popup_news_${article.id}_${Date.now()}`,
      category: 'news',
      badge: `${article.outlet} • ${article.categoryLabel}`,
      title: article.headline,
      subtitle: article.dateStr,
      description: `${article.snippet}${quoteTxt}${socialTxt}`,
      primaryActionLabel: 'Fechar Reportagem',
      secondaryActionLabel: 'Abrir Imprensa Completa',
      onSecondaryAction: () => {
        setPerfilSubTab('imprensa');
        setActiveTab('perfil');
      }
    });
  };

  const openMatchDayFlow = (matchDayPlayer: PlayerProfile) => {
    if (matchDayPlayer.activeInjury && !matchDayPlayer.activeInjury.isPlayingOnSacrifice) {
      if (!matchDayPlayer.activeInjury.treatmentChosen) {
        setShowMedicalCenterModal(true);
      } else {
        enqueuePopup({
          id: `popup_ff_inj_recover_${Date.now()}`,
          category: 'injury',
          badge: 'Em Recuperação no DM',
          title: `${matchDayPlayer.activeInjury.name}`,
          subtitle: `Faltam ${matchDayPlayer.activeInjury.roundsRemaining} ${matchDayPlayer.activeInjury.roundsRemaining === 1 ? 'rodada' : 'rodadas'}`,
          description: `Sua conduta médica já foi definida com o DM. Acompanhe a partida da tribuna para avançar sua recuperação física.`,
          primaryActionLabel: 'Acompanhar da Tribuna & Avançar Rodada',
          onPrimaryAction: () => popupHandlersRef.current.onSimulateSkip(),
          secondaryActionLabel: 'Ficar no Resumo'
        });
      }
      return;
    }
    if ((matchDayPlayer.suspensionRoundsRemaining || 0) > 0) {
      enqueuePopup({
        id: `popup_ff_susp_${Date.now()}`,
        category: 'suspension',
        badge: 'Suspensão Automática',
        title: 'Você está suspenso nesta rodada',
        description: 'Cumpra a suspensão nas arquibancadas para avançar à próxima rodada.',
        primaryActionLabel: 'Cumprir Suspensão',
        onPrimaryAction: () => popupHandlersRef.current.onSimulateSkip()
      });
      return;
    }

    const fixture = getNextMatchFixture(matchDayPlayer);
    setActiveFixture(fixture);
    setActiveOpponent(fixture.opponent);
    setShowMatchModal(true);
  };

  /**
   * Avalia os eventos do Dia 3 (Bastidores, Arcos Narrativos, Reviravoltas e Oportunidades)
   * usado tanto por "Avançar 1 Dia" quanto por "Ir p/ Jogo" para nunca pular eventos semanais.
   */
  const runDay3BackstageCheck = async (
    nextPlayer: PlayerProfile,
    effectiveMatchDay: number,
    options?: {
      notifyCupEve?: boolean;
      onClear?: (resolvedPlayer: PlayerProfile) => void;
    }
  ): Promise<'handled' | 'none'> => {
    const known = getPlayerKnownName(nextPlayer);

    if (nextPlayer.activeOpportunity) {
      setShowOpportunityModal(true);
      return 'handled';
    }

    const totalPlayedGames =
      (nextPlayer.history || []).reduce((acc, h) => acc + (h.games || 0), 0) +
      (nextPlayer.currentSeasonStats?.games || 0);

    // 1. Prioridade máxima: capítulo vencido de um arco narrativo multi-semana
    const dueArc = getDueNarrativeArc(nextPlayer, effectiveMatchDay);
    if (dueArc) {
      const arcOpp = buildArcChapterOpportunity(nextPlayer, dueArc);
      setPlayer(curr => (curr ? { ...curr, activeOpportunity: arcOpp } : null));
      setShowOpportunityModal(true);
      return 'handled';
    }

    const nextFixture = getNextMatchFixture(nextPlayer);

    // 2. Reviravoltas imprevisíveis de bastidores (troca de técnico, lesão do concorrente ou proposta-relâmpago)
    if (totalPlayedGames >= 1) {
      const twist = evaluateWeeklyBackstageTwist(nextPlayer, nextFixture);
      if (twist) {
        setPlayer({ ...twist.updatedPlayer, currentWeekDay: nextPlayer.currentWeekDay });
        if (twist.opportunity) {
          setShowOpportunityModal(true);
        } else if (twist.popup) {
          enqueuePopup({
            id: `popup_twist_${Date.now()}`,
            category: twist.popup.category,
            badge: twist.popup.badge,
            title: twist.popup.title,
            subtitle: twist.popup.subtitle,
            description: twist.popup.description,
            primaryActionLabel: 'Entendido',
          });
        }
        return 'handled';
      }
    }

    // 3. Alerta de fadiga após checar arcos/reviravoltas para nunca silenciar eventos narrativos da semana
    if (nextPlayer.energy < 60 && !nextPlayer.activeInjury) {
      enqueuePopup({
        id: `popup_fatigue_${Date.now()}`,
        category: 'coach_note',
        badge: 'Alerta da Fisiologia',
        title: 'Fadiga Muscular Detectada no Elenco',
        subtitle: `Energia em ${nextPlayer.energy}% antes da Rodada ${effectiveMatchDay}`,
        description: 'O departamento de fisiologia recomendou atenção ao seu desgaste físico. Você pode fazer uma recuperação extra no CT/Fisioterapia antes da partida.',
        highlights: [
          { label: 'Fôlego Atual', value: `${nextPlayer.energy}%`, tone: 'rose' },
          { label: 'Risco Lesão', value: 'Elevado', tone: 'amber' }
        ],
        primaryActionLabel: 'Ir para Fisioterapia',
        onPrimaryAction: () => {
          setTrainingSubTab('physio');
          setActiveTab('treino');
        },
        secondaryActionLabel: 'Continuar Semana'
      });
      return 'handled';
    }

    // 3. Oportunidade dinâmica / Gemini (55% de chance)
    if (totalPlayedGames >= 1 && Math.random() < 0.55) {
      const lastPlayed = (nextPlayer.matchHistory || [])
        .filter(m => !m.skippedReason)
        .slice(-1)[0];
      const expectedGen = careerGenerationRef.current;
      const opp = await generateRandomCareerOpportunity(
        nextPlayer,
        effectiveMatchDay,
        apiKey,
        lastPlayed
          ? {
              opponentName: lastPlayed.opponentName,
              playerGoals: lastPlayed.goals,
              playerAssists: lastPlayed.assists,
              playerRating: lastPlayed.rating,
              playerScore: lastPlayed.playerTeamScore,
              opponentScore: lastPlayed.opponentTeamScore,
              hadYellowCard: lastPlayed.yellowCard,
              hadRedCard: lastPlayed.redCard
            }
          : undefined
      );
      if (careerGenerationRef.current !== expectedGen) return 'handled';
      if (opp) {
        const live = playerRef.current;
        if (!live || live.currentMatchDay !== nextPlayer.currentMatchDay || live.activeOpportunity) {
          return 'handled';
        }
        setPlayer(curr => (curr ? { ...curr, activeOpportunity: opp } : null));
        setShowOpportunityModal(true);
        return 'handled';
      }
    }

    if (options?.notifyCupEve && (nextFixture.isCupKnockout || nextFixture.isNationalTeamMatch)) {
      enqueuePopup({
        id: `popup_prematch_${Date.now()}`,
        category: 'coach_note',
        badge: nextFixture.isNationalTeamMatch ? 'Convocação Oficial' : 'Véspera de Decisão',
        title: nextFixture.isNationalTeamMatch
          ? `${known} concentrado com a Seleção!`
          : `Clima de Mata-Mata contra ${nextFixture.opponent.shortName}`,
        subtitle: nextFixture.competitionName,
        description: `A concentração começou! Amanhã é dia de jogo decisivo pela ${nextFixture.stageName}. Revise sua energia e preparo antes do apito inicial.`,
        primaryActionLabel: 'Entendido'
      });
    }

    options?.onClear?.(nextPlayer);
    return 'none';
  };

  const handleAdvanceDay = () => {
    const livePlayer = playerRef.current;
    if (!livePlayer || dayCheckInFlightRef.current || advancingToMatchRef.current) return;
    triggerHaptic('tap');

    const effectiveMatchDay = Math.max(
      livePlayer.currentMatchDay || 1,
      (livePlayer.currentSeasonStats?.games || 0) + 1
    );
    const clubObj = findClub(livePlayer.currentClub);
    const weekDay = Math.min(4, Math.max(1, livePlayer.currentWeekDay || 1));

    if (livePlayer.isOffseasonWindow || effectiveMatchDay > 38) {
      enqueuePopup({
        id: `popup_window_${Date.now()}`,
        category: 'transfer_window',
        badge: 'Janela de Transferências',
        title: 'Mercado Aberto para Negociações!',
        subtitle: `Pré-temporada ${livePlayer.seasonYear}`,
        description: 'Chegaram novas propostas de clubes interessados no seu futebol. Avalie os contratos e salários ou escolha permanecer.',
        primaryActionLabel: 'Ir para o Mercado da Bola',
        onPrimaryAction: () => {
          setMercadoSubTab('transfer');
          setActiveTab('mercado');
        },
        secondaryActionLabel: 'Depois'
      });
      return;
    }

    // Dia 1 -> Dia 2 (Dia de Treino no CT)
    if (weekDay === 1) {
      const effectiveCoach = getEffectiveClubCoachName(livePlayer, clubObj);
      const nextPlayer: PlayerProfile = {
        ...livePlayer,
        currentWeekDay: 2,
        energy: Math.min(100, (livePlayer.energy || 75) + 4)
      };
      setPlayer(nextPlayer);

      if (!nextPlayer.weeklyTrainingDone) {
        enqueuePopup({
          id: `popup_day2_train_${Date.now()}`,
          category: 'training',
          badge: 'Dia 2 • Centro de Treinamento',
          title: 'Sessão Tática & Foco Semanal Aberta',
          subtitle: `${clubObj.name} • Rodada ${effectiveMatchDay}/38`,
          description: `A comissão técnica de ${effectiveCoach} aguarda você no gramado do CT para definir o foco do treino desta semana.`,
          highlights: [
            { label: 'Fôlego', value: `${nextPlayer.energy}%`, tone: 'emerald' },
            { label: 'OVR Atual', value: String(nextPlayer.ovr), tone: 'sky' }
          ],
          primaryActionLabel: 'Treinar Agora',
          onPrimaryAction: () => {
            setTrainingSubTab('attributes');
            setActiveTab('treino');
          },
          secondaryActionLabel: 'Avançar Mesmo Assim'
        });
      }
      return;
    }

    // Dia 2 -> Dia 3 (Bastidores, Oportunidades e Avisos de Condição)
    if (weekDay === 2) {
      const nextPlayer: PlayerProfile = {
        ...livePlayer,
        currentWeekDay: 3,
        energy: Math.min(100, (livePlayer.energy || 75) + 3)
      };
      setPlayer(nextPlayer);
      dayCheckInFlightRef.current = true;
      void runDay3BackstageCheck(nextPlayer, effectiveMatchDay, { notifyCupEve: true })
        .finally(() => {
          dayCheckInFlightRef.current = false;
        });
      return;
    }

    // Dia 3 -> Dia 4 (Dia de Jogo!)
    if (weekDay === 3) {
      const nextPlayer: PlayerProfile = {
        ...livePlayer,
        currentWeekDay: 4
      };
      setPlayer(nextPlayer);

      if ((nextPlayer.suspensionRoundsRemaining || 0) > 0) {
        enqueuePopup({
          id: `popup_susp_day_${Date.now()}`,
          category: 'suspension',
          badge: 'Suspensão Automática',
          title: 'Você está fora desta partida',
          subtitle: nextPlayer.suspensionReason || 'Suspenso por cartões',
          description: `Faltam ${nextPlayer.suspensionRoundsRemaining} rodada(s) para cumprir a punição. Acompanhe o jogo das arquibancadas para avançar a rodada.`,
          primaryActionLabel: 'Cumprir Suspensão Agora',
          onPrimaryAction: () => popupHandlersRef.current.onSimulateSkip(),
          secondaryActionLabel: 'Ficar no Resumo'
        });
        return;
      }

      if (nextPlayer.activeInjury && !nextPlayer.activeInjury.isPlayingOnSacrifice) {
        if (!nextPlayer.activeInjury.treatmentChosen) {
          setShowMedicalCenterModal(true);
        } else {
          enqueuePopup({
            id: `popup_inj_recover_${Date.now()}`,
            category: 'injury',
            badge: 'Em Recuperação no DM',
            title: `${nextPlayer.activeInjury.name}`,
            subtitle: `Faltam ${nextPlayer.activeInjury.roundsRemaining} ${nextPlayer.activeInjury.roundsRemaining === 1 ? 'rodada' : 'rodadas'}`,
            description: `Sua conduta médica já foi definida com o DM. Acompanhe a partida da tribuna para avançar sua recuperação física.`,
            primaryActionLabel: 'Acompanhar da Tribuna & Avançar Rodada',
            onPrimaryAction: () => popupHandlersRef.current.onSimulateSkip(),
            secondaryActionLabel: 'Ficar no Resumo'
          });
        }
        return;
      }

      if (!nextPlayer.weeklyTrainingDone) {
        const effectiveCoach = getEffectiveClubCoachName(nextPlayer, clubObj);
        enqueuePopup({
          id: `popup_need_train_${Date.now()}`,
          category: 'training',
          badge: 'Último Aviso antes do Jogo',
          title: 'Treino Semanal ainda não concluído',
          subtitle: 'Complete seu treino antes de ir a campo',
          description: `${effectiveCoach} exige o cumprimento do foco semanal antes da escalação oficial. Realize a sessão de treino para liberar a partida!`,
          primaryActionLabel: 'Ir para Treino Obrigatório',
          onPrimaryAction: () => {
            setTrainingSubTab('attributes');
            setActiveTab('treino');
          },
          secondaryActionLabel: 'Fechar'
        });
        return;
      }

      const nextFixture = getNextMatchFixture(nextPlayer);
      enqueuePopup({
        id: `popup_matchday_${Date.now()}`,
        category: 'match_alert',
        badge: 'Dia de Jogo!',
        title: `${nextFixture.isNationalTeamMatch ? nextPlayer.nationality : clubObj.shortName} vs ${nextFixture.opponent.shortName}`,
        subtitle: `${nextFixture.competitionName} • ${nextFixture.stageName}`,
        description: `Chegou a hora! O vestiário está pronto e a torcida já lota o ${clubObj.stadium}. Deseja ir para a preleção da partida?`,
        primaryActionLabel: 'Ir para a Partida Agora',
        onPrimaryAction: () => popupHandlersRef.current.onStartMatch(),
        secondaryActionLabel: 'Preparar Antes'
      });
      return;
    }

    // Dia 4: Tenta abrir a partida (respeitando bloqueios)
    popupHandlersRef.current.onStartMatch();
  };

  const handleAdvanceToMatchDay = async () => {
    const livePlayer = playerRef.current;
    if (!livePlayer || advancingToMatchRef.current || dayCheckInFlightRef.current) return;
    const effectiveMatchDay = Math.max(
      livePlayer.currentMatchDay || 1,
      (livePlayer.currentSeasonStats?.games || 0) + 1
    );
    if (livePlayer.isOffseasonWindow || effectiveMatchDay > 38) {
      handleAdvanceDay();
      return;
    }

    const weekDay = Math.min(4, Math.max(1, livePlayer.currentWeekDay || 1));
    if (!livePlayer.weeklyTrainingDone && weekDay < 2) {
      handleAdvanceDay();
      return;
    }
    if (!livePlayer.weeklyTrainingDone) {
      setPlayer(curr => (curr ? { ...curr, currentWeekDay: 4 } : null));
      enqueuePopup({
        id: `popup_ff_train_${Date.now()}`,
        category: 'training',
        badge: 'Dia de Jogo • Treino Pendente',
        title: 'Conclua o Treino Semanal para Jogar',
        subtitle: `Rodada ${effectiveMatchDay} de 38`,
        description: 'Você avançou até o Dia de Jogo, mas ainda falta definir o foco semanal de treino no CT antes de entrar em campo.',
        primaryActionLabel: 'Ir para Treino Agora',
        onPrimaryAction: () => {
          setTrainingSubTab('attributes');
          setActiveTab('treino');
        }
      });
      return;
    }

    if (livePlayer.activeOpportunity) {
      setShowOpportunityModal(true);
      return;
    }

    if (weekDay < 3) {
      advancingToMatchRef.current = true;
      const expectedGen = careerGenerationRef.current;
      try {
        const day3Player: PlayerProfile = {
          ...livePlayer,
          currentWeekDay: 3,
          energy: Math.min(100, (livePlayer.energy || 75) + 3),
        };
        setPlayer(day3Player);
        const status = await runDay3BackstageCheck(day3Player, effectiveMatchDay, {
          notifyCupEve: false,
        });
        if (careerGenerationRef.current !== expectedGen || status === 'handled') {
          return;
        }
        const latestBeforeMatch = playerRef.current;
        if (!latestBeforeMatch || latestBeforeMatch.activeOpportunity) return;
        const day4Player: PlayerProfile = { ...latestBeforeMatch, currentWeekDay: 4 };
        setPlayer(curr => (curr ? { ...curr, currentWeekDay: 4 } : null));
        openMatchDayFlow(day4Player);
      } finally {
        advancingToMatchRef.current = false;
      }
      return;
    }

    const updated: PlayerProfile = { ...livePlayer, currentWeekDay: 4 };
    setPlayer(updated);
    openMatchDayFlow(updated);
  };

  const handleStartMatch = () => {
    const livePlayer = playerRef.current;
    if (!livePlayer) return;
    if ((livePlayer.suspensionRoundsRemaining || 0) > 0) {
      enqueuePopup({
        id: `popup_start_susp_${Date.now()}`,
        category: 'suspension',
        badge: 'Suspensão Automática',
        title: 'Você está suspenso nesta rodada',
        description: 'Cumpra a suspensão nas arquibancadas para avançar à próxima rodada.',
        primaryActionLabel: 'Cumprir Suspensão',
        onPrimaryAction: () => popupHandlersRef.current.onSimulateSkip()
      });
      return;
    }
    if (livePlayer.activeInjury && !livePlayer.activeInjury.isPlayingOnSacrifice) {
      if (!livePlayer.activeInjury.treatmentChosen) {
        setShowMedicalCenterModal(true);
      } else {
        enqueuePopup({
          id: `popup_start_inj_${Date.now()}`,
          category: 'injury',
          badge: 'Em Recuperação no DM',
          title: livePlayer.activeInjury.name,
          subtitle: `Faltam ${livePlayer.activeInjury.roundsRemaining} ${livePlayer.activeInjury.roundsRemaining === 1 ? 'rodada' : 'rodadas'}`,
          description: 'Sua conduta médica já foi definida com o DM. Acompanhe a partida da tribuna para avançar sua recuperação física.',
          primaryActionLabel: 'Acompanhar da Tribuna & Avançar Rodada',
          onPrimaryAction: () => popupHandlersRef.current.onSimulateSkip(),
          secondaryActionLabel: 'Ficar no Resumo'
        });
      }
      return;
    }
    if (!livePlayer.weeklyTrainingDone) {
      enqueuePopup({
        id: `popup_block_train_${Date.now()}`,
        category: 'training',
        badge: 'Treino Obrigatório',
        title: 'Faça o treino semanal primeiro',
        description: 'Antes de entrar em campo na rodada, defina seu foco de treinamento semanal na aba Treinos.',
        primaryActionLabel: 'Ir para Treinos',
        onPrimaryAction: () => {
          setTrainingSubTab('attributes');
          setActiveTab('treino');
        }
      });
      return;
    }
    const fixture = getNextMatchFixture(livePlayer);
    setActiveFixture(fixture);
    setActiveOpponent(fixture.opponent);
    setShowMatchModal(true);
  };

  const finalizeSeasonRollover = (postMatchEcon: PlayerProfile) => {
    const seasonAvgRating = postMatchEcon.currentSeasonStats.games > 0
      ? Number((postMatchEcon.currentSeasonStats.ratingSum / postMatchEcon.currentSeasonStats.games).toFixed(1))
      : 7.0;

    const currentClubEnd = findClub(postMatchEcon.currentClub);
    const finalStandings = getSynchronizedLeagueStandings(currentClubEnd.leagueId || 'serie_a', {
      ...postMatchEcon,
      currentMatchDay: 39,
      isOffseasonWindow: false
    });
    const wonLeagueTitle = finalStandings[0]?.clubId === currentClubEnd.id || finalStandings[0]?.clubName === postMatchEcon.currentClub;

    const consolidatedSeasonTitles = [...(postMatchEcon.seasonTitlesWon || [])];
    let updatedTrophiesTotal = postMatchEcon.careerTotals.trophies || 0;
    if (wonLeagueTitle) {
      const leagueTrophyLabel = `Campeão do ${currentClubEnd.league} (${postMatchEcon.seasonYear})`;
      if (!consolidatedSeasonTitles.includes(leagueTrophyLabel)) {
        consolidatedSeasonTitles.push(leagueTrophyLabel);
        updatedTrophiesTotal += 1;
      }
    }

    // Premiações Oficiais de Fim de Temporada (Artilheiro, Garçom, MVP, Revelação, XI Ideal, Bola de Ouro)
    const endAwards = evaluateEndOfSeasonAwards(postMatchEcon, wonLeagueTitle);
    endAwards.awards.forEach(aw => {
      if (aw.category === 'top_scorer' || aw.category === 'mvp' || aw.category === 'ballon_dor') {
        consolidatedSeasonTitles.push(aw.title);
      }
    });
    updatedTrophiesTotal += endAwards.trophiesBonus;

    const prevAwards = postMatchEcon.awards || {
      motmCount: 0,
      seasonMotmCount: 0,
      potmHistory: [],
      seasonAwards: [],
      ballonDorCount: 0
    };
    const updatedAwards = {
      ...prevAwards,
      seasonMotmCount: 0,
      seasonAwards: [...prevAwards.seasonAwards, ...endAwards.awards],
      ballonDorCount: prevAwards.ballonDorCount + (endAwards.wonBallonDor ? 1 : 0)
    };

    const newHistoryRecord = {
      age: postMatchEcon.age,
      club: postMatchEcon.currentClub,
      ovr: postMatchEcon.ovr,
      games: postMatchEcon.currentSeasonStats.games,
      goals: postMatchEcon.currentSeasonStats.goals,
      assists: postMatchEcon.currentSeasonStats.assists,
      ratingAvg: seasonAvgRating,
      titlesWon: consolidatedSeasonTitles
    };

    const seasonMilestone = createMemory(postMatchEcon, {
      title: wonLeagueTitle
        ? `🏆 CAMPEÃO NACIONAL! Fim de Temporada aos ${postMatchEcon.age} anos`
        : `Fim de Temporada aos ${postMatchEcon.age} anos`,
      description: `Fechou o ano com ${postMatchEcon.currentSeasonStats.games} jogos, ${postMatchEcon.currentSeasonStats.goals} gols e ${postMatchEcon.currentSeasonStats.assists} assistências pelo ${postMatchEcon.currentClub}.`,
      category: 'milestone',
      impactSummary: consolidatedSeasonTitles.length > 0
        ? `Conquistas do ano: ${consolidatedSeasonTitles.join(', ')}`
        : `Temporada consolidada no currículo profissional`,
      tags: ['temporada', postMatchEcon.currentClub.toLowerCase()],
      importance: wonLeagueTitle ? 'lendaria' : 'alta'
    });

    const endMemories = [seasonMilestone, ...postMatchEcon.memories];
    if (endAwards.memory) endMemories.unshift(endAwards.memory);
    const endNews = [...(postMatchEcon.newsFeed || [])];
    if (endAwards.newsArticle) endNews.unshift(endAwards.newsArticle);

    const nextContractYears = postMatchEcon.contract
      ? Math.max(0, postMatchEcon.contract.yearsRemaining - 1)
      : undefined;
    const contractExpired = nextContractYears === 0;
    const contractNotice = contractExpired
      ? '\n\nSeu contrato expirou — você está livre no mercado para renovar ou assinar com outro clube!'
      : '';

    const nextSeasonYear = postMatchEcon.seasonYear + 1;
    const isReturningFromLoan = Boolean(
      postMatchEcon.loanStatus && nextSeasonYear >= postMatchEcon.loanStatus.returnSeasonYear
    );

    if (wonLeagueTitle || endAwards.awards.length > 0) {
      triggerHaptic('trophy_award');
      enqueuePopup({
        id: `popup_endseason_${Date.now()}`,
        category: 'award',
        badge: endAwards.wonBallonDor ? 'Bola de Ouro!' : `Temporada ${postMatchEcon.seasonYear}`,
        title: endAwards.wonBallonDor
          ? `🥇 BOLA DE OURO ${postMatchEcon.seasonYear}!`
          : `🏆 Encerramento da Temporada ${postMatchEcon.seasonYear}`,
        subtitle: wonLeagueTitle ? `Campeão com o ${postMatchEcon.currentClub}!` : 'Premiações & Janela Aberta',
        description:
          (endAwards.awards.length > 0
            ? `Premiações conquistadas: ${endAwards.awards.map(a => a.title).join(' • ')}.\n\nA janela de transferências está aberta para avaliar propostas ou renovar seu contrato!`
            : `Campeão com o ${postMatchEcon.currentClub}! A janela de transferências está aberta.`) +
          contractNotice,
        primaryActionLabel: 'Abrir Mercado da Bola',
        onPrimaryAction: () => {
          setMercadoSubTab('transfer');
          setActiveTab('mercado');
        },
        secondaryActionLabel: 'Ver Resumo'
      });
    } else {
      enqueuePopup({
        id: `popup_window_end_${Date.now()}`,
        category: 'transfer_window',
        badge: `Fim da Temporada ${postMatchEcon.seasonYear}`,
        title: contractExpired ? 'Fim de Temporada · Contrato Expirado!' : 'Janela de Transferências Aberta!',
        description:
          `Você encerrou as 38 rodadas pelo ${postMatchEcon.currentClub}. Confira propostas de novos clubes ou renove seu vínculo na aba Mercado.` +
          contractNotice,
        primaryActionLabel: 'Abrir Mercado',
        onPrimaryAction: () => {
          setMercadoSubTab('transfer');
          setActiveTab('mercado');
        },
        secondaryActionLabel: 'Continuar no Resumo'
      });
    }

    // Envelhecimento Biológico & Curva de Desenvolvimento Anual
    const yearlyProg = calculatePlayerYearlyProgression(postMatchEcon, seasonAvgRating);

    const agedPlayerCandidate = {
      ...postMatchEcon,
      age: postMatchEcon.age + 1,
      ovr: yearlyProg.newOvr,
      marketValueEur: Number((postMatchEcon.marketValueEur + endAwards.marketValueBonus).toFixed(1)),
      attributes: yearlyProg.newAttributes,
      awards: updatedAwards,
      contract: postMatchEcon.contract && nextContractYears !== undefined
        ? { ...postMatchEcon.contract, yearsRemaining: nextContractYears }
        : undefined,
      careerTotals: {
        ...postMatchEcon.careerTotals,
        trophies: updatedTrophiesTotal
      }
    };
    const transRec = checkPositionTransitionOpportunity(agedPlayerCandidate);
    if (transRec.eligible) {
      setTransitionRecommendation(transRec);
      setShowTransitionModal(true);
    }

    // Simulação Profunda do Universo do Futebol (com Acesso/Rebaixamento, Regens e Transferências)
    const worldReport = simulateWorldSeasonAdvance(postMatchEcon.seasonYear, postMatchEcon.currentClub, postMatchEcon);
    clearClubSigningsStorage();
    if (worldReport.newsArticles && worldReport.newsArticles.length > 0) {
      endNews.unshift(...worldReport.newsArticles);
    }
    const refreshedClubAfterPromo = findClub(postMatchEcon.currentClub);

    let nextClubName = refreshedClubAfterPromo.name;
    let nextLoanStatus = postMatchEcon.loanStatus;
    let nextAffinities = postMatchEcon.teammateAffinities;

    if (isReturningFromLoan && postMatchEcon.loanStatus) {
      const parentObj = findClub(postMatchEcon.loanStatus.parentClub);
      nextClubName = parentObj.name;
      nextLoanStatus = null;
      nextAffinities = undefined;

      const returnMem = createMemory(agedPlayerCandidate, {
        title: `Fim de Empréstimo: Retorno ao ${parentObj.name}`,
        description: `Após temporada emprestado ao ${postMatchEcon.currentClub}, você se reapresenta ao ${parentObj.name} (${parentObj.league}) mais experiente para brigar por espaço.`,
        category: 'transfer',
        impactSummary: `Retorno oficial ao clube de origem em ${nextSeasonYear}`,
        tags: ['emprestimo', 'retorno', parentObj.shortName.toLowerCase()],
        importance: 'alta'
      });
      endMemories.unshift(returnMem);
      endNews.unshift({
        id: `news_loan_ret_${Date.now()}`,
        round: 1,
        matchDay: 1,
        dateStr: new Date().toLocaleDateString('pt-BR'),
        outlet: 'ge.globo',
        category: 'transfer',
        categoryLabel: 'Retorno de Empréstimo',
        headline: `${parentObj.shortName} reintegra ${postMatchEcon.surname} após fim do empréstimo`,
        snippet: `Com o encerramento da temporada no ${postMatchEcon.currentClub}, o atleta volta ao elenco do ${parentObj.name} para ${nextSeasonYear}.`
      });

      enqueuePopup({
        id: `popup_loan_return_${Date.now()}`,
        category: 'transfer_window',
        badge: 'Retorno de Empréstimo',
        title: `Você voltou ao ${parentObj.name}!`,
        subtitle: parentObj.league,
        description: `O período de empréstimo ao ${postMatchEcon.currentClub} terminou e você se reapresentou ao ${parentObj.name} para a temporada ${nextSeasonYear}.`,
        primaryActionLabel: 'Continuar'
      });
    }

    setPlayer({
      ...agedPlayerCandidate,
      currentClub: nextClubName,
      loanStatus: nextLoanStatus,
      teammateAffinities: nextAffinities,
      clubBackstage:
        nextClubName !== postMatchEcon.currentClub
          ? null
          : agedPlayerCandidate.clubBackstage
          ? {
              ...agedPlayerCandidate.clubBackstage,
              starCompetitorInjuredUntilRound: undefined,
              injuredCompetitorName: undefined,
              lastFlashOfferRound: undefined,
            }
          : null,
      freeKickTakerPrivilege: false,
      proactiveCooldowns: {},
      lastMarketDecisionRound: undefined,
      lastPartyDilemmaRound: undefined,
      socialInteractionsRound: undefined,
      socialInteractionsUsed: 0,
      activeArcs: (agedPlayerCandidate.activeArcs || []).map(a =>
        a.status === 'active' ? { ...a, status: 'resolved' } : a
      ),
      activePromises: (agedPlayerCandidate.activePromises || []).map(p =>
        p.status === 'active' ? { ...p, status: 'expired' as const } : p
      ),
      seasonYear: nextSeasonYear,
      // Mantém currentMatchDay = 39 e isOffseasonWindow = true na pós-temporada para a Janela de Transferências abrir de fato;
      // só retorna para Rodada 1 ao renovar, transferir, aceitar empréstimo ou optar por seguir com o contrato atual.
      isOffseasonWindow: true,
      currentMatchDay: 39,
      currentWeekDay: 1,
      history: [...postMatchEcon.history, newHistoryRecord],
      memories: endMemories,
      newsFeed: endNews.slice(0, 25),
      weeklyTrainingDone: false,
      weeklyPhysioDone: false,
      trainingVerdict: undefined,
      lastTrainingResult: undefined,
      eliminatedCompetitions: [],
      seasonTitlesWon: [],
      suspensionRoundsRemaining: 0,
      suspensionReason: undefined,
      currentSeasonStats: {
        games: 0,
        goals: 0,
        assists: 0,
        yellowCards: 0,
        redCards: 0,
        ratingSum: 0
      }
    });
  };

  const handleStartNewSeasonAtCurrentClub = () => {
    setPlayer(curr => {
      if (!curr) return curr;
      return {
        ...curr,
        isOffseasonWindow: false,
        currentMatchDay: 1,
        currentWeekDay: 1,
        weeklyTrainingDone: false,
        weeklyPhysioDone: false,
        trainingVerdict: undefined,
        lastTrainingResult: undefined,
      };
    });
    setActiveTab('resumo');
  };

  const handleMatchComplete = (updatedPlayer: PlayerProfile, outcome: MatchOutcome) => {
    const pStats = outcome.playerStats || { goals: 0, assists: 0, rating: 6.5, yellowCard: false, redCard: false };
    const completedMatchDay = player?.currentMatchDay || Math.max(1, (updatedPlayer.currentMatchDay || 2) - 1);

    // Economia da partida (bônus por gols, MOTM, salários mensais a cada 4 rodadas)
    const postMatchEcon = processPostMatchEconomy(
      updatedPlayer,
      completedMatchDay,
      pStats.goals || 0,
      Boolean(outcome.motm?.isUser)
    ).updatedPlayer;

    // 1. Se o jogador já estava lesionado em rodadas anteriores (NÃO na partida que acabou de disputar), avança o tempo de recuperação no DM
    let postInjuryPlayer = postMatchEcon;
    if (
      postInjuryPlayer.activeInjury &&
      postInjuryPlayer.activeInjury.occurredAtRound < (player?.currentMatchDay || completedMatchDay)
    ) {
      const adv = advanceInjuryRound(postInjuryPlayer);
      postInjuryPlayer = adv.updatedPlayer;
    }

    // 2. Regeneração Semanal Automática de Energia (+25% ou +37% com câmara hiperbárica)
    let restedPlayer = applyWeeklyRestRecovery(postInjuryPlayer);

    // 3. Avalia promessas ativas pós-jogo ANTES de fechar a temporada (para a Rodada 38 também contar!)
    const lastEntry = restedPlayer.matchHistory?.[restedPlayer.matchHistory.length - 1];
    const playedZeroMinutes = Boolean(lastEntry && (lastEntry.minutesPlayed ?? 90) <= 0);
    const promiseEval = evaluatePromisesAfterMatch(restedPlayer, {
      round: completedMatchDay,
      goals: pStats.goals || 0,
      assists: pStats.assists || 0,
      rating: pStats.rating || 6.5,
      won: outcome.score.playerTeam > outcome.score.opponentTeam,
      conceded: outcome.score.opponentTeam,
      yellowCard: Boolean(pStats.yellowCard),
      redCard: Boolean(pStats.redCard),
      skipped: playedZeroMinutes,
    });
    restedPlayer = promiseEval.updatedPlayer;
    for (const ev of promiseEval.resolvedEvents) {
      enqueuePopup({
        id: `popup_promise_${ev.promise.id}_${Date.now()}`,
        category: 'coach_note',
        badge: ev.fulfilled ? 'Promessa Cumprida' : 'Promessa Quebrada',
        title: ev.headline,
        subtitle: `${ev.promise.issuerName} • Prazo R${ev.promise.deadlineRound}`,
        description: ev.summary,
        primaryActionLabel: ev.fulfilled ? 'Excelente!' : 'Seguir em Frente',
      });
    }

    // 4. Sincroniza ligas e estadual ANTES de verificar fim de temporada (para R38 definir o campeão real!)
    const currentClubObj = findClub(restedPlayer.currentClub);
    const playerTeamScorers = outcome.goalEvents
      ? outcome.goalEvents.filter(g => g.team === 'home').map(g => ({ name: g.scorerName, minute: g.minute }))
      : [];
    const opponentTeamScorers = outcome.goalEvents
      ? outcome.goalEvents.filter(g => g.team === 'away').map(g => ({ name: g.scorerName, minute: g.minute }))
      : [];

    if (activeFixture?.competitionType === 'state_cup' && activeOpponent) {
      recordStateCupPlayerMatch(
        restedPlayer.seasonYear || 2026,
        completedMatchDay,
        currentClubObj.id,
        activeOpponent.id,
        outcome.score.playerTeam,
        outcome.score.opponentTeam
      );
      if (completedMatchDay === 5 && !(restedPlayer.eliminatedCompetitions || []).includes('state_cup')) {
        const sc = getStateCupStandings({ ...restedPlayer, currentMatchDay: 6, isOffseasonWindow: false });
        const top4 = sc.standings.slice(0, 4);
        const qualified = top4.some(s => s.clubId === currentClubObj.id || s.clubName === currentClubObj.name);
        if (!qualified) {
          restedPlayer = {
            ...restedPlayer,
            eliminatedCompetitions: [...(restedPlayer.eliminatedCompetitions || []), 'state_cup'],
          };
        }
      }
    }

    const isLeagueFixture = activeFixture?.competitionType === 'league';
    const isUserHomeInLeague = activeFixture?.isHome ?? true;
    const leagueRoundPlayed =
      isLeagueFixture
        ? activeFixture?.leagueRoundNumber || getCompletedLeagueRoundsForPlayer(restedPlayer)
        : getCompletedLeagueRoundsForPlayer(restedPlayer);

    syncActiveLeaguesUpToRound(
      leagueRoundPlayed,
      restedPlayer,
      isLeagueFixture && activeOpponent
        ? {
            round: leagueRoundPlayed,
            homeClubId: isUserHomeInLeague ? currentClubObj.id : activeOpponent.id,
            awayClubId: isUserHomeInLeague ? activeOpponent.id : currentClubObj.id,
            homeScore: isUserHomeInLeague ? outcome.score.playerTeam : outcome.score.opponentTeam,
            awayScore: isUserHomeInLeague ? outcome.score.opponentTeam : outcome.score.playerTeam,
            homeScorers: isUserHomeInLeague ? playerTeamScorers : opponentTeamScorers,
            awayScorers: isUserHomeInLeague ? opponentTeamScorers : playerTeamScorers
          }
        : undefined
    );

    // 5. Se a Rodada 38 foi concluída, abre a Janela de Transferências da pós-temporada!
    if (restedPlayer.currentMatchDay > 38) {
      finalizeSeasonRollover(restedPlayer);
    } else {
      const safeMatchDay = Math.max(
        restedPlayer.currentMatchDay || 1,
        (restedPlayer.currentSeasonStats?.games || 0) + 1
      );

      // Avaliação de Jogador do Mês (POTM) a cada 4 rodadas
      const potmResult = evaluatePlayerOfTheMonth(restedPlayer, completedMatchDay);
      if (potmResult.triggered) {
        const prevAw = restedPlayer.awards || {
          motmCount: 0,
          seasonMotmCount: 0,
          potmHistory: [],
          seasonAwards: [],
          ballonDorCount: 0
        };
        restedPlayer = {
          ...restedPlayer,
          marketValueEur: Number((restedPlayer.marketValueEur + potmResult.marketValueDelta).toFixed(1)),
          moral: Math.min(100, (restedPlayer.moral || 80) + potmResult.moralDelta),
          relationships: {
            ...restedPlayer.relationships,
            fans: Math.min(100, restedPlayer.relationships.fans + potmResult.fansDelta),
            board: Math.min(100, restedPlayer.relationships.board + potmResult.boardDelta)
          },
          awards: potmResult.won && potmResult.award
            ? { ...prevAw, potmHistory: [...prevAw.potmHistory, potmResult.award] }
            : prevAw,
          memories: potmResult.memory ? [potmResult.memory, ...(restedPlayer.memories || [])] : restedPlayer.memories,
          newsFeed: potmResult.newsArticle
            ? [potmResult.newsArticle, ...(restedPlayer.newsFeed || [])].slice(0, 25)
            : restedPlayer.newsFeed
        };

        if (potmResult.won) {
          triggerHaptic('trophy_award');
          enqueuePopup({
            id: `popup_potm_${Date.now()}`,
            category: 'award',
            badge: 'Prêmio Oficial da Liga',
            title: `🏆 JOGADOR DO MÊS DE ${potmResult.monthLabel.toUpperCase()}!`,
            subtitle: `Você foi eleito o melhor atleta do mês!`,
            description: `Sua regularidade em campo rendeu o prêmio oficial de Craque do Mês (${potmResult.award?.ratingAvg.toFixed(1)} nota • ${potmResult.award?.goals}G • ${potmResult.award?.assists}A) e valorizou seu passe em +€0.8M!`,
            primaryActionLabel: 'Celebrar Prêmio!'
          });
        }
      }

      const nextDraft: PlayerProfile = {
        ...restedPlayer,
        activeOpportunity: null,
        currentMatchDay: safeMatchDay,
        currentWeekDay: 1,
        weeklyTrainingDone: false,
        weeklyPhysioDone: false,
        trainingVerdict: undefined,
        lastTrainingResult: undefined
      };

      const hasBlockingPopup =
        (restedPlayer.activeInjury && restedPlayer.activeInjury.occurredAtRound === completedMatchDay) ||
        (restedPlayer.suspensionRoundsRemaining || 0) > 0;
      const marketOffer = !hasBlockingPopup && safeMatchDay <= 38 ? evaluateLowMinutesMarketOffer(nextDraft) : null;

      setPlayer(
        marketOffer
          ? { ...nextDraft, lastMarketDecisionRound: completedMatchDay }
          : nextDraft
      );
      setActiveTab('resumo');

      if (marketOffer) {
        const avgMins = getUserRecentMinutesAvg(nextDraft);
        enqueuePopup({
          id: `popup_low_min_${Date.now()}`,
          category: 'transfer_window',
          badge: marketOffer.type === 'loan' ? 'Proposta de Empréstimo' : 'Lista de Transferências',
          title: marketOffer.reasonTitle,
          subtitle: `${marketOffer.targetClub.name} • ${marketOffer.targetClub.league}`,
          description: marketOffer.reasonText,
          highlights: [
            { label: 'Clube', value: marketOffer.targetClub.shortName, tone: 'sky' },
            { label: 'Papel Previsto', value: marketOffer.expectedRoleLabel, tone: 'emerald' },
            { label: 'Sua Média', value: `${avgMins} min/jogo`, tone: 'amber' }
          ],
          primaryActionLabel: marketOffer.type === 'loan' ? 'Aceitar Empréstimo' : 'Aceitar Venda',
          onPrimaryAction: () => {
            if (marketOffer.type === 'loan') {
              popupHandlersRef.current.onLoan(marketOffer.targetClub.name);
            } else {
              popupHandlersRef.current.onTransfer(marketOffer.targetClub.name);
            }
          },
          secondaryActionLabel: 'Ficar e Brigar por Espaço'
        });
      }

      if (restedPlayer.activeInjury && restedPlayer.activeInjury.occurredAtRound === completedMatchDay) {
        enqueuePopup({
          id: `popup_new_inj_${Date.now()}`,
          category: 'injury',
          badge: 'Alerta do Departamento Médico',
          title: `Lesão Confirmada: ${restedPlayer.activeInjury.name}`,
          subtitle: restedPlayer.activeInjury.causeTitle,
          description: restedPlayer.activeInjury.doctorReport,
          highlights: [
            { label: 'Tempo Fora', value: `${restedPlayer.activeInjury.roundsRemaining} rodadas`, tone: 'rose' },
            { label: 'Grau', value: `Grau ${restedPlayer.activeInjury.grade}`, tone: 'amber' }
          ],
          primaryActionLabel: 'Abrir Departamento Médico',
          onPrimaryAction: () => setShowMedicalCenterModal(true),
          secondaryActionLabel: 'Ver Depois'
        });
      } else if ((restedPlayer.suspensionRoundsRemaining || 0) > 0) {
        enqueuePopup({
          id: `popup_new_susp_${Date.now()}`,
          category: 'suspension',
          badge: 'Tribunal Disciplinar',
          title: 'Suspensão Automática Aplicada',
          description: `${restedPlayer.suspensionReason || 'Acúmulo de cartões ou expulsão'}. Você cumprirá ${restedPlayer.suspensionRoundsRemaining} jogo(s) de suspensão.`,
          primaryActionLabel: 'Entendido'
        });
      }

      const isInjuredNow = !!restedPlayer.activeInjury;
      if (!nextDraft.activeOpportunity && (Math.random() < 0.42 || pStats.goals >= 2 || pStats.redCard || isInjuredNow)) {
        const recentContext = {
          opponentName: activeOpponent?.name,
          playerGoals: pStats.goals || 0,
          playerAssists: pStats.assists || 0,
          playerRating: pStats.rating || 6.5,
          playerScore: outcome.score?.playerTeam || 0,
          opponentScore: outcome.score?.opponentTeam || 0,
          hadYellowCard: pStats.yellowCard,
          hadRedCard: pStats.redCard,
          wasInjured: isInjuredNow
        };

        const oppGen = careerGenerationRef.current;
        generateRandomCareerOpportunity(restedPlayer, safeMatchDay, apiKey, recentContext).then(opp => {
          if (!opp || careerGenerationRef.current !== oppGen) return;
          const liveNow = playerRef.current;
          if (!liveNow || liveNow.currentMatchDay !== safeMatchDay || liveNow.activeOpportunity) {
            return;
          }
          setPlayer(curr => {
            if (!curr || curr.currentMatchDay !== safeMatchDay || curr.activeOpportunity) {
              return curr;
            }
            return { ...curr, activeOpportunity: opp };
          });
          setShowOpportunityModal(true);
        });
      }
    }

    setShowMatchModal(false);
  };

  const handleAcceptLoan = (targetClubName: string) => {
    careerGenerationRef.current += 1;
    setPlayer(prev => {
      if (!prev) return prev;
      const ensuredPlayer = ensurePlayerEconomy(prev);
      const targetClubObj = findClub(targetClubName);
      const parentClubName = ensuredPlayer.loanStatus?.parentClub || ensuredPlayer.currentClub;

      const mem = createMemory(ensuredPlayer, {
        title: `Empréstimo para o ${targetClubObj.shortName} em busca de minutagem`,
        description: `Com pouco espaço no ${parentClubName}, acertou empréstimo até o fim da temporada para defender o ${targetClubObj.name} (${targetClubObj.league}) e jogar com frequência.`,
        category: 'transfer',
        impactSummary: `Novo desafio por empréstimo visando titularidade`,
        tags: ['emprestimo', targetClubObj.shortName.toLowerCase(), parentClubName.toLowerCase()],
        importance: 'alta'
      });

      const loanNews: NewsArticle = {
        id: `news_loan_${Date.now()}`,
        round: ensuredPlayer.currentMatchDay || 1,
        matchDay: ensuredPlayer.currentMatchDay || 1,
        dateStr: `Rodada ${ensuredPlayer.currentMatchDay || 1} • ${ensuredPlayer.seasonYear}`,
        outlet: 'ge.globo',
        category: 'transfer',
        categoryLabel: 'Mercado da Bola',
        headline: `${targetClubObj.shortName} acerta empréstimo de ${getPlayerKnownName(ensuredPlayer)} por uma temporada`,
        snippet: `Sem sequência no ${parentClubName}, o atleta busca minutos importantes vestindo a camisa do ${targetClubObj.name}.`,
      };

      const nextMatchDay = ensuredPlayer.isOffseasonWindow || ensuredPlayer.currentMatchDay > 38
        ? 1
        : Math.max(ensuredPlayer.currentMatchDay, (ensuredPlayer.currentSeasonStats?.games || 0) + 1);

      return {
        ...ensuredPlayer,
        currentClub: targetClubObj.name,
        isOffseasonWindow: false,
        currentMatchDay: nextMatchDay,
        currentWeekDay: 1,
        energy: 100,
        weeklyTrainingDone: false,
        weeklyPhysioDone: false,
        trainingVerdict: undefined,
        lastTrainingResult: undefined,
        teammateAffinities: undefined,
        clubBackstage: null,
        freeKickTakerPrivilege: false,
        activeArcs: (ensuredPlayer.activeArcs || []).map(a =>
          a.status === 'active' ? { ...a, status: 'resolved' } : a
        ),
        activePromises: (ensuredPlayer.activePromises || []).map(p =>
          p.status === 'active' ? { ...p, status: 'expired' as const } : p
        ),
        transferStatus: 'rotacao',
        lastMarketDecisionRound: ensuredPlayer.currentMatchDay,
        loanStatus: {
          parentClub: parentClubName,
          loanedToClub: targetClubObj.name,
          returnSeasonYear: ensuredPlayer.seasonYear + 1,
          minGamesTarget: 15
        },
        relationships: {
          ...ensuredPlayer.relationships,
          coach: 68,
          fans: 66,
          board: 70
        },
        newsFeed: [loanNews, ...(ensuredPlayer.newsFeed || [])].slice(0, 25),
        memories: [mem, ...ensuredPlayer.memories]
      };
    });

    triggerHaptic('trophy_award');
    setActiveTab('resumo');
    const targetObj = findClub(targetClubName);
    enqueuePopup({
      id: `popup_loan_done_${Date.now()}`,
      category: 'transfer_window',
      badge: 'Empréstimo Confirmado',
      title: `Você agora defende o ${targetObj.name}!`,
      subtitle: targetObj.league,
      description: `A comissão técnica do ${targetObj.shortName} garantiu espaço na rotação para você somar minutos e voltar mais forte.`,
      primaryActionLabel: 'Começar no Novo Clube'
    });
  };

  const handleSelectTransferClub = (newClubName: string) => {
    const livePlayer = playerRef.current;
    if (!livePlayer) return;

    const ensuredPlayer = ensurePlayerEconomy(livePlayer);
    const targetClubObj = findClub(newClubName);
    const isCurrent = newClubName === ensuredPlayer.currentClub;
    const isOffseason = Boolean(ensuredPlayer.isOffseasonWindow || ensuredPlayer.currentMatchDay > 38);
    const offer = calculateContractOffer(targetClubObj, ensuredPlayer, isCurrent);
    const nextBalance = (ensuredPlayer.bankBalanceEur || 0) + offer.signingBonusEur;
    const nextContract = {
      monthlySalaryEur: offer.monthlySalaryEur,
      yearsRemaining: offer.years,
      releaseClauseEur: offer.releaseClauseEur,
      signingBonusEur: offer.signingBonusEur,
      roleLabel: offer.roleLabel
    };
    const signingTx = {
      id: `tx_sign_${Date.now()}`,
      round: isOffseason ? 1 : ensuredPlayer.currentMatchDay,
      seasonYear: ensuredPlayer.seasonYear,
      label: `${isCurrent ? 'Luvas de Renovação' : 'Luvas de Assinatura'} — ${targetClubObj.shortName}`,
      amountEur: offer.signingBonusEur,
      category: 'signing' as const
    };

    if (isCurrent) {
      // Ficou no clube
      const mem = createMemory(ensuredPlayer, {
        title: `Renovação de Contrato com o ${ensuredPlayer.currentClub}`,
        description: `Optou por recusar propostas de rivais, renovou por ${offer.years} anos recebendo €${offer.monthlySalaryEur.toLocaleString('pt-BR')}/mês e jurou amor à torcida do ${ensuredPlayer.currentClub}.`,
        category: 'transfer',
        impactSummary: `Idolatria máxima e contrato valorizado`,
        tags: ['lealdade', ensuredPlayer.currentClub.toLowerCase()],
        importance: 'alta'
      });

      const nextMatchDay = isOffseason
        ? 1 
        : Math.max(ensuredPlayer.currentMatchDay, (ensuredPlayer.currentSeasonStats?.games || 0) + 1);

      triggerHaptic('trophy_award');
      setPlayer({
        ...ensuredPlayer,
        isOffseasonWindow: false,
        currentMatchDay: nextMatchDay,
        currentWeekDay: 1,
        ...(isOffseason
          ? {
              weeklyTrainingDone: false,
              weeklyPhysioDone: false,
              trainingVerdict: undefined,
              lastTrainingResult: undefined,
            }
          : {}),
        contract: nextContract,
        bankBalanceEur: nextBalance,
        financeHistory: [signingTx, ...(ensuredPlayer.financeHistory || [])].slice(0, 30),
        relationships: {
          ...ensuredPlayer.relationships,
          fans: Math.min(100, ensuredPlayer.relationships.fans + 15),
          board: Math.min(100, ensuredPlayer.relationships.board + 10)
        },
        memories: [mem, ...ensuredPlayer.memories]
      });
      setActiveTab('resumo');
      enqueuePopup({
        id: `popup_renew_${Date.now()}`,
        category: 'transfer_window',
        badge: 'Contrato Renovado',
        title: `Você renovou com o ${ensuredPlayer.currentClub}!`,
        description: `Novo vínculo de ${offer.years} ano(s) por ${formatEurCurrency(offer.monthlySalaryEur)}/mês + luvas de ${formatEurCurrency(offer.signingBonusEur)}.`,
        primaryActionLabel: 'Voltar ao Resumo'
      });
    } else {
      // Transferiu-se para novo clube (pode mudar de liga!)
      careerGenerationRef.current += 1;
      const oldClub = ensuredPlayer.currentClub;
      const mem = createMemory(ensuredPlayer, {
        title: `Transferência bombástica para o ${newClubName}`,
        description: `Depois de passagens marcantes pelo ${oldClub}, acertou contrato de ${offer.years} anos com o ${newClubName} (${targetClubObj?.league}) por €${offer.monthlySalaryEur.toLocaleString('pt-BR')}/mês.`,
        category: 'transfer',
        impactSummary: `Novo desafio de carreira no ${newClubName} (${targetClubObj?.league})`,
        tags: ['transferencia', newClubName.toLowerCase(), oldClub.toLowerCase()],
        importance: 'lendaria'
      });

      const nextMatchDay = isOffseason
        ? 1 
        : Math.max(ensuredPlayer.currentMatchDay, (ensuredPlayer.currentSeasonStats?.games || 0) + 1);

      triggerHaptic('trophy_award');
      setPlayer({
        ...ensuredPlayer,
        currentClub: newClubName,
        isOffseasonWindow: false,
        currentMatchDay: nextMatchDay,
        currentWeekDay: 1,
        energy: 100,
        weeklyTrainingDone: false,
        weeklyPhysioDone: false,
        trainingVerdict: undefined,
        lastTrainingResult: undefined,
        loanStatus: null,
        teammateAffinities: undefined,
        clubBackstage: null,
        freeKickTakerPrivilege: false,
        activeArcs: (ensuredPlayer.activeArcs || []).map(a =>
          a.status === 'active' ? { ...a, status: 'resolved' } : a
        ),
        activePromises: (ensuredPlayer.activePromises || []).map(p =>
          p.status === 'active' ? { ...p, status: 'expired' as const } : p
        ),
        transferStatus: 'rotacao',
        lastMarketDecisionRound: ensuredPlayer.currentMatchDay,
        contract: nextContract,
        bankBalanceEur: nextBalance,
        financeHistory: [signingTx, ...(ensuredPlayer.financeHistory || [])].slice(0, 30),
        relationships: {
          coach: 65,
          fans: 70,
          board: 75,
          teammates: 65,
          veteransRespect: 65,
          partyCliqueChemistry: 65
        },
        rivals: Array.from(new Set([...ensuredPlayer.rivals, oldClub])),
        memories: [mem, ...ensuredPlayer.memories]
      });
      setActiveTab('resumo');
      enqueuePopup({
        id: `popup_transfer_${Date.now()}`,
        category: 'transfer_window',
        badge: 'Apresentação Oficial',
        title: `Bem-vindo ao ${newClubName}!`,
        subtitle: targetClubObj.league,
        description: `Contrato assinado por ${offer.years} ano(s), salário de ${formatEurCurrency(offer.monthlySalaryEur)}/mês e luvas de ${formatEurCurrency(offer.signingBonusEur)} creditadas no seu saldo.`,
        primaryActionLabel: 'Iniciar no Novo Clube'
      });
    }
  };

  const handleSimulateInjuryRound = () => {
    const livePlayer = playerRef.current;
    if (!livePlayer) return;

    const fixture = getNextMatchFixture(livePlayer);
    const playerClub = findClub(livePlayer.currentClub);
    const skippedRoundNum = livePlayer.currentMatchDay || 1;

    // Simula placar realista do clube na ausência do jogador para manter copas/estaduais/mata-mata íntegros
    const edge = ((playerClub.prestige || 3) - (fixture.opponent.prestige || 3)) * 0.25 + (fixture.isHome === false ? -0.15 : 0.25);
    let simHomeScore = Math.max(0, Math.min(4, Math.round(1.1 + edge + (Math.random() - 0.5) * 2.2)));
    let simAwayScore = Math.max(0, Math.min(4, Math.round(1.0 - edge + (Math.random() - 0.5) * 2.2)));
    if (fixture.isCupKnockout && simHomeScore === simAwayScore) {
      if (Math.random() < 0.52 + edge * 0.15) simHomeScore += 1;
      else simAwayScore += 1;
    }

    const buildSkippedEntry = (reason: 'injury' | 'suspension'): MatchHistoryEntry => ({
      round: skippedRoundNum,
      seasonYear: livePlayer.seasonYear,
      competitionName: fixture.competitionName,
      competitionShort: fixture.competitionShort,
      competitionType: fixture.competitionType,
      stageName: fixture.stageName,
      opponentName: fixture.opponent.name,
      opponentShortName: fixture.opponent.shortName,
      clubId: playerClub.id,
      opponentClubId: fixture.opponent.id,
      leagueRoundNumber: fixture.leagueRoundNumber,
      isHome: fixture.isHome,
      playerTeamScore: simHomeScore,
      opponentTeamScore: simAwayScore,
      goals: 0,
      assists: 0,
      rating: 0,
      isMotm: false,
      motmName: '-',
      yellowCard: false,
      redCard: false,
      skippedReason: reason
    });

    const finalizeSkippedRoundState = (candidate: PlayerProfile): PlayerProfile => {
      let resultPlayer = { ...candidate };

      if (fixture.competitionType === 'state_cup') {
        recordStateCupPlayerMatch(
          resultPlayer.seasonYear || 2026,
          skippedRoundNum,
          playerClub.id,
          fixture.opponent.id,
          simHomeScore,
          simAwayScore
        );
        if (skippedRoundNum === 5 && !(resultPlayer.eliminatedCompetitions || []).includes('state_cup')) {
          const sc = getStateCupStandings({ ...resultPlayer, currentMatchDay: 6, isOffseasonWindow: false });
          const qualified = sc.standings
            .slice(0, 4)
            .some(s => s.clubId === playerClub.id || s.clubName === playerClub.name);
          if (!qualified) {
            resultPlayer = {
              ...resultPlayer,
              eliminatedCompetitions: [...(resultPlayer.eliminatedCompetitions || []), 'state_cup'],
            };
          }
        }
      }

      if (fixture.isCupKnockout && !fixture.isNationalTeamMatch) {
        if (simHomeScore < simAwayScore) {
          const prevElim = resultPlayer.eliminatedCompetitions || [];
          if (!prevElim.includes(fixture.competitionType)) {
            resultPlayer = {
              ...resultPlayer,
              eliminatedCompetitions: [...prevElim, fixture.competitionType],
            };
          }
        } else if (fixture.trophyName && simHomeScore > simAwayScore) {
          const prevTitles = resultPlayer.seasonTitlesWon || [];
          if (!prevTitles.includes(fixture.trophyName)) {
            resultPlayer = {
              ...resultPlayer,
              seasonTitlesWon: [...prevTitles, fixture.trophyName],
              careerTotals: {
                ...resultPlayer.careerTotals,
                trophies: (resultPlayer.careerTotals.trophies || 0) + 1,
              },
            };
          }
        }
      }

      if (skippedRoundNum % 4 === 0 && skippedRoundNum < 38) {
        const potmRes = evaluatePlayerOfTheMonth(resultPlayer, skippedRoundNum);
        if (potmRes.triggered && potmRes.won && potmRes.award) {
          const prevAw = resultPlayer.awards || {
            motmCount: 0,
            seasonMotmCount: 0,
            potmHistory: [],
            seasonAwards: [],
            ballonDorCount: 0,
          };
          resultPlayer = {
            ...resultPlayer,
            marketValueEur: Number((resultPlayer.marketValueEur + potmRes.marketValueDelta).toFixed(1)),
            moral: Math.min(100, (resultPlayer.moral || 80) + potmRes.moralDelta),
            awards: { ...prevAw, potmHistory: [...prevAw.potmHistory, potmRes.award] },
            memories: potmRes.memory ? [potmRes.memory, ...(resultPlayer.memories || [])] : resultPlayer.memories,
            newsFeed: potmRes.newsArticle
              ? [potmRes.newsArticle, ...(resultPlayer.newsFeed || [])].slice(0, 25)
              : resultPlayer.newsFeed,
          };
        }
      }

      try {
        const completedRounds = getCompletedLeagueRoundsForPlayer(resultPlayer);
        syncActiveLeaguesUpToRound(completedRounds, resultPlayer);
      } catch (err) {
        console.warn('[App] Falha ao sincronizar ligas após rodada simulada:', err);
      }

      return resultPlayer;
    };

    // Caso 1: Cumprindo Suspensão Automática por Cartões (também avança lesão concomitante)
    if ((livePlayer.suspensionRoundsRemaining || 0) > 0) {
      let workingPlayer = livePlayer;
      if (workingPlayer.activeInjury && workingPlayer.activeInjury.occurredAtRound < skippedRoundNum) {
        workingPlayer = advanceInjuryRound(workingPlayer).updatedPlayer;
      }

      const remaining = Math.max(0, (workingPlayer.suspensionRoundsRemaining || 1) - 1);
      const suspArticle: NewsArticle = {
        id: `news_susp_${Date.now()}`,
        round: skippedRoundNum,
        matchDay: skippedRoundNum,
        dateStr: new Date().toLocaleDateString('pt-BR'),
        outlet: 'ge.globo',
        badgeColor: '#F59E0B',
        category: 'match',
        categoryLabel: 'Suspensão Cumprida',
        headline: `${workingPlayer.surname.toUpperCase()} cumpre suspensão automática e volta a ficar à disposição no ${playerClub.shortName}`,
        snippet: `Fora da relação por ${workingPlayer.suspensionReason || 'cartões'}, o camisa #${workingPlayer.number} acompanhou a partida (${playerClub.shortName} ${simHomeScore}x${simAwayScore} ${fixture.opponent.shortName}) dos camarotes e está liberado na próxima rodada.`
      };

      const skippedEntry = buildSkippedEntry('suspension');
      const nextPlayerBase: PlayerProfile = {
        ...workingPlayer,
        currentMatchDay: skippedRoundNum + 1,
        currentWeekDay: 1,
        suspensionRoundsRemaining: remaining,
        suspensionReason: remaining === 0 ? undefined : workingPlayer.suspensionReason,
        energy: Math.min(100, (workingPlayer.energy || 75) + 25),
        matchHistory: [...(workingPlayer.matchHistory || []), skippedEntry],
        newsFeed: [suspArticle, ...(workingPlayer.newsFeed || [])].slice(0, 25),
        weeklyTrainingDone: false,
        weeklyPhysioDone: false,
        trainingVerdict: undefined,
        lastTrainingResult: undefined
      };
      const rawSuspPlayer = processPostMatchEconomy(nextPlayerBase, skippedRoundNum, 0, false).updatedPlayer;
      const nextPlayerWithHistory = finalizeSkippedRoundState({
        ...rawSuspPlayer,
        activePromises: (rawSuspPlayer.activePromises || []).map(p =>
          p.status === 'active' && p.deadlineRound < rawSuspPlayer.currentMatchDay ? { ...p, status: 'expired' as const } : p
        ),
      });

      if (nextPlayerWithHistory.currentMatchDay > 38) {
        finalizeSeasonRollover(nextPlayerWithHistory);
        setActiveTab('resumo');
        return;
      }

      setPlayer(nextPlayerWithHistory);
      setActiveTab('resumo');
      enqueuePopup({
        id: `popup_susp_done_${Date.now()}`,
        category: 'suspension',
        badge: 'Rodada Simulada',
        title: remaining === 0 ? 'Suspensão Cumprida!' : '1 Jogo de Suspensão Cumprido',
        description: suspArticle.snippet,
        primaryActionLabel: 'Continuar'
      });
      return;
    }

    if (!livePlayer.activeInjury) return;

    // Avança 1 rodada do protocolo de recuperação no DM (já cria memória de superação quando curado)
    const adv = advanceInjuryRound(livePlayer);
    const healed = adv.healed;
    const updated = adv.updatedPlayer;

    const newsTitle = healed
      ? `ALTA MÉDICA: ${livePlayer.surname.toUpperCase()} está 100% recuperado e liberado para voltar aos gramados!`
      : `BOLETIM DO DM: ${livePlayer.surname.toUpperCase()} cumpre protocolo médico e desfalca o ${playerClub.shortName} na rodada`;

    const newsArticle: NewsArticle = {
      id: `news_dm_${Date.now()}`,
      round: skippedRoundNum,
      matchDay: skippedRoundNum,
      dateStr: new Date().toLocaleDateString('pt-BR'),
      outlet: 'ge.globo',
      badgeColor: healed ? '#10B981' : '#EF4444',
      category: 'match',
      categoryLabel: healed ? 'Alta Médica Oficial' : 'Boletim do DM',
      headline: newsTitle,
      snippet: healed
        ? `Após cumprir o protocolo médico do Departamento Médico, ${livePlayer.surname} foi reavaliado pelo chefe do DM e liberado para treinar e jogar com bola.`
        : `O atleta acompanhou a partida (${playerClub.shortName} ${simHomeScore}x${simAwayScore} ${fixture.opponent.shortName}) da tribuna enquanto cumpria fisioterapia. Restam ${updated.activeInjury?.roundsRemaining || 0} rodada(s) para o retorno.`,
      socialMediaPost: {
        author: 'Torcida Raiz',
        handle: '@torcida_raiz',
        text: healed ? `Graças a Deus a joia voltou! Fazia muita falta em campo!` : `Força craque, recupere logo! O time precisa de você.`,
        likes: '3.4k'
      }
    };

    const skippedInj = buildSkippedEntry('injury');
    const safeMatchDay = skippedRoundNum + 1;
    const nextInjBase: PlayerProfile = {
      ...updated,
      currentMatchDay: safeMatchDay,
      currentWeekDay: 1,
      energy: Math.min(100, (updated.energy || 75) + 30),
      matchHistory: [...(updated.matchHistory || []), skippedInj],
      newsFeed: [newsArticle, ...(updated.newsFeed || [])].slice(0, 25),
      memories: [...(updated.memories || [])],
      weeklyTrainingDone: false,
      weeklyPhysioDone: false,
      trainingVerdict: undefined,
      lastTrainingResult: undefined
    };
    const rawInjPlayer = processPostMatchEconomy(nextInjBase, skippedRoundNum, 0, false).updatedPlayer;
    const nextInjPlayer = finalizeSkippedRoundState({
      ...rawInjPlayer,
      activePromises: (rawInjPlayer.activePromises || []).map(p =>
        p.status === 'active' && p.deadlineRound < safeMatchDay ? { ...p, status: 'expired' as const } : p
      ),
    });

    if (nextInjPlayer.currentMatchDay > 38) {
      finalizeSeasonRollover(nextInjPlayer);
      setActiveTab('resumo');
      return;
    }

    setPlayer(nextInjPlayer);
    setActiveTab('resumo');
    enqueuePopup({
      id: `popup_dm_done_${Date.now()}`,
      category: healed ? 'welcome' : 'injury',
      badge: healed ? 'Alta Médica Oficial' : 'Boletim do DM',
      title: healed ? '100% Recuperado para Jogar!' : 'Mais 1 Semana de Tratamento Cumprida',
      description: newsArticle.snippet,
      primaryActionLabel: 'Continuar'
    });
  };

  popupHandlersRef.current = {
    onTransfer: handleSelectTransferClub,
    onLoan: handleAcceptLoan,
    onSimulateSkip: handleSimulateInjuryRound,
    onStartMatch: handleStartMatch,
  };

  const activePopup =
    popupQueue.length > 0 &&
    !showMatchModal &&
    !showTransitionModal &&
    !showOpportunityModal &&
    !showMedicalCenterModal
      ? popupQueue[0]
      : null;

  return (
    <div className="min-h-screen bg-[#0a0d12] text-slate-100 flex flex-col font-sans pb-20 sm:pb-10 selection:bg-emerald-500 selection:text-black">
      {/* Top Header Único */}
      <Header
        player={player}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenSettings={() => setShowSettingsModal(true)}
      />

      {/* Conteúdo Principal */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col justify-start">
        {!player ? (
          <div className="animate-fadeIn my-auto">
            <PlayerIdentitySetup
              onComplete={handleCareerCreated}
              onLoadExistingCareer={(loaded) => {
                careerGenerationRef.current += 1;
                resetClubsMemoryToBaseline();
                applyWorldStateToClubs();
                applySavedClubSigningsToClubs();
                skipNextCloudUploadRef.current = true;
                setPlayer({ ...loaded, currentWeekDay: loaded.currentWeekDay || 1 });
                setActiveTab('resumo');
              }}
            />
          </div>
        ) : (
          <div className="animate-fadeIn">
            <CareerDashboard
              player={player}
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              trainingSubTab={trainingSubTab}
              onChangeTrainingSubTab={setTrainingSubTab}
              mercadoSubTab={mercadoSubTab}
              onChangeMercadoSubTab={setMercadoSubTab}
              perfilSubTab={perfilSubTab}
              onChangePerfilSubTab={setPerfilSubTab}
              onUpdatePlayer={setPlayer}
              onTrainingCompleted={handleTrainingCompleted}
              onAdvanceDay={handleAdvanceDay}
              onAdvanceToMatchDay={handleAdvanceToMatchDay}
              onPlayNextMatch={handleStartMatch}
              onSelectTransferClub={handleSelectTransferClub}
              onAcceptLoan={handleAcceptLoan}
              onContinueCurrentContract={handleStartNewSeasonAtCurrentClub}
              onOpenMedicalCenter={() => setShowMedicalCenterModal(true)}
              onSimulateInjuryRound={handleSimulateInjuryRound}
              onOpenOpportunity={() => setShowOpportunityModal(true)}
              onOpenNewsPopup={handleOpenNewsPopup}
              onOpenProactiveActions={() => setShowProactiveActionsModal(true)}
            />
          </div>
        )}
      </main>

      {/* Modais Obrigatórios de Decisão, Acontecimento e Partida */}
      <Suspense
        fallback={
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center">
            <div className="px-4 py-2 rounded-xl bg-[#11151d] border border-white/10 text-xs font-semibold text-slate-300">
              Carregando módulo...
            </div>
          </div>
        }
      >
        {showMatchModal && activeOpponent && player && (
          <MatchModal
            player={player}
            opponent={activeOpponent}
            fixture={activeFixture || undefined}
            apiKey={apiKey}
            onMatchComplete={handleMatchComplete}
            onClose={() => {
              setShowMatchModal(false);
              setActiveFixture(null);
            }}
          />
        )}

        {showMedicalCenterModal && player && player.activeInjury && (
          <MedicalCenterModal
            player={player}
            injury={player.activeInjury}
            onClose={() => setShowMedicalCenterModal(false)}
            onUpdatePlayer={(upd) => setPlayer(upd)}
            onAdvanceInjuryRound={handleSimulateInjuryRound}
          />
        )}

        {showOpportunityModal && player && player.activeOpportunity && (
          <CareerOpportunityModal
            player={player}
            opportunity={player.activeOpportunity}
            onClose={() => setShowOpportunityModal(false)}
            onUpdatePlayer={(upd) => setPlayer(upd)}
          />
        )}

        {showProactiveActionsModal && player && (
          <ProactiveActionsModal
            player={player}
            onClose={() => setShowProactiveActionsModal(false)}
            onUpdatePlayer={(upd) => setPlayer(upd)}
          />
        )}

        {showTransitionModal && player && transitionRecommendation && (
          <PositionTransitionModal
            player={player}
            recommendation={transitionRecommendation}
            onClose={() => setShowTransitionModal(false)}
            onUpdatePlayer={(upd) => setPlayer(upd)}
          />
        )}

        {showSettingsModal && player && (
          <SettingsModal
            apiKey={apiKey}
            onSaveApiKey={handleSaveApiKey}
            onResetCareer={handleResetCareer}
            player={player}
            onImportPlayer={(imported) => {
              careerGenerationRef.current += 1;
              resetClubsMemoryToBaseline();
              applyWorldStateToClubs();
              applySavedClubSigningsToClubs();
              skipNextCloudUploadRef.current = true;
              setPlayer({ ...imported, currentWeekDay: imported.currentWeekDay || 1 });
            }}
            cloudUser={cloudUser}
            lastCloudSyncAt={lastCloudSyncAt}
            onCloudSynced={(ts) => setLastCloudSyncAt(ts)}
            onClose={() => setShowSettingsModal(false)}
          />
        )}
      </Suspense>

      {activePopup && (
        <EventPopupModal
          event={activePopup}
          onPrimary={() => {
            const cb = activePopup.onPrimaryAction;
            dismissCurrentPopup();
            if (cb) cb();
          }}
          onSecondary={() => {
            const cb = activePopup.onSecondaryAction;
            dismissCurrentPopup();
            if (cb) cb();
          }}
          onDismiss={() => {
            const cb = activePopup.onSecondaryAction;
            const isCloudPrompt = activePopup.id.startsWith('popup_cloud_conflict_');
            dismissCurrentPopup();
            if (isCloudPrompt && cb) cb();
          }}
        />
      )}

      {player && (
        <MobileBottomNav
          player={player}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
        />
      )}
    </div>
  );
};

export default App;
