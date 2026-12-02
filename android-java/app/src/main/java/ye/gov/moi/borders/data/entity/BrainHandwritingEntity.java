package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.PrimaryKey;

@Entity(tableName = "brain_handwriting")
public class BrainHandwritingEntity {
    @PrimaryKey
    @NonNull
    public String normalizedPattern = "";

    public String rawPattern = "";
    public String correctedText = "";
    public String fieldHint = "";
    public int hits = 1;
    public String updatedAt = "";
}
