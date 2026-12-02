package ye.gov.moi.borders.engine;

import android.content.Context;

import java.util.ArrayList;
import java.util.List;

import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.entity.PassportSeizureEntity;
import ye.gov.moi.borders.data.entity.ReportEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;

public class WatchlistGuard {

    public static class WatchlistHit {
        public String level = "تنبيه أمني";
        public String reason = "";
        public String passportNumber = "";
        public String travelerName = "";
    }

    public static List<WatchlistHit> checkPersonOffline(Context context, String passportNumber, String fullName) {
        List<WatchlistHit> hits = new ArrayList<>();
        AppDatabase db = AppDatabase.getInstance(context);
        String cleanPass = passportNumber == null ? "" : passportNumber.trim().toUpperCase();

        if (!cleanPass.isEmpty()) {
            TravelerEntity existing = db.travelerDao().findByIdNumber(cleanPass);
            if (existing != null && "لا".equals(existing.travelAllowed)) {
                WatchlistHit h = new WatchlistHit();
                h.level = "حظر سفر مسجل";
                h.passportNumber = cleanPass;
                h.travelerName = existing.fullName;
                h.reason = "المسافر ممنوع من السفر مسبقاً في السجل السيادي";
                hits.add(h);
            }
            PassportSeizureEntity seizure = db.modulesDao().findSeizureByPassport(cleanPass);
            if (seizure != null) {
                WatchlistHit h = new WatchlistHit();
                h.level = "جواز مضبوط / محتجز";
                h.passportNumber = cleanPass;
                h.travelerName = seizure.travelerName;
                h.reason = "محضر ضبط رقم " + seizure.recordNumber + " (" + seizure.reason + ")";
                hits.add(h);
            }
        }

        List<ReportEntity> reports = db.modulesDao().getActiveWatchlistReports();
        String normName = ArabicTextUtils.normalizeArabic(fullName);
        for (ReportEntity r : reports) {
            boolean passMatch = !cleanPass.isEmpty() && cleanPass.equalsIgnoreCase(r.suspectPassportNumber);
            boolean nameMatch = normName.length() >= 6 && ArabicTextUtils.normalizeArabic(r.suspectFullName).contains(normName);
            if (passMatch || nameMatch) {
                WatchlistHit h = new WatchlistHit();
                h.level = r.priority != null && r.priority.contains("سري") ? "تعميم سري وعاجل" : "بلاغ ضبط نشط";
                h.passportNumber = cleanPass;
                h.travelerName = fullName;
                h.reason = r.title + " (" + r.autoNumber + ")";
                hits.add(h);
            }
        }
        return hits;
    }
}
