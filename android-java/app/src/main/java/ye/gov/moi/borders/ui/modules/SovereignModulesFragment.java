package ye.gov.moi.borders.ui.modules;

import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.List;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;

public class SovereignModulesFragment extends Fragment {

    private GenericCardAdapter adapter;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_sovereign_modules, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        RecyclerView rv = view.findViewById(R.id.rvSovereignModules);
        rv.setLayoutManager(new LinearLayoutManager(requireContext()));

        adapter = new GenericCardAdapter(item -> {
            Intent i = new Intent(requireContext(), SovereignModuleActivity.class);
            i.putExtra("module_key", item.id);
            i.putExtra("module_title", item.title);
            startActivity(i);
        });
        rv.setAdapter(adapter);
        loadModuleCounts();
    }

    @Override
    public void onResume() {
        super.onResume();
        loadModuleCounts();
    }

    private void loadModuleCounts() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            List<GenericCardAdapter.CardItem> list = new ArrayList<>();
            list.add(new GenericCardAdapter.CardItem("seizures", "محاضر الضبط والجوازات المحتجزة",
                db.modulesDao().countSeizures() + " محضر", "ضبط، فحص، إحالة وتسليم الجوازات المحتجزة", null));
            list.add(new GenericCardAdapter.CardItem("migrants", "المهاجرون غير الشرعيين",
                db.modulesDao().countMigrants() + " ملف", "مراكز الإيواء، الفحص الطبي والترحيل", null));
            list.add(new GenericCardAdapter.CardItem("refugees", "اللاجئون وتصاريح اللجوء (UNHCR)",
                db.modulesDao().countRefugees() + " سجل", "تصاريح اللجوء المؤقتة والتدقيق الأمني + QR", null));
            list.add(new GenericCardAdapter.CardItem("foreigners", "الوافدون الأجانب والإقامات",
                db.modulesDao().countForeigners() + " إقامة", "إقامات العمل والكفلاء وتأشيرات الخروج والعودة", null));
            list.add(new GenericCardAdapter.CardItem("permits", "تصاريح التنقل والتحرك الداخلي",
                db.modulesDao().countPermits() + " تصريح", "وفود المنظمات والبعثات + رمز تحقق QR أوفلاين", null));
            list.add(new GenericCardAdapter.CardItem("citizenship", "معاملات الجنسية والزواج و SLA",
                db.modulesDao().countCitizenshipCases() + " معاملة", "زواج الأجانب، التجنس ووثائق السفر", null));
            list.add(new GenericCardAdapter.CardItem("companies", "الرقابة على الشركات الـ 5 ووكالات السفر",
                db.modulesDao().countCompanies() + " منشأة", "الحج والعمرة، الصرافة، السفر، التوظيف، التأمين", null));
            list.add(new GenericCardAdapter.CardItem("correspondence", "المكاتبات والبرقيات الرسمية",
                db.modulesDao().countCorrespondences() + " وثيقة", "المذكرات الرسمية وإقرارات الاستلام والتسليم", null));
            list.add(new GenericCardAdapter.CardItem("ports", "المنافذ السيادية الـ 18 والضباط",
                db.modulesDao().countPorts() + " منفذ", "المطارات والموانئ والمنافذ البرية وضباط النوبة", null));

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> adapter.setItems(list));
        });
    }
}
