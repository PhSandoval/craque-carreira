import React from 'react';
import { MatchWeatherType, Position, TacticalFormation } from '../types';
import type { MomentFieldContext, PitchKeyframe } from '../services/matchImmersionService';

interface MatchPitchRadarProps {
  playerPosition: Position;
  playerNumber: number;
  playerSurname: string;
  ballCoords: { x: number; y: number }; // x: 0..100 (da esquerda p/ direita), y: 0..100 (de cima p/ baixo)
  isBallWithPlayer: boolean;
  homeTeamColor?: string;
  awayTeamColor?: string;
  homeFormation?: TacticalFormation;
  awayFormation?: TacticalFormation;
  homeTeamName?: string;
  awayTeamName?: string;
  isUserOnBench?: boolean;
  starterNameInPosition?: string;
  benchStatusText?: string;
  activeKeyframe?: PitchKeyframe | null;
  liveCaption?: string | null;
  fieldContext?: MomentFieldContext | null;
  possession?: 'home' | 'away';
  liveZoneLabel?: string | null;
  weatherType?: MatchWeatherType;
}

interface FormationSlot {
  pos: Position;
  x: number; // 0..100
  y: number; // 0..100
  roleLabel: string;
}

/**
 * 11 posições rigorosamente calculadas para cada formação tática no futebol moderno.
 * Cada formação possui EXATAMENTE 11 jogadores de linha + goleiro.
 */
