package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "brain_facts",
    indices = {@Index(value = {"sourceTerm"})}
)
public class BrainFactEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String topic = "";
    public String content = "";
    public String sourceTerm = "";
    public String translatedTerm = "";
    public String targetCategory = "";
    public String tagsCsv = "";
    public int hits = 0;
    public String createdAt = "";
    public String updatedAt = "";
}
