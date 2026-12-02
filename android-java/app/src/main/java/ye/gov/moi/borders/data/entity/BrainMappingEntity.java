package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.PrimaryKey;

@Entity(tableName = "brain_mappings")
public class BrainMappingEntity {
    @PrimaryKey
    @NonNull
    public String sourceKey = "";

    public String targetField = "";
    public int frequency = 1;
    public String lastUsed = "";
}
