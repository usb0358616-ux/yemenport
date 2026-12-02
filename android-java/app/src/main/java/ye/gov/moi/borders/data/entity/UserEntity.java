package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "users",
    indices = {
        @Index(value = {"username"}, unique = true),
        @Index(value = {"role"}),
        @Index(value = {"status"})
    }
)
public class UserEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    @NonNull
    public String username = "";
    public String passwordHash = "";
    public String name = "";
    public String role = "موظف إدخال بيانات";
    public String portOrDepartment = "";
    public String militaryNumber = "";
    public String status = "نشط";
    public String lastLoginAt = "";
    public String createdAt = "";
    public String updatedAt = "";
}
