package ye.gov.moi.borders.engine;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.MofaBeneficiaryEntity;
import ye.gov.moi.borders.data.entity.MofaCargoItemEntity;
import ye.gov.moi.borders.data.entity.MofaFlightLegEntity;
import ye.gov.moi.borders.data.entity.MofaVisaRequestEntity;

/**
 * محلل مذكرات وزارة الخارجية ومانيفست الطيران الدولي والأممي (UNHAS / Air-Tec UNO132H / MSF 4.1.01)
 * وإرساليات شركات النقل (أجياد / القوافل) أوفلاين بالكامل.
 */
public class MofaAndManifestParser {

    public static class ParsedMofaBundle {
        public MofaVisaRequestEntity request;
        public List<MofaBeneficiaryEntity> beneficiaries = new ArrayList<>();
        public List<MofaFlightLegEntity> legs = new ArrayList<>();
        public List<MofaCargoItemEntity> cargoItems = new ArrayList<>();
        public String docTypeLabel = "";
    }

    private static final Map<String, String> MONTHS = new HashMap<>();
    static {
        MONTHS.put("jan", "01"); MONTHS.put("january", "01");
        MONTHS.put("feb", "02"); MONTHS.put("february", "02");
        MONTHS.put("mar", "03"); MONTHS.put("march", "03");
        MONTHS.put("apr", "04"); MONTHS.put("april", "04");
        MONTHS.put("may", "05");
        MONTHS.put("jun", "06"); MONTHS.put("june", "06");
        MONTHS.put("jul", "07"); MONTHS.put("july", "07");
        MONTHS.put("aug", "08"); MONTHS.put("august", "08");
        MONTHS.put("sep", "09"); MONTHS.put("sept", "09"); MONTHS.put("september", "09");
        MONTHS.put("oct", "10"); MONTHS.put("october", "10");
        MONTHS.put("nov", "11"); MONTHS.put("november", "11");
        MONTHS.put("dec", "12"); MONTHS.put("december", "12");
    }

    public static ParsedMofaBundle tryParse(String fullText, String fileName) {
        if (fullText == null || fullText.trim().isEmpty()) return null;
        String western = ArabicTextUtils.toWesternDigits(fullText);
        String[] lines = western.split("\\r?\\n");

        if (western.matches("(?is).*\\b(?:YEMEN\\s+Freight\\s+Manifest|YEMEN\\s+Passenger\\s+Manifest|Air-Tec\\s+YEMEN|Callsign:\\s*UNO)\\b.*")) {
            return parseUnhas(western, lines, fileName);
        }
        if (western.matches("(?is).*\\b(?:MSF\\s*FLIGHT\\s*MANIFEST|BEECH-1900D|4\\.1\\.01|Pax\\s+Manifest)\\b.*")) {
            return parseMsf(western, lines, fileName);
        }
        if (western.contains("وزارة الخارجية") || western.contains("السفارة") || western.contains("الوكالة") && western.contains("جواز")) {
            return parseGeneralMofaMemo(western, lines, fileName);
        }
        return null;
    }

