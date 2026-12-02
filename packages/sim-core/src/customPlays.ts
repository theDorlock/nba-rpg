import type { CustomPlay, CustomPlayStep, DefenseScheme, PlayCategory } from './types';

type PtTuple = [number, number];
type StepInput = {
  duration?: number;
  phaseLabel: string;
  positions: [PtTuple, PtTuple, PtTuple, PtTuple, PtTuple];
  ballSlot: number;
  screenerSlot?: number | null;
  screenerSlots?: number[];
};

function mkPlay(
  id: string,
  name: string,
  category: PlayCategory,
  description: string,
  counters: DefenseScheme[],
  shooterSlot: number,
  steps: [StepInput, StepInput, StepInput],
): CustomPlay {
  const defaultDurs = [1.2, 1.45, 1.3];
  return {
    id,
    name,
    category,
    description,
    counters,
    shooterSlot,
    isBuiltIn: true,
    steps: steps.map((s, idx): CustomPlayStep => {
      const slots =
        s.screenerSlots && s.screenerSlots.length > 0
          ? s.screenerSlots
          : s.screenerSlot !== undefined && s.screenerSlot !== null
            ? [s.screenerSlot]
            : undefined;
      return {
        duration: s.duration ?? defaultDurs[idx],
        phaseLabel: s.phaseLabel,
        coords: s.positions.map(([x, y]) => ({ x, y })) as CustomPlayStep['coords'],
        ballSlot: s.ballSlot,
        screenerSlot: slots?.[0],
        screenerSlots: slots,
      };
    }),
  };
}

/**
 * 32 Coach-Verified Real NBA Playbook Sets (canonical attacking-RIGHT coords: x 50..92, y 3.5..46.5).
 * Organized into 4 authentic NBA coaching families:
 *  - PnR & Ball-Screen (8)
 *  - Şutör & Hareketli (8)
 *  - Alan Kırıcı & Sistem (8)
 *  - ATO & Son Top (8)
 * Callable live during any match, out of a Timeout (ATO), executed by AI coaches, or remixed in the Touch Playbook Editor!
 */
