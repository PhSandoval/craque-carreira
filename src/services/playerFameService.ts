import { PlayerProfile, Position } from '../types';
import { hydrateFMAttributes } from './footballManagerAttributes';

export interface PlayerReputationBadge {
  id: string;
  label: string;
  tone: 'emerald' | 'amber' | 'sky' | 'rose' | 'purple';
  shortEffect: string;
  promptHint: string;
}

export const POSITION_SPATIAL_PROFILE: Record<Position, string> = {
  GOL: 'Atua exclusivamente dentro da própria grande área e pequena área (x=5..20), sob as traves e no comando verbal da linha de zaga; participa de saídas com os pés e lançamentos longos.',
  ZAG: 'Atua na zona central defensiva (x=14..42, y=28..72), nos duelos 1x1 contra o centroavante, coberturas aéreas e saída de bola; sobe à área adversária apenas em escanteios e faltas laterais ofensivas.',
  LE: 'Atua pelo corredor esquerdo completo (y=8..32), alternando marcação no ponta rival e apoio por fora/cruzamentos até a linha de fundo esquerda.',
  LD: 'Atua pelo corredor direito completo (y=68..92), alternando marcação no ponta rival e ultrapassagens/cruzamentos pelo setor direito.',
  VOL: 'Atua na cabeça da área defensiva e faixa central de construção (x=28..58, y=26..74), protegendo a zaga, roubando bolas e iniciando a saída de jogo.',
  MC: 'Atua de área a área pelo miolo do meio-campo (x=36..72, y=24..76), ditando ritmo, abrindo linhas de passe e chegando de trás na meia-lua.',
  ME: 'Atua pelo corredor esquerdo do meio-campo (x=42..80, y=10..34), recompondo o bloco sem a bola e atacando por dentro ou por fora com posse.',
  MD: 'Atua pelo corredor direito do meio-campo (x=42..80, y=66..90), ajudando o lateral na recomposição e atacando o último terço direito.',
  MEI: 'Atua nas entrelinhas do terço ofensivo e na meia-lua (x=56..86, y=26..74), recebendo entre zagueiros e volantes para passes decisivos, tabelas e finalizações de média distância.',
  PE: 'Atua aberto pela ponta esquerda ofensiva (x=60..92, y=8..34), cortando para dentro em velocidade ou indo à linha de fundo para cruzar e finalizar.',
  PD: 'Atua aberto pela ponta direita ofensiva (x=60..92, y=66..92), atacando o 1x1 contra o lateral esquerdo rival, cortando para o chute ou servindo a área.',
  CA: 'Atua como referência ofensiva entre os zagueiros na boca da área e pequena área (x=68..95, y=28..72), fazendo pivô, atacando cruzamentos e definindo chances claras.'
};

/**
 * Calcula as famas e reputações vivas do atleta dentro e fora de campo
 * com base em atributos treinados, treinos semanais, comportamento e histórico.
 */
