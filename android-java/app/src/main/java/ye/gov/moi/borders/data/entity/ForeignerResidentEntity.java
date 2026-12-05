package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "foreigners",
    indices = {
        @Index(value = {"passportNumber"}),
        @Index(value = {"residenceNumber"}),
        @Index(value = {"fullName"})
    }
)
public class ForeignerResidentEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String residenceNumber = "";
    public String fullName = "";
    public String passportNumber = "";
    public String nationality = "";
    public String employer = "";
    public String profession = "";
    public String entryDate = "";
    public String entryPort = "";
    public String residenceExpiryDate = "";
    public String medicalExamResult = "لائق طبياً";
    public String reEntryVisaStatus = "سارية";
    public String securityClearanceStatus = "معتمد";
    public String nationalId = "";
    public String phone = "";
    public String governorate = "";
    public String portName = "";
    public String investigatingOfficer = "";
    public String dataEntryDate = "";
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
