import React from 'react';
import {
  Club,
  MatchGoalEvent,
  MatchOutcome,
  PlayerProfile,
  PostMatchInterview,
} from '../../types';
import { Crown, Sparkles } from 'lucide-react';

interface MatchPostMatchViewProps {
  player: PlayerProfile;
  playerClub: Club;
  opponent: Club;
  playerScore: number;
  opponentScore: number;
  playerRating: number;
  matchMotm: MatchOutcome['motm'] | null;
  matchGoalEvents: MatchGoalEvent[];
  interview: PostMatchInterview | null;
  chosenInterviewAnswer: any | null;
  isGeneratingStory: boolean;
  postMatchStory: any;
  onSelectInterviewAnswer: (opt: any) => void;
  onFinalizeAndSave: () => void;
}

export const MatchPostMatchView: React.FC<MatchPostMatchViewProps> = ({
  player,
  playerClub,
  opponent,
  playerScore,
  opponentScore,
  playerRating,
  matchMotm,
  matchGoalEvents,
  interview,
  chosenInterviewAnswer,
  isGeneratingStory,
  postMatchStory,
  onSelectInterviewAnswer,
  onFinalizeAndSave,
}) => {
  return (
    <div className="space-y-4 animate-fadeIn max-w-xl mx-auto">
      <div className="bg-white/[0.03] border border-white/[0.07] p-4 rounded-2xl text-center space-y-1">
        <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
          Fim dos 90 Minutos
        </span>
        <div className="text-2xl sm:text-3xl font-black text-white font-['Teko'] tracking-wide">
          {playerClub.shortName || playerClub.name} {playerScore} × {opponentScore} {opponent.shortName}
        </div>
        <span className="text-xs text-slate-300 block">
          Sua nota: <strong className="text-emerald-400 font-bold">{playerRating.toFixed(1)}</strong>
        </span>
      </div>

      {matchMotm && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
            matchMotm.isUser
              ? 'bg-amber-500/10 border-amber-500/30'
              : 'bg-white/[0.02] border-white/[0.07]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Crown className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <span className="text-[10px] font-bold uppercase text-amber-400 block">
                Craque do Jogo (MOTM)
              </span>
              <span className="text-xs font-bold text-white">
                {matchMotm.playerName} · {matchMotm.goals}G {matchMotm.assists}A
              </span>
            </div>
          </div>
          <span className="text-lg font-black font-['Teko'] text-amber-300">
            {matchMotm.rating.toFixed(1)}
          </span>
        </div>
      )}

      {matchGoalEvents.length > 0 && (
        <div className="bg-white/[0.02] border border-white/[0.07] rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-emerald-400 uppercase block">
              {playerClub.shortName}
            </span>
            {matchGoalEvents
              .filter(g => g.team === 'home')
              .map(g => (
                <div key={g.id} className="flex justify-between text-slate-300">
                  <span className={g.isUserGoal ? 'text-emerald-400 font-bold' : ''}>
                    {g.scorerName}
                  </span>
                  <span className="font-mono text-slate-400">{g.minute}'</span>
                </div>
              ))}
          </div>
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-rose-400 uppercase block">
              {opponent.shortName}
            </span>
            {matchGoalEvents
              .filter(g => g.team === 'away')
              .map(g => (
                <div key={g.id} className="flex justify-between text-slate-300">
                  <span>{g.scorerName}</span>
                  <span className="font-mono text-slate-400">{g.minute}'</span>
                </div>
              ))}
          </div>
        </div>
      )}

      {interview && (
        <div className="bg-white/[0.02] border border-white/[0.07] rounded-xl p-4 space-y-3 text-left">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-amber-400">
              {interview.outletLogo} Zona Mista • {interview.outletName}
            </span>
            <span className="text-[11px] text-slate-400">{interview.journalistName}</span>
          </div>

          <p className="text-xs text-slate-200 italic">"{interview.question}"</p>

          {!chosenInterviewAnswer ? (
            <div className="space-y-2">
              {interview.options.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectInterviewAnswer(opt)}
                  className="w-full text-left p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold text-emerald-400">{opt.stanceLabel}</span>
                    <span className="text-slate-400">{opt.impactSummary}</span>
                  </div>
                  <p className="text-xs text-slate-200">{opt.text}</p>
                </button>
              ))}
            </div>
          ) : (
            <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-3 space-y-1">
              <span className="text-[10px] font-bold text-emerald-400 uppercase block">Publicado</span>
              <p className="text-xs text-slate-200 italic">{chosenInterviewAnswer.text}</p>
            </div>
          )}
        </div>
      )}

      <div className="bg-white/[0.02] border border-white/[0.07] rounded-xl p-3.5 space-y-1 text-left">
        <span className="text-[10px] font-bold text-sky-400 uppercase">
          {postMatchStory?.outlet || 'ge.globo'}
        </span>
        {isGeneratingStory ? (
          <div className="py-2 text-xs text-slate-400 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-400 animate-spin" />
            <span>Gerando manchete...</span>
          </div>
        ) : (
          <>
            <h4 className="text-xs sm:text-sm font-bold text-white">{postMatchStory?.headline}</h4>
            <p className="text-xs text-slate-400">{postMatchStory?.snippet}</p>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={onFinalizeAndSave}
        className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm transition-colors"
      >
        Salvar e Voltar ao Resumo
      </button>
    </div>
  );
};
