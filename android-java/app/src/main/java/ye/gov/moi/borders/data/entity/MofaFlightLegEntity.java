package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "mofa_flight_legs",
    indices = {@Index(value = {"requestId"})}
)
public class MofaFlightLegEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String requestId = "";
    public String legName = "";
    public String flightTime = "";
    public String etdLocal = "";
    public String etaLocal = "";
    public String etdUtc = "";
    public String etaUtc = "";
    public String airportStop = "";
    public String refuelingNote = "";
    public int fuelLiters = 0;
    public int paxOn = 0;
    public int paxOff = 0;
    public int totalPax = 0;
    public int freightOnKg = 0;
    public int freightOffKg = 0;
    public int totalFreightKg = 0;
}
