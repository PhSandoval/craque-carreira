import React from 'react';
import {
  LiveMatchPosture,
  MatchDecisionMoment,
  MatchDecisionOption,
  MatchLineupPlayer,
  MatchWeatherType,
  PlayerInjury,
  PlayerProfile,
} from '../../types';
import { evaluateOptionSuitability } from '../../services/matchSimulator';
import { MomentFieldContext, stripBracketTags } from '../../services/matchImmersionService';
import { Sparkles } from 'lucide-react';

interface MatchDecisionViewProps {
  player: PlayerProfile;
  activeMoment: MatchDecisionMoment | null;
  activeFieldContext: MomentFieldContext | null;
  playerScore: number;
  opponentScore: number;
  liveLineup: MatchLineupPlayer[];
  liveTeammateAffinities?: Record<string, any>;
  matchInjury: PlayerInjury | null;
  livePosture: LiveMatchPosture;
  weatherType: MatchWeatherType;
  secondHalfBonus: number;
  onChooseOption: (option: MatchDecisionOption) => void;
  onRecoverMoment: () => void;
}

export const MatchDecisionView: React.FC<MatchDecisionViewProps> = ({
  player,
  activeMoment,
  activeFieldContext,
  playerScore,
  opponentScore,
  liveLineup,
  liveTeammateAffinities,
  matchInjury,
  livePosture,
  weatherType,
  secondHalfBonus,
  onChooseOption,
  onRecoverMoment,
}) => {
  if (!activeMoment) {
    return (
      <div className="bg-white/[0.03] border border-white/10 p-5 rounded-xl text-center space-y-3">
        <span className="text-amber-400 font-bold text-sm block">Carregando lance decisivo...</span>
        <button
          type="button"
          onClick={onRecoverMoment}
          className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-black font-bold rounded-xl text-xs"
        >
          Continuar Partida
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3.5 animate-fadeIn">
      <div className="flex items-center justify-between text-xs gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-bold text-amber-400 truncate">
            {stripBracketTags(activeMoment.contextTitle) || `Lance Decisivo (${activeMoment.minute}')`}
          </span>
          {activeMoment.isChainedFollowUp && activeMoment.chainSourceLabel && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[9px] font-bold shrink-0">
              ⚡ Continuidade · {activeMoment.chainSourceLabel}
            </span>
          )}
          {activeMoment.isAIGenerated && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-500/15 border border-purple-500/30 text-purple-300 text-[9px] font-bold shrink-0">
              <Sparkles className="w-2.5 h-2.5" />
              <span>Gemini</span>
            </span>
          )}
        </div>
        <span className="text-slate-400 font-mono shrink-0">
          Placar {playerScore} × {opponentScore}
        </span>
      </div>

      {activeFieldContext && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300 bg-white/[0.02] border border-white/[0.06] rounded-lg px-3 py-1.5">
          <span>
            Zona: <strong className="text-white">{activeFieldContext.zoneLabel}</strong>
          </span>
          <span>·</span>
          <span>
            {player.position === 'GOL' ? 'Atacante Rival:' : 'Marcador:'}{' '}
            <strong className="text-rose-300">{activeFieldContext.opponentCoords.name}</strong>
          </span>
          <span>·</span>
          <span>
            {player.position === 'GOL' ? 'Sua Meta:' : 'Goleiro:'}{' '}
            <strong className="text-slate-200">
              {player.position === 'GOL' ? `${player.surname} (#${player.number})` : activeFieldContext.gkName}
            </strong>
          </span>
          <span className="text-amber-300/90 ml-auto hidden sm:inline">{activeFieldContext.atmosphere}</span>
        </div>
      )}

      <div className="bg-white/[0.03] border-l-2 border-amber-400 p-3.5 rounded-xl text-slate-100 text-xs sm:text-sm leading-relaxed">
        {activeMoment.situationText}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className="font-semibold">Escolha sua jogada</span>
          <span>{player.playStyleName}</span>
        </div>

        {activeMoment.options.map(option => {
          const baseMatchPlayer = {
            ...player,
            teammateAffinities: liveTeammateAffinities ?? player.teammateAffinities,
          };
          const effectiveMatchPlayer = matchInjury
            ? { ...baseMatchPlayer, activeInjury: matchInjury }
            : baseMatchPlayer;
          const evalInfo = evaluateOptionSuitability(effectiveMatchPlayer, option, {
            moment: activeMoment,
            lineup: liveLineup,
            livePosture,
            matchWeather: weatherType,
            halftimeBonus: secondHalfBonus,
          });

          return (
            <button
              key={option.id}
              type="button"
              onClick={() => onChooseOption(option)}
              className="w-full text-left p-3.5 rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-white/[0.07] hover:border-white/20 transition-colors space-y-2 group"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-bold text-white text-xs sm:text-sm group-hover:text-emerald-300 block">
                    {option.label}
                  </span>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{option.description}</p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/[0.05] text-slate-300">
                    {evalInfo.actionCategoryLabel}
                  </span>
                  {evalInfo.hasStyleSynergy && (
                    <span className="text-[9px] font-semibold text-amber-300">⚡ Estilo compatível</span>
                  )}
                  {evalInfo.chemistryTag && (
                    <span
                      className={`text-[9px] font-semibold ${
                        (evalInfo.chemistryBonus ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {evalInfo.chemistryTag}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 pt-1.5 border-t border-white/[0.05]">
                <span>
                  {evalInfo.primaryStatName} <strong className="text-emerald-400">{evalInfo.primaryVal}</strong>
                  {evalInfo.secondaryStatName !== evalInfo.primaryStatName && (
                    <>
                      {' '}
                      · {evalInfo.secondaryStatName}{' '}
                      <strong className="text-emerald-400">{evalInfo.secondaryVal}</strong>
                    </>
                  )}
                </span>
                {option.tacticalInsight && (
                  <span className="italic truncate max-w-[320px]">{option.tacticalInsight}</span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
