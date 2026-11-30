import { PlayerProfile, Position } from '../types';

const POSITION_DISPLAY_LABELS: Record<Position, string> = {
  GOL: 'Goleiro',
  ZAG: 'Zagueiro',
  LE: 'Lateral-Esquerdo',
  LD: 'Lateral-Direito',
  VOL: 'Volante',
  MC: 'Meio-Campista',
  ME: 'Meia-Esquerda',
  MD: 'Meia-Direita',
  MEI: 'Meia-Armador',
  PE: 'Ponta-Esquerda',
  PD: 'Ponta-Direita',
  CA: 'Centroavante',
};

/**
 * Retorna o nome completo legível da posição em português (ex: "Lateral-Esquerdo").
 */
export function getPositionDisplayLabel(position: Position): string {
  return POSITION_DISPLAY_LABELS[position] || 'Jogador';
}

/**
 * Retorna a função tática em minúsculas para uso natural em frases/notícias (ex: "lateral-esquerdo").
 */
export function getPositionShortRole(position: Position): string {
  return getPositionDisplayLabel(position).toLowerCase();
}

/**
 * Retorna como o jogador é conhecido publicamente (nome na camisa e narração).
 * Mantém compatibilidade total com saves legados que só possuíam `surname`.
 */
export function getPlayerKnownName(
  player: Partial<Pick<PlayerProfile, 'knownName' | 'surname' | 'name'>>
): string {
  return (
    player.knownName?.trim() ||
    player.surname?.trim() ||
    player.name?.trim() ||
    'Craque'
  );
}

/**
 * Retorna o nome completo civil (Nome + Sobrenome) para dossiês e cabeçalhos.
 */
export function getPlayerFullName(
  player: Partial<Pick<PlayerProfile, 'name' | 'lastName' | 'surname'>>
): string {
  const full = [player.name?.trim(), player.lastName?.trim()]
    .filter(Boolean)
    .join(' ')
    .trim();
  return full || player.name?.trim() || player.surname?.trim() || 'Craque';
}