export const BUILTIN_CUSTOM_PLAYS: CustomPlay[] = [
  // =========================================================================
  // 1. PnR & BALL-SCREEN (8 Sets)
  // =========================================================================
  mkPlay(
    'builtin-spain-pnr',
    'Spain PnR (Arka Perde)',
    'PnR & Ball-Screen',
    'Merkez perdesinde devrilen uzunun savunmacısına arka perde (back screen) koyarak drop ve adam adama savunmayı dağıtır.',
    ['drop', 'man'],
    4,
    [
      {
        phaseLabel: 'Spain Stack Yerleşim',
        positions: [
          [57, 25],
          [77, 25],
          [87.5, 3.5],
          [87.5, 46.5],
          [65, 25],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Merkez PnR + Arka Perde',
        positions: [
          [67, 17],
          [75, 25],
          [87.5, 3.5],
          [87.5, 46.5],
          [68, 24],
        ],
        ballSlot: 0,
        screenerSlots: [1, 4],
      },
      {
        phaseLabel: 'Arka Perde Sonrası Lob!',
        positions: [
          [74, 14],
          [75, 26],
          [87.5, 3.5],
          [87.5, 46.5],
          [85.5, 25],
        ],
        ballSlot: 4,
        screenerSlots: [1],
      },
    ],
  ),

  mkPlay(
    'builtin-double-drag',
    'Double Drag (Çift Geçiş Perdesi)',
    'PnR & Ball-Screen',
    'Erken hücumda arka arkaya kurulan iki perdeyle savunmayı yerleşmeden yakalar; press ve drop savunmayı bozar.',
    ['press', 'drop', 'man'],
    0,
    [
      {
        phaseLabel: 'Erken Geçiş (77 Çift Drag)',
        positions: [
          [52, 16],
          [86, 3.5],
          [86, 46.5],
          [60, 20],
          [66, 25],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Çift Drag + Pop/Roll',
        positions: [
          [65, 20],
          [87.5, 3.5],
          [87.5, 46.5],
          [58, 13],
          [70, 24],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Merkez İniş & Floater',
        positions: [
          [80, 25],
          [87.5, 3.5],
          [87.5, 46.5],
          [64, 11],
          [85.5, 31],
        ],
        ballSlot: 0,
      },
    ],
  ),

  mkPlay(
    'builtin-ram-pnr',
    'Ram Screen PnR (Perdeciye Perde)',
    'PnR & Ball-Screen',
    'Top perdesi öncesi uzunun savunmacısına topsuz pin-down perde kurarak switch savunmasını geciktirir ve boş orta mesafe açar.',
    ['switch', 'man'],
    0,
    [
      {
        phaseLabel: 'Ram Pin-Down Hazırlığı',
        positions: [
          [59, 15],
          [87.5, 3.5],
          [87.5, 46.5],
          [75, 29],
          [83, 32],
        ],
        ballSlot: 0,
        screenerSlot: 3,
      },
      {
        phaseLabel: 'Ram Çıkışı & Top Perdesi',
        positions: [
          [62, 16],
          [87.5, 3.5],
          [87.5, 46.5],
          [71, 40],
          [66, 21],
        ],
        ballSlot: 0,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'Geciken Switch’e Orta Mesafe',
        positions: [
          [75, 21],
          [87.5, 3.5],
          [87.5, 46.5],
          [69, 41],
          [83, 27],
        ],
        ballSlot: 0,
      },
    ],
  ),

  mkPlay(
    'builtin-empty-side-pnr',
    'Empty Side PnR (Boş Köşe PnR)',
    'PnR & Ball-Screen',
    'Güçlü taraf köşesini tamamen boşaltarak yardım (tag) savunmacısını ortadan kaldırır ve pota altı devrilmesi üretir.',
    ['man', 'drop', 'zone_23'],
    4,
    [
      {
        phaseLabel: 'Boş Köşe Yerleşimi',
        positions: [
          [68, 9],
          [64, 28],
          [71, 42],
          [87.5, 46.5],
          [74.5, 19],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Boş Tarafta Yan Perde',
        positions: [
          [72, 11],
          [64, 29],
          [71, 42],
          [87.5, 46.5],
          [74, 17],
        ],
        ballSlot: 0,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'Yardımsız Pota Altı Devrilmesi',
        positions: [
          [77, 19],
          [64, 30],
          [71, 42],
          [87.5, 46.5],
          [85.5, 22],
        ],
        ballSlot: 4,
      },
    ],
  ),

  mkPlay(
    'builtin-pistol-21',
    'Pistol / 21 Action (Kanat Handoff PnR)',
    'PnR & Ball-Screen',
    'Kanatta elden teslim (handoff/keep) sonrası anında yan perdeye akarak adam adama, press ve alan savunmasını zayıf köşeden çözer.',
    ['man', 'press', 'zone_23'],
    2,
    [
      {
        phaseLabel: '21 Kanat Akışı',
        positions: [
          [59, 14],
          [68, 9],
          [87.5, 46.5],
          [69, 41],
          [74.5, 20],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Pistol Keep & Yan PnR',
        positions: [
          [85, 4.5],
          [70, 11],
          [87.5, 46.5],
          [66, 36],
          [74, 17],
        ],
        ballSlot: 1,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'Zayıf Köşeye Skip Üçlük',
        positions: [
          [87.5, 3.5],
          [78, 22],
          [87.5, 46.5],
          [65, 34],
          [85, 24],
        ],
        ballSlot: 2,
      },
    ],
  ),

  mkPlay(
    'builtin-ghost-screen',
    'Ghost Screen (Hayalet Perde)',
    'PnR & Ball-Screen',
    'Şutörün temas kurmadan perdeyi sahteleyip yay gerisine açılmasıyla switch ve drop savunmada iletişim hatası yaratır.',
    ['switch', 'drop'],
    1,
    [
      {
        phaseLabel: 'Guard-Guard Yayılım',
        positions: [
          [59, 18],
          [70, 8],
          [87.5, 3.5],
          [87.5, 46.5],
          [84, 33],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Hayalet Perde (Slip & Pop)',
        positions: [
          [66, 22],
          [62, 14],
          [87.5, 3.5],
          [87.5, 46.5],
          [84, 33],
        ],
        ballSlot: 0,
        screenerSlot: 1,
      },
      {
        phaseLabel: 'Yay Gerisine Pop Üçlüğü',
        positions: [
          [77, 25],
          [64, 15],
          [87.5, 3.5],
          [87.5, 46.5],
          [85, 32],
        ],
        ballSlot: 1,
      },
    ],
  ),

  mkPlay(
    'builtin-horns-twist',
    'Horns Twist (Çift Dirsek Ters Perde)',
    'PnR & Ball-Screen',
    'İki dirsekteki uzunların yön değiştiren arka arkaya perdeleriyle savunma iletişimini bozar, switch ve drop düzenlerini kırar.',
    ['switch', 'drop', 'man'],
    3,
    [
      {
        phaseLabel: 'Klasik Horns (Dirsekler)',
        positions: [
          [59, 25],
          [87.5, 3.5],
          [87.5, 46.5],
          [74.5, 31],
          [74.5, 19],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'İlk Perde & Twist Yön Değişimi',
        positions: [
          [66, 20],
          [87.5, 3.5],
          [87.5, 46.5],
          [70, 27],
          [72, 17],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Twist Sonrası Dirsek Orta Mesafe',
        positions: [
          [72, 35],
          [87.5, 3.5],
          [87.5, 46.5],
          [76, 27],
          [84, 19],
        ],
        ballSlot: 3,
      },
    ],
  ),

  mkPlay(
    'builtin-spread-pnr-shake',
    'Spread PnR (Yayılım & Shake-Up)',
    'PnR & Ball-Screen',
    '4-out 1-in yüksek top perdesinde zayıf köşe şutörünün kanada yükselmesiyle (shake-up) drop ve alan savunmasında boş üçlük açar.',
    ['drop', 'zone_23', 'man'],
    1,
    [
      {
        phaseLabel: '4-Out 1-In Spread',
        positions: [
          [59, 25],
          [87.5, 46.5],
          [70, 42],
          [87.5, 3.5],
          [66, 23],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Yüksek PnR & Zayıf Taraf Shake-Up',
        positions: [
          [69, 17],
          [78, 44],
          [64, 36],
          [87.5, 3.5],
          [69, 24],
        ],
        ballSlot: 0,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'Shake-Up 45° Kanat Üçlüğü',
        positions: [
          [77, 16],
          [70, 42],
          [63, 32],
          [87.5, 3.5],
          [85, 25],
        ],
        ballSlot: 1,
      },
    ],
  ),

  // =========================================================================
  // 2. ŞUTÖR & HAREKETLİ HÜCUM (8 Sets)
  // =========================================================================
  mkPlay(
    'builtin-floppy',
    'Floppy (Çift Taraflı Şutör Perdesi)',
    'Şutör & Hareketli',
    'Pota altındaki şutöre solda tekli, sağda çiftli perde seçeneği sunarak adam adama takibi ve drop savunmayı kırıp kanat üçlüğü yaratır.',
    ['man', 'drop'],
    1,
    [
      {
        phaseLabel: 'Floppy Dizilişi (Sol Tekli / Sağ Çiftli)',
        positions: [
          [61, 25],
          [86, 25],
          [77, 36],
          [81, 18],
          [83, 31],
        ],
        ballSlot: 0,
        screenerSlots: [2, 3, 4],
      },
      {
        phaseLabel: 'Çiftli Perdeden Sağ Kanata Çıkış',
        positions: [
          [63, 31],
          [79, 40],
          [75, 34],
          [85, 8],
          [82, 31],
        ],
        ballSlot: 0,
        screenerSlots: [2, 4],
      },
      {
        phaseLabel: 'Kanattan Catch & Shoot Üçlük',
        positions: [
          [63, 27],
          [70, 42],
          [73, 27],
          [87, 4],
          [84, 28],
        ],
        ballSlot: 1,
      },
    ],
  ),

  mkPlay(
    'builtin-elevator-doors',
    'Asansör Kapısı (Elevator Doors)',
    'Şutör & Hareketli',
    'Şutör dirseklerdeki iki uzunun arasından dikey sprintle çıkarken kapılar kapanır, takipçi kilitlenir ve tepede bomboş üçlük açılır.',
    ['man', 'press'],
    1,
    [
      {
        phaseLabel: 'Dirseklerde Çift Uzun Dizilişi',
        positions: [
          [66, 10],
          [86, 25],
          [87, 46],
          [74.5, 19],
          [74.5, 31],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Ortadan Sprint & Kapılar Kapanıyor',
        positions: [
          [66, 12],
          [70, 25],
          [87, 46],
          [75.5, 22],
          [75.5, 28],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Tepeden Açık Catch & Shoot 3!',
        positions: [
          [68, 10],
          [63.5, 25],
          [87.5, 46.5],
          [76, 22],
          [76, 28],
        ],
        ballSlot: 1,
        screenerSlots: [3, 4],
      },
    ],
  ),

  mkPlay(
    'builtin-warriors-split',
    'Warriors Post Split (Dirsek Split)',
    'Şutör & Hareketli',
    'Dirsekteki pasör uzuna indirilen top sonrası PG-SG arasındaki topsuz split perdeyle switch savunmayı bozup flare üçlüğü çıkarır.',
    ['man', 'switch'],
    0,
    [
      {
        phaseLabel: 'Post Girişi & Split Hazırlığı',
        positions: [
          [66, 36],
          [85, 45],
          [68, 9],
          [86, 6],
          [76, 33],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Postta Top & PG-SG Split Perdesi',
        positions: [
          [68, 34],
          [72, 39],
          [66, 10],
          [86, 5],
          [77, 32],
        ],
        ballSlot: 4,
        screenerSlot: 1,
      },
      {
        phaseLabel: 'Flare Üçlük / Arka Kapı Okuması',
        positions: [
          [64, 30],
          [83, 35],
          [68, 8],
          [87, 4.5],
          [77, 31],
        ],
        ballSlot: 0,
      },
    ],
  ),

  mkPlay(
    'builtin-chicago-zoom',
    'Chicago / Zoom (Pin-Down + DHO)',
    'Şutör & Hareketli',
    'Köşeden pin-down perdesiyle hız kazanan şutör kanatta uzunla anında DHO yapar; drop ve adam adama savunmayı arkada bırakır.',
    ['drop', 'man'],
    1,
    [
      {
        phaseLabel: 'Pin-Down & DHO Kurulumu',
        positions: [
          [62, 22],
          [87, 46],
          [86, 5],
          [82, 36],
          [69, 39],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Pin-Down Perdesi & Hızlı DHO',
        positions: [
          [67, 10],
          [77, 43],
          [87, 4],
          [80, 37],
          [70, 39],
        ],
        ballSlot: 4,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'DHO Çıkışı Ritmik Üçlük',
        positions: [
          [68, 9],
          [65, 34],
          [87, 4],
          [86, 45],
          [71, 36],
        ],
        ballSlot: 1,
        screenerSlots: [4],
      },
    ],
  ),

  mkPlay(
    'builtin-iverson-flare',
    'Iverson Kesmesi → Flare Üçlük',
    'Şutör & Hareketli',
    'Guardın iki dirsekteki yüksek perdelerin üstünden yatay keserek kanada geçmesi ve flare perdesiyle baskı ve 2-3 alanı kırmasıdır.',
    ['man', 'zone_23', 'press'],
    1,
    [
      {
        phaseLabel: 'Horns Dirsek & Iverson Hazırlığı',
        positions: [
          [61, 25],
          [70, 8],
          [87, 46],
          [74.5, 19],
          [74.5, 31],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Çift Dirsek Üstünden Iverson Katı',
        positions: [
          [63, 17],
          [70, 26],
          [87, 46],
          [75, 19],
          [75, 31],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Kanatta Flare Perdesi & Üçlük',
        positions: [
          [63, 18],
          [69, 42],
          [87, 46],
          [83, 21],
          [74, 35],
        ],
        ballSlot: 1,
        screenerSlots: [4],
      },
    ],
  ),

  mkPlay(
    'builtin-hammer',
    'Çekiç Perdesi (Hammer Action)',
    'Şutör & Hareketli',
    'Dip çizgi penetresi zayıf taraf yardımını çekerken, zayıf taraftaki uzunun hammer perdesiyle ters köşede tamamen boş üçlük üretir.',
    ['man', 'drop', 'zone_23'],
    2,
    [
      {
        phaseLabel: 'Kanat İzolasyonu & Zayıf Taraf',
        positions: [
          [69, 9],
          [63, 25],
          [73, 42],
          [83, 33],
          [77, 18],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Dip Çizgi Penetresi & Hammer Perde',
        positions: [
          [84, 9],
          [63, 22],
          [80, 45],
          [83, 39],
          [74, 19],
        ],
        ballSlot: 0,
        screenerSlots: [3],
      },
      {
        phaseLabel: 'Ters Köşeye Pas & Boş Köşe 3!',
        positions: [
          [86, 13],
          [63, 23],
          [87.5, 46.5],
          [84, 39],
          [75, 20],
        ],
        ballSlot: 2,
      },
    ],
  ),

  mkPlay(
    'builtin-sts',
    'STS (Perdeleyene Perde)',
    'Şutör & Hareketli',
    'Uzuna çapraz perde yapan oyuncuya anında dikey pin-down kurarak adam değişimini bozar, şutöre temiz kanat üçlüğü açar.',
    ['man', 'switch'],
    2,
    [
      {
        phaseLabel: 'STS Başlangıç Dizilişi',
        positions: [
          [66, 37],
          [87, 46],
          [84, 26],
          [74.5, 19],
          [84, 18],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Çapraz Perde → Anında Pin-Down',
        positions: [
          [63, 29],
          [87, 46],
          [81, 22],
          [75, 16],
          [84, 32],
        ],
        ballSlot: 0,
        screenerSlots: [2, 3],
      },
      {
        phaseLabel: 'Pin-Down Çıkışı Şutör Üçlüğü',
        positions: [
          [63, 26],
          [87, 46],
          [69, 9],
          [78, 20],
          [84, 31],
        ],
        ballSlot: 2,
      },
    ],
  ),

  mkPlay(
    'builtin-double-stagger',
    'Double Stagger (Çift Kademeli)',
    'Şutör & Hareketli',
    'Topsuz tarafta iki uzunun kurduğu kademeli çift perdeden kıvrılarak çıkan şutör, takipçiyi düşürüp açık kanat üçlüğü bulur.',
    ['man', 'zone_23', 'switch'],
    1,
    [
      {
        phaseLabel: 'Zayıf Taraf Çift Kademeli',
        positions: [
          [67, 11],
          [87, 46],
          [87, 4.5],
          [74, 29],
          [82, 35],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Kademeli İki Perdeden Çıkış',
        positions: [
          [62, 20],
          [76, 40],
          [87, 4.5],
          [73, 33],
          [82, 36],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Stagger Çıkışı Catch & Shoot 3!',
        positions: [
          [62, 18],
          [69, 41],
          [87, 4.5],
          [74, 28],
          [84, 31],
        ],
        ballSlot: 1,
      },
    ],
  ),

  // =========================================================================
  // 3. ALAN KIRICI & SİSTEM (8 Sets)
  // =========================================================================
  mkPlay(
    'builtin-zone-high-low',
    '2-3 Alan Yüksek-Alçak (High-Low)',
    'Alan Kırıcı & Sistem',
    '4 numara serbest atış çizgisine flash yaparak 2-3 alanın merkezini çeker, pota dibinde mühürleyen 5 numaraya high-low pasla bitiriş açar.',
    ['zone_23'],
    4,
    [
      {
        phaseLabel: '2-3 Alan Dizilişi',
        positions: [
          [63, 25],
          [70, 7],
          [70, 43],
          [83, 35],
          [87, 15],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'High Post Flash (Alan Merkezi)',
        positions: [
          [64, 20],
          [75, 5.5],
          [85, 45.5],
          [74.5, 25],
          [85, 21],
        ],
        ballSlot: 3,
      },
      {
        phaseLabel: 'High-Low Post Bitiriş',
        positions: [
          [65, 17],
          [87, 4],
          [87, 46],
          [75, 25],
          [84.5, 22.5],
        ],
        ballSlot: 4,
      },
    ],
  ),

  mkPlay(
    'builtin-zone-overload',
    '2-3 Alan Aşırı Yükleme (Overload)',
    'Alan Kırıcı & Sistem',
    'Tek kanada dört oyuncuyla aşırı yükleme yaparak 2-3 alanı o tarafa kaydırır ve ters köşede bomboş kalan şutöre skip üçlük hazırlar.',
    ['zone_23'],
    1,
    [
      {
        phaseLabel: 'Sağ Kanat Aşırı Yükleme',
        positions: [
          [64, 28],
          [72, 7],
          [71, 43],
          [87, 46],
          [83, 32],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Alanı Kaydırma & Boş Köşe',
        positions: [
          [65, 33],
          [86, 4.5],
          [72, 43],
          [87.5, 46.5],
          [86, 36],
        ],
        ballSlot: 2,
      },
      {
        phaseLabel: 'Ters Köşe Skip Üçlük!',
        positions: [
          [65, 30],
          [87.5, 3.5],
          [73, 42],
          [87.5, 46],
          [85, 32],
        ],
        ballSlot: 1,
      },
    ],
  ),

  mkPlay(
    'builtin-princeton-chin',
    'Princeton Chin (Arka Kapı)',
    'Alan Kırıcı & Sistem',
    '5 numaranın yüksek posttan kurduğu Chin sırt perdesiyle oyun kurucuyu arka kapıdan (backdoor) potaya indirir.',
    ['man', 'switch'],
    0,
    [
      {
        phaseLabel: 'Princeton 2-Guard',
        positions: [
          [64, 18],
          [64, 32],
          [74, 6],
          [75, 44],
          [75, 25],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Chin Sırt Perdesi',
        positions: [
          [74, 15.5],
          [66, 34],
          [86, 4.5],
          [86, 45.5],
          [73, 21],
        ],
        ballSlot: 1,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'Backdoor Turnike',
        positions: [
          [86, 23],
          [67, 34],
          [87, 4],
          [87, 46],
          [69, 20],
        ],
        ballSlot: 0,
      },
    ],
  ),

  mkPlay(
    'builtin-flex-offense',
    'Flex Süreklilik Hücumu (Flex)',
    'Alan Kırıcı & Sistem',
    'Dip çizgideki çapraz Flex perdesi sonrası perdeciye kurulan dikey aşağı perdeyle adam adama ve switch savunmayı bozar.',
    ['man', 'switch'],
    3,
    [
      {
        phaseLabel: 'Flex 2-Guard Dizilişi',
        positions: [
          [65, 17],
          [65, 33],
          [87, 4.5],
          [85, 17],
          [75, 19],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Flex Çapraz Perde',
        positions: [
          [67, 10],
          [65, 33],
          [85, 31],
          [84, 22],
          [79, 19],
        ],
        ballSlot: 1,
        screenerSlot: 3,
      },
      {
        phaseLabel: 'Aşağı Perde Orta Mesafe',
        positions: [
          [73, 6],
          [66, 32],
          [85, 32],
          [74, 18],
          [80, 19],
        ],
        ballSlot: 3,
        screenerSlot: 4,
      },
    ],
  ),

  mkPlay(
    'builtin-five-out-delay',
    '5-Out Delay (Tepe Uzun & DHO)',
    'Alan Kırıcı & Sistem',
    '5 numaranın tepede oyun kurucu gibi durduğu 5-out yerleşimde backdoor katı ve DHO aksiyonuyla drop ve switch çember korumasını bozar.',
    ['drop', 'switch'],
    1,
    [
      {
        phaseLabel: '5-Out Delay Dizilişi',
        positions: [
          [70, 8],
          [70, 42],
          [87.5, 4],
          [87.5, 46],
          [63.5, 25],
        ],
        ballSlot: 4,
      },
      {
        phaseLabel: 'Backdoor & Tepe DHO',
        positions: [
          [80, 17],
          [71, 36.5],
          [87.5, 4],
          [87.5, 46],
          [67, 32],
        ],
        ballSlot: 4,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'DHO Penetre & Floater',
        positions: [
          [87.5, 4.5],
          [80.5, 26],
          [70, 8],
          [87.5, 46],
          [65, 34],
        ],
        ballSlot: 1,
      },
    ],
  ),

  mkPlay(
    'builtin-horns-flare',
    'Horns Flare (Dirsekten Flare 3)',
    'Alan Kırıcı & Sistem',
    'Horns dirsek pası sonrası diğer uzunun kurduğu flare perdesiyle adam adama ve drop savunmalara karşı yay gerisinden boş üçlük açar.',
    ['man', 'drop'],
    0,
    [
      {
        phaseLabel: 'Horns Dirsek Dizilişi',
        positions: [
          [64, 25],
          [87.5, 4],
          [87.5, 46],
          [74.5, 19],
          [74.5, 31],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Dirsek Pası & Flare Perdesi',
        positions: [
          [64.5, 17],
          [87.5, 4],
          [87.5, 46],
          [69, 20],
          [74.5, 31],
        ],
        ballSlot: 4,
        screenerSlot: 3,
      },
      {
        phaseLabel: 'Flare Üçlük Bitirişi',
        positions: [
          [67.5, 10],
          [87.5, 4],
          [87.5, 46],
          [79, 22],
          [74.5, 31],
        ],
        ballSlot: 0,
      },
    ],
  ),

  mkPlay(
    'builtin-triangle-pinch',
    'Üçgen Pinch Post (Triangle)',
    'Alan Kırıcı & Sistem',
    'Kanattan dirsekteki uzuna (pinch post) inen topla iki kişilik oyun ve zayıf kanat kesmesi birleşerek pota dibinde boş bitiriş açar.',
    ['man', 'switch'],
    2,
    [
      {
        phaseLabel: 'Üçgen Kanat Girişi',
        positions: [
          [64, 18],
          [70, 42],
          [87, 46],
          [74.5, 19],
          [83, 32],
        ],
        ballSlot: 1,
      },
      {
        phaseLabel: 'Pinch Post & İkili Oyun',
        positions: [
          [69, 14],
          [67, 35],
          [84, 34],
          [74.5, 19],
          [78, 39],
        ],
        ballSlot: 3,
        screenerSlot: 3,
      },
      {
        phaseLabel: 'Zayıf Kanat Kesme Turnike',
        positions: [
          [70, 7],
          [65, 36],
          [86, 25],
          [74.5, 19],
          [82, 37],
        ],
        ballSlot: 2,
      },
    ],
  ),

  mkPlay(
    'builtin-press-diamond',
    'Elmas Baskı Kırıcı (Press Breaker)',
    'Alan Kırıcı & Sistem',
    'Tam saha baskıyı orta koridora flash yapan uzun üzerinden kırarak boş kanattan sprint atan forvete hızlı turnike yaratır.',
    ['press'],
    2,
    [
      {
        phaseLabel: 'Elmas Baskı Kırıcı',
        positions: [
          [51, 25],
          [60, 9],
          [60, 41],
          [63, 25],
          [76, 25],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Orta Flash & Kanat Sprinti',
        positions: [
          [52, 23],
          [74, 10],
          [76, 40],
          [68, 25],
          [83, 18],
        ],
        ballSlot: 3,
      },
      {
        phaseLabel: 'Hızlı Kanat Turnike',
        positions: [
          [62, 24],
          [82, 8],
          [86.5, 27],
          [71, 25],
          [84, 18],
        ],
        ballSlot: 2,
      },
    ],
  ),

  // =========================================================================
  // 4. MOLA SONRASI (ATO) & SON TOP (8 Sets)
  // =========================================================================
  mkPlay(
    'builtin-ato-box-rip-lob',
    'ATO • Kutu Ters Perde Lobu (Box Rip)',
    'ATO & Son Top',
    'Kutu dizilişinden kanat pası sonrası boyalı alan ortasındaki rip perdesiyle forveti çembere lob smaca indirir.',
    ['man', 'press'],
    2,
    [
      {
        phaseLabel: 'Kutu Dizilişi (Box)',
        positions: [
          [61, 25],
          [84, 19],
          [74.5, 31],
          [74.5, 19],
          [84, 31],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Kanat Girişi & Ters Perde (Rip)',
        positions: [
          [61, 22],
          [69, 8],
          [75, 33],
          [77, 26],
          [87, 45],
        ],
        ballSlot: 1,
        screenerSlot: 3,
      },
      {
        phaseLabel: 'Çembere Lob Bitiriş!',
        positions: [
          [61, 25],
          [70, 9],
          [86.5, 25],
          [72, 20],
          [87.5, 46],
        ],
        ballSlot: 2,
      },
    ],
  ),

  mkPlay(
    'builtin-ato-zipper-pnr',
    'ATO • Fermuar PnR (Zipper Entry)',
    'ATO & Son Top',
    'Alçak posttan dikey fermuar (zipper) perdesiyle topu baskısız alan gardı anında yüksek ikili oyuna sokar; press ve drop kırar.',
    ['press', 'drop'],
    1,
    [
      {
        phaseLabel: 'Fermuar Dizilişi (Zipper)',
        positions: [
          [64, 13],
          [84, 19],
          [87.5, 46],
          [74.5, 19],
          [74.5, 31],
        ],
        ballSlot: 0,
        screenerSlot: 3,
      },
      {
        phaseLabel: 'Fermuar Çıkışı & Üst Perde',
        positions: [
          [68, 7],
          [64, 24],
          [87.5, 46],
          [79, 13],
          [69, 28],
        ],
        ballSlot: 1,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'İkili Oyun & Floater',
        positions: [
          [68, 7],
          [78, 27],
          [87.5, 46],
          [87, 5],
          [84, 32],
        ],
        ballSlot: 1,
      },
    ],
  ),

  mkPlay(
    'builtin-ato-blind-pig',
    'ATO • Kör Nokta Arka Kapı (Blind Pig)',
    'ATO & Son Top',
    'Dirseğe çıkan uzuna verilen pas anında savunmacının kör noktasından arka kapı (backdoor) katı açarak baskılı savunmayı çemberde vurur.',
    ['press', 'man'],
    1,
    [
      {
        phaseLabel: 'Üçgen Kanat Baskısı',
        positions: [
          [62, 16],
          [69, 41],
          [87.5, 4],
          [73, 12],
          [83, 32],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Dirsek Pası & Kör Nokta Katı',
        positions: [
          [64, 18],
          [78, 38],
          [87.5, 4],
          [68, 8],
          [74.5, 31],
        ],
        ballSlot: 4,
      },
      {
        phaseLabel: 'Arka Kapı Turnike!',
        positions: [
          [63, 22],
          [86.5, 27],
          [87.5, 4],
          [68, 8],
          [75, 31],
        ],
        ballSlot: 1,
      },
    ],
  ),

  mkPlay(
    'builtin-ato-4flat-iso',
    'ATO • 4-Düz Son Top (4-Flat Clutch ISO)',
    'ATO & Son Top',
    'Dört oyuncuyu dip çizgiye yayarak yıldız oyun kurucuya tepede tamamen boş 1-e-1 son top alanı açar; switch ve drop cezalandırır.',
    ['switch', 'drop'],
    0,
    [
      {
        phaseLabel: '4-Düz Dip Diziliş',
        positions: [
          [56, 25],
          [87.5, 4],
          [87.5, 46],
          [85, 16],
          [85, 34],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: "Alan Açma & 1'e 1 Yoklama",
        positions: [
          [68, 24],
          [88, 3.5],
          [88, 46.5],
          [80, 11],
          [80, 39],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Step-Back Son Top Üçlüğü',
        positions: [
          [64.5, 22],
          [88, 3.5],
          [88, 46.5],
          [80, 11],
          [80, 39],
        ],
        ballSlot: 0,
      },
    ],
  ),

  mkPlay(
    'builtin-ato-wide-pindown',
    'ATO • Geniş Pin-Down Loop (Son Top 3)',
    'ATO & Son Top',
    'Şutör gardı çember altından geçirip geniş dikey perdeyle yay gerisine çıkarır; adam adama, 2-3 alan ve drop karşısında ritimli üçlük üretir.',
    ['man', 'zone_23', 'drop'],
    1,
    [
      {
        phaseLabel: 'Çember Altı Loop Hazırlığı',
        positions: [
          [61, 22],
          [85, 16],
          [87.5, 4],
          [69, 8],
          [74.5, 31],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Loop Koşusu & Geniş Pin-Down',
        positions: [
          [62, 28],
          [81, 35],
          [87.5, 4],
          [69, 8],
          [74, 37],
        ],
        ballSlot: 0,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'Kanattan Ritimli Son Top 3!',
        positions: [
          [61, 24],
          [68, 40],
          [87.5, 4],
          [69, 8],
          [78, 33],
        ],
        ballSlot: 1,
      },
    ],
  ),

  mkPlay(
    'builtin-ato-horns-chest',
    'ATO • Horns Dirsek ISO (Horns Chest)',
    'ATO & Son Top',
    'Zayıf taraf perde tuzağıyla yardımı kilitleyip yıldız forvete dirsekte boş orta mesafe izolasyonu açar; switch ve 2-3 alanı kırar.',
    ['switch', 'zone_23'],
    3,
    [
      {
        phaseLabel: 'Horns Dizilişi',
        positions: [
          [61, 25],
          [87.5, 4],
          [87.5, 46],
          [74.5, 19],
          [74.5, 31],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Dirsek Girişi & Zayıf Taraf Perde',
        positions: [
          [63, 34],
          [88, 3.5],
          [86, 45],
          [74.5, 19],
          [80, 39],
        ],
        ballSlot: 3,
        screenerSlot: 4,
      },
      {
        phaseLabel: 'Dirsek Orta Mesafe İzolasyon',
        positions: [
          [61, 29],
          [88, 3.5],
          [69, 43],
          [76, 17],
          [84, 34],
        ],
        ballSlot: 3,
      },
    ],
  ),

  mkPlay(
    'builtin-ato-stack-corner3',
    'ATO • Kademeli Köşe Üçlüğü (Stack 3)',
    'ATO & Son Top',
    'Zayıf taraf alçak posttaki iki uzunun kademeli çift perdesinden köşeye fırlayan şutöre tek pasta boş köşe üçlüğü çıkarır.',
    ['zone_23', 'man'],
    2,
    [
      {
        phaseLabel: 'Zayıf Taraf Yığın (Stack)',
        positions: [
          [62, 18],
          [70, 7],
          [83, 21],
          [83, 30],
          [85, 37],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Kademeli Çift Perde (Stagger)',
        positions: [
          [64, 29],
          [68, 8],
          [87.5, 33],
          [80, 31],
          [83, 38],
        ],
        ballSlot: 0,
        screenerSlots: [3, 4],
      },
      {
        phaseLabel: 'Boş Köşe Üçlüğü!',
        positions: [
          [65, 30],
          [68, 8],
          [87.5, 46.5],
          [74.5, 29],
          [82, 39],
        ],
        ballSlot: 2,
      },
    ],
  ),

  mkPlay(
    'builtin-ato-rip-post-seal',
    'ATO • Hızlı Çapraz Post (Rip-Flex Seal)',
    'ATO & Son Top',
    'Gardın boyalı alan boyunca kurduğu hızlı çapraz perdeyle uzunu alçak postta mismatch ile mühürleyip garanti 2 sayı üretir.',
    ['switch', 'man'],
    4,
    [
      {
        phaseLabel: 'Flex Çapraz Diziliş',
        positions: [
          [66, 12],
          [83, 19],
          [87.5, 46],
          [72, 31],
          [84, 31],
        ],
        ballSlot: 0,
      },
      {
        phaseLabel: 'Çapraz Perde & Mismatch Avı',
        positions: [
          [71, 8],
          [81, 25],
          [87.5, 46],
          [66, 33],
          [85, 21],
        ],
        ballSlot: 0,
        screenerSlot: 1,
      },
      {
        phaseLabel: 'Alçak Post Mührü & Bitiriş',
        positions: [
          [72, 7],
          [70, 41],
          [87.5, 46],
          [63, 27],
          [84.5, 19.5],
        ],
        ballSlot: 4,
      },
    ],
  ),
];
