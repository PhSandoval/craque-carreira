import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUTPUT_FILE = path.join(ROOT, 'src/data/realSquads2026.ts');
const USER_AGENT = 'CraqueCarreiraRPG/1.0 (https://github.com/PhSandoval/craque-carreira)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normKey(str = '') {
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function loadProjectCatalog() {
  const entry = `
    export { CLUBS, findClub } from './src/data/clubs';
    export { LEAGUES } from './src/data/leagues';
    export { SUPPLEMENTAL_LEAGUE_TABLES, CONTINENTAL_ONLY_CLUBS } from './src/services/tournamentService';
  `;
  const ignoreGeneratedSquadsPlugin = {
    name: 'ignore-generated-real-squads-2026',
    setup(build) {
      build.onResolve({ filter: /realSquads2026$/ }, () => ({
        path: 'realSquads2026-stub',
        namespace: 'stub-ns',
      }));
      build.onLoad({ filter: /.*/, namespace: 'stub-ns' }, () => ({
        contents: 'export const REAL_SQUADS_2026 = {}; export function applyRealSquad2026ToClub(c) { return c; }',
        loader: 'ts',
      }));
    },
  };
  const res = await esbuild.build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    plugins: [ignoreGeneratedSquadsPlugin],
  });
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', res.outputFiles[0].text);
  fn(mod.exports, require, mod);
  return mod.exports;
}

// Dicionário abrangente de códigos FIFA / nomes em inglês -> Português + Bandeira
const NAT_LIST = [
  ['Brasil', '🇧🇷'], ['Argentina', '🇦🇷'], ['Uruguai', '🇺🇾'], ['Colômbia', '🇨🇴'],
  ['Paraguai', '🇵🇾'], ['Chile', '🇨🇱'], ['Equador', '🇪🇨'], ['Peru', '🇵🇪'],
  ['Venezuela', '🇻🇪'], ['Bolívia', '🇧🇴'], ['México', '🇲🇽'], ['Estados Unidos', '🇺🇸'],
  ['Canadá', '🇨🇦'], ['Inglaterra', '🏴󠁧󠁢󠁥󠁮󠁧󠁿'], ['Espanha', '🇪🇸'], ['França', '🇫🇷'],
  ['Alemanha', '🇩🇪'], ['Itália', '🇮🇹'], ['Portugal', '🇵🇹'], ['Holanda', '🇳🇱'],
  ['Bélgica', '🇧🇪'], ['Suíça', '🇨🇭'], ['Áustria', '🇦🇹'], ['Croácia', '🇭🇷'],
  ['Sérvia', '🇷🇸'], ['Polônia', '🇵🇱'], ['Dinamarca', '🇩🇰'], ['Noruega', '🇳🇴'],
  ['Suécia', '🇸🇪'], ['Escócia', '🏴󠁧󠁢󠁳󠁣󠁴󠁿'], ['País de Gales', '🏴󠁧󠁢󠁷󠁬󠁳󠁿'], ['Irlanda', '🇮🇪'],
  ['Irlanda do Norte', '🇬🇧'], ['Turquia', '🇹🇷'], ['Grécia', '🇬🇷'], ['Rússia', '🇷🇺'],
  ['Ucrânia', '🇺🇦'], ['Tchéquia', '🇨🇿'], ['Eslováquia', '🇸🇰'], ['Hungria', '🇭🇺'],
  ['Romênia', '🇷🇴'], ['Bulgária', '🇧🇬'], ['Bósnia', '🇧🇦'], ['Eslovênia', '🇸🇮'],
  ['Albânia', '🇦🇱'], ['Macedônia do Norte', '🇲🇰'], ['Montenegro', '🇲🇪'], ['Kosovo', '🇽🇰'],
  ['Geórgia', '🇬🇪'], ['Armênia', '🇦🇲'], ['Finlândia', '🇫🇮'], ['Islândia', '🇮🇸'],
  ['Marrocos', '🇲🇦'], ['Senegal', '🇸🇳'], ['Costa do Marfim', '🇨🇮'], ['Nigéria', '🇳🇬'],
  ['Camarões', '🇨🇲'], ['Gana', '🇬🇭'], ['Egito', '🇪🇬'], ['Argélia', '🇩🇿'],
  ['Tunísia', '🇹🇳'], ['Mali', '🇲🇱'], ['Guiné', '🇬🇳'], ['Burkina Faso', '🇧🇫'],
  ['Angola', '🇦🇴'], ['Cabo Verde', '🇨🇻'], ['Moçambique', '🇲🇿'], ['África do Sul', '🇿🇦'],
  ['RD Congo', '🇨🇩'], ['Gabão', '🇬🇦'], ['Japão', '🇯🇵'], ['Coreia do Sul', '🇰🇷'],
  ['Irã', '🇮🇷'], ['Arábia Saudita', '🇸🇦'], ['Austrália', '🇦🇺'], ['Nova Zelândia', '🇳🇿'],
  ['Costa Rica', '🇨🇷'], ['Panamá', '🇵🇦'], ['Jamaica', '🇯🇲'], ['Israel', '🇮🇱'],
  ['Uzbequistão', '🇺🇿'], ['Cazaquistão', '🇰🇿'], ['Bielorrússia', '🇧🇾'], ['Luxemburgo', '🇱🇺'],
  ['Chipre', '🇨🇾'], ['Malta', '🇲🇹'], ['Moldávia', '🇲🇩'], ['Estônia', '🇪🇪'],
  ['Letônia', '🇱🇻'], ['Lituânia', '🇱🇹'], ['Togo', '🇹🇬'], ['Gâmbia', '🇬🇲'],
  ['Zâmbia', '🇿🇲'], ['Zimbábue', '🇿🇼'], ['Guiné-Bissau', '🇬🇼'], ['São Tomé e Príncipe', '🇸🇹'],
  ['Congo', '🇨🇬'], ['Benim', '🇧🇯'], ['Iraque', '🇮🇶'], ['Catar', '🇶🇦'],
  ['Emirados Árabes', '🇦🇪'], ['China', '🇨🇳'], ['Honduras', '🇭🇳'], ['Haiti', '🇭🇹'],
  ['Trindade e Tobago', '🇹🇹'], ['Suriname', '🇸🇷'], ['Curaçao', '🇨🇼'], ['Rep. Dominicana', '🇩🇴']
];