    private static ParsedMofaBundle parseUnhas(String fullText, String[] lines, String fileName) {
        ParsedMofaBundle bundle = new ParsedMofaBundle();
        boolean isFreight = fullText.toLowerCase(Locale.US).contains("freight manifest") || fullText.toLowerCase(Locale.US).contains("freight (kgs) on");
        String now = SovereignSeedManager.nowIso();
        String reqId = "mofa-unhas-" + UUID.randomUUID().toString().substring(0, 8);

        String callSign = extractFirst(fullText, "Callsign:\\s*([A-Z0-9\\-]+)");
        if (callSign.isEmpty()) callSign = extractFirst(fileName, "(UNO\\d+[A-Z0-9\\-]*)");
        if (callSign.isEmpty()) callSign = "UNO132H";

        String flightDate = parseDateToIso(extractFirst(fullText, "Date:\\s*([^\\n\\r]+)"));
        String operator = extractFirst(fullText, "Operated\\s+By\\s+([^\\n\\r]+)");
        if (operator.isEmpty()) operator = "Air-Tec YEMEN / UNHAS";

        String aircraft = extractFirst(fullText, "Aircraft:\\s*([^\\n\\r]+)");
        if (aircraft.isEmpty()) aircraft = "ZS-SNJ (Beech 1900)";

        Map<String, MofaFlightLegEntity> legsMap = new LinkedHashMap<>();
        Pattern legPat = Pattern.compile("^([A-Za-z'\\-\\s]+-->\\s*[A-Za-z'\\-\\s]+(?:\\([A-Z0-9.\\-]+\\))?)\\s+UTC:\\s*ETD:\\s*(\\d{1,2}:\\d{2})\\s+ETA:\\s*(\\d{1,2}:\\d{2})\\s+Local\\s+time:\\s*ETD:\\s*(\\d{1,2}:\\d{2})\\s+ETA:\\s*(\\d{1,2}:\\d{2})(.*)$", Pattern.CASE_INSENSITIVE);
        Pattern paxRow = Pattern.compile("^(\\d{1,3})\\s+(.+?)\\s+(\\d{7,9})\\s+(.+?)\\s+(\\d{6,8})\\s+([A-Za-z\\s,.'\\-]+?)\\s+((?:UNLP|EU\\s*LP|LP|NP)#\\s*[A-Z0-9\\-]+)\\s+(.+)$", Pattern.CASE_INSENSITIVE);
        Pattern freightRow = Pattern.compile("^(\\d{1,3})\\s+(.+?)\\s+(\\d{7,9})\\s+(.+?)\\s+(\\d{6,8})\\s+(\\d+(?:\\.\\d+)?)\\s+(\\d+)\\s+([A-Za-z'\\-]+)\\s+([A-Za-z'\\-]+)(?:\\s+(.*))?$", Pattern.CASE_INSENSITIVE);

        String currentSector = "";
        boolean inTable = false;

        for (String raw : lines) {
            String line = raw.trim();
            if (line.isEmpty()) continue;

            Matcher lm = legPat.matcher(line);
            if (lm.find()) {
                String legName = lm.group(1).replaceAll("\\s+", " ").trim();
                currentSector = legName;
                if (!legsMap.containsKey(legName)) {
                    MofaFlightLegEntity leg = new MofaFlightLegEntity();
                    leg.id = "leg-" + UUID.randomUUID().toString().substring(0, 8);
                    leg.requestId = reqId;
                    leg.legName = legName;
                    leg.etdUtc = lm.group(2);
                    leg.etaUtc = lm.group(3);
                    leg.etdLocal = lm.group(4);
                    leg.etaLocal = lm.group(5);
                    String tail = lm.group(6) == null ? "" : lm.group(6);
                    leg.paxOn = parseIntSafe(extractFirst(tail, "Pax\\s+on\\s+at\\s+[^:]+:\\s*(\\d+)"));
                    leg.paxOff = parseIntSafe(extractFirst(tail, "Pax\\s+off\\s+at\\s+[^:]+:\\s*(\\d+)"));
                    leg.totalPax = parseIntSafe(extractFirst(tail, "Total\\s+pax\\s+on\\s+sector:\\s*(\\d+)"));
                    leg.freightOnKg = parseIntSafe(extractFirst(tail, "Freight\\s*\\(kgs\\)\\s+on\\s+at\\s+[^:]+:\\s*(\\d+)"));
                    leg.totalFreightKg = parseIntSafe(extractFirst(tail, "Total\\s+freight\\s*\\(kgs\\)\\s+on\\s+sector:\\s*(\\d+)"));
                    legsMap.put(legName, leg);
                }
                continue;
            }

            if (line.matches("(?i)^No\\s+(?:Pax|Item)\\s+Book\\s+No.*")) {
                inTable = true;
                continue;
            }
            if (line.matches("(?i)^(?:Page|Report\\s+Printed).*")) {
                inTable = false;
                continue;
            }
            if (!inTable) continue;

            if (isFreight) {
                Matcher fm = freightRow.matcher(line);
                if (fm.find()) {
                    MofaCargoItemEntity c = new MofaCargoItemEntity();
                    c.id = "cargo-" + UUID.randomUUID().toString().substring(0, 8);
                    c.requestId = reqId;
                    c.routing = currentSector.isEmpty() ? fm.group(8) + " --> " + fm.group(9) : currentSector;
                    c.description = fm.group(2).trim();
                    c.bookNumber = fm.group(3).trim();
                    c.agency = fm.group(4).trim();
                    c.accountNumber = fm.group(5).trim();
                    c.weightKg = parseDoubleSafe(fm.group(6));
                    c.packsCount = parseIntSafe(fm.group(7));
                    c.startPoint = fm.group(8).trim();
                    c.endPoint = fm.group(9).trim();
                    String tail = fm.group(10) == null ? "" : fm.group(10).trim();
                    c.awbNumber = extractFirst(tail, "(AWB#\\s*[0-9\\-\\s]+)");
                    c.remark = tail;
                    bundle.cargoItems.add(c);
                }
            } else {
                Matcher pm = paxRow.matcher(line);
                if (pm.find()) {
                    String rawName = pm.group(2).trim();
                    NameSanitizer.NameValidationResult nameRes = NameSanitizer.extractAndValidatePersonName(rawName, true);
                    String rawPass = pm.group(7).trim();
                    String passport = rawPass.replaceAll("(?i)^(?:UNLP|EU\\s*LP|LP|NP)#\\s*", "").replaceAll("\\s+", "").toUpperCase(Locale.US);
                    if (!nameRes.isValid || !NameSanitizer.isValidPassportOrDocNumber(passport)) continue;

                    MofaBeneficiaryEntity b = new MofaBeneficiaryEntity();
                    b.id = "pax-" + UUID.randomUUID().toString().substring(0, 8);
                    b.requestId = reqId;
                    b.fullName = nameRes.fullName;
                    b.fullNameEn = nameRes.fullName;
                    b.passportNumber = passport;
                    b.passportType = rawPass.toUpperCase(Locale.US).contains("UNLP") ? "جواز مرور أمم متحدة (UN LP)" :
                                     rawPass.toUpperCase(Locale.US).contains("LP#") ? "جواز مرور الاتحاد الأوروبي (EU LP)" : "عادي";
                    b.bookingNumber = pm.group(3).trim();
                    b.agencyName = pm.group(4).trim();
                    b.accountNumber = pm.group(5).trim();
                    b.nationality = pm.group(6).trim();
                    b.gender = rawName.matches("(?i).*\\b(?:Ms|Mrs|Miss)\\.?$") ? "أنثى" : "ذكر";
                    b.sectorRoute = currentSector;
                    b.comment = pm.group(8).trim();
                    b.profession = b.comment;
                    bundle.beneficiaries.add(b);
                }
            }
        }

        bundle.legs.addAll(legsMap.values());
        MofaVisaRequestEntity req = new MofaVisaRequestEntity();
        req.id = reqId;
        req.memoNumber = callSign + "-" + flightDate;
        req.memoDate = flightDate;
        req.flightDate = flightDate;
        req.organization = operator;
        req.organizationType = "وكالة أمم متحدة (UN)";
        req.requestType = isFreight ? "مانيفست شحن جوي (بضائع)" : "مانيفست رحلة طيران";
        req.operatorName = operator;
        req.aircraftType = aircraft;
        req.callSign = callSign;
        req.route = bundle.legs.isEmpty() ? "Djibouti --> ADEN --> SANAA" : bundle.legs.get(0).legName;
        req.totalPassengers = bundle.beneficiaries.size();
        for (MofaCargoItemEntity c : bundle.cargoItems) {
            req.totalPacks += c.packsCount;
            req.totalCargoKg += c.weightKg;
        }
        req.entryDate = UnifiedRecordUtils.todayIsoDate();
        req.sourceFileName = fileName;
        req.mofaDirective = isFreight
            ? "تصريح شحن بضائع جوية على رحلة " + callSign + " (" + req.totalPacks + " طرد / " + req.totalCargoKg + " كجم)"
            : "تسهيل عبور ركاب الأمم المتحدة على رحلة " + callSign + " (" + req.totalPassengers + " راكب)";
        req.additionalInfo = UnifiedRecordUtils.composeEnrichedAdditionalInfo(req.mofaDirective, fileName, req.entryDate, null);
        req.approvalStatus = "معتمد رسمياً";
        req.securityClearanceStatus = "معتمد";
        req.createdAt = now;
        req.updatedAt = now;

        bundle.request = req;
        bundle.docTypeLabel = isFreight ? "مانيفست شحن جوي (" + callSign + ")" : "مانيفست ركاب (" + callSign + ")";
        return bundle;
    }

