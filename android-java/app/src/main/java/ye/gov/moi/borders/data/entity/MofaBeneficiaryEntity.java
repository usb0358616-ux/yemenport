package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "mofa_beneficiaries",
    indices = {
        @Index(value = {"requestId"}),
        @Index(value = {"passportNumber"}),
        @Index(value = {"fullName"})
    }
)
public class MofaBeneficiaryEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String requestId = "";
    public String fullName = "";
    public String fullNameEn = "";
    public String passportNumber = "";
    public String passportType = "عادي";
    public String nationality = "";
    public String gender = "";
    public String profession = "";
    public String workLocation = "";
    public String bookingNumber = "";
    public String accountNumber = "";
    public String agencyName = "";
    public String orgCode = "";
    public String projectCode = "";
    public String paxIdNumber = "";
    public String paxCategory = "";
    public String paxSubCategory = "";
    public String sectorRoute = "";
    public String startPoint = "";
    public String endPoint = "";
    public String remark = "";
    public String comment = "";
    public String clearanceNote = "";
}
