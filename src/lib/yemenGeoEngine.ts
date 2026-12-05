import { normalizeArabic } from './arabicTextUtils';

export interface YemenLocationPoint {
  id: string;
  name: string;
  governorate: string;
  category: 'عاصمة' | 'منفذ بري' | 'مطار دولي' | 'ميناء بحري' | 'نقطة أمنية' | 'مدينة رئيسية';
  lat: number;
  lng: number;
  corridorNotes: string;
  aliases: string[];
}

export const YEMEN_SOVEREIGN_LOCATIONS: YemenLocationPoint[] = [
  {
    id: 'sanaa',
    name: 'العاصمة صنعاء',
    governorate: 'أمانة العاصمة',
    category: 'عاصمة',
    lat: 15.3694,
    lng: 44.191,
    corridorNotes: 'المركز الرئيسي للقيادة والرقابة الحدودية؛ يربط المحور الشمالي والوسط والجنوبي.',
    aliases: ['صنعاء', 'العاصمة', 'امانة العاصمة', 'sanaa'],
  },
  {
    id: 'sanaa-airport',
    name: 'مطار صنعاء الدولي',
    governorate: 'أمانة العاصمة',
    category: 'مطار دولي',
    lat: 15.4763,
    lng: 44.2197,
    corridorNotes: 'المنفذ الجوي الرئيسي للرحلات الدولية والإنسانية (UNHAS / MSF).',
    aliases: ['مطار صنعاء', 'الرحبة', 'sanaa airport'],
  },
  {
    id: 'yaslah',
    name: 'نقطة يسلح الأمنية',
    governorate: 'صنعاء / ذمار',
    category: 'نقطة أمنية',
    lat: 15.1469,
    lng: 44.2294,
    corridorNotes: 'البوابة الأمنية الجنوبية للعاصمة صنعاء على خط صنعاء – ذمار – عدن.',
    aliases: ['يسلح', 'نقطة يسلح', 'نقيل يسلح'],
  },
  {
    id: 'dhamar',
    name: 'مدينة ذمار',
    governorate: 'ذمار',
    category: 'مدينة رئيسية',
    lat: 14.5426,
    lng: 44.4051,
    corridorNotes: 'محطة وسطية رئيسية على طريق صنعاء – إب – تعز – عدن.',
    aliases: ['ذمار', 'dhamar'],
  },
  {
    id: 'ibb',
    name: 'مدينة إب',
    governorate: 'إب',
    category: 'مدينة رئيسية',
    lat: 13.9667,
    lng: 44.1833,
    corridorNotes: 'نقطة الربط بين ذمار والضالع جنوباً وتعز غرباً.',
    aliases: ['اب', 'إب', 'ibb'],
  },
  {
    id: 'taiz',
    name: 'مدينة تعز',
    governorate: 'تعز',
    category: 'مدينة رئيسية',
    lat: 13.5795,
    lng: 44.0209,
    corridorNotes: 'المحور الجنوبي الغربي المؤدي إلى الساحل وباب المندب والراهدة.',
    aliases: ['تعز', 'الحوبان', 'taiz'],
  },
  {
    id: 'rahdah',
    name: 'منفذ / نقطة الراهدة',
    governorate: 'تعز',
    category: 'نقطة أمنية',
    lat: 13.4283,
    lng: 44.3036,
    corridorNotes: 'نقطة التماس الرئيسية على محور تعز – لحج – عدن.',
    aliases: ['الراهدة', 'راهدة', 'rahdah'],
  },
  {
    id: 'bab-el-mandeb',
    name: 'ساحل ذباب وباب المندب',
    governorate: 'تعز',
    category: 'ميناء بحري',
    lat: 12.6656,
    lng: 43.4186,
    corridorNotes: 'شريط ساحلي حيوي يتطلب مراقبة حركة القوارب والهجرة غير النظامية باتجاه المخا وذباب.',
    aliases: ['ذباب', 'باب المندب', 'bab al mandab', 'ساحل ذباب'],
  },
  {
    id: 'mokha',
    name: 'ميناء المخا',
    governorate: 'تعز',
    category: 'ميناء بحري',
    lat: 13.3189,
    lng: 43.2494,
    corridorNotes: 'ميناء بحري استراتيجي على البحر الأحمر.',
    aliases: ['المخا', 'ميناء المخا', 'mocha', 'mokha'],
  },
  {
    id: 'aden',
    name: 'مدينة عدن',
    governorate: 'عدن',
    category: 'مدينة رئيسية',
    lat: 12.7855,
    lng: 45.0187,
    corridorNotes: 'الميناء البحري والجوي الرئيسي على خليج عدن ونقطة ربط الشرق بالغرب.',
    aliases: ['عدن', 'aden'],
  },
  {
    id: 'aden-airport',
    name: 'مطار عدن الدولي',
    governorate: 'عدن',
    category: 'مطار دولي',
    lat: 12.8295,
    lng: 45.0288,
    corridorNotes: 'مطار دولي نشط لرحلات الركاب والمنظمات الإنسانية.',
    aliases: ['مطار عدن', 'aden airport'],
  },
  {
    id: 'al-wadiah',
    name: 'منفذ الوديعة البري',
    governorate: 'حضرموت',
    category: 'منفذ بري',
    lat: 16.9531,
    lng: 47.1167,
    corridorNotes: 'المنفذ البري الرئيسي مع المملكة العربية السعودية عبر صحراء مأرب – العبر – حضرموت.',
    aliases: ['الوديعة', 'منفذ الوديعة', 'al wadiyah', 'wadiah'],
  },
  {
    id: 'shahn',
    name: 'منفذ شحن البري',
    governorate: 'المهرة',
    category: 'منفذ بري',
    lat: 17.7819,
    lng: 52.4958,
    corridorNotes: 'المنفذ البري الشرقي مع سلطنة عمان عبر الغيضة ووادي حضرموت.',
    aliases: ['شحن', 'منفذ شحن', 'shahn'],
  },
  {
    id: 'sarfit',
    name: 'منفذ صرفيت البري',
    governorate: 'المهرة',
    category: 'منفذ بري',
    lat: 16.6956,
    lng: 53.0581,
    corridorNotes: 'المنفذ الساحلي الشرقي مع سلطنة عمان في محافظة المهرة.',
    aliases: ['صرفيت', 'منفذ صرفيت', 'sarfit'],
  },
  {
    id: 'marib',
    name: 'مدينة مأرب',
    governorate: 'مأرب',
    category: 'مدينة رئيسية',
    lat: 15.4622,
    lng: 45.3258,
    corridorNotes: 'العقدة البرية الرئيسية على طريق صنعاء – العبر – الوديعة وحضرموت.',
    aliases: ['مارب', 'مأرب', 'marib'],
  },
  {
    id: 'seiyun-airport',
    name: 'مطار سيئون الدولي',
    governorate: 'حضرموت',
    category: 'مطار دولي',
    lat: 15.9661,
    lng: 48.7883,
    corridorNotes: 'مطار دولي يخدم وادي حضرموت ومحور العبر – الوديعة.',
    aliases: ['سيئون', 'مطار سيئون', 'seiyun'],
  },
  {
    id: 'mukalla',
    name: 'المكلا ومطار الريان',
    governorate: 'حضرموت',
    category: 'ميناء بحري',
    lat: 14.5425,
    lng: 49.1242,
    corridorNotes: 'ميناء المكلا البحري ومطار الريان على ساحل بحر العرب.',
    aliases: ['المكلا', 'الريان', 'مطار الريان', 'mukalla'],
  },
  {
    id: 'hudaydah',
    name: 'مدينة وميناء الحديدة',
    governorate: 'الحديدة',
    category: 'ميناء بحري',
    lat: 14.7978,
    lng: 42.9545,
    corridorNotes: 'الميناء الغربي الرئيسي على البحر الأحمر المرتبط بصنعاء عبر مناخة وحراز.',
    aliases: ['الحديدة', 'ميناء الحديدة', 'hodeidah', 'hudaydah'],
  },
  {
    id: 'dhale',
    name: 'مدينة الضالع',
    governorate: 'الضالع',
    category: 'مدينة رئيسية',
    lat: 13.6957,
    lng: 44.7314,
    corridorNotes: 'محور العبور الأوسط بين ذمار – إب ومدينة عدن.',
    aliases: ['الضالع', 'ضالع', 'dhale'],
  },
  {
    id: 'tuwal',
    name: 'منفذ حرض / الطوال البري',
    governorate: 'حجة',
    category: 'منفذ بري',
    lat: 16.405,
    lng: 43.081,
    corridorNotes: 'المنفذ البري الشمالي الغربي على محور حجة – الحديدة.',
    aliases: ['الطوال', 'حرض', 'منفذ الطوال', 'منفذ حرض'],
  },
];

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(a: YemenLocationPoint, b: YemenLocationPoint): number {
  const R = 6371;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * sinLng * sinLng;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export interface LocalGeoQueryResult {
  success: boolean;
  text: string;
  sources: {
    title: string;
    uri: string;
    placeId?: string;
    reviewSnippets?: { uri?: string; title?: string; snippet?: string }[];
  }[];
}

export function queryYemenGeoLocally(
  query: string,
  userCoords?: { latitude: number; longitude: number }
): LocalGeoQueryResult {
  const normQuery = normalizeArabic(query || '').toLowerCase();
  const matched: YemenLocationPoint[] = [];

  for (const loc of YEMEN_SOVEREIGN_LOCATIONS) {
    const idxMatch = loc.aliases.find(alias => normQuery.includes(normalizeArabic(alias).toLowerCase()));
    if (idxMatch) {
      matched.push(loc);
    }
  }

  // Fallback to smart keyword defaults if query is broad (e.g. "منافذ اليمن" or "سواحل")
  if (matched.length === 0) {
    if (/بري|حدود|سعود|عمان/.test(normQuery)) {
      matched.push(
        ...YEMEN_SOVEREIGN_LOCATIONS.filter(l => l.category === 'منفذ بري')
      );
    } else if (/مطار|طيران|جوي/.test(normQuery)) {
      matched.push(
        ...YEMEN_SOVEREIGN_LOCATIONS.filter(l => l.category === 'مطار دولي')
      );
    } else if (/ميناء|بحر|ساحل|هجرة/.test(normQuery)) {
      matched.push(
        ...YEMEN_SOVEREIGN_LOCATIONS.filter(l => l.category === 'ميناء بحري')
      );
    }
  }

  if (matched.length === 0) {
    return {
      success: true,
      text: `بحث جغرافي محلي مباشر (بدون مفتاح خارجي) للاستعلام: "${query}".\nيمكنك النقر على رابط خرائط Google المفتوح أدناه لعرض الموقع الفعلي، أو كتابة اسم منفذ أو مدينة يمنية (مثل: صنعاء، عدن، تعز، الوديعة، شحن، صرفيت، مأرب، سيئون، المخا، باب المندب).`,
      sources: [
        {
          title: `بحث في خرائط Google: ${query}`,
          uri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${query} Yemen`)}`,
        },
      ],
    };
  }

  const lines: string[] = [];
  const sources: LocalGeoQueryResult['sources'] = [];

  if (matched.length >= 2) {
    // Calculate route segments across matched points
    let totalRoadKm = 0;
    for (let i = 0; i < matched.length - 1; i++) {
      const from = matched[i];
      const to = matched[i + 1];
      const straightKm = haversineKm(from, to);
      const roadKm = Math.round(straightKm * 1.28);
      totalRoadKm += roadKm;
      const hours = (roadKm / 62).toFixed(1);
      lines.push(
        `• المسار (${from.name} ← ${to.name}): المسافة البرية التقديرية ~${roadKm} كم (الزمن المتوقع قرابة ${hours} ساعة).`
      );
    }
    if (matched.length > 2) {
      lines.push(`• إجمالي مسافة خط السير الكامل: قرابة ${totalRoadKm} كم.`);
    }
    const origin = matched[0];
    const dest = matched[matched.length - 1];
    sources.push({
      title: `خط السير على خرائط Google: ${origin.name} → ${dest.name}`,
      uri: `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${dest.lat},${dest.lng}`,
    });
  }

  matched.forEach(loc => {
    let distFromUser = '';
    if (userCoords && Number.isFinite(userCoords.latitude) && Number.isFinite(userCoords.longitude)) {
      const km = Math.round(
        haversineKm(
          { ...loc, lat: userCoords.latitude, lng: userCoords.longitude },
          loc
        ) * 1.25
      );
      distFromUser = ` (يبعد عن موقعك قرابة ${km} كم)`;
    }
    lines.push(
      `• ${loc.name} [${loc.category} — محافظة ${loc.governorate}]${distFromUser}:\n  الإحداثيات: ${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)} — ${loc.corridorNotes}`
    );
    sources.push({
      title: `${loc.name} (${loc.governorate})`,
      uri: `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`,
      reviewSnippets: [{ snippet: loc.corridorNotes }],
    });
  });

  return {
    success: true,
    text: lines.join('\n\n'),
    sources,
  };
}
