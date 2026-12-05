package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "pre_entry_permits",
    indices = {
        @Index(value = {"permitNumber"}),
        @Index(value = {"passportNumber"}),
        @Index(value = {"approvalStage"})
    }
)
public class PreEntryPermitEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String permitNumber = "";
    public String travelerName = "";
    public String travelerNameEn = "";
    public String passportNumber = "";
    public String nationalId = "";
    public String nationality = "";
    public String destinationGovernorate = "";
    public String entryPort = "";
    public String carrierName = "";
    public String flightNumber = "";
    public long expectedArrivalMs = 0L;
    public String manifestReceivedAt = "";
    public String visitPurpose = "";
    public String localSponsorName = "";
    public String localSponsorPhone = "";
    public String localSponsorNationalId = "";
    public String localSponsorAddress = "";
    public String osintSummary = "";
    public int osintRiskScore = 0;
    public String osintAdvisoryFlags = "";
    public String policeIntelRef = "";
    public String approvalStage = "بانتظار_تشييك_الفرع";
    public String enteredBy = "";
    public String branchCheckedBy = "";
    public String branchRecommendation = "";
    public String governorateApprovedBy = "";
    public String decisionReason = "";
    public String qrVerificationCode = "";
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
