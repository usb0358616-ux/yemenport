package ye.gov.moi.borders.ui.modules;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.List;

import ye.gov.moi.borders.R;

public class GenericCardAdapter extends RecyclerView.Adapter<GenericCardAdapter.VH> {

    public static class CardItem {
        public String id;
        public String title;
        public String badge;
        public String subtitle;
        public Object payload;

        public CardItem(String id, String title, String badge, String subtitle, Object payload) {
            this.id = id;
            this.title = title;
            this.badge = badge;
            this.subtitle = subtitle;
            this.payload = payload;
        }
    }

    public interface OnItemClickListener {
        void onItemClick(CardItem item);
    }

    private final List<CardItem> items = new ArrayList<>();
    private final OnItemClickListener listener;

    public GenericCardAdapter(OnItemClickListener listener) {
        this.listener = listener;
    }

    public void setItems(List<CardItem> newItems) {
        items.clear();
        if (newItems != null) items.addAll(newItems);
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_generic_card, parent, false);
        return new VH(v);
    }

    @Override
    public void onBindViewHolder(@NonNull VH holder, int position) {
        CardItem item = items.get(position);
        holder.tvTitle.setText(item.title);
        holder.tvBadge.setText(item.badge == null || item.badge.isEmpty() ? "نشط" : item.badge);
        holder.tvSubtitle.setText(item.subtitle);
        holder.itemView.setOnClickListener(v -> {
            if (listener != null) listener.onItemClick(item);
        });
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        TextView tvTitle, tvBadge, tvSubtitle;
        VH(@NonNull View itemView) {
            super(itemView);
            tvTitle = itemView.findViewById(R.id.tvCardTitle);
            tvBadge = itemView.findViewById(R.id.tvCardBadge);
            tvSubtitle = itemView.findViewById(R.id.tvCardSubtitle);
        }
    }
}
