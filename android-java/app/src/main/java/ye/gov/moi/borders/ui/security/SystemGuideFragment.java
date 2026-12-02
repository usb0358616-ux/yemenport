package ye.gov.moi.borders.ui.security;

import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.ui.main.MainActivity;

/**
 * الدليل التفاعلي والشرح العام للمنظومة (متاح أوفلاين بالكامل داخل تطبيق الأندرويد)
 */
public class SystemGuideFragment extends Fragment {

    private TextView tvRoleDetails;
    private TextView tvWorkflowText;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_system_guide, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        tvRoleDetails = view.findViewById(R.id.tvGuideRoleDetails);
        tvWorkflowText = view.findViewById(R.id.tvGuideWorkflowText);

        view.findViewById(R.id.btnRoleEntry).setOnClickListener(v -> showRole("entry"));
        view.findViewById(R.id.btnRoleBranch).setOnClickListener(v -> showRole("branch"));
        view.findViewById(R.id.btnRoleGov).setOnClickListener(v -> showRole("gov"));
        view.findViewById(R.id.btnRoleOfficer).setOnClickListener(v -> showRole("officer"));

        view.findViewById(R.id.btnJumpQr).setOnClickListener(v -> jump(new FieldQrScannerFragment(), getString(R.string.nav_qr_scanner)));
        view.findViewById(R.id.btnJumpPreEntry).setOnClickListener(v -> jump(new PreEntryOsintFragment(), getString(R.string.nav_pre_entry_osint)));
        view.findViewById(R.id.btnJumpSponsors).setOnClickListener(v -> jump(new SponsorHotelCardFragment(), getString(R.string.nav_sponsors_hotels)));
        view.findViewById(R.id.btnJumpForensics).setOnClickListener(v -> jump(new ForensicsShiftsFragment(), getString(R.string.nav_forensics_shifts)));

        showRole("entry");

        tvWorkflowText.setText(
            "1) المرحلة الأولى (المدخلون): تسجيل طلب الإذن المسبق ورفع ملف المنفيست (مراقب تلقائياً قبل الوصول بـ 8 و 6 ساعات).\n\n" +
            "2) المرحلة الثانية (مسؤولو الفروع): فحص نتائج OSINT والمناطق الحساسة (عبس، عيدنة، حرض، ميدي، البقع، باب المندب) وإرفاق مرجع استخبارات الشرطة.\n\n" +
            "3) المرحلة الثالثة (مسؤولو المحافظات): الاعتماد النهائي البشري أو الإرجاع — لا يوجد قرار حظر آلي نهائي أبداً.\n\n" +
            "4) بديل حجز الجواز: يُمنع حجز جواز الوافد؛ يُستبدل بضامن محلي غير 000 + تأمين مالي + بطاقة QR، وتُتابع مهلة الفندق خلال 24 ساعة.\n\n" +
            "5) طوارئ 000 والأسماء المشتبهة: كشف فوري لأي رقم وطني يبدأ بـ 000، ومطابقة صوتية ثنائية اللغة (Mohamed/محمد)، مع إغلاق الضمان بمسح باركود المغادرة."
        );
    }

    private void showRole(String key) {
        if ("entry".equals(key)) {
            tvRoleDetails.setText("واجب المدخلين (المرحلة 1): إدخال المسافر، فحص الجواز، ربط الضامن المحلي، وتحميل المنفيست المبكر دون إصدار اعتماد نهائي.");
        } else if ("branch".equals(key)) {
            tvRoleDetails.setText("واجب مسؤولي الفروع (المرحلة 2): تشييك صحة الضامن، تدقيق مؤشرات OSINT، مطابقة المناطق الحساسة، ورفع التوصية مع مرجع الشرطة إلى المحافظة.");
        } else if ("gov".equals(key)) {
            tvRoleDetails.setText("واجب مسؤولي المحافظات (المرحلة 3): السلطة النهائية للاعتماد أو الإرجاع أو تسوية +400 جواز محتجز متراكم وإغلاق الإشكالات.");
        } else {
            tvRoleDetails.setText("واجب ضباط الميدان والنقاط: مسح بطاقات QR عبر الكاميرا لتسجيل (الزمان–المكان–الضابط)، متابعة تأخير الفنادق 24 ساعة، ومسح باركود المغادرة.");
        }
    }

    private void jump(Fragment f, String title) {
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).switchFragment(f, title);
        }
    }
}
