package ye.gov.moi.borders.ui.brain;

import android.app.AlertDialog;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.textfield.TextInputEditText;

import java.util.List;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.entity.BrainChatMessageEntity;
import ye.gov.moi.borders.data.entity.BrainRuleEntity;
import ye.gov.moi.borders.engine.LearningBrainEngine;

public class SmartBrainFragment extends Fragment {

    private BrainChatAdapter chatAdapter;
    private TextView tvBrainStats;
    private TextInputEditText etBrainInput;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_smart_brain, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        tvBrainStats = view.findViewById(R.id.tvBrainStats);
        etBrainInput = view.findViewById(R.id.etBrainInput);
        RecyclerView rvChat = view.findViewById(R.id.rvBrainChat);
        rvChat.setLayoutManager(new LinearLayoutManager(requireContext()));
        chatAdapter = new BrainChatAdapter();
        rvChat.setAdapter(chatAdapter);

        view.findViewById(R.id.btnSendBrainChat).setOnClickListener(v -> sendChat());
        view.findViewById(R.id.btnTeachRule).setOnClickListener(v -> showTeachDialog());
        view.findViewById(R.id.btnViewRules).setOnClickListener(v -> showStoredRulesDialog());

        loadBrainState();
    }

    private void loadBrainState() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            int rules = db.brainDao().countRules();
            int facts = db.brainDao().countFacts();
            int hw = db.brainDao().countHandwriting();
            List<BrainChatMessageEntity> msgs = db.brainDao().getRecentChat();
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                tvBrainStats.setText("القواعد المخزنة: " + rules + " | الحقائق: " + facts + " | قاموس خط اليد: " + hw);
                chatAdapter.setMessages(msgs);
            });
        });
    }

    private void sendChat() {
        String txt = etBrainInput.getText() == null ? "" : etBrainInput.getText().toString().trim();
        if (txt.isEmpty()) return;
        etBrainInput.setText("");

        AppDatabase.DB_EXECUTOR.execute(() -> {
            LearningBrainEngine.processUserChatMessage(requireContext(), txt);
            loadBrainState();
        });
    }

    private void showTeachDialog() {
        LinearLayout layout = new LinearLayout(requireContext());
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(40, 20, 40, 10);

        EditText etRaw = new EditText(requireContext());
        etRaw.setHint("النص الأصلي أو قاعدة جديدة (مثال: خط اليد: مصطفي)");
        EditText etCorrected = new EditText(requireContext());
        etCorrected.setHint("التصحيح / المعنى المعتمد (مثال: مصطفى محمد)");

        layout.addView(etRaw);
        layout.addView(etCorrected);

        new AlertDialog.Builder(requireContext())
            .setTitle("تعليم الدماغ وتطوير قاموس خط اليد")
            .setView(layout)
            .setPositiveButton("حفظ في الدماغ", (d, w) -> {
                String r = etRaw.getText().toString().trim();
                String c = etCorrected.getText().toString().trim();
                if (r.isEmpty()) return;
                AppDatabase.DB_EXECUTOR.execute(() -> {
                    if (!c.isEmpty()) {
                        LearningBrainEngine.learnHandwritingCorrection(requireContext(), r, c, "fullName");
                    } else {
                        LearningBrainEngine.processUserChatMessage(requireContext(), "قاعدة: " + r);
                    }
                    loadBrainState();
                    if (isAdded()) {
                        requireActivity().runOnUiThread(() ->
                            Toast.makeText(requireContext(), "تم الحفظ في قاعدة بيانات الدماغ الدائمة", Toast.LENGTH_SHORT).show());
                    }
                });
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }

    private void showStoredRulesDialog() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            List<BrainRuleEntity> list = AppDatabase.getInstance(requireContext()).brainDao().getAllRules();
            StringBuilder sb = new StringBuilder();
            for (BrainRuleEntity r : list) {
                sb.append("• [").append(r.targetCategory).append("] ").append(r.instructionText).append("\n\n");
            }
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() ->
                new AlertDialog.Builder(requireContext())
                    .setTitle("القواعد المخزنة في الدماغ (" + list.size() + ")")
                    .setMessage(sb.length() == 0 ? "لا توجد قواعد" : sb.toString())
                    .setPositiveButton("إغلاق", null)
                    .show());
        });
    }
}
