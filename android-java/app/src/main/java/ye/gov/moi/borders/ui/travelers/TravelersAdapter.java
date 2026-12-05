package ye.gov.moi.borders.ui.travelers;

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
import ye.gov.moi.borders.data.entity.TravelerEntity;

public class TravelersAdapter extends RecyclerView.Adapter<TravelersAdapter.VH> {

    public interface OnTravelerClickListener {
        void onTravelerClick(TravelerEntity traveler);
    }

    private final List<TravelerEntity> list = new ArrayList<>();
    private final OnTravelerClickListener listener;

    public TravelersAdapter(OnTravelerClickListener listener) {
        this.listener = listener;
    }

    public void setItems(List<TravelerEntity> items) {
        list.clear();
        if (items != null) list.addAll(items);
        notifyDataSetChanged();
    }

    public void appendItems(List<TravelerEntity> more) {
        if (more == null || more.isEmpty()) return;
        int start = list.size();
        list.addAll(more);
        notifyItemRangeInserted(start, more.size());
    }

    @NonNull
    @Override
    public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_traveler_card, parent, false);
        return new VH(v);
    }

    @Override
    public void onBindViewHolder(@NonNull VH h, int position) {
        TravelerEntity t = list.get(position);
        h.tvName.setText(t.fullName);
        h.tvPassport.setText("جواز: " + t.idNumber + "  •  " + t.country);

        boolean isBanned = "لا".equals(t.travelAllowed);
        h.tvBadge.setText(isBanned ? "ممنوع" : (t.status == null || t.status.isEmpty() ? "مسموح" : t.status));
        if (isBanned || "مرتجع".equals(t.status)) {
            h.tvBadge.setBackgroundResource(R.drawable.bg_badge_danger);
            h.tvBadge.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.sovereign_danger));
        } else {
            h.tvBadge.setBackgroundResource(R.drawable.bg_badge_emerald);
            h.tvBadge.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.sovereign_emerald));
        }

        StringBuilder meta = new StringBuilder();
        if (t.center != null && !t.center.isEmpty()) meta.append("المنفذ: ").append(t.center).append("  ");
        if (t.agency != null && !t.agency.isEmpty()) meta.append("• الوكالة: ").append(t.agency).append("  ");
        if (t.sponsorName != null && !t.sponsorName.isEmpty()) meta.append("• الكفيل: ").append(t.sponsorName).append("  ");
        if (t.destination != null && !t.destination.isEmpty()) meta.append("• الوجهة: ").append(t.destination).append("  ");
        if (t.entryDate != null && !t.entryDate.isEmpty()) meta.append("• تاريخ الإدخال: ").append(t.entryDate);
        h.tvMeta.setText(meta.length() == 0 ? "سجل مسافر موثق" : meta.toString());

        h.itemView.setOnClickListener(v -> {
            if (listener != null) listener.onTravelerClick(t);
        });
    }

    @Override
    public int getItemCount() {
        return list.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        TextView tvName, tvBadge, tvPassport, tvMeta;
        VH(@NonNull View itemView) {
            super(itemView);
            tvName = itemView.findViewById(R.id.tvItemName);
            tvBadge = itemView.findViewById(R.id.tvItemStatusBadge);
            tvPassport = itemView.findViewById(R.id.tvItemPassport);
            tvMeta = itemView.findViewById(R.id.tvItemMeta);
        }
    }
}