    private static ParsedMofaBundle parseMsf(String fullText, String[] lines, String fileName) {
        ParsedMofaBundle bundle = new ParsedMofaBundle();
        String now = SovereignSeedManager.nowIso();
        String reqId = "mofa-msf-" + UUID.randomUUID().toString().substring(0, 8);
        String flightDate = parseDateToIso(fullText);
        String callSign = extractFirst(fullText, "\\b(MSF\\d+|UNO\\d+)\\b");
        if (callSign.isEmpty()) callSign = "MSF1";

        boolean inPax = false;
        boolean inFreight = false;
        String currentSector = "";

        Pattern msfPaxAnchor = Pattern.compile("\\s+(MSF[A-Z]*)\\s+(OC[A-Z0-9\\-]+)\\s+(PM\\d+/\\d+)\\s*(.*)$", Pattern.CASE_INSENSITIVE);
        Pattern legPat = Pattern.compile("^(\\(\\d\\)\\.[A-Z]{3}\\s*-\\s*\\(\\d\\)\\.[A-Z]{3}\\s*\\([^)]+\\))\\s+(\\d{1,2}:\\d{2})\\s+(\\d{1,2}:\\d{2})\\s+(\\d{1,2}:\\d{2})\\s+(\\d{1,2}:\\d{2})\\s+(\\d{1,2}:\\d{2})\\s+(\\d{1,2}:\\d{2})\\s+(.+)$", Pattern.CASE_INSENSITIVE);

        for (String raw : lines) {
            String line = raw.trim();
            if (line.isEmpty()) continue;
            if (line.matches("(?i)^Pax\\s+Manifest$")) { inPax = true; inFreight = false; continue; }
            if (line.matches("(?i)^Freight\\s+Manifest$")) { inFreight = true; inPax = false; continue; }

            Matcher legM = legPat.matcher(line);
            if (legM.find()) {
                MofaFlightLegEntity leg = new MofaFlightLegEntity();
                leg.id = "leg-" + UUID.randomUUID().toString().substring(0, 8);
                leg.requestId = reqId;
                leg.legName = legM.group(1);
                leg.flightTime = legM.group(2);
                leg.etdLocal = legM.group(3);
                leg.etaLocal = legM.group(4);
                leg.etdUtc = legM.group(6);
                leg.etaUtc = legM.group(7);
                leg.airportStop = legM.group(8);
                leg.fuelLiters = parseIntSafe(extractFirst(leg.airportStop, "(\\d+)\\s*l\\b"));
                bundle.legs.add(leg);
                continue;
            }

            if (line.matches("(?i)^\\(\\d\\)\\.[A-Z]{3}\\s*-\\s*\\(\\d\\)\\.[A-Z]{3}.*") && !line.contains("MSF")) {
                currentSector = extractFirst(line, "^(\\(\\d\\)\\.[A-Z]{3}(?:\\s*-\\s*\\(\\d\\)\\.[A-Z]{3})+)");
                continue;
            }

            if (inPax) {
                Matcher m = msfPaxAnchor.matcher(line);
                if (m.find()) {
                    String before = line.substring(0, m.start()).trim();
                    Matcher left = Pattern.compile("^([A-Za-z'\\-\\s]+?/[A-Za-z'\\-\\s]+?)\\s+([MW])\\s+(.+)$", Pattern.CASE_INSENSITIVE).matcher(before);
                    if (left.find()) {
                        String[] parts = left.group(1).split("/");
                        String reordered = (parts.length > 1 ? parts[1].trim() : "") + " " + parts[0].trim();
                        NameSanitizer.NameValidationResult nameRes = NameSanitizer.extractAndValidatePersonName(reordered, true);
                        String natPass = left.group(3).replaceAll("([a-z])([A-Z]{1,4}\\d{5,12})$", "$1 $2");
                        Matcher np = Pattern.compile("^(.+?)\\s+([A-Z]{0,4}\\d{5,12}[A-Z0-9]{0,3})$", Pattern.CASE_INSENSITIVE).matcher(natPass);
                        if (nameRes.isValid && np.find() && NameSanitizer.isValidPassportOrDocNumber(np.group(2))) {
                            MofaBeneficiaryEntity b = new MofaBeneficiaryEntity();
                            b.id = "pax-" + UUID.randomUUID().toString().substring(0, 8);
                            b.requestId = reqId;
                            b.fullName = nameRes.fullName;
                            b.fullNameEn = nameRes.fullName;
                            b.nationality = np.group(1).replaceAll(",$", "").trim();
                            b.passportNumber = np.group(2).toUpperCase(Locale.US);
                            b.gender = "W".equalsIgnoreCase(left.group(2)) ? "أنثى" : "ذكر";
                            b.orgCode = m.group(1).toUpperCase(Locale.US);
                            b.projectCode = m.group(2).toUpperCase(Locale.US);
                            b.paxIdNumber = m.group(3).toUpperCase(Locale.US);
                            b.agencyName = b.orgCode;
                            b.sectorRoute = currentSector;
                            b.profession = m.group(4) == null ? "كادر طبي / إنساني" : m.group(4).trim();
                            bundle.beneficiaries.add(b);
                        }
                    }
                }
            } else if (inFreight && line.toUpperCase(Locale.US).contains("MSF")) {
                Matcher cm = Pattern.compile("^(.*?)\\s+(MSF[A-Z]*)\\s+(OC[A-Z0-9\\-]+)\\s+(CM\\d+/\\d+)\\s+(.*)$", Pattern.CASE_INSENSITIVE).matcher(line);
                if (cm.find()) {
                    MofaCargoItemEntity c = new MofaCargoItemEntity();
                    c.id = "cargo-" + UUID.randomUUID().toString().substring(0, 8);
                    c.requestId = reqId;
                    c.routing = currentSector;
                    c.description = cm.group(1).trim();
                    c.org = cm.group(2).toUpperCase(Locale.US);
                    c.shippingNumber = cm.group(4).toUpperCase(Locale.US);
                    String tail = cm.group(5);
                    c.weightKg = parseDoubleSafe(extractFirst(tail, "([\\d.]+)\\s*kg"));
                    c.packsCount = parseIntSafe(extractFirst(tail, "\\b(\\d+)\\s+[\\d.]+\\s*kg"));
                    if (c.packsCount == 0) c.packsCount = 1;
                    c.remark = tail;
                    bundle.cargoItems.add(c);
                }
            }
        }

        MofaVisaRequestEntity req = new MofaVisaRequestEntity();
        req.id = reqId;
        req.memoNumber = callSign + "-" + flightDate;
        req.memoDate = flightDate;
        req.flightDate = flightDate;
        req.organization = "منظمة أطباء بلا حدود (MSF Aviation)";
        req.organizationType = "منظمة دولية (INGO)";
        req.requestType = !bundle.cargoItems.isEmpty() && !bundle.beneficiaries.isEmpty()
            ? "مانيفست رحلة وشحن جوي"
            : (!bundle.cargoItems.isEmpty() ? "مانيفست شحن جوي (بضائع)" : "مانيفست رحلة طيران");
        req.operatorName = "MSF Aviation";
        req.aircraftType = "BEECH-1900D";
        req.callSign = callSign;
        req.route = bundle.legs.isEmpty() ? "JIB - ADE - SAH - JIB" : bundle.legs.get(0).legName;
        req.totalPassengers = bundle.beneficiaries.size();
        for (MofaCargoItemEntity c : bundle.cargoItems) {
            req.totalPacks += c.packsCount;
            req.totalCargoKg += c.weightKg;
        }
        req.entryDate = UnifiedRecordUtils.todayIsoDate();
        req.sourceFileName = fileName;
        req.mofaDirective = "مانيفست منظمة أطباء بلا حدود (" + callSign + ") — " + req.totalPassengers + " راكب و " + bundle.cargoItems.size() + " شحنة.";
        req.additionalInfo = UnifiedRecordUtils.composeEnrichedAdditionalInfo(req.mofaDirective, fileName, req.entryDate, null);
        req.approvalStatus = "معتمد رسمياً";
        req.securityClearanceStatus = "معتمد";
        req.createdAt = now;
        req.updatedAt = now;

        bundle.request = req;
        bundle.docTypeLabel = "مانيفست طيران أطباء بلا حدود (" + callSign + ")";
        return bundle;
    }

