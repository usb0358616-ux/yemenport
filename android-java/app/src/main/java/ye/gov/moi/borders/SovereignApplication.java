package ye.gov.moi.borders;

import android.app.Application;

import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;

import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;

public class SovereignApplication extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        try {
            PDFBoxResourceLoader.init(getApplicationContext());
        } catch (Exception ignored) {
        }
        AppDatabase.DB_EXECUTOR.execute(() -> SovereignSeedManager.seedIfNeeded(getApplicationContext()));
    }
}
