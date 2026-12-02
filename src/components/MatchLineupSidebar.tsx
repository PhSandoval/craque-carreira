import React from 'react';
import { Club, MatchLineupPlayer } from '../types';
import { ClubBadge } from './ClubBadge';
import { ArrowRightLeft } from 'lucide-react';
import { MAX_SUBS_PER_MATCH } from '../services/matchSimulator';

interface MatchLineupSidebarProps {
  club: Club;
  lineup: MatchLineupPlayer[];
  bench: MatchLineupPlayer[];
  isHome: boolean;
  isUserTeam: boolean;
  coachNameOverride?: string;
}

export const MatchLineupSidebar: React.FC<MatchLineupSidebarProps> = ({
  club,
  lineup,
  bench,
  isUserTeam,
  coachNameOverride
}) => {
  const posOrder: Record<string, number> = {
    GOL: 1,
    LE: 2,
    ZAG: 3,
    LD: 4,
    VOL: 5,
    MC: 6,
    ME: 7,
    MD: 8,
    MEI: 9,
    PE: 10,
    PD: 11,
    CA: 12
  };

  const sortedStarters = [...lineup].sort(
    (a, b) => (posOrder[a.position] || 99) - (posOrder[b.position] || 99)
  );

  return (
    <div className="flex flex-col h-full bg-white/[0.02] border border-white/[0.07] rounded-xl overflow-hidden text-xs select-none">
      {/* Cabeçalho do Clube */}
      <div className="p-3 border-b border-white/[0.07] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ClubBadge club={club} size="xs" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-white truncate text-xs sm:text-sm">
                {club.shortName}
              </span>
              {isUserTeam && (
                <span className="text-[9px] text-emerald-400 font-semibold">· Você</span>
              )}
            </div>
            <span className="text-[10px] text-slate-400 block truncate">
              Téc. {coachNameOverride || club.coachName}
            </span>
          </div>
        </div>

        <span className="text-[10px] font-mono text-slate-300 bg-white/[0.05] px-2 py-0.5 rounded-md">
          {club.formation || '4-3-3'}
        </span>
      </div>

      {/* Cabeçalho da Lista */}
      <div className="px-3 py-1.5 border-b border-white/[0.06] text-[10px] font-semibold text-slate-500 flex items-center justify-between uppercase">
        <span>Titulares (11)</span>
        <div className="flex items-center gap-4">
          <span>OVR</span>
          <span>Nota</span>
          <span>Fôlego</span>
        </div>
      </div>

      {/* Titulares */}
      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04] px-2 py-1 custom-scrollbar">
        {sortedStarters.map(player => {
          const isUser = player.isUserPlayer;
          const isSubbed = player.isSubstituted;
          const stamina = Math.round(player.stamina);
          const ovrInt = Math.round(player.ovr || 65);

          return (
            <div
              key={player.id}
              className={`py-1.5 px-1.5 rounded-lg flex items-center justify-between gap-2 ${
                isUser
                  ? 'bg-emerald-500/10 text-emerald-300'
                  : isSubbed
                  ? 'opacity-50'
                  : ''
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="text-[10px] font-mono text-slate-500 w-4 text-center shrink-0">
                  {player.number}
                </span>
                <span className="text-[10px] font-semibold text-slate-400 w-7 shrink-0">
                  {player.position}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span
                      className={`truncate text-xs ${
                        isUser
                          ? 'text-emerald-300 font-bold'
                          : isSubbed
                          ? 'text-slate-400 line-through'
                          : 'text-slate-200 font-medium'
                      }`}
                    >
                      {player.name}
                    </span>
                    {player.goals > 0 && (
                      <span className="text-[10px] text-emerald-400 font-semibold">
                        ⚽{player.goals > 1 ? player.goals : ''}
                      </span>
                    )}
                    {player.assists > 0 && (
                      <span className="text-[10px] text-sky-400 font-semibold">
                        👟{player.assists > 1 ? player.assists : ''}
                      </span>
                    )}
                    {player.yellowCard && (
                      <span className="inline-block w-2 h-2.5 bg-amber-400 rounded-[1px]" title="Amarelo" />
                    )}
                    {player.redCard && (
                      <span className="inline-block w-2 h-2.5 bg-rose-500 rounded-[1px]" title="Vermelho" />
                    )}
                  </div>
                  {isSubbed && (
                    <span className="text-[9px] text-slate-500 flex items-center gap-0.5">
                      <ArrowRightLeft className="w-2.5 h-2.5" />
                      <span>{player.substitutedMinute}'</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3.5 shrink-0 font-mono text-[11px]">
                <span className="text-slate-400 w-6 text-center">{ovrInt}</span>
                <span
                  className={`w-7 text-center font-bold ${
                    player.rating >= 7.5
                      ? 'text-emerald-400'
                      : player.rating >= 6.4
                      ? 'text-slate-200'
                      : 'text-rose-400'
                  }`}
                >
                  {player.rating.toFixed(1)}
                </span>
                <span
                  className={`w-9 text-right ${
                    stamina >= 70
                      ? 'text-emerald-400'
                      : stamina >= 45
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {stamina}%
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Reservas */}
      {bench && bench.length > 0 && (
        <div className="border-t border-white/[0.06] px-3 py-2 space-y-1">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase">
            <span className="text-slate-500">Banco ({bench.length})</span>
            <span className="text-emerald-400/90 font-mono">
              Subs {lineup.filter(p => p.isSubstituted).length}/{MAX_SUBS_PER_MATCH}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-300">
            {bench.slice(0, 9).map(sub => (
              <span
                key={sub.id}
                className="bg-white/[0.04] px-2 py-0.5 rounded-md"
              >
                <span className="text-slate-500">{sub.position}</span>{' '}
                {sub.name.split(' ')[0]}{' '}
                <span className="text-slate-400 font-mono">{Math.round(sub.ovr || 65)}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
