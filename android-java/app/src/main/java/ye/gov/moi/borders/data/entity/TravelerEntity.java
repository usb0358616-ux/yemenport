package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "travelers",
    indices = {
        @Index(value = {"idNumber"}),
        @Index(value = {"fullName"}),
        @Index(value = {"travelAllowed"}),
        @Index(value = {"status"}),
        @Index(value = {"center"}),
        @Index(value = {"agency"}),
        @Index(value = {"createdAt"})
    }
)
public class TravelerEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String fullName = "";
    public String firstName = "";
    public String secondName = "";
    public String thirdName = "";
    public String fourthName = "";
    public String lastName = "";
    public int age = 0;

    public String idNumber = "";
    public String idType = "جواز سفر";
    public String country = "اليمن";
    public String governorate = "";
    public String phone = "";

    public String vettingResult = "";
    public String destination = "";
    public String visitReason = "";
    public String investigatingOfficer = "";
    public String travelAllowed = "نعم";

    public String center = "";
    public String agency = "";
    public String serialNumber = "";
    public String receiveDate = "";
    public String exitDate = "";
    public String status = "مؤشر";
    public String returnReason = "";
    public String visaType = "";
    public String requestNumber = "";

    public String passportName = "";
    public String passportStatus = "صالح";
    public String profession = "";
    public String placeOfIssue = "";
    public String issueDate = "";
    public String expiryDate = "";
    public String birthDate = "";
    public String gender = "ذكر";
    public String nationalId = "";

    public String portName = "";
    public String photoPath = "";
    public String entryDate = "";
    public String sourceFileName = "";
    public String sponsorName = "";
    public String sponsorPhone = "";
    public String sponsorNationalId = "";
    public String sponsorAddress = "";
    public String additionalInfo = "";
    public String createdAt = "";
    public String updatedAt = "";
}
