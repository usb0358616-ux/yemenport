package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "refugees",
    indices = {
        @Index(value = {"unhcrNumber"}),
        @Index(value = {"fullName"}),
        @Index(value = {"permitStatus"})
    }
)
public class RefugeeEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String unhcrNumber = "";
    public String temporaryPermitNumber = "";
    public String fullName = "";
    public String nationality = "";
    public String arrivalDate = "";
    public int familyMembersCount = 1;
    public String securityVettingStatus = "قيد التدقيق الأمني";
    public String vettingOfficer = "";
    public String permitStatus = "ساري";
    public String permitExpiryDate = "";
    public String qrVerificationCode = "";
    public String residentialAddress = "";
    public String phone = "";
    public String passportOrIdNumber = "";
    public String nationalId = "";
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