const NAT_CODES = {
  BRA: 0, BRAZIL: 0, BRASIL: 0,
  ARG: 1, ARGENTINA: 1,
  URU: 2, URUGUAY: 2, URUGUAI: 2,
  COL: 3, COLOMBIA: 3,
  PAR: 4, PARAGUAY: 4, PARAGUAI: 4,
  CHI: 5, CHILE: 5,
  ECU: 6, ECUADOR: 6, EQUADOR: 6,
  PER: 7, PERU: 7,
  VEN: 8, VENEZUELA: 8,
  BOL: 9, BOLIVIA: 9,
  MEX: 10, MEXICO: 10,
  USA: 11, 'UNITED STATES': 11,
  CAN: 12, CANADA: 12,
  ENG: 13, ENGLAND: 13, INGLATERRA: 13,
  ESP: 14, SPAIN: 14, ESPANHA: 14,
  FRA: 15, FRANCE: 15, FRANCA: 15,
  GER: 16, GERMANY: 16, ALEMANHA: 16,
  ITA: 17, ITALY: 17, ITALIA: 17,
  POR: 18, PORTUGAL: 18,
  NED: 19, NETHERLANDS: 19, HOLLAND: 19, HOLANDA: 19,
  BEL: 20, BELGIUM: 20, BELGICA: 20,
  SUI: 21, SWITZERLAND: 21,
  AUT: 22, AUSTRIA: 22,
  CRO: 23, CROATIA: 23, CROACIA: 23,
  SRB: 24, SERBIA: 24,
  POL: 25, POLAND: 25,
  DEN: 26, DENMARK: 26,
  NOR: 27, NORWAY: 27,
  SWE: 28, SWEDEN: 28,
  SCO: 29, SCOTLAND: 29, ESCOCIA: 29,
  WAL: 30, WALES: 30,
  IRL: 31, IRELAND: 31, 'REPUBLIC OF IRELAND': 31,
  NIR: 32, 'NORTHERN IRELAND': 32,
  TUR: 33, TURKEY: 33, TURKIYE: 33, TURQUIA: 33,
  GRE: 34, GREECE: 34, GRECIA: 34,
  RUS: 35, RUSSIA: 35,
  UKR: 36, UKRAINE: 36,
  CZE: 37, 'CZECH REPUBLIC': 37, CZECHIA: 37,
  SVK: 38, SLOVAKIA: 38,
  HUN: 39, HUNGARY: 39,
  ROU: 40, ROMANIA: 40,
  BUL: 41, BULGARIA: 41,
  BIH: 42, 'BOSNIA AND HERZEGOVINA': 42,
  SVN: 43, SLOVENIA: 43,
  ALB: 44, ALBANIA: 44,
  MKD: 45, 'NORTH MACEDONIA': 45,
  MNE: 46, MONTENEGRO: 46,
  KOS: 47, KV: 47, KOSOVO: 47,
  GEO: 48, GEORGIA: 48,
  ARM: 49, ARMENIA: 49,
  FIN: 50, FINLAND: 50,
  ISL: 51, ICELAND: 51,
  MAR: 52, MOROCCO: 52,
  SEN: 53, SENEGAL: 53,
  CIV: 54, 'IVORY COAST': 54, "COTE D'IVOIRE": 54,
  NGA: 55, NIGERIA: 55,
  CMR: 56, CAMEROON: 56,
  GHA: 57, GHANA: 57,
  EGY: 58, EGYPT: 58,
  ALG: 59, ALGERIA: 59,
  TUN: 60, TUNISIA: 60,
  MLI: 61, MALI: 61,
  GUI: 62, GUINEA: 62,
  BFA: 63, 'BURKINA FASO': 63,
  ANG: 64, ANGOLA: 64,
  CPV: 65, 'CAPE VERDE': 65, 'CABO VERDE': 65,
  MOZ: 66, MOZAMBIQUE: 66,
  RSA: 67, 'SOUTH AFRICA': 67,
  COD: 68, 'DR CONGO': 68,
  GAB: 69, GABON: 69,
  JPN: 70, JAPAN: 70, JAPAO: 70,
  KOR: 71, 'SOUTH KOREA': 71,
  IRN: 72, IRAN: 72,
  KSA: 73, 'SAUDI ARABIA': 73, 'ARABIA SAUDITA': 73,
  AUS: 74, AUSTRALIA: 74,
  NZL: 75, 'NEW ZEALAND': 75,
  CRC: 76, 'COSTA RICA': 76,
  PAN: 77, PANAMA: 77,
  JAM: 78, JAMAICA: 78,
  ISR: 79, ISRAEL: 79,
  UZB: 80, UZBEKISTAN: 80,
  KAZ: 81, KAZAKHSTAN: 81,
  BLR: 82, BELARUS: 82,
  LUX: 83, LUXEMBOURG: 83,
  CYP: 84, CYPRUS: 84,
  MLT: 85, MALTA: 85,
  MDA: 86, MOLDOVA: 86,
  EST: 87, ESTONIA: 87,
  LVA: 88, LATVIA: 88,
  LTU: 89, LITHUANIA: 89,
  TOG: 90, TOGO: 90,
  GAM: 91, GAMBIA: 91,
  ZAM: 92, ZAMBIA: 92,
  ZIM: 93, ZIMBABWE: 93,
  GNB: 94, 'GUINEA-BISSAU': 94,
  STP: 95, 'SAO TOME AND PRINCIPE': 95,
  CGO: 96, CONGO: 96,
  BEN: 97, BENIN: 97,
  IRQ: 98, IRAQ: 98,
  QAT: 99, QATAR: 99,
  UAE: 100, 'UNITED ARAB EMIRATES': 100,
  CHN: 101, CHINA: 101,
  HON: 102, HONDURAS: 102,
  HAI: 103, HAITI: 103,
  TRI: 104, 'TRINIDAD AND TOBAGO': 104,
  SUR: 105, SURINAME: 105,
  CUW: 106, CURACAO: 106,
  DOM: 107, 'DOMINICAN REPUBLIC': 107,
};

