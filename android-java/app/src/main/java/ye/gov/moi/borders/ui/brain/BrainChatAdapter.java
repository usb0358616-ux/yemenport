package ye.gov.moi.borders.ui.brain;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.List;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.entity.BrainChatMessageEntity;

public class BrainChatAdapter extends RecyclerView.Adapter<BrainChatAdapter.VH> {

    private final List<BrainChatMessageEntity> items = new ArrayList<>();

    public void setMessages(List<BrainChatMessageEntity> list) {
        items.clear();
        if (list != null) items.addAll(list);
        notifyDataSetChanged();
    }

    public void appendMessage(BrainChatMessageEntity msg) {
        items.add(msg);
        notifyItemInserted(items.size() - 1);
    }

    @NonNull
    @Override
    public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_chat_message, parent, false);
        return new VH(v);
    }

    @Override
    public void onBindViewHolder(@NonNull VH h, int position) {
        BrainChatMessageEntity m = items.get(position);
        boolean isUser = "user".equals(m.role);
        h.tvSender.setText(isUser ? "الضابط / المستخدم" : "الدماغ الذكي المحلي (أوفلاين)");
        h.tvSender.setTextColor(ContextCompat.getColor(h.itemView.getContext(),
            isUser ? R.color.sovereign_gold_dark : R.color.sovereign_primary));
        h.tvBody.setText(m.text);
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        TextView tvSender, tvBody;
        VH(@NonNull View itemView) {
            super(itemView);
            tvSender = itemView.findViewById(R.id.tvChatSender);
            tvBody = itemView.findViewById(R.id.tvChatBody);
        }
    }
}