const FORMATION_TEMPLATES: Record<TacticalFormation, FormationSlot[]> = {
  // 4-3-3 clássico: 1 GOL, 4 defensores, 3 meias (1 vol, 2 meias), 2 pontas abertos e 1 CA
  '4-3-3': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'LE',  x: 28, y: 18, roleLabel: 'LE' },
    { pos: 'ZAG', x: 22, y: 36, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 22, y: 64, roleLabel: 'ZAG' },
    { pos: 'LD',  x: 28, y: 82, roleLabel: 'LD' },
    { pos: 'VOL', x: 40, y: 50, roleLabel: 'VOL' },
    { pos: 'MC',  x: 54, y: 34, roleLabel: 'MC' },
    { pos: 'MEI', x: 54, y: 66, roleLabel: 'MEI' },
    { pos: 'PE',  x: 74, y: 22, roleLabel: 'PE' },
    { pos: 'CA',  x: 84, y: 50, roleLabel: 'CA' },
    { pos: 'PD',  x: 74, y: 78, roleLabel: 'PD' }
  ],

  // 4-2-3-1 moderno: 1 GOL, 4 defensores, 2 volantes duplos, linha de 3 meias e 1 CA
  '4-2-3-1': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'LE',  x: 28, y: 18, roleLabel: 'LE' },
    { pos: 'ZAG', x: 22, y: 36, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 22, y: 64, roleLabel: 'ZAG' },
    { pos: 'LD',  x: 28, y: 82, roleLabel: 'LD' },
    { pos: 'VOL', x: 40, y: 38, roleLabel: 'VOL' },
    { pos: 'VOL', x: 40, y: 62, roleLabel: 'VOL' },
    { pos: 'PE',  x: 62, y: 20, roleLabel: 'PE' },
    { pos: 'MEI', x: 64, y: 50, roleLabel: 'MEI' },
    { pos: 'PD',  x: 62, y: 80, roleLabel: 'PD' },
    { pos: 'CA',  x: 84, y: 50, roleLabel: 'CA' }
  ],

  // 4-4-2 tradicional: 1 GOL, 4 defensores, 4 meias em linha, 2 atacantes
  '4-4-2': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'LE',  x: 28, y: 18, roleLabel: 'LE' },
    { pos: 'ZAG', x: 22, y: 36, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 22, y: 64, roleLabel: 'ZAG' },
    { pos: 'LD',  x: 28, y: 82, roleLabel: 'LD' },
    { pos: 'ME',  x: 50, y: 18, roleLabel: 'ME' },
    { pos: 'MC',  x: 48, y: 38, roleLabel: 'MC' },
    { pos: 'MC',  x: 48, y: 62, roleLabel: 'MC' },
    { pos: 'MD',  x: 50, y: 82, roleLabel: 'MD' },
    { pos: 'CA',  x: 82, y: 38, roleLabel: 'CA' },
    { pos: 'CA',  x: 82, y: 62, roleLabel: 'CA' }
  ],

  // 3-5-2 (Novorizontino, Inter de Milão): 3 zagueiros, 2 alas soltos, 3 meias centrais, 2 atacantes
  '3-5-2': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'ZAG', x: 20, y: 28, roleLabel: 'ZAG E' },
    { pos: 'ZAG', x: 18, y: 50, roleLabel: 'LÍBERO' },
    { pos: 'ZAG', x: 20, y: 72, roleLabel: 'ZAG D' },
    { pos: 'LE',  x: 38, y: 15, roleLabel: 'ALA E' },
    { pos: 'LD',  x: 38, y: 85, roleLabel: 'ALA D' },
    { pos: 'VOL', x: 38, y: 50, roleLabel: 'VOL' },
    { pos: 'MC',  x: 52, y: 36, roleLabel: 'MC' },
    { pos: 'MEI', x: 60, y: 50, roleLabel: 'MEI' },
    { pos: 'CA',  x: 82, y: 38, roleLabel: 'CA' },
    { pos: 'CA',  x: 82, y: 62, roleLabel: 'CA' }
  ],

  // 3-4-3 (Bayer Leverkusen, Sporting CP): 3 zagueiros, 4 no meio, 3 no ataque
  '3-4-3': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'ZAG', x: 20, y: 28, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 18, y: 50, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 20, y: 72, roleLabel: 'ZAG' },
    { pos: 'LE',  x: 44, y: 15, roleLabel: 'ALA E' },
    { pos: 'MC',  x: 46, y: 40, roleLabel: 'MC' },
    { pos: 'MC',  x: 46, y: 60, roleLabel: 'MC' },
    { pos: 'LD',  x: 44, y: 85, roleLabel: 'ALA D' },
    { pos: 'PE',  x: 74, y: 22, roleLabel: 'PE' },
    { pos: 'CA',  x: 84, y: 50, roleLabel: 'CA' },
    { pos: 'PD',  x: 74, y: 78, roleLabel: 'PD' }
  ],

  // 5-3-2 defensivo: linha de 5, 3 no meio, 2 na frente
  '5-3-2': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'LE',  x: 26, y: 14, roleLabel: 'LE' },
    { pos: 'ZAG', x: 20, y: 32, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 18, y: 50, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 20, y: 68, roleLabel: 'ZAG' },
    { pos: 'LD',  x: 26, y: 86, roleLabel: 'LD' },
    { pos: 'VOL', x: 40, y: 50, roleLabel: 'VOL' },
    { pos: 'MC',  x: 52, y: 36, roleLabel: 'MC' },
    { pos: 'MEI', x: 55, y: 64, roleLabel: 'MEI' },
    { pos: 'CA',  x: 80, y: 38, roleLabel: 'CA' },
    { pos: 'CA',  x: 80, y: 62, roleLabel: 'CA' }
  ],

  // 3-4-2-1 (Amorim, Alonso): 3 zagueiros, 2 alas, 2 meias centrais, 2 meias-atacantes entrelinhas e 1 CA
  '3-4-2-1': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'ZAG', x: 20, y: 28, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 18, y: 50, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 20, y: 72, roleLabel: 'ZAG' },
    { pos: 'LE',  x: 44, y: 15, roleLabel: 'ALA E' },
    { pos: 'MC',  x: 44, y: 40, roleLabel: 'MC' },
    { pos: 'MC',  x: 44, y: 60, roleLabel: 'MC' },
    { pos: 'LD',  x: 44, y: 85, roleLabel: 'ALA D' },
    { pos: 'MEI', x: 66, y: 32, roleLabel: 'MEI' },
    { pos: 'MEI', x: 66, y: 68, roleLabel: 'MEI' },
    { pos: 'CA',  x: 84, y: 50, roleLabel: 'CA' }
  ],

  // 4-4-1-1: 4 defensores, 4 meias em linha, 1 segundo atacante/meia e 1 centroavante
  '4-4-1-1': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'LE',  x: 28, y: 18, roleLabel: 'LE' },
    { pos: 'ZAG', x: 22, y: 36, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 22, y: 64, roleLabel: 'ZAG' },
    { pos: 'LD',  x: 28, y: 82, roleLabel: 'LD' },
    { pos: 'ME',  x: 50, y: 18, roleLabel: 'ME' },
    { pos: 'MC',  x: 48, y: 38, roleLabel: 'MC' },
    { pos: 'MC',  x: 48, y: 62, roleLabel: 'MC' },
    { pos: 'MD',  x: 50, y: 82, roleLabel: 'MD' },
    { pos: 'MEI', x: 68, y: 50, roleLabel: 'MEI' },
    { pos: 'CA',  x: 84, y: 50, roleLabel: 'CA' }
  ],

  // 3-4-1-2: 3 zagueiros, 2 alas, 2 volantes, 1 camisa 10 e 2 atacantes
  '3-4-1-2': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'ZAG', x: 20, y: 28, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 18, y: 50, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 20, y: 72, roleLabel: 'ZAG' },
    { pos: 'LE',  x: 44, y: 15, roleLabel: 'ALA E' },
    { pos: 'VOL', x: 44, y: 40, roleLabel: 'VOL' },
    { pos: 'VOL', x: 44, y: 60, roleLabel: 'VOL' },
    { pos: 'LD',  x: 44, y: 85, roleLabel: 'ALA D' },
    { pos: 'MEI', x: 64, y: 50, roleLabel: 'MEI' },
    { pos: 'CA',  x: 82, y: 38, roleLabel: 'CA' },
    { pos: 'CA',  x: 82, y: 62, roleLabel: 'CA' }
  ],

  // 4-1-4-1: 4 defensores, 1 primeiro volante fixo, 4 meias adiantados e 1 centroavante
  '4-1-4-1': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'LE',  x: 28, y: 18, roleLabel: 'LE' },
    { pos: 'ZAG', x: 22, y: 36, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 22, y: 64, roleLabel: 'ZAG' },
    { pos: 'LD',  x: 28, y: 82, roleLabel: 'LD' },
    { pos: 'VOL', x: 38, y: 50, roleLabel: 'VOL' },
    { pos: 'PE',  x: 60, y: 18, roleLabel: 'PE' },
    { pos: 'MC',  x: 58, y: 38, roleLabel: 'MC' },
    { pos: 'MC',  x: 58, y: 62, roleLabel: 'MC' },
    { pos: 'PD',  x: 60, y: 82, roleLabel: 'PD' },
    { pos: 'CA',  x: 84, y: 50, roleLabel: 'CA' }
  ],

  // 5-4-1 ferrolho: 5 defensores, 4 meias e 1 atacante de referência
  '5-4-1': [
    { pos: 'GOL', x: 8,  y: 50, roleLabel: 'GOL' },
    { pos: 'LE',  x: 26, y: 14, roleLabel: 'LE' },
    { pos: 'ZAG', x: 20, y: 32, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 18, y: 50, roleLabel: 'ZAG' },
    { pos: 'ZAG', x: 20, y: 68, roleLabel: 'ZAG' },
    { pos: 'LD',  x: 26, y: 86, roleLabel: 'LD' },
    { pos: 'ME',  x: 50, y: 18, roleLabel: 'ME' },
    { pos: 'VOL', x: 48, y: 38, roleLabel: 'VOL' },
    { pos: 'VOL', x: 48, y: 62, roleLabel: 'VOL' },
    { pos: 'MD',  x: 50, y: 82, roleLabel: 'MD' },
    { pos: 'CA',  x: 84, y: 50, roleLabel: 'CA' }
  ]
};

