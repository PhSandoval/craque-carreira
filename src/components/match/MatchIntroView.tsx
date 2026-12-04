import React from 'react';
import {
  Club,
  CoachPersonality,
  MatchFixture,
  PlayerProfile,
  PlayingTimeRole,
  SquadHierarchy,
} from '../../types';
import { MatchOdds } from '../../services/matchSimulator';
import { MatchWeatherCondition } from '../../services/backstageTwistsService';
import { ClubBadge } from '../ClubBadge';
import { BatteryCharging, CheckCircle, Clock, Play, Trophy, Zap } from 'lucide-react';

interface MatchIntroViewProps {
  player: PlayerProfile;
  playerClub: Club;
  opponent: Club;
  fixture?: MatchFixture;
  matchWeather: MatchWeatherCondition;
  matchOdds: MatchOdds | null;
  hierarchy: SquadHierarchy & { coachPersonality?: CoachPersonality };
  userRestMode: PlayingTimeRole;
  plannedEntryMinute: number;
  onStartMatch: () => void;
}

export const MatchIntroView: React.FC<MatchIntroViewProps> = ({
  player,
  playerClub,
  opponent,
  fixture,
  matchWeather,
  matchOdds,
  hierarchy,
  userRestMode,
  plannedEntryMinute,
  onStartMatch,
}) => {
  return (
    <div className="space-y-4 max-w-xl mx-auto">
      {/* Confronto */}
      <div className="flex items-center justify-between bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <ClubBadge club={playerClub} size="lg" />
          <div className="min-w-0">
            <span className="text-sm sm:text-base font-bold text-white block truncate">
              {playerClub.shortName || playerClub.name}
            </span>
            <span className="text-[11px] text-slate-400">
              {fixture?.isHome === false ? 'Visitante' : 'Mandante'}
            </span>
          </div>
        </div>

        <div className="px-3 text-center shrink-0">
          <span className="text-base font-black text-slate-500 font-['Teko'] block">VS</span>
          <span className="text-[10px] font-mono text-slate-500">R{player.currentMatchDay}</span>
        </div>

        <div className="flex items-center justify-end gap-3 min-w-0 flex-1 text-right">
          <div className="min-w-0">
            <span className="text-sm sm:text-base font-bold text-white block truncate">
              {opponent.shortName}
            </span>
            <span className="text-[11px] text-slate-400 truncate block">{opponent.league}</span>
          </div>
          <ClubBadge club={opponent} size="lg" />
        </div>
      </div>

      <p className="text-center text-xs text-slate-400">
        {fixture?.competitionName || opponent.league} • {fixture?.stageName || `Rodada ${player.currentMatchDay}`} • Estádio{' '}
        {fixture?.isHome === false ? opponent.stadium : playerClub.stadium}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-300">
        <span className="px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
          {matchWeather.icon} {matchWeather.label}
        </span>
      </div>

      {fixture?.trophyName && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-center text-xs font-bold text-amber-300 flex items-center justify-center gap-2">
          <Trophy className="w-4 h-4 text-amber-400" />
          <span>Valendo a Taça: {fixture.trophyName}</span>
        </div>
      )}

      {/* Probabilidades Compactas */}
      {matchOdds && (
        <div className="bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-300">Probabilidades & xG</span>
            <span className="text-[11px] text-slate-400">
              Favorito: <strong className="text-white">{matchOdds.favoriteName}</strong>
            </span>
          </div>

          <div className="h-2 w-full bg-white/[0.06] rounded-full flex overflow-hidden">
            <div style={{ width: `${matchOdds.homeWinProb}%` }} className="bg-emerald-500" />
            <div style={{ width: `${matchOdds.drawProb}%` }} className="bg-slate-600" />
            <div style={{ width: `${matchOdds.awayWinProb}%` }} className="bg-rose-500" />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>
              <strong className="text-emerald-400">
                {playerClub.shortName} {matchOdds.homeWinProb}%
              </strong>{' '}
              · Empate {matchOdds.drawProb}% ·{' '}
              <strong className="text-rose-400">
                {opponent.shortName} {matchOdds.awayWinProb}%
              </strong>
            </span>
            <span className="font-mono text-slate-300 hidden sm:inline">
              xG {matchOdds.expectedGoalsHome} × {matchOdds.expectedGoalsAway}
            </span>
          </div>
        </div>
      )}

      {/* Decisão do Técnico */}
      <div className="bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs">
            <span className="font-bold text-white">Téc. {hierarchy.coachName}</span>
            <span className="text-slate-500 ml-2">
              · {hierarchy.coachPersonality?.shortTag || 'Comissão Técnica'}
            </span>
          </div>
          <span className="text-xs font-mono text-slate-300">
            Confiança{' '}
            <strong className="text-emerald-400">
              {hierarchy.coachTrustLevel || player.relationships.coach || 60}%
            </strong>
          </span>
        </div>

        <div
          className={`rounded-xl px-3.5 py-2.5 border text-xs font-bold flex items-center gap-2 ${
            userRestMode === 'start'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : userRestMode === 'sub_60'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : userRestMode === 'sub_late'
              ? 'bg-orange-500/10 border-orange-500/30 text-orange-300'
              : userRestMode === 'bench_unused'
              ? 'bg-slate-500/10 border-slate-500/30 text-slate-300'
              : 'bg-sky-500/10 border-sky-500/30 text-sky-300'
          }`}
        >
          {userRestMode === 'start' && <CheckCircle className="w-4 h-4 shrink-0" />}
          {(userRestMode === 'sub_60' || userRestMode === 'sub_late') && (
            <Zap className="w-4 h-4 shrink-0" />
          )}
          {userRestMode === 'bench_unused' && <Clock className="w-4 h-4 shrink-0" />}
          {userRestMode === 'rest_full' && <BatteryCharging className="w-4 h-4 shrink-0" />}
          <span>
            {userRestMode === 'start'
              ? 'Titular no 11 Inicial'
              : userRestMode === 'sub_60'
              ? `Banco — Entra por volta dos ${plannedEntryMinute}'`
              : userRestMode === 'sub_late'
              ? `Minutos Finais — Entra aos ${plannedEntryMinute}'`
              : userRestMode === 'bench_unused'
              ? 'Banco — Sem previsão de entrada (0 min)'
              : 'Poupado pelo Técnico nesta rodada'}
          </span>
        </div>

        <p className="text-xs text-slate-300 italic leading-relaxed">
          {hierarchy.coachVerdictQuote || hierarchy.statusExplanation}
        </p>

        {hierarchy.playingTimeFactors ? (
          <div className="pt-2 border-t border-white/[0.06] grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] text-slate-400">
            <span className="truncate">
              Concorrente:{' '}
              <strong className="text-slate-200">{hierarchy.playingTimeFactors.competitorName}</strong>{' '}
              ({Math.round(hierarchy.playingTimeFactors.competitorOvr)} · Nota{' '}
              {hierarchy.playingTimeFactors.competitorRecentRating.toFixed(1)})
            </span>
            <span className="text-right">
              Sua fase:{' '}
              <strong className="text-emerald-400">
                {hierarchy.playingTimeFactors.userRecentRating.toFixed(1)}
              </strong>{' '}
              · Fôlego{' '}
              <strong className={player.energy >= 70 ? 'text-emerald-400' : 'text-amber-400'}>
                {player.energy}%
              </strong>
            </span>
            <span className="truncate">
              Jogo:{' '}
              <strong className="text-slate-200">
                {hierarchy.playingTimeFactors.opponentDifficultyLabel}
              </strong>
            </span>
            <span className="text-right truncate">
              Média min.:{' '}
              <strong className="text-slate-200">
                {hierarchy.playingTimeFactors.userRecentMinutesAvg} min
              </strong>
            </span>
          </div>
        ) : (
          <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Concorrente:{' '}
              <strong className="text-slate-200">{hierarchy.topCompetitor?.name || 'Titular'}</strong> (
              {Math.round(hierarchy.topCompetitor?.ovr || 78)})
            </span>
            <span>
              Fôlego:{' '}
              <strong className={player.energy >= 70 ? 'text-emerald-400' : 'text-amber-400'}>
                {player.energy}%
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* Botão Principal Sempre Visível */}
      <button
        type="button"
        onClick={onStartMatch}
        className="w-full py-3.5 px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm transition-colors flex items-center justify-center gap-2"
      >
        <Play className="w-4 h-4 fill-black" />
        <span>
          {userRestMode === 'rest_full'
            ? 'Acompanhar da Tribuna'
            : userRestMode === 'bench_unused'
            ? 'Acompanhar do Banco (0 min prev.)'
            : userRestMode === 'sub_60' || userRestMode === 'sub_late'
            ? `Iniciar no Banco (Prev. ~${plannedEntryMinute}')`
            : 'Entrar em Campo'}
        </span>
      </button>
    </div>
  );
};
