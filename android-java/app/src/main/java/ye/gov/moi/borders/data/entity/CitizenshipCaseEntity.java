package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "citizenship_cases",
    indices = {
        @Index(value = {"caseNumber"}),
        @Index(value = {"status"})
    }
)
public class CitizenshipCaseEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String caseNumber = "";
    public String serviceType = "";
    public String applicantName = "";
    public String applicantIdOrPassport = "";
    public String applicantNationality = "";
    public String spouseOrBeneficiaryName = "";
    public String submissionDate = "";
    public String targetCompletionDate = "";
    public int targetDaysSla = 30;
    public String status = "جديد";
    public String investigatingOfficer = "";
    public String intelligenceRefNumber = "";
    public String nationalId = "";
    public String phone = "";
    public String governorate = "";
    public String portName = "";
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
