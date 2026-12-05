import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { cleanArabicText, normalizeArabic } from '../src/lib/arabicTextUtils.ts';
import {
  extractAndValidatePersonName,
  isValidPassportOrDocNumber,
  validateRecordForDepartment
} from '../src/lib/nameSanitizer.ts';
import {
  detectBestHeaderRowIndex,
  extractHeadersFromRow,
  applyHeaderRowAndMapping,
  type RawSheetData
} from '../src/lib/rawSheetInspector.ts';
import { buildTravelerSearchIndex, searchTravelerIndex } from '../src/lib/arabicSearchIndex.ts';
import { sha256Hex } from '../src/lib/sha256.ts';
import {
  addAuditLog,
  getAuditLogs,
  saveAuditLogs,
  verifyAuditLogChain,
  getTravelers,
  saveTravelers
} from '../src/lib/storage.ts';
import {
  buildEncryptedExchangeEnvelope,
  importEncryptedExchangeEnvelope
} from '../src/lib/encryptedBackup.ts';
import { kvSet, kvRemove } from '../src/lib/sovereignStorageBackend.ts';
import { queryYemenGeoLocally } from '../src/lib/yemenGeoEngine.ts';
import type { Traveler } from '../src/lib/types.ts';

describe('1. Arabic Text Normalization & Tatweel Stripping', () => {
  it('strips tatweel, diacritics, and normalizes hamza/ta-marbuta/alef-maqsura', () => {
    const cleaned = cleanArabicText('مُـحَـمَّـد عَـلِـي صَـالِـح');
    assert.equal(cleaned, 'محمد علي صالح');

    const normalized = normalizeArabic('إبراهيم أحمد مصطفى فاطمة');
    assert.equal(normalized, 'ابراهيم احمد مصطفي فاطمه');
  });
});

describe('2. Zero-Fake-Data & Department-Aware Name Validation', () => {
  it('accepts valid multi-word person names and rejects agencies/professions/numbers', () => {
    const valid = extractAndValidatePersonName('خالد محمد عبدالله السقاف', { requireTwoWords: true });
    assert.equal(valid.isValid, true);
    assert.equal(valid.fullName, 'خالد محمد عبدالله السقاف');

    const org = extractAndValidatePersonName('شركة أجياد للسفريات والسياحة', { requireTwoWords: true });
    assert.equal(org.isValid, false);

    const digits = extractAndValidatePersonName('1990-05-12', { requireTwoWords: true });
    assert.equal(digits.isValid, false);
  });

  it('rejects synthetic IDs, dates, and Yemeni mobile numbers as passport numbers', () => {
    assert.equal(isValidPassportOrDocNumber('A8841209'), true);
    assert.equal(isValidPassportOrDocNumber('08492015'), true);
    assert.equal(isValidPassportOrDocNumber('AUTO-123456'), false);
    assert.equal(isValidPassportOrDocNumber('20261105'), false);
    assert.equal(isValidPassportOrDocNumber('777123456'), false);
  });

  it('enforces strict ID+Name for travelers while permitting lenient validation for migrants/refugees/permits', () => {
    const badTraveler = validateRecordForDepartment({ fullName: 'علي حسين قاسم', idNumber: '' }, 'traveler');
    assert.equal(badTraveler.isValid, false);
    assert.ok(badTraveler.reasons.length >= 1);

    const validMigrant = validateRecordForDepartment({ fullName: 'أبيبي تيسفاي', idNumber: '' }, 'migrant');
    assert.equal(validMigrant.isValid, true);

    const validRefugee = validateRecordForDepartment({ fullName: 'حسن آدم موسى', idNumber: '' }, 'refugee');
    assert.equal(validRefugee.isValid, true);

    const validPermit = validateRecordForDepartment({ delegationName: 'قافلة إغاثة منظمة الصحة' }, 'permit');
    assert.equal(validPermit.isValid, true);
  });
});

