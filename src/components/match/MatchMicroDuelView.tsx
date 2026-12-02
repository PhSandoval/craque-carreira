import React from 'react';
import { MatchDecisionOption } from '../../types';
import {
  DuelCorner,
  DuelStyle,
  MicroDuelContext,
} from '../../services/liveMatchInteractivityService';

interface MatchMicroDuelViewProps {
  activeMicroDuel: MicroDuelContext;
  duelCorner: DuelCorner;
  duelStyle: DuelStyle;
  onChangeCorner: (corner: DuelCorner) => void;
  onChangeStyle: (style: DuelStyle) => void;
  onQuickExecute: (opt: MatchDecisionOption) => void;
  onExecuteWithDuel: () => void;
}

export const MatchMicroDuelView: React.FC<MatchMicroDuelViewProps> = ({
  activeMicroDuel,
  duelCorner,
  duelStyle,
  onChangeCorner,
  onChangeStyle,
  onQuickExecute,
  onExecuteWithDuel,
}) => {
  return (
    <div className="space-y-4 animate-fadeIn max-w-lg mx-auto bg-white/[0.03] border border-amber-500/35 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/35">
          ⚡ Duelo Direto
        </span>
        <button
          type="button"
          onClick={() => onQuickExecute(activeMicroDuel.option)}
          className="text-[11px] text-slate-400 hover:text-white underline"
        >
          Executar rápido →
        </button>
      </div>

      <div>
        <h3 className="text-sm sm:text-base font-black text-white">{activeMicroDuel.title}</h3>
        <p className="text-xs text-slate-400 mt-0.5">{activeMicroDuel.subtitle}</p>
      </div>

      <div className="space-y-2">
        <span className="text-[11px] font-semibold text-slate-300 block">
          {activeMicroDuel.isGoalkeeperDuel ? '1. Canto da queda:' : '1. Canto do gol:'}
        </span>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'left', label: '↙️ Esquerda' },
              { id: 'center', label: '⬆️ Meio' },
              { id: 'right', label: '↘️ Direita' },
            ] as const
          ).map(c => (
            <button
              key={c.id}
              type="button"
              onClick={() => onChangeCorner(c.id)}
              className={`py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                duelCorner === c.id
                  ? 'bg-emerald-500 text-black border-emerald-400'
                  : 'bg-white/[0.03] text-slate-300 border-white/10 hover:bg-white/[0.08]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-[11px] font-semibold text-slate-300 block">
          {activeMicroDuel.isGoalkeeperDuel ? '2. Tipo de intervenção:' : '2. Estilo da batida:'}
        </span>
        <div className="grid grid-cols-3 gap-2">
          {(
            activeMicroDuel.isGoalkeeperDuel
              ? [
                  { id: 'placed', label: '🧤 Encaixar' },
                  { id: 'power', label: '💥 Espalmar' },
                  { id: 'chip', label: '🧊 Esperar' },
                ]
              : [
                  { id: 'placed', label: '🎯 Colocado' },
                  { id: 'power', label: '🚀 Bomba' },
                  { id: 'chip', label: '🪄 Cavadinha' },
                ]
          ).map(st => (
            <button
              key={st.id}
              type="button"
              onClick={() => onChangeStyle(st.id as DuelStyle)}
              className={`py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                duelStyle === st.id
                  ? 'bg-amber-400 text-black border-amber-300'
                  : 'bg-white/[0.03] text-slate-300 border-white/10 hover:bg-white/[0.08]'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={onExecuteWithDuel}
        className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider transition-colors"
      >
        Executar Lance Agora!
      </button>
    </div>
  );
};
