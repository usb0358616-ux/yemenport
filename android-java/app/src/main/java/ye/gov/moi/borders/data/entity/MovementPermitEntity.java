package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "movement_permits",
    indices = {
        @Index(value = {"permitCode"}),
        @Index(value = {"approvalStatus"}),
        @Index(value = {"passportNumber"})
    }
)
public class MovementPermitEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String permitCode = "";
    public String delegationName = "";
    public String organizationType = "منظمة دولية (INGO)";
    public String authorizedRoute = "";
    public String delegationHead = "";
    public String passportNumber = "";
    public int passengersCount = 1;
    public boolean securityEscortNeeded = false;
    public String validFrom = "";
    public String validTo = "";
    public String accommodationPlace = "";
    public String qrVerificationCode = "";
    public String approvalStatus = "معتمد رسمياً";
    public String approvedBy = "";
    public String nationalId = "";
    public String nationality = "";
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