describe('3. Raw Sheet Inspector (Multi-Header Detection, Duplicates, Defaults & Rejected Rows)', () => {
  it('detects the real header row below 4 title rows and deduplicates identical column names', () => {
    const rawRows: string[][] = [
      ['الجمهورية اليمنية'],
      ['وزارة الداخلية - مصلحة الهجرة والجوازات'],
      ['كشف المسافرين اليومي'],
      ['منفذ الوديعة البري'],
      ['م', 'الاسم الكامل', 'رقم الجواز', 'الجنسية', 'ملاحظات', 'ملاحظات'],
      ['1', 'طارق عبدالله محمد', '08492015', 'اليمن', 'ملاحظة أولى', 'ملاحظة ثانية']
    ];
    const headerIdx = detectBestHeaderRowIndex(rawRows);
    assert.equal(headerIdx, 4);

    const headers = extractHeadersFromRow(rawRows, headerIdx);
    assert.equal(headers[1], 'الاسم الكامل');
    assert.equal(headers[4], 'ملاحظات');
    assert.equal(headers[5], 'ملاحظات (2)');
  });

  it('captures rejected rows explicitly, applies batch defaults, and preserves sponsor & unmapped columns', async () => {
    const sheet: RawSheetData = {
      sheetName: 'Manifest',
      detectedHeaderRowIndex: 1,
      headers: ['الاسم الكامل', 'رقم الجواز', 'الكفيل', 'لون المركبة'],
      totalRowsCount: 4,
      previewRows: [],
      rawRows: [
        ['تقرير منفذ الوديعة'],
        ['الاسم الكامل', 'رقم الجواز', 'الكفيل', 'لون المركبة'],
        ['سالم علي ناصر القحطاني', '09112233', '', 'أبيض'],
        ['راكب بدون جواز', '', 'شركة النور', 'أزرق']
      ]
    };

    const result = await applyHeaderRowAndMapping({
      sheet,
      headerRowIndex: 1,
      columnMappings: {
        'الاسم الكامل': 'fullName',
        'رقم الجواز': 'idNumber',
        'الكفيل': 'sponsorName',
        'لون المركبة': 'additionalInfo_auto'
      },
      batchDefaults: {
        defaultPort: 'منفذ الوديعة البري',
        defaultSponsorName: 'كفيل افتراضي معتمد',
        defaultEntryDate: '2026-12-01'
      },
      sourceFileName: 'wadiah_daily_test.xlsx',
      targetCategory: 'traveler'
    });

    assert.equal(result.validRecords.length, 1);
    assert.equal(result.rejectedRows.length, 1);

    const valid = result.validRecords[0];
    assert.equal(valid.fullName, 'سالم علي ناصر القحطاني');
    assert.equal(valid.idNumber, '09112233');
    assert.equal(valid.center, 'منفذ الوديعة البري');
    assert.equal(valid.sponsorName, 'كفيل افتراضي معتمد');
    assert.equal(valid.entryDate, '2026-12-01');
    assert.equal(valid.sourceFileName, 'wadiah_daily_test.xlsx');
    assert.ok(valid.additionalInfo?.includes('wadiah_daily_test.xlsx'));
    assert.ok(valid.additionalInfo?.includes('2026-12-01'));
    assert.ok(valid.additionalInfo?.includes('أبيض'));

    assert.equal(result.rejectedRows[0].rowIndex, 4);
    assert.ok(result.rejectedRows[0].reasons.length > 0);
  });
});

describe('4. Normalized Arabic Trigram Inverted Search Index', () => {
  it('matches travelers rapidly across normalized Arabic variants and passport numbers', () => {
    const sampleTravelers: Traveler[] = [
      {
        id: 't-1',
        firstName: 'إبراهيم',
        secondName: 'أحمد',
        thirdName: 'صالح',
        fourthName: '',
        lastName: 'الحميري',
        age: 34,
        idNumber: 'P9981234',
        idType: 'جواز',
        country: 'اليمن',
        governorate: 'صنعاء',
        phone: '777111222',
        vettingResult: 'سليم',
        destination: 'القاهرة',
        visitReason: 'علاج',
        investigatingOfficer: '',
        agency: 'وكالة الأمل',
        center: 'مطار صنعاء الدولي',
        travelAllowed: 'نعم',
        status: 'مؤشر',
        returnReason: '',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z'
      },
      {
        id: 't-2',
        firstName: 'فاطمة',
        secondName: 'علي',
        thirdName: 'ناصر',
        fourthName: '',
        lastName: 'الزهراني',
        age: 29,
        idNumber: 'A5544332',
        idType: 'جواز',
        country: 'اليمن',
        governorate: 'عدن',
        phone: '733222111',
        vettingResult: 'سليم',
        destination: 'عمّان',
        visitReason: 'زيارة',
        investigatingOfficer: '',
        agency: 'سفريات النخبة',
        center: 'منفذ الوديعة',
        travelAllowed: 'نعم',
        status: 'مؤشر',
        returnReason: '',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z'
      }
    ];

    const idx = buildTravelerSearchIndex(sampleTravelers);
    const hitAr = searchTravelerIndex(idx, 'ابراهيم احمد');
    assert.ok(hitAr && hitAr.has('t-1'));
    assert.ok(!hitAr.has('t-2'));

    const hitTaMarbuta = searchTravelerIndex(idx, 'فاطمه الوديعه');
    assert.ok(hitTaMarbuta && hitTaMarbuta.has('t-2'));

    const hitPassport = searchTravelerIndex(idx, 'P9981234');
    assert.ok(hitPassport && hitPassport.has('t-1'));
  });
});

