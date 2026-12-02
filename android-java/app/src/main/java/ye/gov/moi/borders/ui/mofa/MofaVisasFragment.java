package ye.gov.moi.borders.ui.mofa;

import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.tabs.TabLayout;

import java.util.ArrayList;
import java.util.List;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.entity.MofaBeneficiaryEntity;
import ye.gov.moi.borders.data.entity.MofaCargoItemEntity;
import ye.gov.moi.borders.data.entity.MofaVisaRequestEntity;
import ye.gov.moi.borders.ui.modules.GenericCardAdapter;

public class MofaVisasFragment extends Fragment {

    private GenericCardAdapter adapter;
    private TextView tvEmpty;
    private int activeTab = 0;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_mofa_visas, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        TabLayout tabLayout = view.findViewById(R.id.tabMofa);
        tvEmpty = view.findViewById(R.id.tvMofaEmpty);
        RecyclerView rv = view.findViewById(R.id.rvMofaList);
        rv.setLayoutManager(new LinearLayoutManager(requireContext()));

        adapter = new GenericCardAdapter(item -> {
            if (item.payload instanceof MofaVisaRequestEntity) {
                MofaVisaRequestEntity req = (MofaVisaRequestEntity) item.payload;
                Intent i = new Intent(requireContext(), MofaDossierActivity.class);
                i.putExtra("request_id", req.id);
                startActivity(i);
            }
        });
        rv.setAdapter(adapter);

        tabLayout.addTab(tabLayout.newTab().setText("المذكرات والرحلات"));
        tabLayout.addTab(tabLayout.newTab().setText("الركاب والمستفيدون"));
        tabLayout.addTab(tabLayout.newTab().setText("الشحن والبضائع"));

        tabLayout.addOnTabSelectedListener(new TabLayout.OnTabSelectedListener() {
            @Override public void onTabSelected(TabLayout.Tab tab) {
                activeTab = tab.getPosition();
                loadTab();
            }
            @Override public void onTabUnselected(TabLayout.Tab tab) {}
            @Override public void onTabReselected(TabLayout.Tab tab) {}
        });

        loadTab();
    }

    private void loadTab() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            List<GenericCardAdapter.CardItem> items = new ArrayList<>();

            if (activeTab == 0) {
                List<MofaVisaRequestEntity> list = db.mofaDao().getRequestsPage(100, 0);
                for (MofaVisaRequestEntity r : list) {
                    items.add(new GenericCardAdapter.CardItem(
                        r.id, r.memoNumber + " — " + r.organization, r.requestType,
                        "الركاب: " + r.totalPassengers + " | الطرود: " + r.totalPacks + " (" + r.totalCargoKg + " كجم) • " + r.route,
                        r
                    ));
                }
            } else if (activeTab == 1) {
                List<MofaBeneficiaryEntity> list = db.mofaDao().getBeneficiariesPage(100, 0);
                for (MofaBeneficiaryEntity b : list) {
                    items.add(new GenericCardAdapter.CardItem(
                        b.id, b.fullName, b.passportNumber,
                        b.nationality + " • " + b.agencyName + " • " + b.sectorRoute,
                        b
                    ));
                }
            } else {
                List<MofaCargoItemEntity> list = db.mofaDao().getCargoPage(100, 0);
                for (MofaCargoItemEntity c : list) {
                    items.add(new GenericCardAdapter.CardItem(
                        c.id, c.description, c.packsCount + " طرد / " + c.weightKg + " كجم",
                        c.routing + " • " + c.agency + " • " + c.awbNumber,
                        c
                    ));
                }
            }

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                adapter.setItems(items);
                tvEmpty.setVisibility(items.isEmpty() ? View.VISIBLE : View.GONE);
            });
        });
    }
}
