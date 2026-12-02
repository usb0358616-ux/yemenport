package ye.gov.moi.borders.ui.modules;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import ye.gov.moi.borders.R;

public class PermitQrActivity extends AppCompatActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_permit_qr);

        String qrPayload = getIntent().getStringExtra("qr_code");
        String title = getIntent().getStringExtra("qr_title");
        String details = getIntent().getStringExtra("qr_details");

        TextView tvTitle = findViewById(R.id.tvQrTitle);
        TextView tvDetails = findViewById(R.id.tvQrDetails);
        ImageView ivQr = findViewById(R.id.ivQrBitmap);

        if (title != null) tvTitle.setText(title);
        if (details != null) tvDetails.setText(details + "\nرمز التحقق: " + qrPayload);

        try {
            QRCodeWriter writer = new QRCodeWriter();
            BitMatrix matrix = writer.encode(qrPayload == null ? "SOVEREIGN-PERMIT" : qrPayload, BarcodeFormat.QR_CODE, 512, 512);
            Bitmap bmp = Bitmap.createBitmap(512, 512, Bitmap.Config.RGB_565);
            for (int x = 0; x < 512; x++) {
                for (int y = 0; y < 512; y++) {
                    bmp.setPixel(x, y, matrix.get(x, y) ? Color.rgb(21, 61, 122) : Color.WHITE);
                }
            }
            ivQr.setImageBitmap(bmp);
        } catch (Exception ignored) {
        }
    }
}
