package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "movements",
    indices = {
        @Index(value = {"status"}),
        @Index(value = {"createdAt"})
    }
)
public class MovementEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String type = "طقم";
    public String plateNumber = "";
    public String driverName = "";
    public int personnelCount = 1;
    public String mission = "";
    public String departureTime = "";
    public String expectedReturnTime = "";
    public String actualReturnTime = "";
    public String outcome = "";
    public String status = "خروج";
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