    private static ParsedMofaBundle parseGeneralMofaMemo(String fullText, String[] lines, String fileName) {
        ParsedMofaBundle bundle = new ParsedMofaBundle();
        String now = SovereignSeedManager.nowIso();
        String reqId = "mofa-memo-" + UUID.randomUUID().toString().substring(0, 8);
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());

        Pattern passPattern = Pattern.compile("\\b([A-Z]{0,3}\\d{6,11})\\b");
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.length() < 8) continue;
            Matcher pm = passPattern.matcher(trimmed);
            if (pm.find()) {
                String pass = pm.group(1);
                if (NameSanitizer.isValidPassportOrDocNumber(pass)) {
                    String withoutPass = trimmed.replace(pass, " ").trim();
                    NameSanitizer.NameValidationResult nameRes = NameSanitizer.extractAndValidatePersonName(withoutPass, true);
                    if (nameRes.isValid) {
                        MofaBeneficiaryEntity b = new MofaBeneficiaryEntity();
                        b.id = "ben-" + UUID.randomUUID().toString().substring(0, 8);
                        b.requestId = reqId;
                        b.fullName = nameRes.fullName;
                        b.passportNumber = pass;
                        b.nationality = "غير محدد";
                        b.profession = "مستفيد مذكرة";
                        bundle.beneficiaries.add(b);
                    }
                }
            }
        }

        MofaVisaRequestEntity req = new MofaVisaRequestEntity();
        req.id = reqId;
        req.memoNumber = "و-" + (1000 + (int)(Math.random() * 8999));
        req.memoDate = today;
        req.organization = "وزارة الخارجية / جهة دولية";
        req.organizationType = "منظمة دولية (INGO)";
        req.requestType = "طلب تأشيرة دخول";
        req.totalPassengers = bundle.beneficiaries.size();
        req.entryDate = today;
        req.sourceFileName = fileName;
        req.mofaDirective = "مذكرة خارجية مستخرجة تلقائياً (" + bundle.beneficiaries.size() + " مستفيد).";
        req.additionalInfo = UnifiedRecordUtils.composeEnrichedAdditionalInfo(req.mofaDirective, fileName, req.entryDate, null);
        req.approvalStatus = "قيد الفحص";
        req.securityClearanceStatus = "بانتظار الفحص";
        req.createdAt = now;
        req.updatedAt = now;

        bundle.request = req;
        bundle.docTypeLabel = "مذكرة وزارة الخارجية والتأشيرات";
        return bundle;
    }

    private static String extractFirst(String text, String regex) {
        if (text == null) return "";
        Matcher m = Pattern.compile(regex, Pattern.CASE_INSENSITIVE).matcher(text);
        return m.find() && m.group(1) != null ? m.group(1).trim() : "";
    }

    private static int parseIntSafe(String s) {
        try { return s == null || s.isEmpty() ? 0 : Integer.parseInt(s.trim()); }
        catch (Exception e) { return 0; }
    }

    private static double parseDoubleSafe(String s) {
        try { return s == null || s.isEmpty() ? 0 : Double.parseDouble(s.trim()); }
        catch (Exception e) { return 0; }
    }

    private static String parseDateToIso(String txt) {
        if (txt != null) {
            Matcher m = Pattern.compile("(\\d{1,2})[\\s,\\-]+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[\\s,\\-]+(\\d{2,4})", Pattern.CASE_INSENSITIVE).matcher(txt);
            if (m.find()) {
                String day = m.group(1).length() == 1 ? "0" + m.group(1) : m.group(1);
                String month = MONTHS.getOrDefault(m.group(2).toLowerCase(Locale.US), "01");
                String year = m.group(3).length() == 2 ? "20" + m.group(3) : m.group(3);
                return year + "-" + month + "-" + day;
            }
        }
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }
}
