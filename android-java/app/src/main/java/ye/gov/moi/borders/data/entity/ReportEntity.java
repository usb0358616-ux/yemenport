package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "reports",
    indices = {
        @Index(value = {"status"}),
        @Index(value = {"priority"}),
        @Index(value = {"createdAt"})
    }
)
public class ReportEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String autoNumber = "";
    public String reportDate = "";
    public String sendingAuthority = "";
    public String subject = "";
    public String priority = "عادي";
    public String actionsTaken = "";
    public String title = "";
    public String description = "";
    public String type = "تعميم أمني";
    public String status = "جديد";
    public String suspectPassportNumber = "";
    public String suspectFullName = "";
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
