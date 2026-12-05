package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "held_passports",
    indices = {
        @Index(value = {"passportNumber"}),
        @Index(value = {"settlementStatus"})
    }
)
public class HeldPassportEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String archiveNumber = "";
    public String holderName = "";
    public String passportNumber = "";
    public String nationality = "";
    public String heldAtPort = "";
    public String heldSinceDate = "";
    public String reasonHeld = "";
    public String settlementStatus = "محتجز_قديم";
    public String qrCardSerial = "";
    public String policeIntelRef = "";
    public String handledBy = "";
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
    public String updatedAt = "";
}
