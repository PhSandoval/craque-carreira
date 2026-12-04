import React, { useState, useEffect } from 'react';
import { PlayerProfile } from '../types';
import { findClub } from '../data/clubs';
import { getEffectiveClubCoachName } from '../services/backstageTwistsService';
import { getCoachPersonality } from '../services/coachPersonalityService';
import {
  executeProactiveAction,
  getAvailableProactiveActions,
  getProactiveCooldownStatus,
  ProactiveActionOutcome,
  ProactiveCategory,
} from '../services/proactiveActionsService';
import { triggerHaptic } from '../services/hapticsService';
import {
  MessageSquare,
  Megaphone,
  Briefcase,
  CheckCircle,
  AlertTriangle,
  Sparkles,
  Clock,
  Target,
} from 'lucide-react';

interface ProactiveActionsModalProps {
  player: PlayerProfile;
  onClose: () => void;
  onUpdatePlayer: (updated: PlayerProfile) => void;
}

export const ProactiveActionsModal: React.FC<ProactiveActionsModalProps> = ({
  player,
  onClose,
  onUpdatePlayer,
}) => {
  const [activeCat, setActiveCat] = useState<ProactiveCategory>('coach_room');
  const [outcome, setOutcome] = useState<ProactiveActionOutcome | null>(null);

  const club = findClub(player.currentClub);
  const coachName = getEffectiveClubCoachName(player, club);
  const personality = getCoachPersonality(coachName, club.name);
  const isOffseason = Boolean(player.isOffseasonWindow || (player.currentMatchDay || 1) > 38);
  const cooldowns = getProactiveCooldownStatus(player);
  const { coachRoom, mediaSocial } = getAvailableProactiveActions(player);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const canActInTab = !isOffseason && (activeCat === 'coach_room' ? cooldowns.canUseCoachRoom : cooldowns.canUseMedia);
  const waitRounds = activeCat === 'coach_room' ? cooldowns.coachWaitRounds : cooldowns.mediaWaitRounds;
  const currentList = activeCat === 'coach_room' ? coachRoom : mediaSocial;

  const handleRunAction = (actionId: string) => {
    if (isOffseason) return;
    triggerHaptic('tap');
    const res = executeProactiveAction(player, actionId);
    onUpdatePlayer(res.updatedPlayer);
    setOutcome(res);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fadeIn"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="relative w-full max-w-2xl bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-emerald-500/35 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-950/45 via-slate-800/90 to-slate-900 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-500/35 text-emerald-400 shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 block">
                Ações Proativas • Bastidores & Mídia
              </span>
              <h2 className="text-base sm:text-lg font-black text-white truncate">
                {club.shortName} • Técnico: {coachName}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white text-xl font-bold p-1.5 rounded-lg hover:bg-slate-800 shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Coach Personality Bar */}
        <div className="px-5 py-2.5 bg-white/[0.02] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px] font-bold shrink-0">
              {personality.shortTag}
            </span>
            <span className="text-slate-400 text-[11px] truncate">{personality.tagline}</span>
          </div>
          <span className="text-[11px] font-semibold text-slate-300 shrink-0">
            Confiança: <strong className="text-emerald-400">{player.relationships?.coach ?? 65}%</strong>
          </span>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-sm">
          {outcome ? (
            <div className="space-y-4">
              <div
                className={`p-5 rounded-xl border text-center space-y-3 ${
                  outcome.tone === 'emerald'
                    ? 'bg-emerald-950/60 border-emerald-500/40'
                    : outcome.tone === 'amber'
                    ? 'bg-amber-950/50 border-amber-500/40'
                    : 'bg-rose-950/50 border-rose-500/40'
                }`}
              >
                {outcome.tone === 'emerald' ? (
                  <CheckCircle className="w-9 h-9 text-emerald-400 mx-auto" />
                ) : (
                  <AlertTriangle className="w-9 h-9 text-amber-400 mx-auto" />
                )}
                <h3 className="text-base font-black text-white">{outcome.title}</h3>
                <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">{outcome.outcomeText}</p>
              </div>

              {outcome.createdPromise && (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3">
                  <Target className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    <span className="text-[10px] font-black uppercase text-amber-300">
                      Nova Promessa Ativa (até Rodada {outcome.createdPromise.deadlineRound})
                    </span>
                    <div className="font-bold text-white">{outcome.createdPromise.title}</div>
                    <p className="text-slate-300">{outcome.createdPromise.description}</p>
                  </div>
                </div>
              )}

              {outcome.createdArc && (
                <div className="p-4 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-start gap-3">
                  <Sparkles className="w-5 h-5 text-purple-400 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    <span className="text-[10px] font-black uppercase text-purple-300">
                      Novo Arco de Bastidores Iniciado (Próx. capítulo na Rodada {outcome.createdArc.nextTriggerRound})
                    </span>
                    <div className="font-bold text-white">{outcome.createdArc.title}</div>
                    <p className="text-slate-300">{outcome.createdArc.summary}</p>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider transition-colors"
              >
                Concluir e Voltar ao Painel
              </button>
            </div>
          ) : (
            <>
              {/* Category Tabs */}
              <div className="grid grid-cols-2 gap-2 bg-slate-950/80 p-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveCat('coach_room')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold transition-colors ${
                    activeCat === 'coach_room'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:bg-white/[0.04]'
                  }`}
                >
                  <Briefcase className="w-4 h-4" />
                  <span>Sala do Técnico & Diretoria</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveCat('media_social')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold transition-colors ${
                    activeCat === 'media_social'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:bg-white/[0.04]'
                  }`}
                >
                  <Megaphone className="w-4 h-4" />
                  <span>Imprensa & Redes Sociais</span>
                </button>
              </div>

              {isOffseason ? (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2.5 text-xs text-amber-200">
                  <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    Janela de fim de temporada — ações de vestiário e imprensa retornam na 1ª rodada da próxima temporada.
                  </span>
                </div>
              ) : !canActInTab && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2.5 text-xs text-amber-200">
                  <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    Cooldown ativo neste canal — aguarde mais <strong>{waitRounds} rodada(s)</strong> para provocar outra ação aqui.
                  </span>
                </div>
              )}

              {/* Actions List */}
              <div className="space-y-2.5">
                {currentList.map(item => {
                  const isDisabled = !canActInTab || Boolean(item.disabledReason);
                  const riskColors =
                    item.risk === 'alto'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      : item.risk === 'medio'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';

                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => handleRunAction(item.id)}
                      className={`w-full text-left p-4 rounded-xl border transition-all space-y-2 ${
                        isDisabled
                          ? 'bg-slate-900/40 border-white/5 opacity-55 cursor-not-allowed'
                          : 'bg-white/[0.02] hover:bg-white/[0.06] border-white/10 hover:border-emerald-400/50 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-white text-xs sm:text-sm">{item.title}</span>
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border shrink-0 ${riskColors}`}>
                          Risco {item.risk}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-snug">{item.description}</p>
                      <div className="text-[11px] font-semibold text-emerald-300/90 pt-1 border-t border-white/[0.05]">
                        {item.disabledReason ? item.disabledReason : `⚡ ${item.effectHint}`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
