package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "migrants",
    indices = {
        @Index(value = {"fileNumber"}),
        @Index(value = {"fullName"}),
        @Index(value = {"deportationStatus"})
    }
)
public class UndocumentedMigrantEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String fileNumber = "";
    public String fullName = "";
    public String nationality = "";
    public String countryOfOrigin = "";
    public String infiltrationPoint = "";
    public String apprehensionDate = "";
    public String apprehensionPlace = "";
    public String gender = "ذكر";
    public int approximateAge = 25;
    public String medicalCheckStatus = "قيد الفحص";
    public String shelterCenter = "";
    public String deportationStatus = "قيد الإيواء والتحقيق";
    public String passportOrIdNumber = "";
    public String nationalId = "";
    public String phone = "";
    public String governorate = "";
    public String portName = "";
    public String investigatingOfficer = "";
    public String entryDate = "";
    public String sourceFileName = "";
    public String sponsorName = "";
    public String sponsorPhone = "";
    public String sponsorNationalId = "";
    public String sponsorAddress = "";
    public String additionalInfo = "";
    public String notes = "";
    public String createdAt = "";
    public String updatedAt = "";
}
