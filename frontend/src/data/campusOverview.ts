/**
 * TEDU campus overview data (all 10 buildings, from the 491 prototype & official wayfinding maps).
 * D Block has the live indoor floor plans & A* routing; other blocks show directory highlights
 * so students can orient themselves across the whole campus.
 */
export interface CampusBuilding {
  id: string;
  name: string;
  nameTr: string;
  color: string;
  desc: string;
  descTr: string;
  highlights: string[];
  highlightsTr: string[];
  /** Approximate schematic rectangle on the 420x300 campus map SVG */
  svg: { x: number; y: number; w: number; h: number };
  indoorMap: boolean;
  floorsCount?: number;
}

export const CAMPUS_BUILDINGS: CampusBuilding[] = [
  {
    id: 'D',
    name: 'D Block',
    nameTr: 'D Blok',
    color: '#ef4444',
    desc: 'Architecture, Education & Engineering Faculties',
    descTr: 'Mimarlık, Eğitim ve Mühendislik Fakülteleri',
    highlights: ['Amphitheatres D026–D032', 'Classrooms & Studios', 'Cafeteria', 'Faculty Offices'],
    highlightsTr: ['D026–D032 Amfileri', 'Sınıflar ve Stüdyolar', 'Kafeterya', 'Öğretim Üyesi Ofisleri'],
    svg: { x: 30, y: 110, w: 90, h: 110 },
    indoorMap: true,
    floorsCount: 7,
  },
  {
    id: 'A',
    name: 'A Block',
    nameTr: 'A Blok',
    color: '#3b82f6',
    desc: 'Student Affairs, Arts & Sciences, Computer Labs',
    descTr: 'Öğrenci İşleri, Fen-Edebiyat Fakültesi, Bilgisayar Labları',
    highlights: ['Student Affairs (A012)', 'Career Center (A003)', 'International Programs (A011)', 'CS Software Lab (A211)'],
    highlightsTr: ['Öğrenci İşleri (A012)', 'Kariyer Merkezi (A003)', 'Uluslararası Programlar (A011)', 'Yazılım Laboratuvarı (A211)'],
    svg: { x: 285, y: 60, w: 60, h: 130 },
    indoorMap: false,
  },
  {
    id: 'B',
    name: 'B Block',
    nameTr: 'B Blok',
    color: '#8b5cf6',
    desc: 'Ayşe Ilıcak Library, Cafeteria, Arts & Sciences',
    descTr: 'Ayşe Ilıcak Kütüphanesi, Yemekhane, Fen-Edebiyat',
    highlights: ['Ayşe Ilıcak Library (B-1)', 'Refectory / Cafeteria (B000)', 'Health Center', 'Psychology Labs'],
    highlightsTr: ['Ayşe Ilıcak Kütüphanesi (B-1)', 'Yemekhane / Kafeterya (B000)', 'Sağlık Merkezi', 'Psikoloji Labları'],
    svg: { x: 285, y: 200, w: 60, h: 80 },
    indoorMap: false,
  },
  {
    id: 'C',
    name: 'C Block',
    nameTr: 'C Blok',
    color: '#f59e0b',
    desc: 'Multi-Purpose Hall, Art Passage, Grass Amphi',
    descTr: 'Çok Amaçlı Salon, Sanat Pasajı, Çim Amfi',
    highlights: ['Multi-Purpose Hall', 'TEDU Art Passage', 'VIP Lounge', 'Grass Amphi'],
    highlightsTr: ['Çok Amaçlı Salon', 'TEDÜ Sanat Pasajı', 'VIP Salon', 'Çim Amfi'],
    svg: { x: 140, y: 130, w: 60, h: 60 },
    indoorMap: false,
  },
  {
    id: 'E',
    name: 'E Block',
    nameTr: 'E Blok',
    color: '#06b6d4',
    desc: 'Sports Center, Swimming Pool, Research & Innovation',
    descTr: 'Spor Merkezi, Yüzme Havuzu, Araştırma ve İnovasyon',
    highlights: ['Rüştü Yüce Sports Hall', 'Swimming Pool (E-1)', 'Fitness Center (E1)', 'RTID Directorate'],
    highlightsTr: ['Rüştü Yüce Spor Salonu', 'Yüzme Havuzu (E-1)', 'Fitness Merkezi (E1)', 'ATİD Direktörlüğü'],
    svg: { x: 215, y: 200, w: 70, h: 70 },
    indoorMap: false,
  },
  {
    id: 'F',
    name: 'F Block',
    nameTr: 'F Blok',
    color: '#10b981',
    desc: 'Economics & Administrative Sciences, Health Center',
    descTr: 'İktisadi ve İdari Bilimler Fakültesi, Sağlık Merkezi',
    highlights: ['Health Center & Doctor Room', 'Classrooms F012–F219', 'Psychological Counseling Labs'],
    highlightsTr: ['Sağlık Merkezi ve Doktor Odası', 'F012–F219 Derslikleri', 'PDR Laboratuvarları'],
    svg: { x: 30, y: 230, w: 70, h: 50 },
    indoorMap: false,
  },
  {
    id: 'G',
    name: 'G Block',
    nameTr: 'G Blok',
    color: '#f97316',
    desc: 'Printing Center, Cafeteria, Graduate Programs',
    descTr: 'Baskı Merkezi, Kafeterya, Lisansüstü Programlar',
    highlights: ['Printing Center', 'Cafeteria', 'Graduate Programs Institute', 'STAM Research Center'],
    highlightsTr: ['Baskı Merkezi', 'Kafeterya', 'Lisansüstü Programlar Enstitüsü', 'STAM Araştırma Merkezi'],
    svg: { x: 140, y: 80, w: 60, h: 40 },
    indoorMap: false,
  },
  {
    id: 'H',
    name: 'H Block',
    nameTr: 'H Blok',
    color: '#ec4899',
    desc: 'Center for Teaching & Learning, Engineering Labs',
    descTr: 'Öğretme ve Öğrenme Merkezi, Mühendislik Labları',
    highlights: ['Center for Teaching & Learning', 'Materials & Geotechnical Labs', 'Baby Care Room'],
    highlightsTr: ['Öğretme ve Öğrenme Merkezi (CTL)', 'Malzeme ve Geoteknik Labları', 'Bebek Bakım Odası'],
    svg: { x: 215, y: 110, w: 55, h: 80 },
    indoorMap: false,
  },
  {
    id: 'K',
    name: 'K Block',
    nameTr: 'K Blok',
    color: '#22c55e',
    desc: 'Ahmet Ersan Conference Hall & Art Hall',
    descTr: 'Ahmet Ersan Konferans Salonu ve Sanat Salonu',
    highlights: ['Ahmet Ersan Conference Hall', 'Amphitheatre', 'Filiz Akın Art Hall'],
    highlightsTr: ['Ahmet Ersan Konferans Salonu', 'Amfi', 'Filiz Akın Sanat Salonu'],
    svg: { x: 355, y: 60, w: 50, h: 80 },
    indoorMap: false,
  },
  {
    id: 'R',
    name: 'Rectorate',
    nameTr: 'Rektörlük',
    color: '#64748b',
    desc: "Rector's Office, Vice Rectors, Board of Trustees",
    descTr: 'Rektörlük Makamı, Rektör Yardımcıları, Mütevelli Heyeti',
    highlights: ['Office of the Rector', 'Vice Rectorate', 'Board of Trustees Room'],
    highlightsTr: ['Rektörlük Makamı', 'Rektör Yardımcılığı', 'Mütevelli Heyeti Salonu'],
    svg: { x: 345, y: 150, w: 50, h: 50 },
    indoorMap: false,
  },
];
