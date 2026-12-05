package ye.gov.moi.borders.data;

import android.content.Context;
import android.content.SharedPreferences;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

import ye.gov.moi.borders.data.entity.BrainFactEntity;
import ye.gov.moi.borders.data.entity.BrainRuleEntity;
import ye.gov.moi.borders.data.entity.HeldPassportEntity;
import ye.gov.moi.borders.data.entity.OfficerShiftEntity;
import ye.gov.moi.borders.data.entity.PortOfficerEntity;
import ye.gov.moi.borders.data.entity.PreEntryPermitEntity;
import ye.gov.moi.borders.data.entity.QrCheckpointEventEntity;
import ye.gov.moi.borders.data.entity.SovereignPortEntity;
import ye.gov.moi.borders.data.entity.SponsorAndCardEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.RbacManager;

public class SovereignSeedManager {

    private static final String PREFS_NAME = "sovereign_clean_slate_prefs";
    private static final String KEY_CLEAN_SLATE = "clean_slate_v1";
    private static final String KEY_AUTO_WIPED = "auto_wipe_20261202_v1";

    public static boolean isCleanSlateMode(Context context) {
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_CLEAN_SLATE, false);
    }

    public static void resetOperationalData(Context context, boolean includeAuditLogs) {
        Context appCtx = context.getApplicationContext();
        AppDatabase db = AppDatabase.getInstance(appCtx);
        db.runInTransaction(() -> {
            db.travelerDao().deleteAll();
            db.mofaDao().deleteAllCargo();
            db.mofaDao().deleteAllLegs();
            db.mofaDao().deleteAllBeneficiaries();
            db.mofaDao().deleteAllRequests();

            db.modulesDao().deleteAllSeizures();
            db.modulesDao().deleteAllMigrants();
            db.modulesDao().deleteAllRefugees();
            db.modulesDao().deleteAllForeigners();
            db.modulesDao().deleteAllPermits();
            db.modulesDao().deleteAllCitizenshipCases();
            db.modulesDao().deleteAllCompanies();
            db.modulesDao().deleteAllCorrespondences();
            db.modulesDao().deleteAllMovements();
            db.modulesDao().deleteAllReports();

            db.securityOperationsDao().deleteAllPreEntryPermits();
            db.securityOperationsDao().deleteAllQrEvents();
            db.securityOperationsDao().deleteAllSponsorCards();
            db.securityOperationsDao().deleteAllHeldPassports();
            db.securityOperationsDao().deleteAllShifts();

            db.brainDao().deleteNonFoundationalRules();
            db.brainDao().deleteAllMappings();
            db.brainDao().deleteAllHandwriting();
            db.brainDao().clearChat();

            if (includeAuditLogs) {
                db.userAndAuditDao().deleteAllAuditLogs();
            }
        });
        db.checkpointWal();

        appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_CLEAN_SLATE, true)
            .putBoolean(KEY_AUTO_WIPED, true)
            .apply();
    }

    public static void ensureInitialCleanSlateReset(Context context) {
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_AUTO_WIPED, false)) {
            resetOperationalData(appCtx, true);
        }
    }

    public static String nowIso() {
        return new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).format(new Date());
    }

    public static void seedIfNeeded(Context context) {
        ensureInitialCleanSlateReset(context);
        AppDatabase db = AppDatabase.getInstance(context);
        String now = nowIso();

        String defaultHash = RbacManager.hashPasswordLocal("123456");
        List<UserEntity> govUsers = new ArrayList<>();
        govUsers.add(makeUser("usr-1", "admin", defaultHash, "مدير العمليات المركزية",
            "مدير عام", "غرفة العمليات المركزية والسيطرة - المركز الرئيسي (صنعاء)", "10001", now));
        govUsers.add(makeUser("usr-gov", "governorate", defaultHash, "مسؤول المحافظة للاعتماد النهائي",
            "مسؤول محافظة", "إدارة الجوازات والرقابة - أمانة العاصمة صنعاء", "10110", now));
        govUsers.add(makeUser("usr-branch", "branch", defaultHash, "مسؤول الفرع للتشييك والتحري",
            "مسؤول فرع", "فرع مطار صنعاء الدولي والمنفذ الميداني", "10205", now));
        govUsers.add(makeUser("usr-2", "supervisor", defaultHash, "مشرف المنافذ المناوب",
            "مدير إدارة", "مطار صنعاء الدولي", "10204", now));
        govUsers.add(makeUser("usr-3", "officer", defaultHash, "نقيب / ضابط منفذ ومباينة",
            "محقق أول", "منفذ الوديعة البري", "20418", now));
        govUsers.add(makeUser("usr-4", "user", defaultHash, "موظف إدخال الجوازات",
            "موظف إدخال بيانات", "منفذ شحن البري", "30912", now));
        db.userAndAuditDao().insertUsersIfAbsent(govUsers);

        if (db.modulesDao().countPorts() == 0) {
            List<SovereignPortEntity> ports = new ArrayList<>();
            ports.add(makePort("port-1", "مطار صنعاء الدولي", "منفذ جوي", "أمانة العاصمة", "SAH"));
            ports.add(makePort("port-2", "مطار عدن الدولي", "منفذ جوي", "عدن", "ADE"));
            ports.add(makePort("port-3", "مطار سيئون الدولي", "منفذ جوي", "حضرموت", "GXF"));
            ports.add(makePort("port-4", "مطار الريان الدولي", "منفذ جوي", "حضرموت", "RIY"));
            ports.add(makePort("port-5", "مطار الغيضة الدولي", "منفذ جوي", "المهرة", "AAY"));
            ports.add(makePort("port-6", "مطار المخا الدولي", "منفذ جوي", "تعز", "MOK"));
            ports.add(makePort("port-7", "منفذ الوديعة البري", "منفذ بري", "حضرموت", "WAD"));
            ports.add(makePort("port-8", "منفذ شحن البري", "منفذ بري", "المهرة", "SHH"));
            ports.add(makePort("port-9", "منفذ صرفيت البري", "منفذ بري", "المهرة", "SAR"));
            ports.add(makePort("port-10", "منفذ حرض البري", "منفذ بري", "حجة", "HRD"));
            ports.add(makePort("port-11", "منفذ البقع البري", "منفذ بري", "صعدة", "BUQ"));
            ports.add(makePort("port-12", "منفذ علب البري", "منفذ بري", "صعدة", "ALB"));
            ports.add(makePort("port-13", "ميناء الحديدة البحري", "منفذ بحري", "الحديدة", "HOD"));
            ports.add(makePort("port-14", "ميناء عدن البحري", "منفذ بحري", "عدن", "ADN"));
            ports.add(makePort("port-15", "ميناء المكلا البحري", "منفذ بحري", "حضرموت", "MKX"));
            ports.add(makePort("port-16", "ميناء المخا البحري", "منفذ بحري", "تعز", "MKH"));
            ports.add(makePort("port-17", "ميناء الصليف البحري", "منفذ بحري", "الحديدة", "SLF"));
            ports.add(makePort("port-18", "نقطة يسلح / مكاتب الرقابة", "مركز رقابي", "صنعاء", "YSL"));
            db.modulesDao().upsertPorts(ports);
        }

        if (db.modulesDao().countOfficers() == 0) {
            PortOfficerEntity duty = new PortOfficerEntity();
            duty.id = "off-1";
            duty.name = "العقيد / عبدالكريم الماوري";
            duty.rank = "عقيد";
            duty.portOrCenter = "المركز الرئيسي - العاصمة صنعاء";
            duty.role = "ضابط منفذ";
            duty.militaryNumber = "10045";
            duty.status = "نشط";
            duty.isCurrentDutyOfficer = true;
            duty.createdAt = now;
            db.modulesDao().upsertOfficer(duty);
        }

        if (db.brainDao().countRules() == 0) {
            List<BrainRuleEntity> rules = new ArrayList<>();
            rules.add(makeRule("seed-rule-zero-fake",
                "بوابة التحقق الصارمة: رفض أي سجل يفتقد رقم جواز أو وثيقة حقيقي أو اسمه كلمة حالة/وكالة، ومنع توليد أي أرقام وهمية.",
                "بدون رقم,غير محدد,مؤشر,مرتجع", "validation_gate", "validation", 99, now));
            rules.add(makeRule("seed-rule-visa-embassy-lists",
                "كشوفات التأشيرات الصادرة من السفارة وربط الوكالات (مؤشر / مرتجع / سبب الإرتجاع / إسم الوكالة / ت الخروج) -> وحدة المسافرين.",
                "سبب الارتجاع,اسم الوكاله,حاله التاشيره,مؤشر,مرتجع,ت الخروج", "traveler", "routing", 97, now));
            rules.add(makeRule("seed-rule-seizure-memos",
                "محاضر الضبط ونقاط التفتيش (نقطة يسلح / شعبة النقل والمنافذ / بدون تصريح / جواز مضبوط) -> وحدة المضبوطات والجوازات المحتجزة.",
                "محضر ضبط,يسلح,بدون تصريح,مضبوطات,محتجز,شعبه النقل والمنافذ", "seizure", "routing", 97, now));
            rules.add(makeRule("seed-rule-correspondence-handover",
                "مذكرات طلب تسليم جوازات المكاتب وإقرارات الاستلام الموقعة باليد والبصمة -> وحدة المكاتبات والطلبات الرسمية.",
                "طلب تسليم جواز,اقرار استلام,استلمت الجواز الاصل,نرجو التكرم بالافراج,بصفته", "correspondence", "routing", 96, now));
            rules.add(makeRule("seed-rule-mofa-flights",
                "مذكرات وزارة الخارجية ومانيفست الطيران الإنساني والأممي (MSF, UNHAS, Air-Tec, UNO132H, ECHO, WHO, UNHCR) -> وحدة الخارجية والرحلات.",
                "وزاره الخارجيه,مانيفست,manifest,msf,echo,unhcr,uno132h,air-tec,unhas,callsign", "mofa_visas", "routing", 98, now));
            rules.add(makeRule("seed-rule-freight-cargo",
                "مانيفست الشحن الجوي والطرود الإغاثية (Freight Manifest / AWB# / Cold Chain / Personal Clothes) -> جدول الشحن والبضائع فقط ويُمنع تحويلها لركاب.",
                "freight manifest,yemen freight manifest,awb#,cold chain,personal clothes,packs,cargo weight", "mofa_visas", "extraction", 99, now));
            rules.add(makeRule("seed-rule-movement-permits",
                "طلبات تصاريح التنقل وخطوط السير وأوامر المهمة للوفود والمركبات بين المحافظات -> وحدة تصاريح التنقل.",
                "تصريح تنقل,تصريح مرور,خط السير,امر مهمه,نقاط التفتيش", "permit", "routing", 95, now));
            db.brainDao().insertRulesIfAbsent(rules);
        }

        if (db.brainDao().countFacts() == 0) {
            List<BrainFactEntity> facts = new ArrayList<>();
            facts.add(makeFact("fact-1", "معاني مصطلحات المانيفست", "UNLP تعني جواز مرور أمم متحدة (UN Laissez-Passer)، و EU LP جواز الاتحاد الأوروبي، و NP تعني جواز سفر وطني عادي.", "UNLP", "جواز مرور أمم متحدة", "mofa_visas", now));
            facts.add(makeFact("fact-2", "تصنيف الشحن الجوي", "اختصار AWB# يشير إلى بوليصة الشحن الجوي للبضائع والطرود الإغاثية ولا يُعامل كرقم جواز سفر.", "AWB", "بوليصة شحن جوي", "mofa_visas", now));
            facts.add(makeFact("fact-3", "حالة التأشيرات", "مؤشر تعني صدور التأشيرة وإكمال الإجراء، بينما مرتجع تعني إعادة المعاملة من السفارة لوجود ملاحظة أو سبب إرتجاع.", "Issued", "مؤشر", "traveler", now));
            db.brainDao().insertFactsIfAbsent(facts);
        }

        if (isCleanSlateMode(context)) {
            return;
        }

        if (db.securityOperationsDao().countPreEntryPermits() == 0) {
            long nowMs = System.currentTimeMillis();
            List<PreEntryPermitEntity> permits = new ArrayList<>();

            PreEntryPermitEntity p1 = new PreEntryPermitEntity();
            p1.id = "pre-001";
            p1.permitNumber = "PEP-2026-0001";
            p1.travelerName = "كارلوس فيرنانديز غوميز";
            p1.travelerNameEn = "Carlos Fernandez Gomez";
            p1.passportNumber = "ESP991240";
            p1.nationality = "إسبانيا";
            p1.destinationGovernorate = "صنعاء";
            p1.entryPort = "مطار صنعاء الدولي";
            p1.carrierName = "UNHAS Flight";
            p1.flightNumber = "UNO132H";
            p1.expectedArrivalMs = nowMs + (5L * 3600000L);
            p1.visitPurpose = "مهمة إغاثية ميدانية";
            p1.localSponsorName = "مكتب أطباء بلا حدود الإسبانية";
            p1.localSponsorPhone = "771122334";
            p1.osintSummary = "سجل مهني موثق بالبعثات الطبية — مرفوع لاعتماد المحافظة النهائي.";
            p1.osintRiskScore = 34;
            p1.osintAdvisoryFlags = "تحذير: المنفيست لم يُرفع وأقل من 6 ساعات للوصول";
            p1.policeIntelRef = "PI-2026-8841";
            p1.approvalStage = "بانتظار_اعتماد_المحافظة";
            p1.enteredBy = "موظف إدخال الجوازات";
            p1.branchCheckedBy = "مسؤول الفرع للتشييك والتحري";
            p1.branchRecommendation = "مطابق مع مذكرة الخارجية";
            p1.qrVerificationCode = "YEM-PEP-2026-0001";
            p1.createdAt = now;
            p1.updatedAt = now;
            permits.add(p1);

            PreEntryPermitEntity p2 = new PreEntryPermitEntity();
            p2.id = "pre-002";
            p2.permitNumber = "PEP-2026-0002";
            p2.travelerName = "محمد علي صالح الحيدري";
            p2.travelerNameEn = "Mohamed Ali Saleh Al-Haidari";
            p2.passportNumber = "08441209";
            p2.nationalId = "0004519823";
            p2.nationality = "اليمن";
            p2.destinationGovernorate = "الحديدة";
            p2.entryPort = "منفذ شحن البري";
            p2.carrierName = "النقل البري الدولي";
            p2.flightNumber = "BUS-SHN-402";
            p2.expectedArrivalMs = nowMs + (7L * 3600000L);
            p2.visitPurpose = "توريدات اتجاه عبس / عيدنة";
            p2.localSponsorName = "مؤسسة الشرق للتوريدات";
            p2.localSponsorPhone = "774556677";
            p2.osintSummary = "مؤشر إرشادي: رقم وطني يبدأ بـ 000 + نطاق حساس (عيدنة) — بانتظار تشييك الفرع.";
            p2.osintRiskScore = 78;
            p2.osintAdvisoryFlags = "رقم وطني 000 | منطقة حساسة: عيدنة | منفيست < 8 ساعات";
            p2.approvalStage = "بانتظار_تشييك_الفرع";
            p2.enteredBy = "موظف إدخال الجوازات";
            p2.qrVerificationCode = "YEM-PEP-2026-0002";
            p2.createdAt = now;
            p2.updatedAt = now;
            permits.add(p2);

            db.securityOperationsDao().insertPreEntryPermits(permits);
        }

        if (db.securityOperationsDao().countSponsorCards() == 0) {
            long nowMs = System.currentTimeMillis();
            SponsorAndCardEntity c1 = new SponsorAndCardEntity();
            c1.id = "sp-001";
            c1.travelerName = "تيسير عبدالرحمن محمود";
            c1.passportNumber = "A8841209";
            c1.nationality = "الأردن";
            c1.entryPort = "مطار صنعاء الدولي";
            c1.entryTimestampMs = nowMs - (6L * 3600000L);
            c1.localSponsorName = "مستشفى الثورة العام - صنعاء";
            c1.localSponsorNationalId = "1049281722";
            c1.localSponsorPhone = "777112233";
            c1.localSponsorAddress = "صنعاء - التحرير";
            c1.hotelOrLandlordName = "فندق تاج سبأ";
            c1.hotelNotifiedAt = now;
            c1.qrCardSerial = "QRC-2026-0001";
            c1.qrCardCode = "YEM-IDQR-2026-0001";
            c1.depositAmountYer = 50000L;
            c1.depositStatus = "محجوز_تأمين";
            c1.createdAt = now;
            c1.updatedAt = now;
            db.securityOperationsDao().upsertSponsorCard(c1);

            SponsorAndCardEntity c2 = new SponsorAndCardEntity();
            c2.id = "sp-002";
            c2.travelerName = "سالم مبارك المهندس";
            c2.passportNumber = "OM7712904";
            c2.nationality = "عمان";
            c2.entryPort = "منفذ شحن البري";
            c2.entryTimestampMs = nowMs - (30L * 3600000L);
            c2.localSponsorName = "شركة الرواد للإنشاءات";
            c2.localSponsorNationalId = "000918273";
            c2.localSponsorPhone = "771889900";
            c2.localSponsorAddress = "الحديدة - عيدنة";
            c2.hotelOrLandlordName = "شقق الواحة المفروشة";
            c2.qrCardSerial = "QRC-2026-0002";
            c2.qrCardCode = "YEM-IDQR-2026-0002";
            c2.depositAmountYer = 75000L;
            c2.depositStatus = "محجوز_تأمين";
            c2.sensitiveZoneAlert = "تجاوز مهلة 24 ساعة لإخطار الفندق + هوية 000 + قرب عيدنة";
            c2.createdAt = now;
            c2.updatedAt = now;
            db.securityOperationsDao().upsertSponsorCard(c2);
        }

        if (db.securityOperationsDao().countHeldPassports() == 0) {
            List<HeldPassportEntity> held = new ArrayList<>();
            HeldPassportEntity h1 = new HeldPassportEntity();
            h1.id = "hp-001";
            h1.archiveNumber = "HLD-2022-0142";
            h1.holderName = "عبدالله سعيد القحطاني";
            h1.passportNumber = "KSA9012441";
            h1.nationality = "السعودية";
            h1.heldAtPort = "منفذ الوديعة البري";
            h1.heldSinceDate = "2022-06-14";
            h1.reasonHeld = "حجز تقليدي قديم — ضمن ملف +400 جواز متراكم";
            h1.settlementStatus = "محتجز_قديم";
            h1.updatedAt = now;
            held.add(h1);

            HeldPassportEntity h2 = new HeldPassportEntity();
            h2.id = "hp-002";
            h2.archiveNumber = "HLD-2023-0288";
            h2.holderName = "يوسف حامد النوبي";
            h2.passportNumber = "SD5519820";
            h2.nationality = "السودان";
            h2.heldAtPort = "مطار صنعاء الدولي";
            h2.heldSinceDate = "2023-09-03";
            h2.reasonHeld = "إقامة منتهية وضمان غير مكتمل";
            h2.settlementStatus = "محتجز_قديم";
            h2.updatedAt = now;
            held.add(h2);

            db.securityOperationsDao().insertHeldPassports(held);
        }

        if (db.securityOperationsDao().countQrEvents() == 0) {
            QrCheckpointEventEntity ev1 = new QrCheckpointEventEntity();
            ev1.id = "qr-evt-001";
            ev1.qrCode = "YEM-IDQR-2026-0001";
            ev1.subjectType = "بطاقة_هوية_QR";
            ev1.subjectName = "تيسير عبدالرحمن محمود";
            ev1.passportOrDocNumber = "A8841209";
            ev1.eventType = "دخول_منفذ";
            ev1.checkpointName = "مطار صنعاء الدولي - بوابة الصالة 1";
            ev1.governorate = "صنعاء";
            ev1.officerName = "نقيب / ضابط منفذ ومباينة";
            ev1.officerRole = "محقق أول";
            ev1.timestamp = now;
            ev1.notes = "تفعيل بطاقة الهوية الرقمية بدلاً عن حجز الجواز";
            db.securityOperationsDao().insertQrEvent(ev1);
        }

        if (db.securityOperationsDao().countShifts() == 0) {
            String today = now.substring(0, 10);
            List<OfficerShiftEntity> shifts = new ArrayList<>();
            OfficerShiftEntity s1 = new OfficerShiftEntity();
            s1.id = "shf-001";
            s1.portName = "مطار صنعاء الدولي";
            s1.shiftDate = today;
            s1.shiftSlot = "صباحية (08:00-16:00)";
            s1.primaryOfficerName = "رائد / خالد المنصور";
            s1.backupOfficerName = "نقيب / يحيى السقاف";
            s1.openAlertsCount = 2;
            s1.handoverNotes = "متابعة منفيست الرحلة UNO132H ومراجعة المرحلة الثالثة.";
            s1.status = "نشطة_الآن";
            s1.updatedAt = now;
            shifts.add(s1);

            OfficerShiftEntity s2 = new OfficerShiftEntity();
            s2.id = "shf-002";
            s2.portName = "منفذ الوديعة البري";
            s2.shiftDate = today;
            s2.shiftSlot = "مسائية (16:00-00:00)";
            s2.primaryOfficerName = "نقيب / طارق العولقي";
            s2.backupOfficerName = "ملازم أول / مازن الجابري";
            s2.openAlertsCount = 1;
            s2.handoverNotes = "مسح باركود المغادرة وتصفية الضمانات المستردة.";
            s2.status = "مجدولة";
            s2.updatedAt = now;
            shifts.add(s2);

            db.securityOperationsDao().insertShifts(shifts);
        }
    }

    private static UserEntity makeUser(String id, String username, String hash, String name, String role, String port, String milNo, String now) {
        UserEntity u = new UserEntity();
        u.id = id;
        u.username = username;
        u.passwordHash = hash;
        u.name = name;
        u.role = role;
        u.portOrDepartment = port;
        u.militaryNumber = milNo;
        u.status = "نشط";
        u.createdAt = now;
        u.updatedAt = now;
        return u;
    }

    private static SovereignPortEntity makePort(String id, String name, String type, String gov, String code) {
        SovereignPortEntity p = new SovereignPortEntity();
        p.id = id;
        p.name = name;
        p.type = type;
        p.governorate = gov;
        p.code = code;
        p.status = "نشط";
        return p;
    }

    private static BrainRuleEntity makeRule(String id, String text, String keywords, String category, String type, int conf, String now) {
        BrainRuleEntity r = new BrainRuleEntity();
        r.id = id;
        r.instructionText = text;
        r.keywordsCsv = keywords;
        r.targetCategory = category;
        r.ruleType = type;
        r.isFoundational = true;
        r.enabled = true;
        r.hits = 1;
        r.confidence = conf;
        r.createdAt = now;
        r.updatedAt = now;
        return r;
    }

    private static BrainFactEntity makeFact(String id, String topic, String content, String src, String tr, String cat, String now) {
        BrainFactEntity f = new BrainFactEntity();
        f.id = id;
        f.topic = topic;
        f.content = content;
        f.sourceTerm = src;
        f.translatedTerm = tr;
        f.targetCategory = cat;
        f.tagsCsv = "أساسي,أوفلاين";
        f.hits = 1;
        f.createdAt = now;
        f.updatedAt = now;
        return f;
    }
}