/**
 * Retorna as coordenadas do jogador dentro da formação do seu clube.
 */
export function getCoordinatesForPosition(pos: Position, formation: TacticalFormation = '4-3-3'): { x: number; y: number } {
  const slots = FORMATION_TEMPLATES[formation] || FORMATION_TEMPLATES['4-3-3'];
  const matchIdx = matchPlayerSlotIndex(slots, pos);
  return { x: slots[matchIdx].x, y: slots[matchIdx].y };
}

/**
 * Encontra exatamente a vaga tática que o jogador ocupa no esquema do time
 */
function matchPlayerSlotIndex(slots: FormationSlot[], playerPos: Position): number {
  // 1. Tenta correspondência exata
  const exact = slots.findIndex(s => s.pos === playerPos);
  if (exact !== -1) return exact;

  // 2. Mapeamento de afinidade posicional caso a formação não tenha o nome exato da posição
  const COMPATIBILITY: Record<Position, Position[]> = {
    'GOL': ['GOL'],
    'ZAG': ['ZAG', 'VOL'],
    'LE': ['LE', 'ZAG'],
    'LD': ['LD', 'ZAG'],
    'VOL': ['VOL', 'MC', 'ZAG'],
    'MC': ['MC', 'MEI', 'VOL'],
    'ME': ['ME', 'PE', 'MC'],
    'MD': ['MD', 'PD', 'MC'],
    'MEI': ['MEI', 'MC', 'PE', 'PD'],
    'PE': ['PE', 'ME', 'CA'],
    'PD': ['PD', 'MD', 'CA'],
    'CA': ['CA', 'PE', 'PD']
  };

  const fallbacks = COMPATIBILITY[playerPos] || [];
  for (const f of fallbacks) {
    const idx = slots.findIndex(s => s.pos === f);
    if (idx !== -1) return idx;
  }

  return slots.length > 5 ? 5 : 0;
}

