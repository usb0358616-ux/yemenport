package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "mofa_requests",
    indices = {
        @Index(value = {"memoNumber"}),
        @Index(value = {"requestType"}),
        @Index(value = {"approvalStatus"}),
        @Index(value = {"createdAt"})
    }
)
public class MofaVisaRequestEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String memoNumber = "";
    public String memoDate = "";
    public String organization = "";
    public String organizationType = "منظمة دولية (INGO)";
    public String requestType = "طلب تأشيرة دخول";

    // حقول الرحلات الجوية والمانيفست
    public String operatorName = "";
    public String aircraftType = "";
    public String aircraftRegistration = "";
    public String callSign = "";
    public String flightDate = "";
    public String route = "";
    public String pilotCrew = "";
    public int totalPassengers = 0;
    public int totalPacks = 0;
    public double totalCargoKg = 0;
    public int totalFuelLiters = 0;

    // حقول إرساليات الجوازات
    public String dispatchCompany = "";
    public String dispatchDriver = "";
    public String dispatchPlate = "";
    public int dispatchPassportsCount = 0;

    public String mofaDirective = "";
    public String approvalStatus = "معتمد رسمياً";
    public String securityClearanceStatus = "معتمد";
    public String entryDate = "";
    public String sponsorName = "";
    public String sponsorPhone = "";
    public String sponsorNationalId = "";
    public String sponsorAddress = "";
    public String sourceFileName = "";
    public String additionalInfo = "";
    public String createdAt = "";
    public String updatedAt = "";
}