function resolveNationality(natRaw, clubCountry) {
  if (!natRaw) {
    const fallbackIdx = NAT_CODES[String(clubCountry || 'BRASIL').toUpperCase()] ?? 0;
    return fallbackIdx;
  }
  const clean = natRaw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\[\[|\]\]/g, '')
    .trim()
    .toUpperCase();
  if (clean in NAT_CODES) return NAT_CODES[clean];
  // Match first token if dual nationality like "BRA/ESP"
  const firstToken = clean.split(/[/,|]/)[0]?.trim();
  if (firstToken && firstToken in NAT_CODES) return NAT_CODES[firstToken];
  return NAT_CODES[String(clubCountry || 'BRASIL').toUpperCase()] ?? 0;
}

// Destaques e estrelas curadas 2026 com posição precisa e OVR calibrado
const STAR_OVERRIDES = {
  // Palmeiras
  'palmeiras:carlosmiguel': { pos: 'GOL', ovr: 80, star: true },
  'palmeiras:gustavogomez': { pos: 'ZAG', ovr: 82, star: true },
  'palmeiras:murilo': { pos: 'ZAG', ovr: 80 },
  'palmeiras:brunofuchs': { pos: 'ZAG', ovr: 77 },
  'palmeiras:joaquinpiquerez': { pos: 'LE', ovr: 81, star: true },
  'palmeiras:jefte': { pos: 'LE', ovr: 76 },
  'palmeiras:agustingiay': { pos: 'LD', ovr: 77 },
  'palmeiras:khellven': { pos: 'LD', ovr: 78 },
  'palmeiras:andreaspereira': { pos: 'MC', ovr: 82, star: true },
  'palmeiras:mauricio': { pos: 'MEI', ovr: 79 },
  'palmeiras:marlonfreitas': { pos: 'VOL', ovr: 79 },
  'palmeiras:emilianomartinez': { pos: 'VOL', ovr: 78 },
  'palmeiras:lucasevangelista': { pos: 'MC', ovr: 77 },
  'palmeiras:vitorroque': { pos: 'CA', ovr: 82, star: true },
  'palmeiras:flacolopez': { pos: 'CA', ovr: 81, star: true },
  'palmeiras:paulinho': { pos: 'PE', ovr: 82, star: true },
  'palmeiras:jhonarias': { pos: 'PD', ovr: 82, star: true },
  'palmeiras:felipeanderson': { pos: 'PE', ovr: 79 },
  'palmeiras:ramonsosa': { pos: 'PE', ovr: 79 },
  // Flamengo
  'flamengo:agustinrossi': { pos: 'GOL', ovr: 81, star: true },
  'flamengo:leoortiz': { pos: 'ZAG', ovr: 81, star: true },
  'flamengo:leopereira': { pos: 'ZAG', ovr: 80 },
  'flamengo:vitao': { pos: 'ZAG', ovr: 79 },
  'flamengo:danilo': { pos: 'ZAG', ovr: 80 },
  'flamengo:ayrtonlucas': { pos: 'LE', ovr: 78 },
  'flamengo:alexsandro': { pos: 'LE', ovr: 79 },
  'flamengo:guillermovarela': { pos: 'LD', ovr: 77 },
  'flamengo:emersonroyal': { pos: 'LD', ovr: 79 },
  'flamengo:erickpulgar': { pos: 'VOL', ovr: 79 },
  'flamengo:jorginho': { pos: 'VOL', ovr: 81, star: true },
  'flamengo:saulniguez': { pos: 'MC', ovr: 80 },
  'flamengo:nicolasdelacruz': { pos: 'MC', ovr: 81 },
  'flamengo:giorgiandearrascaeta': { pos: 'MEI', ovr: 84, star: true },
  'flamengo:lucaspaqueta': { pos: 'MEI', ovr: 83, star: true },
  'flamengo:jorgecarrascal': { pos: 'MEI', ovr: 78 },
  'flamengo:pedro': { pos: 'CA', ovr: 83, star: true },
  'flamengo:brunohenrique': { pos: 'PE', ovr: 79 },
  'flamengo:gonzaloplata': { pos: 'PD', ovr: 78 },
  'flamengo:luizaraujo': { pos: 'PD', ovr: 78 },
  'flamengo:samuellino': { pos: 'PE', ovr: 80 },
  // Estrelas Globais 2026
  kylianmbappe: { pos: 'CA', ovr: 92, star: true },
  viniciusjunior: { pos: 'PE', ovr: 91, star: true },
  judebellingham: { pos: 'MEI', ovr: 90, star: true },
  lamineyamal: { pos: 'PD', ovr: 89, star: true },
  'barcelona:pedri': { pos: 'MC', ovr: 88, star: true },
  'barcelona:raphinha': { pos: 'PD', ovr: 87, star: true },
  robertlewandowski: { pos: 'CA', ovr: 87, star: true },
  ousmanedembele: { pos: 'PD', ovr: 88, star: true },
  erlinghaaland: { pos: 'CA', ovr: 91, star: true },
  'manchester_city:rodri': { pos: 'VOL', ovr: 90, star: true },
  bukayosaka: { pos: 'PD', ovr: 88, star: true },
  mohamedsalah: { pos: 'PD', ovr: 89, star: true },
  colepalmer: { pos: 'MEI', ovr: 87, star: true },
  florianwirtz: { pos: 'MEI', ovr: 88, star: true },
  harrykane: { pos: 'CA', ovr: 90, star: true },
  jamalmusiala: { pos: 'MEI', ovr: 88, star: true },
  lautaromartinez: { pos: 'CA', ovr: 89, star: true },
  khvichakvaratskhelia: { pos: 'PE', ovr: 87, star: true },
  'psg:vitinha': { pos: 'MC', ovr: 87, star: true },
  'santos:neymar': { pos: 'MEI', ovr: 84, star: true },
  memphisdepay: { pos: 'CA', ovr: 81, star: true },
  yurialberto: { pos: 'CA', ovr: 79, star: true },
  rodrigogarro: { pos: 'MEI', ovr: 80, star: true },
  'atletico_mg:hulk': { pos: 'CA', ovr: 82, star: true },
  lucasmoura: { pos: 'MEI', ovr: 80, star: true },
  'cruzeiro:mateuspereira': { pos: 'MEI', ovr: 81, star: true },
  gabigol: { pos: 'CA', ovr: 79, star: true },
  'chelsea:estevao': { pos: 'PD', ovr: 83, star: true },
  'real_madrid:endrick': { pos: 'CA', ovr: 81, star: true },
  'lyon:endrick': { pos: 'CA', ovr: 81, star: true },
  cristianoronaldo: { pos: 'CA', ovr: 86, star: true },
};

