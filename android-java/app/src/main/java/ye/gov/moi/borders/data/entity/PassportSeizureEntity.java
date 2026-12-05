package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "seizures",
    indices = {
        @Index(value = {"passportNumber"}),
        @Index(value = {"travelerName"}),
        @Index(value = {"status"}),
        @Index(value = {"createdAt"})
    }
)
public class PassportSeizureEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String recordNumber = "";
    public String travelerName = "";
    public String passportNumber = "";
    public String nationality = "اليمن";
    public String seizurePort = "";
    public String seizureDate = "";
    public String officerInCharge = "";
    public String reason = "";
    public String status = "جديد";
    public String referredTo = "";
    public String examinationResult = "";
    public String recipientName = "";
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