export function computePlayerReputations(player: PlayerProfile): PlayerReputationBadge[] {
  const fm = hydrateFMAttributes(player.attributes, player.position);
  const badges: PlayerReputationBadge[] = [];

  const games = player.currentSeasonStats?.games || 0;
  const careerGames = player.careerTotals?.games || 0;
  const avgRating = games > 0 ? player.currentSeasonStats.ratingSum / games : 6.5;
  const isCurrentRoundTraining = Boolean(
    player.lastTrainingResult && player.lastTrainingResult.round === (player.currentMatchDay || 1)
  );

  // 1. Especialista em Bola Parada (não se aplica a Goleiros)
  if (
    player.position !== 'GOL' &&
    ((fm.freeKicks ?? 0) >= 76 ||
      (isCurrentRoundTraining && player.lastTrainingResult?.focusId === 'focus_set_pieces'))
  ) {
    badges.push({
      id: 'fame_setpiece_specialist',
      label: 'Especialista em Bola Parada',
      tone: 'purple',
      shortEffect: 'Maior autoridade para assumir faltas frontais e jogadas ensaiadas',
      promptHint: 'Famoso no elenco pela batida calibrada em faltas e bolas paradas; tende a pedir ou assumir cobranças perigosas.'
    });
  }

  // 2. Famas ligadas ao comportamento fora de campo (lifestylePersona)
  if (player.lifestylePersona === 'disciplinado_extremo') {
    badges.push({
      id: 'fame_obsessive_pro',
      label: 'Profissional Obsessivo',
      tone: 'emerald',
      shortEffect: 'Respeito alto de veteranos e técnico sob pressão',
      promptHint: 'Reconhecido como atleta exemplar zero-festas; ganha moral com veteranos e treinador em momentos decisivos.'
    });
  } else if (player.lifestylePersona === 'festeiro_resenha') {
    badges.push({
      id: 'fame_party_king',
      label: 'Rei da Resenha / Noite',
      tone: 'amber',
      shortEffect: 'Entrosamento com jovens, cobrança extra dos líderes veteranos',
      promptHint: 'Conhecido pela vida noturna e resenha; veteranos duvidam do seu foco na hora H, mas os jovens confiam na sua ousadia.'
    });
  } else if (player.lifestylePersona === 'lider_agregador') {
    badges.push({
      id: 'fame_team_diplomat',
      label: 'Líder Agregador',
      tone: 'sky',
      shortEffect: 'Boa trânsito entre veteranos, jovens e comissão técnica',
      promptHint: 'Visto como voz equilibrada no vestiário, respeitado tanto pelos cascudos quanto pelos mais novos.'
    });
  } else if (player.lifestylePersona === 'focado_silencioso') {
    badges.push({
      id: 'fame_lone_wolf',
      label: 'Lobo Solitário',
      tone: 'sky',
      shortEffect: 'Individualista em campo; colegas nem sempre cedem a bola fácil',
      promptHint: 'Atleta quieto e reservado que não faz panela; confia mais no próprio lance do que em articulações políticas no elenco.'
    });
  }

  // 3. Fama disciplinar / temperamento (considera apenas a temporada atual para não travar a carreira inteira)
  const hasHotheadMemory = (player.memories || []).some(
    m => m.seasonYear === player.seasonYear && /expuls|briga|confus/i.test(m.title || '')
  );
  if (
    (player.currentSeasonStats?.yellowCards || 0) >= 3 ||
    (player.currentSeasonStats?.redCards || 0) >= 1 ||
    hasHotheadMemory
  ) {
    badges.push({
      id: 'fame_hothead',
      label: 'Esquentadinho / Sangue Quente',
      tone: 'rose',
      shortEffect: 'Arbitragem marca de perto; rivais tentam provocar',
      promptHint: 'Tem fama de pavio curto e entradas duras; árbitros ficam de olho e adversários provocam para tentar arrancar cartão.'
    });
  }

  // 4. Fama de desempenho em jogos recentes
  if (games >= 3 && avgRating >= 7.3) {
    badges.push({
      id: 'fame_clutch_star',
      label: 'Decisivo em Jogo Grande',
      tone: 'emerald',
      shortEffect: 'Companheiros procuram você nos minutos decisivos',
      promptHint: `Fase iluminada (média ${avgRating.toFixed(1)}); os colegas buscam seus pés para resolver o jogo.`
    });
  }

  // 5. Famas específicas de posição
  if (player.position === 'GOL' && (fm.reflexes ?? 0) >= 75) {
    badges.push({
      id: 'fame_gk_wall',
      label: 'Paredão sob as Traves',
      tone: 'sky',
      shortEffect: 'Atacantes rivais sentem a pressão no 1x1 e pênaltis',
      promptHint: 'Famoso pelos reflexos e defesas difíceis; impõe respeito psicológico aos finalizadores rivais.'
    });
  } else if (player.position === 'ZAG' && (fm.tackling ?? 0) >= 75) {
    badges.push({
      id: 'fame_cb_sheriff',
      label: 'Xerife da Zaga',
      tone: 'sky',
      shortEffect: 'Imposição nos duelos diretos e liderança defensiva',
      promptHint: 'Respeitado como xerife duro na marcação e soberano nos cortes pelo alto e botes limpos.'
    });
  }

  // 6. Hierarquia de idade / rodagem
  if (player.age <= 19 && careerGames < 15) {
    badges.push({
      id: 'fame_academy_rookie',
      label: 'Novato da Base',
      tone: 'amber',
      shortEffect: 'Veteranos costumam cobrar e disputar bolas paradas com você',
      promptHint: 'Ainda é visto como garoto recém-subido; líderes experientes do elenco tendem a chamar a responsabilidade nas bolas paradas.'
    });
  }

  // 7. Destaque semanal no CT (apenas na rodada em curso)
  if (isCurrentRoundTraining && player.lastTrainingResult?.outcomeType === 'crit_success') {
    badges.push({
      id: 'fame_training_hot',
      label: 'Em Alta no CT',
      tone: 'emerald',
      shortEffect: `Confiança elevada em ${player.lastTrainingResult.focusTitle.split('&')[0].trim()}`,
      promptHint: `Brilhou no último treino do CT (${player.lastTrainingResult.focusTitle}) e entrou com o moral lá no alto nesse fundamento.`
    });
  }

  return badges.slice(0, 5);
}