// Mapeamento direto de títulos de Wikipedia para clubes com possível ambiguidade
const WIKI_TITLE_HINTS = {
  flamengo: 'CR Flamengo',
  palmeiras: 'SE Palmeiras',
  botafogo: 'Botafogo FR',
  sao_paulo: 'São Paulo FC',
  corinthians: 'SC Corinthians Paulista',
  atletico_mg: 'Clube Atlético Mineiro',
  internacional: 'SC Internacional',
  gremio: 'Grêmio FBPA',
  cruzeiro: 'Cruzeiro EC',
  vasco: 'CR Vasco da Gama',
  fluminense: 'Fluminense FC',
  bahia: 'Esporte Clube Bahia',
  fortaleza: 'Fortaleza Esporte Clube',
  athletico_pr: 'Club Athletico Paranaense',
  bragantino: 'Red Bull Bragantino',
  vitoria: 'Esporte Clube Vitória',
  juventude: 'Esporte Clube Juventude',
  criciuma: 'Criciúma Esporte Clube',
  cuiaba: 'Cuiabá Esporte Clube',
  atletico_go: 'Atlético Clube Goianiense',
  novorizontino: 'Grêmio Novorizontino',
  santos: 'Santos FC',
  mirassol: 'Mirassol Futebol Clube',
  sport: 'Sport Club do Recife',
  ceara: 'Ceará Sporting Club',
  coritiba: 'Coritiba Foot Ball Club',
  goias: 'Goiás Esporte Clube',
  america_mg: 'América Futebol Clube (MG)',
  vila_nova: 'Vila Nova Futebol Clube',
  operario_pr: 'Operário Ferroviário Esporte Clube',
  avai: 'Avaí Futebol Clube',
  ponte_preta: 'Associação Atlética Ponte Preta',
  botafogo_sp: 'Botafogo Futebol Clube (SP)',
  crb: 'Clube de Regatas Brasil',
  chapecoense: 'Associação Chapecoense de Futebol',
  amazonas: 'Amazonas Futebol Clube',
  paysandu: 'Paysandu Sport Club',
  brusque: 'Brusque Futebol Clube',
  guarani: 'Guarani FC',
  ituano: 'Ituano FC',
  remo: 'Clube do Remo',
  nautico: 'Clube Náutico Capibaribe',
  figueirense: 'Figueirense FC',
  ferroviaria: 'Associação Ferroviária de Esportes',
  sampaio_correa: 'Sampaio Corrêa Futebol Clube',
  abc_rn: 'ABC Futebol Clube',
  volta_redonda: 'Volta Redonda Futebol Clube',
  athletic_mg: 'Athletic Club (Minas Gerais)',
  ypiranga_rs: 'Ypiranga Futebol Clube (Erechim)',
  londrina: 'Londrina Esporte Clube',
  sao_bernardo: 'São Bernardo Futebol Clube',
  csa: 'Centro Sportivo Alagoano',
  tombense: 'Tombense Futebol Clube',
  caxias: 'Sociedade Esportiva e Recreativa Caxias do Sul',
  confianca: 'Associação Desportiva Confiança',
  botafogo_pb: 'Botafogo Futebol Clube (PB)',
  ferroviario_ce: 'Ferroviário Atlético Clube (CE)',
  floresta: 'Floresta Esporte Clube',
  aparecidense: 'Associação Atlética Aparecidense',
  sao_jose_rs: 'Esporte Clube São José',
  man_city: 'Manchester City F.C.',
  arsenal: 'Arsenal F.C.',
  liverpool: 'Liverpool F.C.',
  chelsea: 'Chelsea F.C.',
  man_united: 'Manchester United F.C.',
  tottenham: 'Tottenham Hotspur F.C.',
  aston_villa: 'Aston Villa F.C.',
  newcastle: 'Newcastle United F.C.',
  brighton: 'Brighton & Hove Albion F.C.',
  west_ham: 'West Ham United F.C.',
  wolves: 'Wolverhampton Wanderers F.C.',
  fulham: 'Fulham F.C.',
  crystal_palace: 'Crystal Palace F.C.',
  brentford: 'Brentford F.C.',
  everton: 'Everton F.C.',
  bournemouth: 'AFC Bournemouth',
  nottingham_forest: 'Nottingham Forest F.C.',
  real_madrid: 'Real Madrid CF',
  barcelona: 'FC Barcelona',
  atletico_madrid: 'Atlético Madrid',
  athletic_bilbao: 'Athletic Bilbao',
  real_sociedad: 'Real Sociedad',
  real_betis: 'Real Betis',
  villarreal: 'Villarreal CF',
  sevilla: 'Sevilla FC',
  valencia: 'Valencia CF',
  girona: 'Girona FC',
  celta_vigo: 'RC Celta de Vigo',
  inter_milan: 'Inter Milan',
  inter: 'Inter Milan',
  ac_milan: 'AC Milan',
  milan: 'AC Milan',
  juventus: 'Juventus FC',
  napoli: 'SSC Napoli',
  atalanta: 'Atalanta BC',
  roma: 'AS Roma',
  lazio: 'SS Lazio',
  fiorentina: 'ACF Fiorentina',
  bologna: 'Bologna FC 1909',
  torino: 'Torino FC',
  bayern: 'FC Bayern Munich',
  bayern_munich: 'FC Bayern Munich',
  dortmund: 'Borussia Dortmund',
  leverkusen: 'Bayer 04 Leverkusen',
  rb_leipzig: 'RB Leipzig',
  stuttgart: 'VfB Stuttgart',
  frankfurt: 'Eintracht Frankfurt',
  psg: 'Paris Saint-Germain F.C.',
  marseille: 'Olympique de Marseille',
  monaco: 'AS Monaco FC',
  lyon: 'Olympique Lyonnais',
  lille: 'LOSC Lille',
  nice: 'OGC Nice',
  lens: 'RC Lens',
  benfica: 'S.L. Benfica',
  porto: 'FC Porto',
  sporting: 'Sporting CP',
  braga: 'S.C. Braga',
  vitoria_sc: 'Vitória S.C.',
  ajax: 'AFC Ajax',
  psv: 'PSV Eindhoven',
  feyenoord: 'Feyenoord',
  az_alkmaar: 'AZ Alkmaar',
  twente: 'FC Twente',
  galatasaray: 'Galatasaray S.K. (football)',
  fenerbahce: 'Fenerbahçe S.K. (football)',
  besiktas: 'Beşiktaş J.K.',
  trabzonspor: 'Trabzonspor',
  al_hilal: 'Al-Hilal SFC',
  al_nassr: 'Al-Nassr FC',
  al_ittihad: 'Al-Ittihad Club (Jeddah)',
  al_ahli: 'Al-Ahli Saudi FC',
  river_plate: 'Club Atlético River Plate',
  boca_juniors: 'Boca Juniors',
  racing: 'Racing Club de Avellaneda',
  independiente: 'Club Atlético Independiente',
  san_lorenzo: 'San Lorenzo de Almagro',
  estudiantes: 'Estudiantes de La Plata',
  celtic: 'Celtic F.C.',
  rangers: 'Rangers F.C.',
  club_brugge: 'Club Brugge KV',
  anderlecht: 'R.S.C. Anderlecht',
  genk: 'K.R.C. Genk',
  union_sg: 'Royale Union Saint-Gilloise',
  gent: 'K.A.A. Gent',
  olympiacos: 'Olympiacos F.C.',
  panathinaikos: 'Panathinaikos F.C.',
  aek_athens: 'AEK Athens F.C.',
  paok: 'PAOK FC',
  aris_thessaloniki: 'Aris Thessaloniki F.C.',
  zenit: 'FC Zenit Saint Petersburg',
  spartak_moscow: 'FC Spartak Moscow',
  cska_moscow: 'PFC CSKA Moscow',
  krasnodar: 'FC Krasnodar',
  dynamo_moscow: 'FC Dynamo Moscow',
  lokomotiv_moscow: 'FC Lokomotiv Moscow',
  rostov: 'FC Rostov',
  rubin_kazan: 'FC Rubin Kazan',
};