describe('5. SHA-256 Hash Chaining & Audit Integrity Verification', () => {
  beforeEach(() => {
    kvSet('sovereign_clean_slate_v1', '1');
    saveAuditLogs([]);
  });

  it('matches Node native OpenSSL SHA-256 digest on Arabic & ASCII payloads', () => {
    const sample = 'GENESIS|log-1|مطار صنعاء الدولي|08492015';
    const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
    assert.equal(sha256Hex(sample), expected);
  });

  it('detects tampering immediately after audit chain log modification', () => {
    addAuditLog('إنشاء', 'المسافرين', 'سجل 1');
    addAuditLog('تعديل', 'المسافرين', 'سجل 2');
    addAuditLog('تصدير كشف', 'المكاتبات والبرقيات', 'سجل 3');

    const intactCheck = verifyAuditLogChain();
    assert.equal(intactCheck.intact, true);
    assert.equal(intactCheck.totalChained, 3);
    assert.equal(intactCheck.brokenIds.length, 0);

    // Tamper with middle audit log details
    const logs = getAuditLogs();
    logs[1].details = 'بيانات مزورة بعد التوقيع';
    saveAuditLogs(logs);

    const tamperedCheck = verifyAuditLogChain();
    assert.equal(tamperedCheck.intact, false);
    assert.ok(tamperedCheck.brokenIds.includes(logs[1].id));
  });
});

describe('6. AES-256-GCM + PBKDF2 Encrypted Cross-Platform Exchange Roundtrip', () => {
  beforeEach(() => {
    kvSet('sovereign_clean_slate_v1', '1');
    kvRemove('travelers');
    kvRemove('sovereign_audit_logs');
  });

  it('encrypts data into SOVEREIGN-MOI-EXCHANGE-V1, rejects wrong password, and merges records on valid decrypt', async () => {
    const t: Traveler = {
      id: 'trv-sync-1',
      firstName: 'ياسر',
      secondName: 'صالح',
      thirdName: 'منصور',
      fourthName: '',
      lastName: 'العولقي',
      age: 40,
      idNumber: 'Y7766554',
      idType: 'جواز',
      country: 'اليمن',
      governorate: 'شبوة',
      phone: '777999888',
      vettingResult: 'سليم',
      destination: 'الرياض',
      visitReason: 'عمل',
      investigatingOfficer: '',
      agency: 'مكتب السلام',
      center: 'منفذ الوديعة',
      travelAllowed: 'نعم',
      status: 'مؤشر',
      returnReason: '',
      sponsorName: 'مؤسسة الخليج',
      entryDate: '2026-12-04',
      sourceFileName: 'sync.xlsx',
      createdAt: '2026-12-04T08:00:00.000Z',
      updatedAt: '2026-12-04T08:00:00.000Z'
    };
    saveTravelers([t]);

    const envelope = await buildEncryptedExchangeEnvelope('StrongSovereignPass#2026');
    assert.equal(envelope.format, 'SOVEREIGN-MOI-EXCHANGE-V1');
    assert.equal(envelope.cipher, 'AES-256-GCM');
    assert.equal(envelope.iterations, 120_000);
    assert.equal(envelope.recordsSummary.travelers, 1);

    // Wipe local data before restoring/merging
    saveTravelers([]);
    assert.equal(getTravelers().length, 0);

    // Reject wrong password
    await assert.rejects(
      () => importEncryptedExchangeEnvelope(JSON.stringify(envelope), 'WrongPassword123'),
      /كلمة المرور غير صحيحة/
    );

    // Decrypt and merge cleanly with valid password
    const restored = await importEncryptedExchangeEnvelope(JSON.stringify(envelope), 'StrongSovereignPass#2026');
    assert.equal(restored.sourcePlatform, 'web');
    assert.equal(restored.totalMerged, 1);
    const listAfter = getTravelers();
    assert.equal(listAfter.length, 1);
    assert.equal(listAfter[0].idNumber, 'Y7766554');
    assert.equal(listAfter[0].sponsorName, 'مؤسسة الخليج');
  });
});

describe('7. Key-Free Local Sovereign Geographic & Route Lookup Engine', () => {
  it('computes distances and zero-key map links between Yemeni ports and cities locally', () => {
    const res = queryYemenGeoLocally('المسافة والطريق بين صنعاء وعدن ومنفذ الوديعة');
    assert.equal(res.success, true);
    assert.ok(res.text.includes('العاصمة صنعاء'));
    assert.ok(res.text.includes('مدينة عدن'));
    assert.ok(res.text.includes('منفذ الوديعة'));
    assert.ok(res.sources.some(s => s.uri.includes('https://www.google.com/maps/')));
  });
});

