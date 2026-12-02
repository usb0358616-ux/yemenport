package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "brain_chat",
    indices = {@Index(value = {"timestamp"})}
)
public class BrainChatMessageEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String role = "assistant";
    public String text = "";
    public String translatedText = "";
    public String suggestedCategory = "";
    public String suggestedModuleLabel = "";
    public String timestamp = "";
}
