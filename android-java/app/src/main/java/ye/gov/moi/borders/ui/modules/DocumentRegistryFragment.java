package ye.gov.moi.borders.ui.modules;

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

import java.util.ArrayList;
import java.util.List;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.ui.imports.UnifiedImportActivity;
import ye.gov.moi.borders.ui.travelers.TravelerDetailActivity;

public class DocumentRegistryFragment extends Fragment {

    private GenericCardAdapter adapter;
    private TextView tvEmpty;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_list_with_add, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        ((TextView) view.findViewById(R.id.tvListTitle)).setText("أرشيف وسجل الوثائق والجوازات");
        View btnAdd = view.findViewById(R.id.btnListAdd);
        btnAdd.setOnClickListener(v -> startActivity(new Intent(requireContext(), UnifiedImportActivity.class)));

        tvEmpty = view.findViewById(R.id.tvListEmpty);
        RecyclerView rv = view.findViewById(R.id.rvGenericList);
        rv.setLayoutManager(new LinearLayoutManager(requireContext()));
        adapter = new GenericCardAdapter(item -> {
            Intent i = new Intent(requireContext(), TravelerDetailActivity.class);
            i.putExtra("traveler_id", item.id);
            startActivity(i);
        });
        rv.setAdapter(adapter);
        loadDocs();
    }

    private void loadDocs() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            List<TravelerEntity> list = AppDatabase.getInstance(requireContext()).travelerDao().getPage(100, 0);
            List<GenericCardAdapter.CardItem> items = new ArrayList<>();
            for (TravelerEntity t : list) {
                items.add(new GenericCardAdapter.CardItem(
                    t.id, t.idType + ": " + t.idNumber, t.passportStatus,
                    "حامل الوثيقة: " + t.fullName + " (" + t.country + ")", t
                ));
            }
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                adapter.setItems(items);
                tvEmpty.setVisibility(items.isEmpty() ? View.VISIBLE : View.GONE);
            });
        });
    }
}
