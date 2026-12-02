package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "brain_rules",
    indices = {
        @Index(value = {"ruleType"}),
        @Index(value = {"enabled"})
    }
)
public class BrainRuleEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String instructionText = "";
    public String keywordsCsv = "";
    public String targetCategory = "traveler";
    public String ruleType = "routing";
    public boolean isFoundational = false;
    public boolean enabled = true;
    public int hits = 0;
    public int confidence = 95;
    public String createdAt = "";
    public String updatedAt = "";
}
