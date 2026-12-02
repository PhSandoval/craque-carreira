import React from 'react';
import { CoachPersonality, LiveMatchPosture } from '../../types';
import {
  HalftimeTalkData,
  HalftimeTalkOption,
  LIVE_POSTURE_CONFIGS,
} from '../../services/liveMatchInteractivityService';

interface MatchHalftimeViewProps {
  halftimeData: HalftimeTalkData;
  effectiveCoachName: string;
  effectiveCoachPersonality: CoachPersonality;
  halftimeReaction: string | null;
  livePosture: LiveMatchPosture;
  onSelectOption: (opt: HalftimeTalkOption) => void;
  onResumeSecondHalf: () => void;
}

export const MatchHalftimeView: React.FC<MatchHalftimeViewProps> = ({
  halftimeData,
  effectiveCoachName,
  effectiveCoachPersonality,
  halftimeReaction,
  livePosture,
  onSelectOption,
  onResumeSecondHalf,
}) => {
  return (
    <div className="space-y-4 animate-fadeIn max-w-xl mx-auto">
      <div className="flex items-center justify-between text-xs">
        <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 font-bold">
          ⏱️ Intervalo • 45'
        </span>
        <span className="text-slate-400 font-semibold">{halftimeData.moodTag}</span>
      </div>

      <div className="bg-white/[0.03] border-l-2 border-emerald-400 p-4 rounded-xl space-y-1.5">
        <div className="text-[11px] font-bold text-emerald-300">
          Téc. {effectiveCoachName} ({effectiveCoachPersonality.shortTag})
        </div>
        <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">{halftimeData.coachSpeech}</p>
      </div>

      {halftimeReaction ? (
        <div className="bg-emerald-950/60 border border-emerald-500/35 rounded-xl p-4 space-y-3 text-center">
          <p className="text-xs sm:text-sm text-emerald-200 font-medium">{halftimeReaction}</p>
          <div className="text-[11px] text-slate-300">
            Postura atual: <strong className="text-white">{LIVE_POSTURE_CONFIGS[livePosture].label}</strong>
          </div>
          <button
            type="button"
            onClick={onResumeSecondHalf}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider"
          >
            Voltar para o 2º Tempo →
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <span className="text-[11px] font-semibold text-slate-400 block">Sua reação no vestiário:</span>
          {halftimeData.options.map(htOpt => (
            <button
              key={htOpt.id}
              type="button"
              onClick={() => onSelectOption(htOpt)}
              className="w-full text-left p-3.5 rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-white/[0.08] hover:border-emerald-400/50 transition-colors space-y-1"
            >
              <span className="font-bold text-white text-xs sm:text-sm block">{htOpt.label}</span>
              <p className="text-[11px] text-slate-400">{htOpt.description}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
