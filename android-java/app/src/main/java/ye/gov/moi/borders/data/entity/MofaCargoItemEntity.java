package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "mofa_cargo_items",
    indices = {
        @Index(value = {"requestId"}),
        @Index(value = {"awbNumber"})
    }
)
public class MofaCargoItemEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String requestId = "";
    public String routing = "";
    public String description = "";
    public String bookNumber = "";
    public String agency = "";
    public String accountNumber = "";
    public String org = "";
    public String shippingNumber = "";
    public String awbNumber = "";
    public String unClass = "";
    public String volumeDm3 = "";
    public int packsCount = 0;
    public double weightKg = 0;
    public String startPoint = "";
    public String endPoint = "";
    public String remark = "";
}