function parseHexRgb(hex: string | undefined): [number, number, number] | null {
  if (!hex) return null;
  const norm = hex.trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(norm)) return null;
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16)
  ];
}

function hexColorDistance(a: string, b: string): number {
  const rgbA = parseHexRgb(a);
  const rgbB = parseHexRgb(b);
  if (!rgbA || !rgbB) return a.toLowerCase() === b.toLowerCase() ? 0 : 255;
  const dr = rgbA[0] - rgbB[0];
  const dg = rgbA[1] - rgbB[1];
  const db = rgbA[2] - rgbB[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function resolveVisiblePitchColor(hex: string | undefined, fallback: string): string {
  if (!hex) return fallback;
  const norm = hex.trim().toLowerCase();
  const blockedDark = new Set(['#000000', '#111111', '#18181b', '#0f172a', '#09090b', '#1e1b4b', '#171717', '#0a0a0a', '#ffffff']);
  if (blockedDark.has(norm)) return fallback;
  const rgb = parseHexRgb(norm);
  if (rgb) {
    const [r, g, b] = rgb;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Clubes verdes escuros (ex.: Palmeiras) sobem para verde-esmeralda luminoso para se destacarem do gramado
    if (g > r + 25 && g > b + 25 && lum < 135) {
      return '#34d399';
    }
    if (lum < 68) {
      return fallback;
    }
  }
  return hex;
}

export function resolvePitchTeamColors(
  homeTeamColor?: string,
  awayTeamColor?: string
): { homeDotColor: string; awayDotColor: string } {
  const homeDotColor = resolveVisiblePitchColor(homeTeamColor, '#38bdf8');
  let awayDotColor = resolveVisiblePitchColor(awayTeamColor, '#f43f5e');

  if (hexColorDistance(homeDotColor, awayDotColor) < 125) {
    const candidates = ['#f43f5e', '#fbbf24', '#38bdf8', '#e879f9'];
    awayDotColor =
      candidates.find(c => hexColorDistance(homeDotColor, c) >= 140) || '#f43f5e';
  }

  return { homeDotColor, awayDotColor };
}

export const MatchPitchRadar: React.FC<MatchPitchRadarProps> = ({
  playerPosition,
  playerNumber,
  playerSurname,
  ballCoords,
  isBallWithPlayer,
  homeTeamColor = '#22c55e',
  awayTeamColor = '#ef4444',
  homeFormation = '4-3-3',
  awayFormation = '4-3-3',
  homeTeamName = 'Seu Time',
  awayTeamName = 'Adversário',
  isUserOnBench = false,
  starterNameInPosition,
  benchStatusText,
  activeKeyframe = null,
  liveCaption = null,
  fieldContext = null,
  possession = 'home',
  liveZoneLabel = null,
  weatherType = 'normal',
}) => {
  // 1. Slots oficiais da formação do time da casa (11 vagas)
  const homeTemplate = FORMATION_TEMPLATES[homeFormation] || FORMATION_TEMPLATES['4-3-3'];
  
  // 2. Encontra qual vaga é a SUA na formação do time
  const playerSlotIndex = matchPlayerSlotIndex(homeTemplate, playerPosition);
  const playerSlot = homeTemplate[playerSlotIndex];

  // Movimento coletivo realista de bloco acompanhando a bola no gramado
  const rawBall = activeKeyframe?.ball || ballCoords;
  const ballShiftX = Math.max(-18, Math.min(20, (rawBall.x - 50) * 0.44 + (possession === 'home' ? 3 : -3)));
  const clampCoord = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

  const dynamicUserX = playerSlot.pos === 'GOL'
    ? clampCoord(playerSlot.x + ballShiftX * 0.12, 6, 14)
    : clampCoord(playerSlot.x + ballShiftX * 0.9, 12, 92);
  const dynamicUserY = playerSlot.pos === 'GOL'
    ? clampCoord(50 + (rawBall.y - 50) * 0.12, 42, 58)
    : clampCoord(playerSlot.y + (rawBall.y - playerSlot.y) * 0.14, 10, 90);

  const basePlayerCoords = { x: dynamicUserX, y: dynamicUserY };
  const playerCoords = activeKeyframe?.playerPos || fieldContext?.playerCoords || basePlayerCoords;
  const effectiveBallCoords = activeKeyframe?.ball || (isBallWithPlayer ? playerCoords : ballCoords);

  const focusedAlly = activeKeyframe?.allyPos || (fieldContext?.allyCoords ? { ...fieldContext.allyCoords } : null);
  const focusedOpponent = activeKeyframe?.opponentPos || (fieldContext?.opponentCoords ? { ...fieldContext.opponentCoords } : null);

  const trailStrokeColor =
    activeKeyframe?.trailStyle === 'shot'
      ? '#34d399'
      : activeKeyframe?.trailStyle === 'tackle'
      ? '#fb7185'
      : activeKeyframe?.trailStyle === 'dribble'
      ? '#fbbf24'
      : '#38bdf8';

  // 3. Os 10 companheiros deslocam o bloco conforme a altura e o lado da bola
  const teammates = homeTemplate
    .filter((_, idx) => idx !== playerSlotIndex)
    .map(slot => {
      if (slot.pos === 'GOL') {
        return {
          ...slot,
          x: clampCoord(slot.x + ballShiftX * 0.12, 6, 14),
          y: clampCoord(50 + (effectiveBallCoords.y - 50) * 0.12, 42, 58)
        };
      }
      return {
        ...slot,
        x: clampCoord(slot.x + ballShiftX, 13, 91),
        y: clampCoord(slot.y + (effectiveBallCoords.y - slot.y) * 0.15, 10, 90)
      };
    });

  // 4. Os 11 adversários basculam em bloco acompanhando a bola
  const awayTemplate = FORMATION_TEMPLATES[awayFormation] || FORMATION_TEMPLATES['4-3-3'];
  const opponents = awayTemplate.map(slot => {
    const mirroredX = 100 - slot.x;
    if (slot.pos === 'GOL') {
      return {
        ...slot,
        x: clampCoord(mirroredX + ballShiftX * 0.12, 86, 94),
        y: clampCoord(50 + (effectiveBallCoords.y - 50) * 0.12, 42, 58)
      };
    }
    return {
      ...slot,
      x: clampCoord(mirroredX + ballShiftX * 0.88, 10, 89),
      y: clampCoord(slot.y + (effectiveBallCoords.y - slot.y) * 0.18, 10, 90)
    };
  });

  const { homeDotColor, awayDotColor } = resolvePitchTeamColors(homeTeamColor, awayTeamColor);

  return (
    <div className="relative w-full h-56 sm:h-72 bg-[#0e2113] rounded-2xl border border-emerald-700/60 shadow-inner overflow-hidden select-none">
      
      {/* Efeitos Climáticos & Atmosfera do Gramado */}
      {weatherType === 'chuva_pesada' && (
        <div className="absolute inset-0 pointer-events-none z-10">
          <div className="absolute inset-0 bg-sky-950/35" />
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="w-full h-full opacity-55"
          >
            <g stroke="rgba(186,230,253,0.45)" strokeWidth="0.35" strokeLinecap="round">
              <line x1="8" y1="5" x2="4" y2="20" />
              <line x1="18" y1="18" x2="14" y2="33" />
              <line x1="27" y1="8" x2="23" y2="24" />
              <line x1="36" y1="42" x2="32" y2="57" />
              <line x1="45" y1="14" x2="41" y2="29" />
              <line x1="54" y1="58" x2="50" y2="73" />
              <line x1="63" y1="22" x2="59" y2="37" />
              <line x1="72" y1="68" x2="68" y2="83" />
              <line x1="82" y1="12" x2="78" y2="27" />
              <line x1="91" y1="46" x2="87" y2="61" />
              <line x1="15" y1="64" x2="11" y2="79" />
              <line x1="40" y1="74" x2="36" y2="89" />
              <line x1="68" y1="4" x2="64" y2="19" />
              <line x1="88" y1="78" x2="84" y2="93" />
            </g>
          </svg>
          <span className="absolute top-2 left-2.5 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-sky-950/75 border border-sky-400/30 text-sky-200">
            🌧️ Campo Encharcado
          </span>
        </div>
      )}

      {weatherType === 'calor_extremo' && (
        <div className="absolute inset-0 pointer-events-none z-10">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_86%_14%,rgba(251,191,36,0.24),transparent_58%)]" />
          <span className="absolute top-2 left-2.5 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-400/30 text-amber-200">
            ☀️ Calor Forte
          </span>
        </div>
      )}

      {weatherType === 'caldeirao_noturno' && (
        <div className="absolute inset-0 pointer-events-none z-10">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_10%_10%,rgba(226,232,240,0.18),transparent_42%),radial-gradient(circle_at_90%_10%,rgba(226,232,240,0.18),transparent_42%),radial-gradient(circle_at_50%_50%,transparent_55%,rgba(2,6,23,0.45))]" />
          <span className="absolute top-2 left-2.5 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-orange-950/70 border border-orange-400/30 text-orange-200">
            🔥 Noite de Caldeirão
          </span>
        </div>
      )}

      {/* Listras do gramado estilo Premier League */}
      <div className="absolute inset-0 grid grid-cols-10 pointer-events-none opacity-20">
        <div className="bg-black/30" />
        <div className="bg-white/10" />
        <div className="bg-black/30" />
        <div className="bg-white/10" />
        <div className="bg-black/30" />
        <div className="bg-white/10" />
        <div className="bg-black/30" />
        <div className="bg-white/10" />
        <div className="bg-black/30" />
        <div className="bg-white/10" />
      </div>

      {/* Linhas demarcatórias do campo */}
      <div className="absolute inset-2 border border-emerald-500/40 rounded-lg pointer-events-none" />
      
      {/* Linha do Meio de Campo e Círculo Central */}
      <div className="absolute top-2 bottom-2 left-1/2 -translate-x-1/2 border-l border-emerald-500/40 pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-20 h-20 sm:w-28 sm:h-28 rounded-full border border-emerald-500/40 pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 bg-emerald-400 rounded-full pointer-events-none" />

      {/* Grande Área Defesa (Esquerda) */}
      <div className="absolute top-1/2 left-2 -translate-y-1/2 w-14 sm:w-20 h-32 sm:h-40 border-r border-y border-emerald-500/40 pointer-events-none" />
      <div className="absolute top-1/2 left-2 -translate-y-1/2 w-7 sm:w-10 h-16 sm:h-20 border-r border-y border-emerald-500/40 pointer-events-none" />

      {/* Grande Área Ataque (Direita) */}
      <div className={`absolute top-1/2 right-2 -translate-y-1/2 w-14 sm:w-20 h-32 sm:h-40 border-l border-y pointer-events-none transition-colors duration-300 ${
        activeKeyframe?.flash === 'goal' ? 'border-emerald-300 bg-emerald-500/15' : 'border-emerald-500/40'
      }`} />
      <div className="absolute top-1/2 right-2 -translate-y-1/2 w-7 sm:w-10 h-16 sm:h-20 border-l border-y border-emerald-500/40 pointer-events-none" />

      {/* Traves / Redes Esquerda e Direita */}
      <div className="absolute top-1/2 left-0.5 -translate-y-1/2 w-2.5 h-12 sm:h-14 border-l-2 border-y-2 border-white/60 bg-white/5 pointer-events-none" />
      <div className={`absolute top-1/2 right-0.5 -translate-y-1/2 w-2.5 h-12 sm:h-14 border-r-2 border-y-2 pointer-events-none transition-all duration-300 ${
        activeKeyframe?.flash === 'goal'
          ? 'border-emerald-300 bg-emerald-400/40 shadow-[0_0_18px_rgba(52,211,153,0.95)]'
          : 'border-white/60 bg-white/5'
      }`} />

      {/* Camada SVG de Trajetória do Lance & Impacto */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none z-10"
      >
        {activeKeyframe?.trailFrom && (
          <>
            <line
              x1={activeKeyframe.trailFrom.x}
              y1={activeKeyframe.trailFrom.y}
              x2={effectiveBallCoords.x}
              y2={effectiveBallCoords.y}
              stroke={trailStrokeColor}
              strokeWidth="1.6"
              strokeDasharray="2.5 1.8"
              strokeLinecap="round"
              opacity="0.95"
            />
            <circle
              cx={effectiveBallCoords.x}
              cy={effectiveBallCoords.y}
              r="3.2"
              fill="none"
              stroke={trailStrokeColor}
              strokeWidth="1"
              opacity="0.7"
            />
          </>
        )}
      </svg>

      {/* Confronto Tático em Tempo Real no Topo do Radar */}
      <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center justify-center pointer-events-none max-w-[94%]">
        <div className="bg-[#0b0f17]/90 backdrop-blur-md px-3 py-1 rounded-full border border-slate-700/80 shadow-2xl flex items-center gap-2 text-[10px] sm:text-[11px] font-bold text-white whitespace-nowrap">
          <span className="text-emerald-400 font-extrabold flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)] inline-block"></span>
            <span className="truncate max-w-[110px] sm:max-w-[150px]">{homeTeamName}</span>
            <span className="text-emerald-300 font-mono text-[9px] bg-emerald-950/80 px-1.5 py-0.5 rounded border border-emerald-700">
              {homeFormation}
            </span>
          </span>

          <span className="text-amber-400 font-['Teko'] text-sm tracking-wider px-0.5">vs</span>

          <span className="text-rose-400 font-extrabold flex items-center gap-1.5">
            <span className="text-rose-300 font-mono text-[9px] bg-rose-950/80 px-1.5 py-0.5 rounded border border-rose-700">
              {awayFormation}
            </span>
            <span className="truncate max-w-[110px] sm:max-w-[150px]">{awayTeamName}</span>
            <span className="w-2 h-2 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.8)] inline-block"></span>
          </span>
        </div>
      </div>

      {/* 10 Companheiros de Equipe (Pontos Ciano/Azul) - Total com você: 11! */}
      {teammates.map((tm, idx) => (
        <div
          key={`tm_${idx}`}
          className="absolute w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border border-white/75 -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-all duration-700 shadow-[0_0_6px_rgba(0,0,0,0.75)]"
          style={{ 
            left: `${tm.x}%`, 
            top: `${tm.y}%`,
            backgroundColor: homeDotColor
          }}
          title={tm.roleLabel}
        />
      ))}

      {/* 11 Adversários (Pontos Vermelhos/Cores do Rival) - Total: 11! */}
      {opponents.map((op, idx) => (
        <div
          key={`op_${idx}`}
          className="absolute w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border border-white/75 -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-all duration-700 shadow-[0_0_6px_rgba(0,0,0,0.75)]"
          style={{ 
            left: `${op.x}%`, 
            top: `${op.y}%`,
            backgroundColor: awayDotColor
          }}
          title={op.roleLabel}
        />
      ))}

      {/* VOCÊ ou TITULAR DA POSIÇÃO */}
      {!isUserOnBench ? (
        <div
          className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center pointer-events-none transition-all duration-500 ${
            isBallWithPlayer ? 'scale-125' : 'scale-100'
          }`}
          style={{ left: `${playerCoords.x}%`, top: `${playerCoords.y}%` }}
        >
          <div className={`relative flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-full font-bold text-[10px] text-black border-2 border-white shadow-xl transition-all ${
            isBallWithPlayer
              ? 'bg-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.95)] animate-bounce'
              : 'bg-emerald-400 shadow-[0_0_12px_rgba(34,197,94,0.7)]'
          }`}>
            {playerNumber}
          </div>
          <span className="text-[9px] font-black tracking-tight text-white bg-black/90 px-1.5 py-0.5 rounded mt-0.5 border border-white/30 whitespace-nowrap shadow">
            {playerSurname}
          </span>
        </div>
      ) : (
        /* O Titular jogando no 1º tempo enquanto você está no banco */
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center pointer-events-none transition-all duration-500"
          style={{ left: `${playerCoords.x}%`, top: `${playerCoords.y}%` }}
        >
          <div
            className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border border-white/75 shadow-[0_0_6px_rgba(0,0,0,0.75)]"
            style={{ backgroundColor: homeDotColor }}
          />
          {starterNameInPosition && (
            <span className="text-[8px] font-bold text-slate-300 bg-black/80 px-1 rounded mt-0.5 whitespace-nowrap">
              {starterNameInPosition.split(' ').pop()}
            </span>
          )}
        </div>
      )}

      {/* Indicador de que você está no banco */}
      {isUserOnBench && (
        <div className="absolute bottom-2 left-2 z-20 bg-black/85 backdrop-blur-md px-2.5 py-1 rounded-full border border-amber-500/70 shadow-lg flex items-center gap-1.5 text-[9px] text-amber-300 font-bold pointer-events-none">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping"></span>
          <span>{benchStatusText || `No Banco: #${playerNumber} ${playerSurname}`}</span>
        </div>
      )}

      {/* Companheiro & Marcador diretamente envolvidos no lance */}
      {focusedAlly?.name && (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center pointer-events-none transition-all duration-500"
          style={{ left: `${focusedAlly.x}%`, top: `${focusedAlly.y}%` }}
        >
          <div className="w-3.5 h-3.5 rounded-full bg-sky-400 border border-white shadow-[0_0_10px_rgba(56,189,248,0.8)]" />
          <span className="text-[8px] font-bold text-sky-200 bg-black/85 px-1 rounded mt-0.5 border border-sky-400/40 whitespace-nowrap">
            {focusedAlly.name}
          </span>
        </div>
      )}

      {focusedOpponent?.name && (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center pointer-events-none transition-all duration-500"
          style={{ left: `${focusedOpponent.x}%`, top: `${focusedOpponent.y}%` }}
        >
          <div className="w-3.5 h-3.5 rounded-full bg-rose-500 border border-white shadow-[0_0_10px_rgba(244,63,94,0.8)]" />
          <span className="text-[8px] font-bold text-rose-200 bg-black/85 px-1 rounded mt-0.5 border border-rose-400/40 whitespace-nowrap">
            {focusedOpponent.name.split(' ').pop()}
          </span>
        </div>
      )}

      {/* A BOLA DE FUTEBOL (Animada e com Efeito de Domínio) */}
      <div
        className="absolute -translate-x-1/2 -translate-y-1/2 z-30 transition-all duration-500 ease-out pointer-events-none"
        style={{ 
          left: `${effectiveBallCoords.x}%`, 
          top: `${effectiveBallCoords.y}%` 
        }}
      >
        <div className="relative">
          <span className="text-base sm:text-lg block drop-shadow-[0_4px_6px_rgba(0,0,0,0.8)] animate-spin-slow">
            ⚽
          </span>
          {(isBallWithPlayer || activeKeyframe?.flash === 'goal') && (
            <div className="absolute inset-0 rounded-full border-2 border-amber-400 animate-ping opacity-80" />
          )}
        </div>
      </div>

      {/* Banner de Impacto (GOOOOL! / DEFESA! / CARTÃO!) */}
      {activeKeyframe?.flash && activeKeyframe.flash !== 'none' && (
        <div className="absolute inset-x-0 top-9 z-30 flex justify-center pointer-events-none">
          <span className={`px-3 py-0.5 rounded-full text-[11px] font-black tracking-wider uppercase shadow-xl border backdrop-blur-md ${
            activeKeyframe.flash === 'goal'
              ? 'bg-emerald-500/90 text-black border-emerald-200 animate-bounce'
              : activeKeyframe.flash === 'save'
              ? 'bg-sky-500/90 text-black border-sky-200'
              : activeKeyframe.flash === 'card'
              ? 'bg-amber-500/90 text-black border-amber-200'
              : 'bg-slate-900/90 text-amber-300 border-amber-400/50'
          }`}>
            {activeKeyframe.flash === 'goal'
              ? 'GOOOOL!'
              : activeKeyframe.flash === 'save'
              ? 'DEFESA!'
              : activeKeyframe.flash === 'card'
              ? 'CARTÃO!'
              : activeKeyframe.flash === 'tackle'
              ? 'DESARME!'
              : 'LANCE TRAVADO'}
          </span>
        </div>
      )}

      {/* Ticker Ao Vivo da Jogada ou Posse/Zona na Base do Gramado */}
      {liveCaption ? (
        <div className="absolute bottom-1.5 inset-x-2 z-30 pointer-events-none flex justify-center">
          <div className="bg-black/85 backdrop-blur-md border border-white/15 rounded-lg px-2.5 py-1 flex items-center gap-1.5 max-w-full shadow-lg">
            {activeKeyframe?.phaseLabel && (
              <span className="text-[9px] font-black uppercase text-emerald-400 shrink-0">
                {activeKeyframe.phaseLabel}
              </span>
            )}
            <span className="text-[10px] text-white font-medium truncate">
              {liveCaption}
            </span>
          </div>
        </div>
      ) : liveZoneLabel ? (
        <div className="absolute bottom-1.5 right-2 z-20 pointer-events-none flex items-center gap-1.5 bg-black/80 backdrop-blur-md border border-white/10 rounded-full px-2.5 py-0.5 shadow-md">
          <span className={`w-1.5 h-1.5 rounded-full ${possession === 'home' ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400 animate-pulse'}`} />
          <span className="text-[9px] font-black uppercase tracking-wide text-slate-200 whitespace-nowrap">
            Posse: {possession === 'home' ? homeTeamName : awayTeamName}
          </span>
          <span className="text-slate-600 text-[9px]">•</span>
          <span className="text-[9px] font-semibold text-emerald-300 truncate max-w-[165px]">
            {liveZoneLabel}
          </span>
        </div>
      ) : null}
    </div>
  );
};
