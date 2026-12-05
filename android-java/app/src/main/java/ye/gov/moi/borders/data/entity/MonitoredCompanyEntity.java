package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "monitored_companies",
    indices = {
        @Index(value = {"licenseNumber"}),
        @Index(value = {"companyName"}),
        @Index(value = {"type"})
    }
)
public class MonitoredCompanyEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String licenseNumber = "";
    public String companyName = "";
    public String commercialRecord = "";
    public String type = "شركات ووكالات السفر والسياحة";
    public String ownerName = "";
    public String supervisorName = "";
    public String securityClearanceStatus = "معتمد وساري";
    public String lastInspectionDate = "";
    public int violationsCount = 0;
    public String governorate = "";
    public String address = "";
    public String phone = "";
    public String nationalId = "";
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
