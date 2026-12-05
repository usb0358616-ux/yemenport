package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "sponsor_and_cards",
    indices = {
        @Index(value = {"qrCardCode"}),
        @Index(value = {"passportNumber"}),
        @Index(value = {"depositStatus"})
    }
)
public class SponsorAndCardEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String travelerName = "";
    public String passportNumber = "";
    public String nationality = "";
    public String entryPort = "";
    public long entryTimestampMs = 0L;
    public String localSponsorName = "";
    public String localSponsorNationalId = "";
    public String localSponsorPhone = "";
    public String localSponsorAddress = "";
    public String hotelOrLandlordName = "";
    public String hotelNotifiedAt = "";
    public String qrCardSerial = "";
    public String qrCardCode = "";
    public long depositAmountYer = 50000L;
    public String depositStatus = "محجوز_تأمين";
    public String departureClosedAt = "";
    public String sensitiveZoneAlert = "";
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