function cleanWikiText(raw = '') {
  return String(raw)
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<br\s*\/?>.*$/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{ill\|([^|}]+)(?:\|[^}]*)?\}\}/gi, '$1')
    .replace(/\{\{nowrap\|([^}]+)\}\}/gi, '$1')
    .replace(/\{\{sortname\|([^|}]+)\|([^|}]+)(?:\|[^}]*)?\}\}/gi, '$1 $2')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/''+/g, '')
    .replace(/\([^)]*footballer[^)]*\)/gi, '')
    .replace(/[{}\[\]<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractManager(wikitext = '') {
  const m = wikitext.match(/\|\s*(?:manager|coach|head_coach|treinador)\s*=\s*([^\n]+)/i);
  if (!m) return null;
  let cleaned = cleanWikiText(m[1]);
  cleaned = cleaned.replace(/^(Interim|Caretaker):\s*/i, '').split('/')[0].split(',')[0].trim();
  if (!cleaned || cleaned.length < 3 || cleaned.length > 42 || /^vacant$/i.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function stripHeadingDecorations(rawHeading = '') {
  return String(rawHeading)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidMensFirstTeamPage(title = '', wikitext = '', clubName = '') {
  const badPattern = /\b(women|ladies|femenin[oa]?|femminile|frauen|f[eé]minin[e]?|under-2[13]|under-19|u-?21|u-?23|reserves)\b/i;
  if (badPattern.test(title) && !badPattern.test(clubName)) return false;
  const head = wikitext.slice(0, 1500);
  const clubnameMatch = head.match(/\|\s*(?:clubname|fullname)\s*=\s*([^\n]+)/i);
  if (clubnameMatch && badPattern.test(clubnameMatch[1]) && !badPattern.test(clubName)) return false;
  return true;
}

function extractCurrentSquadWikitext(wikitext = '') {
  const headingRegex = /^(==+)\s*(.*?)\s*\1\s*$/gm;
  const headings = [];
  let m;
  while ((m = headingRegex.exec(wikitext)) !== null) {
    headings.push({
      level: m[1].length,
      text: stripHeadingDecorations(m[2]),
      index: m.index,
      end: m.index + m[0].length,
    });
  }

  let startIdx = headings.findIndex(h =>
    /^(?:Current squad|First[- ]team squad|First team|Current first[- ]team squad|Current first team|First[- ]team players|Current players|Elenco atual)$/i.test(h.text)
  );
  if (startIdx === -1) {
    startIdx = headings.findIndex(h => /^(?:Players|Playing squad|Squad)$/i.test(h.text));
  }

  if (startIdx === -1) return '';

  const startHeading = headings[startIdx];
  let endPos = wikitext.length;
  for (let i = startIdx + 1; i < headings.length; i++) {
    const h = headings[i];
    if (
      h.level <= startHeading.level ||
      /^(?:Out on loan|Loaned out|Other players|Youth|Reserve|Under-|Academy|B team|Reserves|Women|Former|Coaching|Technical|Management|Staff|Notable|Honours|Statistics|References|See also|External)/i.test(h.text)
    ) {
      // Exceção: se startHeading for "== Players ==" e o próximo for "=== First-team squad ===", não parar nele!
      if (startHeading.level === 2 && h.level > 2 && /^(?:First[- ]team|Current squad|Current first)/i.test(h.text)) {
        continue;
      }
      endPos = h.index;
      break;
    }
  }

  return wikitext.slice(startHeading.end, endPos);
}

function parseFsPlayerTemplates(section) {
  const results = [];
  const startRegex = /\{\{(?:[Ff]s2?[_ ]player|[Ff]ootball[_ ]squad[_ ]player)\s*\|/g;
  let m;
  while ((m = startRegex.exec(section)) !== null) {
    // Rastreia profundidade de chaves para capturar templates aninhados como {{ill|...}} ou {{nowrap|...}}
    let depth = 2;
    let posIdx = m.index + m[0].length;
    while (posIdx < section.length && depth > 0) {
      if (section[posIdx] === '{') depth++;
      else if (section[posIdx] === '}') depth--;
      posIdx++;
    }
    const inner = section.slice(m.index + m[0].length, Math.max(m.index + m[0].length, posIdx - 2));
    // Extrai parâmetros key=val ignorando pipes dentro de [[...]] ou {{...}}
    const params = {};
    const posArgs = [];
    let nest = 0;
    let cur = '';
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (ch === '[' || ch === '{') nest++;
      else if (ch === ']' || ch === '}') nest = Math.max(0, nest - 1);
      if (ch === '|' && nest === 0) {
        posArgs.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur) posArgs.push(cur);

    posArgs.forEach((part, idx) => {
      const eqIdx = part.indexOf('=');
      if (eqIdx !== -1) {
        const k = part.slice(0, eqIdx).trim().toLowerCase();
        const v = part.slice(eqIdx + 1).trim();
        params[k] = v;
      } else {
        params[`_${idx}`] = part.trim();
      }
    });

    const rawName = params.name || params.player || params._3 || '';
    const cleanName = cleanWikiText(rawName).replace(/\([^)]*\)$/, '').trim();
    if (!cleanName || cleanName.length < 2 || /vacant|retired|supporters/i.test(cleanName)) continue;

    const rawNo = cleanWikiText(params.no || params.num || params._0 || '');
    const numParsed = parseInt(rawNo, 10);
    const num = Number.isFinite(numParsed) && numParsed >= 1 && numParsed <= 99 ? numParsed : 0;

    const rawPos = (params.pos || params._2 || 'MF').replace(/[^A-Za-z]/g, '').toUpperCase();
    const rawNat = params.nat || params._1 || '';
    results.push({ name: cleanName, number: num, rawPos, rawNat });
  }

  // Fallback PT-BR ({{Futebol/Elenco}} ou {{Jogador de futebol}}) se vazio
  if (results.length === 0) {
    const ptRegex = /\{\{(?:Futebol\/Elenco\/jogador|Jogador de futebol|Fs_player)\s*\|([^}]+)\}\}/gi;
    while ((m = ptRegex.exec(section)) !== null) {
      const parts = m[1].split('|').map(s => s.trim());
      if (parts.length >= 4) {
        const num = parseInt(parts[0], 10) || 0;
        const nat = parts[1];
        const pos = parts[2].toUpperCase();
        const name = cleanWikiText(parts[3]);
        if (name && name.length >= 2) results.push({ name, number: num, rawPos: pos, rawNat: nat });
      }
    }
  }
  return results;
}

async function fetchWikiBatch(host, titles) {
  const url = `https://${host}/w/api.php?action=query&titles=${encodeURIComponent(titles.join('|'))}&prop=revisions&rvprop=content&format=json&rvslots=main&redirects=1`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${host}`);
  const data = await res.json();
  const pages = Object.values(data.query?.pages || {});
  const normalizedMap = new Map();
  (data.query?.normalized || []).forEach(n => normalizedMap.set(n.from, n.to));
  const redirectMap = new Map();
  (data.query?.redirects || []).forEach(r => redirectMap.set(r.from, r.to));

  const byTitle = new Map();
  pages.forEach(p => {
    if (!p.missing && p.revisions?.[0]?.slots?.main?.['*']) {
      byTitle.set(p.title, p.revisions[0].slots.main['*']);
    }
  });

  const resolved = new Map();
  titles.forEach(orig => {
    let t = orig;
    if (normalizedMap.has(t)) t = normalizedMap.get(t);
    if (redirectMap.has(t)) t = redirectMap.get(t);
    if (normalizedMap.has(t)) t = normalizedMap.get(t);
    if (redirectMap.has(t)) t = redirectMap.get(t);
    if (byTitle.has(t)) {
      resolved.set(orig, { title: t, wikitext: byTitle.get(t) });
    }
  });
  return resolved;
}

async function searchWikiTitle(host, query) {
  const url = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&format=json`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.query?.search || []).map(s => s.title);
}

function buildSearchTitleCandidate(club) {
  if (WIKI_TITLE_HINTS[club.id]) return WIKI_TITLE_HINTS[club.id];
  return club.name;
}

function mapPositionForPlayer(rawPos, number, existingIndex, clubPosCounters, playerName, clubId) {
  const nKey = normKey(playerName);
  const starInfo = STAR_OVERRIDES[`${clubId}:${nKey}`] || STAR_OVERRIDES[nKey];
  if (starInfo?.pos) return starInfo.pos;
  const old = existingIndex.get(`${clubId}:${nKey}`) || null;
  if (old?.position) {
    if (rawPos === 'GK' && old.position === 'GOL') return 'GOL';
    if (rawPos === 'DF' && ['ZAG', 'LD', 'LE'].includes(old.position)) return old.position;
    if (rawPos === 'MF' && ['VOL', 'MC', 'MEI', 'ME', 'MD'].includes(old.position)) return old.position;
    if (rawPos === 'FW' && ['CA', 'PE', 'PD'].includes(old.position)) return old.position;
  }

  if (rawPos === 'GK' || rawPos === 'G' || rawPos === 'GOL') return 'GOL';
  if (rawPos === 'DF' || rawPos === 'D' || rawPos === 'ZAG' || rawPos === 'LD' || rawPos === 'LE') {
    if (rawPos === 'ZAG' || rawPos === 'LD' || rawPos === 'LE') return rawPos;
    if (number === 2 || number === 22) return 'LD';
    if (number === 6 || number === 3 || number === 16) return clubPosCounters.leCount++ % 2 === 0 ? 'LE' : 'ZAG';
    const cycle = ['ZAG', 'ZAG', 'LD', 'LE', 'ZAG'];
    const picked = cycle[clubPosCounters.dfIdx++ % cycle.length];
    return picked;
  }
  if (rawPos === 'MF' || rawPos === 'M' || rawPos === 'VOL' || rawPos === 'MC' || rawPos === 'MEI') {
    if (rawPos === 'VOL' || rawPos === 'MC' || rawPos === 'MEI') return rawPos;
    if (number === 5 || number === 14) return 'VOL';
    if (number === 10 || number === 20) return 'MEI';
    const cycle = ['MC', 'VOL', 'MEI', 'MC'];
    return cycle[clubPosCounters.mfIdx++ % cycle.length];
  }
  if (number === 9 || number === 19 || number === 99) return 'CA';
  if (number === 7 || number === 27) return 'PD';
  if (number === 11 || number === 17) return 'PE';
  const cycle = ['CA', 'PE', 'PD'];
  return cycle[clubPosCounters.fwIdx++ % cycle.length];
}

function sectorMatches(rawPos, oldPos) {
  if (!oldPos) return false;
  if (rawPos === 'GK') return oldPos === 'GOL';
  if (rawPos === 'DF') return ['ZAG', 'LD', 'LE'].includes(oldPos);
  if (rawPos === 'MF') return ['VOL', 'MC', 'MEI', 'ME', 'MD'].includes(oldPos);
  if (rawPos === 'FW') return ['CA', 'PE', 'PD'].includes(oldPos);
  return true;
}

function estimateOvrAndMeta(playerName, rawPos, number, idxInSquad, club, existingIndex) {
  const nKey = normKey(playerName);
  const starInfo = STAR_OVERRIDES[`${club.id}:${nKey}`] || STAR_OVERRIDES[nKey];
  const candidateOld = existingIndex.get(`${club.id}:${nKey}`) || null;
  const old = candidateOld && sectorMatches(rawPos, candidateOld.position) ? candidateOld : null;
  const baseByPrestige = { 5: 80, 4: 75, 3: 70, 2: 66, 1: 63 }[club.prestige || 3] || 72;
  const leagueBoost =
    club.leagueId === 'premier_league' || club.leagueId === 'la_liga' ? 2 :
    club.leagueId === 'serie_a_ita' || club.leagueId === 'bundesliga' || club.leagueId === 'ligue_1' ? 1 :
    club.leagueId === 'serie_c' || club.leagueId === 'scottish_premiership' ? -2 : 0;

  let ovr = starInfo?.ovr ?? old?.ovr;
  if (!ovr) {
    const squadTierBonus = (number >= 1 && number <= 11) || idxInSquad < 11 ? 1 : idxInSquad < 20 ? -1 : -3;
    const hashShift = ((nKey.length + idxInSquad * 3) % 5) - 2;
    ovr = Math.min(91, Math.max(58, baseByPrestige + leagueBoost + squadTierBonus + hashShift));
  }

  const age = old?.age || (19 + ((nKey.charCodeAt(0) + idxInSquad * 5) % 13));
  const marketValueEur =
    old?.marketValueEur ||
    Number(Math.max(0.4, (ovr >= 85 ? (ovr - 78) * 10 : ovr >= 78 ? (ovr - 72) * 3 : (ovr - 60) * 0.45)).toFixed(1));
  const isStar = Boolean(starInfo?.star || old?.isStar || ovr >= Math.max(82, baseByPrestige + 3));

  return { ovr: Math.round(ovr), age, marketValueEur, isStar };
}

async function main() {
  const catalog = await loadProjectCatalog();
  const { CLUBS, LEAGUES, SUPPLEMENTAL_LEAGUE_TABLES, CONTINENTAL_ONLY_CLUBS } = catalog;

  // Coleta clubes únicos + constrói índice de atletas existentes
  const clubMap = new Map();
  const existingPlayerIndex = new Map();

  Object.values(CLUBS).forEach(club => {
    if (!club?.id) return;
    clubMap.set(club.id, {
      id: club.id,
      name: club.name,
      shortName: club.shortName,
      country: club.country,
      leagueId: club.leagueId,
      prestige: club.prestige || 3,
      existingCount: club.squad?.length || 0
    });
    (club.squad || []).forEach(p => {
      const k = normKey(p.name);
      if (k) {
        existingPlayerIndex.set(`${club.id}:${k}`, p);
        if (!existingPlayerIndex.has(k)) existingPlayerIndex.set(k, p);
      }
    });
  });

  Object.entries(SUPPLEMENTAL_LEAGUE_TABLES || {}).forEach(([lid, list]) => {
    const meta = LEAGUES[lid];
    if (!meta) return;
    list.forEach(entry => {
      if (!clubMap.has(entry.id) && !CLUBS[entry.name]) {
        clubMap.set(entry.id, {
          id: entry.id,
          name: entry.name,
          shortName: entry.shortName,
          country: meta.country,
          leagueId: lid,
          prestige: entry.prestige || 3,
          existingCount: 0
        });
      }
    });
  });

  (CONTINENTAL_ONLY_CLUBS || []).forEach(entry => {
    if (!clubMap.has(entry.id) && !CLUBS[entry.name]) {
      clubMap.set(entry.id, {
        id: entry.id,
        name: entry.name,
        shortName: entry.shortName,
        country: entry.country,
        leagueId: `continental_${entry.tournament}`,
        prestige: entry.prestige || 3,
        existingCount: 0
      });
    }
  });

  const allClubs = Array.from(clubMap.values());
  console.log(`Clubes totais a processar: ${allClubs.length}`);

  const extractedByClub = new Map(); // clubId -> { coach, rawPlayers }
  const unmatchedClubs = [];

  // Passada 1: Batch direta na en.wikipedia.org
  const titleToClubs = new Map();
  const batchTitles = [];
  allClubs.forEach(club => {
    const candTitle = buildSearchTitleCandidate(club);
    if (!titleToClubs.has(candTitle)) {
      titleToClubs.set(candTitle, []);
      batchTitles.push(candTitle);
    }
    titleToClubs.get(candTitle).push(club);
  });

  for (let i = 0; i < batchTitles.length; i += 20) {
    const slice = batchTitles.slice(i, i + 20);
    try {
      const resMap = await fetchWikiBatch('en.wikipedia.org', slice);
      slice.forEach(t => {
        const page = resMap.get(t);
        const clubsForT = titleToClubs.get(t) || [];
        if (page) {
          const sec = extractCurrentSquadWikitext(page.wikitext);
          const players = parseFsPlayerTemplates(sec);
          const coach = extractManager(page.wikitext);
          clubsForT.forEach(c => {
            if (players.length >= 11 && isValidMensFirstTeamPage(page.title, page.wikitext, c.name)) {
              extractedByClub.set(c.id, { coach, rawPlayers: players });
            } else {
              unmatchedClubs.push(c);
            }
          });
        } else {
          clubsForT.forEach(c => unmatchedClubs.push(c));
        }
      });
    } catch (e) {
      console.warn('Batch err:', e.message);
      slice.forEach(t => (titleToClubs.get(t) || []).forEach(c => unmatchedClubs.push(c)));
    }
    if ((i / 20) % 5 === 4) console.log(`Passada 1: ${Math.min(i + 20, batchTitles.length)}/${batchTitles.length} títulos verificados (sucesso até agora: ${extractedByClub.size})`);
    await sleep(120);
  }

  console.log(`Passada 1 concluída: ${extractedByClub.size}/${allClubs.length} clubes com elenco real. Restantes para Passada 2 (busca): ${unmatchedClubs.length}`);

  // Passada 2: Search + Fetch para clubes sem match direto (prioriza clubes de ligas jogáveis)
  const searchCandidates = [];
  for (let i = 0; i < unmatchedClubs.length; i++) {
    const club = unmatchedClubs[i];
    if (extractedByClub.has(club.id)) continue;
    try {
      const q = `${club.name} football club`;
      const titles = await searchWikiTitle('en.wikipedia.org', q);
      if (titles.length > 0) {
        searchCandidates.push({ club, titles });
      }
    } catch {}
    if (i % 20 === 19) {
      await sleep(120);
    }
  }

  for (let i = 0; i < searchCandidates.length; i += 10) {
    const chunk = searchCandidates.slice(i, i + 10);
    const flatTitles = Array.from(new Set(chunk.flatMap(x => x.titles))).slice(0, 20);
    if (flatTitles.length === 0) continue;
    try {
      const resMap = await fetchWikiBatch('en.wikipedia.org', flatTitles);
      chunk.forEach(({ club, titles }) => {
        if (extractedByClub.has(club.id)) return;
        for (const t of titles) {
          const page = resMap.get(t);
          if (!page || !isValidMensFirstTeamPage(page.title, page.wikitext, club.name)) continue;
          const sec = extractCurrentSquadWikitext(page.wikitext);
          const players = parseFsPlayerTemplates(sec);
          if (players.length >= 11) {
            const coach = extractManager(page.wikitext);
            extractedByClub.set(club.id, { coach, rawPlayers: players });
            break;
          }
        }
      });
    } catch {}
    await sleep(120);
  }

  console.log(`Passada 2 concluída: ${extractedByClub.size}/${allClubs.length} clubes com elenco real.`);

  // Monta objeto compacto final
  const squadsOut = {};
  let totalPlayers = 0;

  allClubs.forEach(club => {
    const found = extractedByClub.get(club.id);
    if (!found || found.rawPlayers.length < 11) return;

    const dedup = new Map();
    found.rawPlayers.forEach(rp => {
      const k = normKey(rp.name);
      if (k && !dedup.has(k)) dedup.set(k, rp);
    });

    const uniquePlayers = Array.from(dedup.values()).slice(0, 34);
    const counters = { dfIdx: 0, leCount: 0, mfIdx: 0, fwIdx: 0 };

    const tuples = uniquePlayers.map((rp, idx) => {
      const pos = mapPositionForPlayer(rp.rawPos, rp.number, existingPlayerIndex, counters, rp.name, club.id);
      const natIdx = resolveNationality(rp.rawNat, club.country);
      const { ovr, age, marketValueEur, isStar } = estimateOvrAndMeta(
        rp.name,
        rp.rawPos,
        rp.number,
        idx,
        club,
        existingPlayerIndex
      );
      return isStar
        ? [rp.name, pos, ovr, age, natIdx, marketValueEur, rp.number, 1]
        : [rp.name, pos, ovr, age, natIdx, marketValueEur, rp.number];
    });

    squadsOut[club.id] = {
      ...(found.coach ? { c: found.coach } : {}),
      s: tuples
    };
    totalPlayers += tuples.length;
  });

  const tsContent = `// Gerado automaticamente via Wikipedia API em ${new Date().toISOString().slice(0, 10)}
// Clubes cobertos com plantel completo 2026: ${Object.keys(squadsOut).length} | Atletas: ${totalPlayers}
import { Club, Position, RealPlayer } from '../types';

export const SQUAD_NATS: [string, string][] = ${JSON.stringify(NAT_LIST)};

// Tupla: [name, pos, ovr, age, natIdx, marketValueEur, number, isStar?]
type SquadPlayerTuple = [string, Position, number, number, number, number, number, 1?];

export interface CompactRealClubSquad2026 {
  c?: string;
  s: SquadPlayerTuple[];
}

export const REAL_SQUADS_2026: Record<string, CompactRealClubSquad2026> = ${JSON.stringify(squadsOut)};

export function applyRealSquad2026ToClub(club: Club): Club {
  const entry = REAL_SQUADS_2026[club.id];
  if (!entry || !Array.isArray(entry.s) || entry.s.length < 11) {
    return club;
  }

  if (entry.c) {
    club.coachName = entry.c;
  }

  club.squad = entry.s.map((t, idx): RealPlayer => {
    const natPair = SQUAD_NATS[t[4]] || ['Brasil', '🇧🇷'];
    return {
      id: \`\${club.id}_26_\${idx + 1}\`,
      name: t[0],
      position: t[1],
      ovr: t[2],
      age: t[3],
      nationality: natPair[0],
      flag: natPair[1],
      marketValueEur: t[5],
      ...(t[6] > 0 ? { number: t[6] } : {}),
      ...(t[7] === 1 ? { isStar: true } : {})
    };
  });

  return club;
}
`;

  fs.writeFileSync(OUTPUT_FILE, tsContent, 'utf8');
  console.log(`Gerado ${OUTPUT_FILE}: ${Object.keys(squadsOut).length} clubes, ${totalPlayers} jogadores (${(Buffer.byteLength(tsContent) / 1024).toFixed(1)} KB).`);

  ['palmeiras', 'flamengo', 'corinthians', 'novorizontino', 'real_madrid', 'barcelona', 'man_city', 'arsenal'].forEach(cid => {
    const e = squadsOut[cid];
    if (e) {
      console.log(`  [${cid}] Téc: ${e.c || '-'} | Jogadores: ${e.s.length} | Exemplos: ${e.s.slice(0, 6).map(x => `${x[0]}(${x[1]})`).join(', ')}`);
    } else {
      console.log(`  [${cid}] NÃO ENCONTRADO`);
    }
  });
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
