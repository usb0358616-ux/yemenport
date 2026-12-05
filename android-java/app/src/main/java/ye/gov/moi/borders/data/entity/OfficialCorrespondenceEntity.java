package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "correspondence",
    indices = {
        @Index(value = {"incomingOutgoingNumber"}),
        @Index(value = {"status"}),
        @Index(value = {"createdAt"})
    }
)
public class OfficialCorrespondenceEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String incomingOutgoingNumber = "";
    public String letterType = "مذكرة رسمية";
    public String gregorianDate = "";
    public String senderEntity = "";
    public String recipientEntity = "";
    public String referenceText = "";
    public String subject = "";
    public String introClause = "";
    public String actionRequired = "";
    public String signatoryTitle = "";
    public String signatoryName = "";
    public boolean isUrgent = false;
    public String status = "معتمد ومرسل";
    public String fullName = "";
    public String passportOrIdNumber = "";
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
